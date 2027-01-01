import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useSyncExternalStore } from 'react'
import type { MarketIndex, MarketItem } from './market'

// Selling on warframe.market from the Inventory tab. The Rust side (src-tauri/src/selling.rs) signs
// in through warframe.market's own page, keeps the token in the system keychain, and sends every
// request through the same rate-limited gate as the prices. This side keeps the account and the
// player's own orders in a small shared store, and works out undercuts.

export interface Me {
  id: string
  ingameName: string
  slug: string
  avatar?: string | null
  platform?: string | null
  /** "online", "ingame" or "invisible", as warframe.market said at sign-in. */
  status?: string | null
}

/** The player's warframe.market status and the app's socket that holds it. */
export interface WfmStatus {
  status: string | null
  wanted: string | null
  connected: boolean
  error: string | null
}

export type TradeStatus = 'ingame' | 'online' | 'invisible'
export const TRADE_STATUSES: { id: TradeStatus; label: string; hint: string }[] = [
  { id: 'ingame', label: 'Online in game', hint: 'Buyers see you can trade now' },
  { id: 'online', label: 'Online', hint: 'On the site, not in the game' },
  { id: 'invisible', label: 'Invisible', hint: 'Shown as offline; your orders are hidden from "online" lists' },
]

/** Which status to show: what warframe.market last said, else what was picked, else what /me said at sign-in. */
export function shownStatus(s: WfmStatus | null, me: Me | null): string | null {
  return s?.status ?? s?.wanted ?? me?.status ?? null
}

export interface AccountStatus {
  signedIn: boolean
  user: Me | null
  pasted: boolean
  keychainNote: string | null
  signingIn: boolean
  message: string | null
}

export type OrderType = 'sell' | 'buy'

export interface Order {
  id: string
  type: OrderType
  platinum: number
  quantity: number
  visible: boolean
  itemId?: string
  perTrade?: number
  rank?: number
  charges?: number
  subtype?: string
  amberStars?: number
  cyanStars?: number
  createdAt?: string
  updatedAt?: string
}

export interface ItemDetail {
  id: string
  slug: string
  name: string
  maxRank: number | null
  maxCharges: number | null
  subtypes: string[]
  bulkTradable: boolean
  maxAmberStars: number | null
  maxCyanStars: number | null
  ducats: number | null
  thumb: string | null
}

export interface BookOrder {
  /** Price for one (a bundle's price divided by its size). */
  platinum: number
  quantity: number
  perTrade: number
  rank: number | null
  subtype: string | null
  user: string
  status: 'ingame' | 'online' | string
  reputation: number
  mine: boolean
}

export interface Book {
  sell: BookOrder[]
  buy: BookOrder[]
  fetchedAt: number
}

export interface NewOrder {
  itemId: string
  type: OrderType
  platinum: number
  quantity: number
  visible: boolean
  perTrade?: number
  rank?: number
  charges?: number
  subtype?: string
  amberStars?: number
  cyanStars?: number
}

export type OrderChange = Partial<Pick<Order, 'platinum' | 'quantity' | 'visible' | 'perTrade' | 'rank' | 'subtype'>>

/** What the sell window is opened on: an item, with the inventory row's hints, or an existing order. */
export interface SellTarget {
  item: MarketItem
  /** How many the inventory says the player has. */
  have?: number
  rank?: number | null
  /** The price the inventory shows for one, as a starting point. */
  plat?: number | null
  order?: Order
  /** A note to show when the window opens, like "Listed." after a new order. */
  flash?: string
}

// ---------------------------------------------------------------- shared store

