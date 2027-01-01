import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useState } from 'react'
import { tint, type OverlayPayload, type OverlaySlip } from './relicPicks'

// The in-game price strip: its own transparent, click-through window that the backend puts just
// under the reward cards (src-tauri/src/relics.rs). One slip per card, lined up with the cards.

function Slip({ slip }: { slip: OverlaySlip }) {
  if (!slip.name) return <div className="ov-slip ov-na"><span className="ov-plat">?</span><span className="ov-sub">Couldn't read this card</span></div>
  if (!slip.tradable) {
    return (
      <div className="ov-slip ov-na">
        <span className="ov-plat ov-plat-na">Not tradable</span>
        <span className="ov-sub">Not sold on warframe.market</span>
      </div>
    )
  }
  const sub = slip.daily
    ? 'daily average · live price coming'
    : slip.plat === null
      ? 'no one online selling'
      : `cheapest online${slip.median !== null ? ` · median ${slip.median} p` : ''} · ${slip.sellers} seller${slip.sellers === 1 ? '' : 's'}`
  return (
    <div className={`ov-slip ${tint(slip)}`}>
      <div className="ov-top">
        <span className="ov-plat">{slip.plat ?? '–'}{slip.plat !== null ? <small>p</small> : null}</span>
        {slip.ducats ? <span className="ov-ducats">{slip.ducats} ducats</span> : null}
      </div>
      <span className="ov-sub">{sub}</span>
      <span className="ov-badges">
        {slip.bestPlat ? <span className="ov-badge ov-badge-plat">MOST PLAT</span> : null}
        {slip.bestDucats ? <span className="ov-badge ov-badge-ducats">MOST DUCATS</span> : null}
      </span>
    </div>
  )
}

export function RewardOverlay() {
  const [data, setData] = useState<OverlayPayload | null>(null)
  useEffect(() => {
    document.documentElement.classList.add('overlay-window')
    invoke<OverlayPayload | null>('relic_overlay_data').then((d) => d && setData(d)).catch(() => {})
    const off = listen<OverlayPayload>('relic-overlay', (e) => setData(e.payload))
    return () => {
      void off.then((f) => f())
    }
  }, [])
  if (!data) return null
  // Everything scales with the strip, which scales with the game's resolution. The newer reward
  // screen's cards are narrow, so the text also has to fit a card's width.
  const dpr = window.devicePixelRatio || 1
  const height = data.height / dpr
  const cell = ((data.width ?? 0) * data.cardWidth) / dpr || Infinity
  return (
    <div className="ov-strip" style={{ height: `${height}px`, fontSize: `${Math.max(8, Math.min(height / 4.4, cell / 10.5))}px` }}>
      {data.slips.map((s) => (
        <div key={s.slot} className="ov-cell" style={{ left: `${s.slot * data.pitch * 100}%`, width: `${data.cardWidth * 100}%` }}>
          <Slip slip={s} />
        </div>
      ))}
    </div>
  )
}