let account: AccountStatus | null = null
let orders: Order[] | null = null
let ordersError: string | null = null
let target: SellTarget | null = null
const listeners = new Set<() => void>()
let version = 0
const emit = () => {
  version++
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useSelling() {
  useSyncExternalStore(subscribe, () => version)
  return { account, orders, ordersError, target }
}

export function openSell(t: SellTarget) {
  target = t
  emit()
}

export function closeSell() {
  target = null
  emit()
}

function setAccount(a: AccountStatus) {
  const was = account?.signedIn
  account = a
  if (!a.signedIn) {
    orders = null
    earnings = null
  }
  emit()
  if (a.signedIn && !was) {
    void loadOrders()
    void loadEarnings()
  }
}

export async function loadOrders(force = false) {
  if (!account?.signedIn) return
  try {
    orders = await invoke<Order[]>('sell_my_orders', { force })
    ordersError = null
  } catch (e) {
    ordersError = String(e)
  }
  emit()
}

let started = false

/** Loads the account once and follows its changes (sign-in window, expiry). */
export function useAccount() {
  useEffect(() => {
    if (started) return
    started = true
    invoke<AccountStatus>('sell_status')
      .then(setAccount)
      .catch((e) => {
        account = { signedIn: false, user: null, pasted: false, keychainNote: null, signingIn: false, message: String(e) }
        emit()
      })
    void listen<AccountStatus>('wfm-account', (event) => setAccount(event.payload))
  }, [])
}

let tradeStatus: WfmStatus | null = null
let statusStarted = false
const statusListeners = new Set<() => void>()
let statusVersion = 0
function setTradeStatus(s: WfmStatus) {
  tradeStatus = s
  statusVersion++
  statusListeners.forEach((l) => l())
}

/** The warframe.market status, kept up to date from the backend's socket. */
export function useTradeStatus(): WfmStatus | null {
  useSyncExternalStore(
    (l) => {
      statusListeners.add(l)
      return () => statusListeners.delete(l)
    },
    () => statusVersion,
  )
  useEffect(() => {
    if (statusStarted) return
    statusStarted = true
    invoke<WfmStatus>('wfm_status_get').then(setTradeStatus).catch(() => {})
    void listen<WfmStatus>('wfm-status', (event) => setTradeStatus(event.payload))
  }, [])
  return tradeStatus
}

export const setTradeStatusOnSite = (status: TradeStatus) => invoke<WfmStatus>('wfm_status_set', { status }).then(setTradeStatus)

export const signIn = () => invoke('sell_sign_in')
export const signInWithToken = (token: string) => invoke<AccountStatus>('sell_sign_in_token', { token }).then(setAccount)
export const signOut = () => invoke<AccountStatus>('sell_sign_out').then(setAccount)

/** Keeps the shared list in step with a change the backend confirmed. */
function put(order: Order | null, removedId?: string) {
  if (!orders) return
  let list = removedId ? orders.filter((o) => o.id !== removedId) : orders
  if (order) list = list.some((o) => o.id === order.id) ? list.map((o) => (o.id === order.id ? order : o)) : [order, ...list]
  orders = list
  emit()
}

export async function createOrder(o: NewOrder): Promise<Order> {
  const made = await invoke<Order>('sell_create', { order: o })
  put(made)
  return made
}

export async function updateOrder(id: string, change: OrderChange): Promise<Order> {
  const saved = await invoke<Order>('sell_update', { id, change })
  put(saved)
  return saved
}

export async function deleteOrder(id: string): Promise<void> {
  await invoke('sell_delete', { id })
  put(null, id)
}

export interface Earnings {
  /** Platinum earned from sales marked in the app. */
  total: number
  pieces: number
  sales: number
  since: number | null
}

let earnings: Earnings | null = null

export function useEarnings(): Earnings | null {
  useSyncExternalStore(subscribe, () => version)
  return earnings
}

export async function loadEarnings() {
  try {
    earnings = await invoke<Earnings>('sell_earnings')
    emit()
  } catch {
    // Shown as nothing yet.
  }
}

export async function resetEarnings() {
  earnings = await invoke<Earnings>('sell_earnings_reset')
  emit()
}

/** Marks `quantity` of an order as traded; a sell order's price for them counts toward Earnings. */
export async function closeOrder(order: Order, quantity: number): Promise<void> {
  earnings = await invoke<Earnings>('sell_close', {
    id: order.id,
    quantity,
    order: { type: order.type, platinum: order.platinum, perTrade: order.perTrade ?? null, itemId: order.itemId ?? null },
  })
  const left = order.quantity - quantity
  put(left > 0 ? { ...order, quantity: left } : null, left > 0 ? undefined : order.id)
}

export async function setAllVisible(visible: boolean): Promise<number> {
  const n = await invoke<number>('sell_visibility_all', { visible })
  if (orders) {
    orders = orders.map((o) => (o.type === 'sell' ? { ...o, visible } : o))
    emit()
  }
  return n
}

const details = new Map<string, Promise<ItemDetail>>()

export function itemDetail(slug: string): Promise<ItemDetail> {
  let p = details.get(slug)
  if (!p) {
    p = invoke<ItemDetail>('sell_item', { slug })
    details.set(slug, p)
    p.catch(() => details.delete(slug))
  }
  return p
}

export function book(slug: string, rank?: number | null, subtype?: string | null): Promise<Book> {
  return invoke<Book>('sell_book', { slug, rank: rank ?? null, subtype: subtype ?? null })
}

// ---------------------------------------------------------------- pure helpers

/** The order of the player's for this item, rank and subtype, if there is one. */
export function findOwnOrder(list: Order[] | null, item: MarketItem | undefined, type: OrderType, rank?: number | null, subtype?: string | null): Order | undefined {
  if (!list || !item?.id) return undefined
  return list.find(
    (o) => o.itemId === item.id && o.type === type && (rank === undefined || rank === null || (o.rank ?? 0) === rank) && (!subtype || !o.subtype || o.subtype === subtype),
  )
}

/** Sell orders by item id, so inventory rows can show "listed". */
export function sellOrdersByItem(list: Order[] | null): Map<string, Order[]> {
  const out = new Map<string, Order[]>()
  for (const o of list ?? []) {
    if (o.type !== 'sell' || !o.itemId) continue
    out.set(o.itemId, [...(out.get(o.itemId) ?? []), o])
  }
  return out
}

/** The rank an item is listed at: arcanes and mods at the rank the player has (unranked when unknown). */
export function defaultRank(detail: Pick<ItemDetail, 'maxRank'>, rank?: number | null): number | undefined {
  if (!detail.maxRank) return undefined
  return Math.min(Math.max(rank ?? 0, 0), detail.maxRank)
}

/** Relics are listed intact unless chosen otherwise; other items with subtypes at their first one. */
export function defaultSubtype(detail: Pick<ItemDetail, 'subtypes'>): string | undefined {
  if (!detail.subtypes.length) return undefined
  return detail.subtypes.includes('intact') ? 'intact' : detail.subtypes[0]
}

/** The order the window would send, with only the fields this item takes. */
export function orderFor(
  detail: ItemDetail,
  f: { type: OrderType; platinum: number; quantity: number; visible: boolean; perTrade?: number; rank?: number; subtype?: string; charges?: number; amberStars?: number; cyanStars?: number },
): NewOrder {
  const o: NewOrder = { itemId: detail.id, type: f.type, platinum: f.platinum, quantity: f.quantity, visible: f.visible }
  if (detail.bulkTradable) o.perTrade = f.perTrade ?? 1
  if (detail.maxRank) o.rank = Math.min(f.rank ?? 0, detail.maxRank)
  if (detail.subtypes.length) o.subtype = f.subtype && detail.subtypes.includes(f.subtype) ? f.subtype : defaultSubtype(detail)
  if (detail.maxCharges !== null) o.charges = Math.min(f.charges ?? detail.maxCharges, detail.maxCharges)
  if (detail.maxAmberStars !== null) o.amberStars = Math.min(f.amberStars ?? detail.maxAmberStars, detail.maxAmberStars)
  if (detail.maxCyanStars !== null) o.cyanStars = Math.min(f.cyanStars ?? detail.maxCyanStars, detail.maxCyanStars)
  return o
}

/** What is wrong with the form, or null when it can be sent. */
export function formProblem(platinum: number, quantity: number, perTrade = 1): string | null {
  if (!Number.isInteger(platinum) || platinum < 1 || platinum > 900000) return 'Set a price of at least 1 platinum.'
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) return 'Set a quantity from 1 to 9,999.'
  if (quantity % perTrade !== 0) return `The quantity must be a multiple of ${perTrade}, the amount per trade.`
  return null
}

/** The cheapest online seller who is not the player, in a price list. */
export function cheapestOther(b: Book): BookOrder | undefined {
  return b.sell.find((r) => !r.mine)
}

/** The best online buyer who is not the player. */
export function bestOtherBuyer(b: Book): BookOrder | undefined {
  return b.buy.find((r) => !r.mine)
}

export interface Undercut {
  order: Order
  item: MarketItem
  /** The cheapest other online seller of the same rank and subtype. */
  cheapest: BookOrder
  /** How far under the player's price they are, in platinum each. */
  by: number
  /** Other online sellers under the player's price. */
  under: number
}

/** The player's sell order is undercut when another online seller asks less for one. */
export function undercutOf(order: Order, item: MarketItem, b: Book): Undercut | null {
  const each = Math.max(1, Math.round(order.platinum / (order.perTrade ?? 1)))
  const others = b.sell.filter((r) => !r.mine)
  const cheapest = others[0]
  if (!cheapest || cheapest.platinum >= each) return null
  return { order, item, cheapest, by: each - cheapest.platinum, under: others.filter((r) => r.platinum < each).length }
}

/** The visible sell orders an undercut check looks at, each with its market item. */
export function checkable(list: Order[] | null, index: MarketIndex | null): { order: Order; item: MarketItem }[] {
  if (!list || !index) return []
  return list.flatMap((order) => {
    const item = order.type === 'sell' && order.visible && order.itemId ? index.byId.get(order.itemId) : undefined
    return item ? [{ order, item }] : []
  })
}

/** The price to set to beat a cheaper seller by one, for a whole bundle when the order is one. */
export function undercutPrice(u: Undercut): number {
  const each = Math.max(1, u.cheapest.platinum - 1)
  return each * (u.order.perTrade ?? 1)
}

/** "intact" reads as "Intact". */
export function subtypeLabel(s: string): string {
  return s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

export const PROFILE_URL = (slug: string) => `https://warframe.market/profile/${slug}`
