//! Selling on warframe.market from the Inventory tab: signing in, and listing, editing, hiding,
//! deleting and closing the player's own orders.
//!
//! Signing in. warframe.market lets only its own apps sign in with a password (the sign-in call
//! needs a Firebase App Check token), and OAuth for other apps is not open yet; its docs say tools
//! that act for a user keep using the site's own session for now. So the app opens warframe.market's
//! own sign-in page in a window of its own, the player signs in there (password, Steam, Discord,
//! whatever they use), and the app reads the session's `JWT` cookie once it turns into a signed-in
//! one. The app never sees the password. The window is private (nothing is kept after it closes)
//! and is in no capability, so its page can't call the app. Where that window can't be used
//! (WebKitGTK has crashed on warframe.market pages), the player can paste the `JWT` cookie from
//! their own browser instead.
//!
//! Keeping the token. It goes into the system keychain (Secret Service on Linux, Credential Manager
//! on Windows), never into a file. Without a keychain it is kept in memory until the app quits.
//!
//! Requests. Each one waits its turn at the gate the price fetches use (market::take_turn), so the
//! app as a whole stays under warframe.market's limit, and every change to an order is one click by
//! the player: nothing here reprices, relists or bulk-edits on its own.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};
use tokio::sync::Mutex;

use crate::diag;
use crate::market::{self, MarketState, API};

const USER_AGENT: &str = concat!(
    "PlatIndex/",
    env!("CARGO_PKG_VERSION"),
    " (desktop Warframe companion; inventory selling)"
);
const SIGNIN_URL: &str = "https://warframe.market/auth/signin";
const SIGNIN_LABEL: &str = "wfm-signin";
/// The sign-in window gives up after this long.
const SIGNIN_TIMEOUT: Duration = Duration::from_secs(15 * 60);
/// How often the sign-in window's cookie is looked at (no request: it is read from the window).
const SIGNIN_POLL: Duration = Duration::from_millis(1500);
/// A changed cookie is checked with warframe.market at most this often.
const SIGNIN_CHECK_GAP: Duration = Duration::from_secs(3);
const KEYCHAIN_SERVICE: &str = "app.worldscope.desktop.warframe-market";
const KEYCHAIN_USER: &str = "session";
/// Own orders are fetched again only when older than this, unless the player presses Refresh.
const ORDERS_MAX_AGE: Duration = Duration::from_secs(5 * 60);
const ORDERS_MIN_AGE: Duration = Duration::from_secs(10);
/// An item's order book, for the price list beside the sell window and the undercut check.
const BOOK_MAX_AGE: Duration = Duration::from_secs(2 * 60);
/// Sellers and buyers the price list shows.
const BOOK_ROWS: usize = 10;
/// Emitted with an AccountStatus whenever the account changes.
pub const ACCOUNT_EVENT: &str = "wfm-account";

// ---------------------------------------------------------------- state

/// How the token is sent. warframe.market's v2 docs say Bearer; the site's own cookie has been
/// accepted as `JWT <token>` too, so whichever works when signing in is remembered.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
enum Scheme {
    Bearer,
    Jwt,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
enum Source {
    /// From the app's own sign-in window: the app may sign it out.
    Window,
    /// Pasted from the player's browser: signing out here must not sign the browser out.
    Pasted,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Me {
    id: String,
    ingame_name: String,
    slug: String,
    #[serde(default)]
    avatar: Option<String>,
    #[serde(default)]
    platform: Option<String>,
    /// "online", "ingame" or "invisible", as warframe.market last said.
    #[serde(default)]
    status: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Session {
    token: String,
    scheme: Scheme,
    source: Source,
    me: Me,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Order {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    platinum: u32,
    quantity: u32,
    #[serde(default)]
    visible: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    item_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    per_trade: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rank: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    charges: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    subtype: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    amber_stars: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cyan_stars: Option<u32>,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    updated_at: String,
}

/// What the sell window needs to know about an item to offer the right fields.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemDetail {
    id: String,
    slug: String,
    name: String,
    max_rank: Option<u32>,
    max_charges: Option<u32>,
    subtypes: Vec<String>,
    bulk_tradable: bool,
    max_amber_stars: Option<u32>,
    max_cyan_stars: Option<u32>,
    ducats: Option<u32>,
    thumb: Option<String>,
}

/// One other player's order in an item's price list.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BookOrder {
    /// Price for one, a bundle's price divided by its size.
    platinum: u32,
    quantity: u32,
    per_trade: u32,
    rank: Option<u32>,
    subtype: Option<String>,
    user: String,
    /// "ingame" or "online".
    status: String,
    reputation: i64,
    mine: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    /// Cheapest online sellers first.
    sell: Vec<BookOrder>,
    /// Best online buyers first.
    buy: Vec<BookOrder>,
    /// When warframe.market was asked (ms).
    fetched_at: u64,
}

#[derive(Default)]
struct Account {
    loaded: bool,
    session: Option<Session>,
    /// Why the token is not in the keychain, when it isn't.
    keychain_note: Option<String>,
    signing_in: bool,
    orders: Option<(Instant, Vec<Order>)>,
    items: HashMap<String, ItemDetail>,
    /// Order books by slug: when fetched, and the whole answer (filtered per request).
    books: HashMap<String, (Instant, u64, serde_json::Value)>,
}

#[derive(Default)]
pub struct SellState(Mutex<Account>);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    signed_in: bool,
    user: Option<Me>,
    /// The token came from the player's browser.
    pasted: bool,
    /// Set when the sign-in could not be saved in the keychain (it lasts until the app quits).
    keychain_note: Option<String>,
    signing_in: bool,
    /// Something to tell the player, like an expired sign-in.
    message: Option<String>,
}

fn status_of(acc: &Account, message: Option<String>) -> AccountStatus {
    AccountStatus {
        signed_in: acc.session.is_some(),
        user: acc.session.as_ref().map(|s| s.me.clone()),
        pasted: acc.session.as_ref().is_some_and(|s| s.source == Source::Pasted),
        keychain_note: acc.session.as_ref().and(acc.keychain_note.clone()),
        signing_in: acc.signing_in,
        message,
    }
}

// ---------------------------------------------------------------- keychain

fn keychain_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER).map_err(|e| e.to_string())
}

async fn keychain_read() -> Result<Option<Session>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let entry = keychain_entry()?;
        match entry.get_password() {
            Ok(text) => Ok(serde_json::from_str::<Session>(&text).ok()),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn keychain_write(session: &Session) -> Result<(), String> {
    let text = serde_json::to_string(session).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || keychain_entry()?.set_password(&text).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

async fn keychain_delete() {
    let result = tauri::async_runtime::spawn_blocking(|| match keychain_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    if let Err(e) = result {
        diag::warn("selling", &format!("could not remove the sign-in from the keychain: {e}"));
    }
}

async fn ensure_loaded(acc: &mut Account) {
    if acc.loaded {
        return;
    }
    acc.loaded = true;
    match keychain_read().await {
        Ok(session) => acc.session = session,
        Err(e) => {
            diag::warn("selling", &format!("keychain not readable: {e}"));
            acc.keychain_note = Some(keychain_hint(&e));
        }
    }
}

fn keychain_hint(error: &str) -> String {
    if cfg!(target_os = "linux") {
        format!("No keychain answered ({error}), so the sign-in lasts until Plat Index quits. Installing or unlocking a Secret Service keyring (GNOME Keyring or KWallet) lets it be kept.")
    } else {
        format!("The sign-in could not be saved in Credential Manager ({error}), so it lasts until Plat Index quits.")
    }
}

// ---------------------------------------------------------------- requests

/// What went wrong with a request, as the player should hear it.
#[derive(Debug, PartialEq)]
enum Failure {
    /// The token is not (or no longer) signed in.
    SignedOut,
    Refused(String),
    Other(String),
}

impl Failure {
    fn text(self) -> String {
        match self {
            Failure::SignedOut => "Your warframe.market sign-in has run out. Sign in again.".into(),
            Failure::Refused(m) | Failure::Other(m) => m,
        }
    }
}

fn valid_token(token: &str) -> bool {
    (20..=4096).contains(&token.len()) && token.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'='))
}

/// The pasted or cookie value cut down to the token: "JWT=abc", "JWT abc" and "Bearer abc" all mean "abc".
pub fn clean_token(raw: &str) -> Option<String> {
    let t = raw.trim().trim_matches('"');
    let t = t.strip_prefix("JWT=").or_else(|| t.strip_prefix("JWT ")).or_else(|| t.strip_prefix("Bearer ")).unwrap_or(t).trim();
    valid_token(t).then(|| t.to_string())
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// Reads warframe.market's error envelope (`{ error: { request: [...], inputs: { field: key } } }`)
/// into one line.
pub fn error_text(status: u16, body: &serde_json::Value) -> String {
    let err = body.get("error");
    let mut parts: Vec<String> = Vec::new();
    if let Some(list) = err.and_then(|e| e.get("request")).and_then(|r| r.as_array()) {
        parts.extend(list.iter().filter_map(|v| v.as_str()).map(friendly_key));
    }
    if let Some(map) = err.and_then(|e| e.get("inputs")).and_then(|i| i.as_object()) {
        for (field, v) in map {
            let why = match v {
                serde_json::Value::String(s) => friendly_key(s),
                serde_json::Value::Array(a) => a.iter().filter_map(|x| x.as_str()).map(friendly_key).collect::<Vec<_>>().join(", "),
                other => other.to_string(),
            };
            parts.push(format!("{field}: {why}"));
        }
    }
    if parts.is_empty() {
        format!("warframe.market answered {status}")
    } else {
        format!("warframe.market said: {}", parts.join("; "))
    }
}

/// "app.order.error.exceededOrderLimit" reads as "exceeded order limit".
fn friendly_key(key: &str) -> String {
    let last = key.rsplit('.').next().unwrap_or(key);
    let mut out = String::new();
    for c in last.chars() {
        if c.is_ascii_uppercase() {
            out.push(' ');
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}

/// Sends one request after waiting its turn at the shared gate, and reads the JSON answer's `data`.
async fn send(
    client: &reqwest::Client,
    gate: &MarketState,
    method: reqwest::Method,
    path: &str,
    auth: Option<(&str, Scheme)>,
    body: Option<&serde_json::Value>,
) -> Result<serde_json::Value, Failure> {
    market::take_turn(gate).await.map_err(Failure::Other)?;
    let mut req = client
        .request(method, format!("{API}{path}"))
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .header(reqwest::header::ACCEPT, "application/json")
        .header("Platform", "pc")
        .header("Language", "en");
    if let Some((token, scheme)) = auth {
        let value = match scheme {
            Scheme::Bearer => format!("Bearer {token}"),
            Scheme::Jwt => format!("JWT {token}"),
        };
        req = req.header(reqwest::header::AUTHORIZATION, value);
    }
    if let Some(b) = body {
        req = req.json(b);
    }
    let response = req.send().await.map_err(|e| Failure::Other(format!("could not reach warframe.market: {e}")))?;
    let status = response.status().as_u16();
    market::note_answer(gate, status).await;
    let json: serde_json::Value = response.json().await.unwrap_or(serde_json::Value::Null);
    match status {
        200..=299 => Ok(json.get("data").cloned().unwrap_or(serde_json::Value::Null)),
        401 if auth.is_some() => Err(Failure::SignedOut),
        429 | 509 => Err(Failure::Other("warframe.market asked the app to slow down; try again in a minute".into())),
        _ => Err(Failure::Refused(error_text(status, &json))),
    }
}

/// The signed-in player's in-game name, if they are signed in to warframe.market. Never waits:
/// None while the account is busy.
pub fn ingame_name(app: &tauri::AppHandle) -> Option<String> {
    let state = app.try_state::<SellState>()?;
    let acc = state.0.try_lock().ok()?;
    acc.session.as_ref().map(|s| s.me.ingame_name.clone()).filter(|n| !n.is_empty())
}

pub fn parse_me(data: &serde_json::Value) -> Option<Me> {
    let s = |k: &str| data.get(k).and_then(|v| v.as_str()).map(String::from);
    Some(Me { id: s("id")?, ingame_name: s("ingameName")?, slug: s("slug")?, avatar: s("avatar"), platform: s("platform"), status: s("status") })
}

/// Asks `/me` with the token, Bearer first, then the site's own `JWT` scheme. Signed-out tokens
/// (every visitor gets one) come back as SignedOut.
async fn verify(client: &reqwest::Client, gate: &MarketState, token: &str) -> Result<(Scheme, Me), Failure> {
    let mut last = Failure::SignedOut;
    for scheme in [Scheme::Bearer, Scheme::Jwt] {
        match send(client, gate, reqwest::Method::GET, "/me", Some((token, scheme)), None).await {
            Ok(data) => {
                // A signed-out visitor may get an empty profile instead of a 401.
                return parse_me(&data).filter(|m| !m.id.is_empty() && !m.ingame_name.is_empty()).map(|m| (scheme, m)).ok_or(Failure::SignedOut);
            }
            Err(Failure::SignedOut) => last = Failure::SignedOut,
            Err(Failure::Refused(m)) if m.contains("403") || m.contains("401") => last = Failure::SignedOut,
            Err(other) => return Err(other),
        }
    }
    Err(last)
}

async fn save_session(app: &tauri::AppHandle, state: &SellState, session: Session) {
    let keychain = keychain_write(&session).await;
    let mut acc = state.0.lock().await;
    acc.loaded = true;
    acc.keychain_note = keychain.err().map(|e| {
        diag::warn("selling", &format!("could not save the sign-in in the keychain: {e}"));
        keychain_hint(&e)
    });
    diag::info("selling", "signed in to warframe.market");
    acc.session = Some(session);
    acc.orders = None;
    acc.signing_in = false;
    let _ = app.emit(ACCOUNT_EVENT, status_of(&acc, None));
}

/// Forgets a session warframe.market no longer accepts, and tells the window.
async fn expire(app: &tauri::AppHandle, acc: &mut Account) {
    acc.session = None;
    acc.orders = None;
    keychain_delete().await;
    diag::info("selling", "warframe.market sign-in expired");
    let _ = app.emit(ACCOUNT_EVENT, status_of(acc, Some(Failure::SignedOut.text())));
}

/// Only the app's own window may sell: not the overlays, and never the sign-in page.
/// The signed-in token, for the status socket.
pub(crate) async fn session_token(state: &SellState) -> Option<String> {
    let mut acc = state.0.lock().await;
    ensure_loaded(&mut acc).await;
    acc.session.as_ref().map(|s| s.token.clone())
}

pub(crate) fn main_only(window: &tauri::Window) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("not allowed from this window".into())
    }
}

/// Runs one signed-in request; a run-out sign-in is forgotten on the spot.
async fn authed(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    gate: &MarketState,
    acc: &mut Account,
    method: reqwest::Method,
    path: &str,
    body: Option<&serde_json::Value>,
) -> Result<serde_json::Value, String> {
    ensure_loaded(acc).await;
    let Some(session) = acc.session.clone() else {
        return Err("Sign in to warframe.market first.".into());
    };
    match send(client, gate, method, path, Some((&session.token, session.scheme)), body).await {
        Ok(data) => Ok(data),
        Err(Failure::SignedOut) => {
            expire(app, acc).await;
            Err(Failure::SignedOut.text())
        }
        Err(f) => Err(f.text()),
    }
}

// ---------------------------------------------------------------- account commands

#[tauri::command]
pub async fn sell_status(window: tauri::Window, state: tauri::State<'_, SellState>) -> Result<AccountStatus, String> {
    main_only(&window)?;
    let mut acc = state.0.lock().await;
    ensure_loaded(&mut acc).await;
    Ok(status_of(&acc, None))
}

/// Opens warframe.market's own sign-in page in a private window and waits for the player to sign
/// in there. The answer comes as an ACCOUNT_EVENT.
#[tauri::command]
pub async fn sell_sign_in(window: tauri::Window, app: tauri::AppHandle, state: tauri::State<'_, SellState>) -> Result<(), String> {
    main_only(&window)?;
    if let Some(open) = app.get_webview_window(SIGNIN_LABEL) {
        let _ = open.set_focus();
        return Ok(());
    }
    let url: tauri::Url = SIGNIN_URL.parse().map_err(|e| format!("{e}"))?;
    let signin = tauri::WebviewWindowBuilder::new(&app, SIGNIN_LABEL, tauri::WebviewUrl::External(url))
        .title("Sign in to warframe.market · Plat Index")
        .inner_size(540.0, 760.0)
        .incognito(true)
        // Plain web pages only; no file:, data: or app links.
        .on_navigation(|u| u.scheme() == "https")
        .build()
        .map_err(|e| format!("could not open the sign-in window: {e}"))?;
    #[cfg(target_os = "linux")]
    {
        let software = crate::linux::env_report().mode == "software";
        let _ = signin.with_webview(move |webview| crate::linux::guard_webview(&webview.inner(), software));
    }
    #[cfg(not(target_os = "linux"))]
    let _ = &signin;
    {
        let mut acc = state.0.lock().await;
        acc.signing_in = true;
        let _ = app.emit(ACCOUNT_EVENT, status_of(&acc, None));
    }
    diag::info("selling", "sign-in window opened");
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move { watch_sign_in(app2).await });
    Ok(())
}

async fn watch_sign_in(app: tauri::AppHandle) {
    let started = Instant::now();
    let mut tried: Option<String> = None;
    let mut last_check: Option<Instant> = None;
    let cookie_url: tauri::Url = "https://warframe.market/".parse().expect("static URL");
    let mut message = None;
    loop {
        tokio::time::sleep(SIGNIN_POLL).await;
        let Some(win) = app.get_webview_window(SIGNIN_LABEL) else { break };
        if started.elapsed() > SIGNIN_TIMEOUT {
            let _ = win.close();
            message = Some("The sign-in window was open for 15 minutes and closed itself. Try again when you're ready.".to_string());
            break;
        }
        if last_check.is_some_and(|t| t.elapsed() < SIGNIN_CHECK_GAP) {
            continue;
        }
        // Read off the async runtime's threads: WebView2 deadlocks when cookies are read on the wrong one.
        let w = win.clone();
        let url = cookie_url.clone();
        let cookies = tauri::async_runtime::spawn_blocking(move || w.cookies_for_url(url)).await;
        let Ok(Ok(cookies)) = cookies else { continue };
        let Some(token) = cookies.iter().find(|c| c.name() == "JWT").and_then(|c| clean_token(c.value())) else { continue };
        if tried.as_deref() == Some(token.as_str()) {
            continue;
        }
        tried = Some(token.clone());
        last_check = Some(Instant::now());
        let client = app.state::<reqwest::Client>();
        let gate = app.state::<MarketState>();
        match verify(&client, &gate, &token).await {
            Ok((scheme, me)) => {
                let _ = win.close();
                save_session(&app, &app.state::<SellState>(), Session { token, scheme, source: Source::Window, me }).await;
                return;
            }
            // Not signed in yet: the cookie every visitor gets.
            Err(Failure::SignedOut) => {}
            Err(f) => diag::warn("selling", &format!("checking the sign-in: {}", f.text())),
        }
    }
    let state = app.state::<SellState>();
    let mut acc = state.0.lock().await;
    acc.signing_in = false;
    let _ = app.emit(ACCOUNT_EVENT, status_of(&acc, message));
}

/// Signs in with a `JWT` cookie the player copied from their own browser.
#[tauri::command]
pub async fn sell_sign_in_token(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    token: String,
) -> Result<AccountStatus, String> {
    main_only(&window)?;
    let token = clean_token(&token).ok_or("That doesn't look like the JWT cookie's value: it is one long line of letters, digits, dots, dashes and underscores.")?;
    match verify(&client, &gate, &token).await {
        Ok((scheme, me)) => {
            save_session(&app, &state, Session { token, scheme, source: Source::Pasted, me }).await;
            Ok(status_of(&*state.0.lock().await, None))
        }
        Err(Failure::SignedOut) => Err("warframe.market doesn't accept that token as signed in. Make sure you are signed in on warframe.market in that browser, then copy the JWT cookie again.".into()),
        Err(f) => Err(f.text()),
    }
}

/// Forgets the sign-in. A session from the app's own window is signed out on warframe.market too;
/// a pasted one is only forgotten, so the player's browser stays signed in.
#[tauri::command]
pub async fn sell_sign_out(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
) -> Result<AccountStatus, String> {
    main_only(&window)?;
    let mut acc = state.0.lock().await;
    ensure_loaded(&mut acc).await;
    if let Some(s) = acc.session.take() {
        if s.source == Source::Window {
            if let Err(f) = send(&client, &gate, reqwest::Method::POST, "/auth/signout", Some((&s.token, s.scheme)), None).await {
                diag::info("selling", &format!("sign-out on warframe.market: {}", f.text()));
            }
        }
    }
    acc.orders = None;
    acc.keychain_note = None;
    crate::wfm_status::stop(&app);
    keychain_delete().await;
    diag::info("selling", "signed out of warframe.market");
    let status = status_of(&acc, None);
    let _ = app.emit(ACCOUNT_EVENT, status.clone());
    Ok(status)
}

// ---------------------------------------------------------------- orders

pub fn parse_orders_list(data: &serde_json::Value) -> Vec<Order> {
    data.as_array().map(|a| a.iter().filter_map(|o| serde_json::from_value::<Order>(o.clone()).ok()).collect()).unwrap_or_default()
}

/// The player's own orders, visible and hidden.
#[tauri::command]
pub async fn sell_my_orders(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    force: Option<bool>,
) -> Result<Vec<Order>, String> {
    main_only(&window)?;
    let mut acc = state.0.lock().await;
    let max_age = if force.unwrap_or(false) { ORDERS_MIN_AGE } else { ORDERS_MAX_AGE };
    if let Some((at, list)) = &acc.orders {
        if at.elapsed() < max_age && acc.session.is_some() {
            return Ok(list.clone());
        }
    }
    let data = authed(&app, &client, &gate, &mut acc, reqwest::Method::GET, "/orders/my", None).await?;
    let list = parse_orders_list(&data);
    acc.orders = Some((Instant::now(), list.clone()));
    Ok(list)
}

/// A new order, as the sell window sends it.
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewOrder {
    item_id: String,
    #[serde(rename = "type")]
    kind: String,
    platinum: u32,
    quantity: u32,
    visible: bool,
    #[serde(default)]
    per_trade: Option<u32>,
    #[serde(default)]
    rank: Option<u32>,
    #[serde(default)]
    charges: Option<u32>,
    #[serde(default)]
    subtype: Option<String>,
    #[serde(default)]
    amber_stars: Option<u32>,
    #[serde(default)]
    cyan_stars: Option<u32>,
}

/// Changes to an order; what is left out stays as it is.
#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct OrderChange {
    #[serde(default)]
    platinum: Option<u32>,
    #[serde(default)]
    quantity: Option<u32>,
    #[serde(default)]
    visible: Option<bool>,
    #[serde(default)]
    per_trade: Option<u32>,
    #[serde(default)]
    rank: Option<u32>,
    #[serde(default)]
    subtype: Option<String>,
}

fn check_numbers(platinum: Option<u32>, quantity: Option<u32>, per_trade: Option<u32>) -> Result<(), String> {
    if platinum.is_some_and(|p| !(1..=900_000).contains(&p)) {
        return Err("The price must be between 1 and 900,000 platinum.".into());
    }
    if quantity.is_some_and(|q| !(1..=9999).contains(&q)) {
        return Err("The quantity must be between 1 and 9,999.".into());
    }
    if let Some(n) = per_trade {
        if !(1..=6).contains(&n) {
            return Err("Per trade must be between 1 and 6.".into());
        }
        if quantity.is_some_and(|q| q % n != 0) {
            return Err(format!("The quantity must be a multiple of {n}, the amount per trade."));
        }
    }
    Ok(())
}

/// The body warframe.market's `POST /order` wants: only the fields the item uses.
pub fn new_order_body(o: &NewOrder) -> Result<serde_json::Value, String> {
    if !valid_id(&o.item_id) {
        return Err("unknown item".into());
    }
    if o.kind != "sell" && o.kind != "buy" {
        return Err("an order is to sell or to buy".into());
    }
    check_numbers(Some(o.platinum), Some(o.quantity), o.per_trade)?;
    let mut body = serde_json::json!({ "itemId": o.item_id, "type": o.kind, "platinum": o.platinum, "quantity": o.quantity, "visible": o.visible });
    let put = |body: &mut serde_json::Value, k: &str, v: Option<u32>| {
        if let Some(v) = v {
            body[k] = v.into();
        }
    };
    put(&mut body, "perTrade", o.per_trade);
    put(&mut body, "rank", o.rank);
    put(&mut body, "charges", o.charges);
    put(&mut body, "amberStars", o.amber_stars);
    put(&mut body, "cyanStars", o.cyan_stars);
    if let Some(s) = o.subtype.as_deref() {
        if !market::valid_slug(s) {
            return Err("unknown subtype".into());
        }
        body["subtype"] = s.into();
    }
    Ok(body)
}

pub fn change_body(c: &OrderChange) -> Result<serde_json::Value, String> {
    check_numbers(c.platinum, c.quantity, c.per_trade)?;
    let mut body = serde_json::json!({});
    if let Some(v) = c.platinum {
        body["platinum"] = v.into();
    }
    if let Some(v) = c.quantity {
        body["quantity"] = v.into();
    }
    if let Some(v) = c.visible {
        body["visible"] = v.into();
    }
    if let Some(v) = c.per_trade {
        body["perTrade"] = v.into();
    }
    if let Some(v) = c.rank {
        body["rank"] = v.into();
    }
    if let Some(s) = c.subtype.as_deref() {
        if !market::valid_slug(s) {
            return Err("unknown subtype".into());
        }
        body["subtype"] = s.into();
    }
    if body.as_object().is_some_and(|m| m.is_empty()) {
        return Err("nothing to change".into());
    }
    Ok(body)
}

/// Keeps the cached list of own orders in step with a change, so no new fetch is needed.
fn remember(acc: &mut Account, order: Option<Order>, removed: Option<&str>) {
    if let Some((_, list)) = acc.orders.as_mut() {
        if let Some(id) = removed {
            list.retain(|o| o.id != id);
        }
        if let Some(o) = order {
            match list.iter_mut().find(|x| x.id == o.id) {
                Some(slot) => *slot = o,
                None => list.insert(0, o),
            }
        }
    }
    // Own orders show in the price list: fetch it again next time.
    acc.books.clear();
}

#[tauri::command]
pub async fn sell_create(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    order: NewOrder,
) -> Result<Order, String> {
    main_only(&window)?;
    let body = new_order_body(&order)?;
    let mut acc = state.0.lock().await;
    let data = authed(&app, &client, &gate, &mut acc, reqwest::Method::POST, "/order", Some(&body)).await?;
    let created: Order = serde_json::from_value(data).map_err(|e| format!("warframe.market listed it, but its answer was unexpected ({e}); press Refresh"))?;
    diag::info("selling", &format!("listed an order ({} p x{})", created.platinum, created.quantity));
    remember(&mut acc, Some(created.clone()), None);
    Ok(created)
}

#[tauri::command]
pub async fn sell_update(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    id: String,
    change: OrderChange,
) -> Result<Order, String> {
    main_only(&window)?;
    if !valid_id(&id) {
        return Err("unknown order".into());
    }
    let body = change_body(&change)?;
    let mut acc = state.0.lock().await;
    let data = authed(&app, &client, &gate, &mut acc, reqwest::Method::PATCH, &format!("/order/{id}"), Some(&body)).await?;
    let updated: Order = serde_json::from_value(data).map_err(|e| format!("warframe.market saved it, but its answer was unexpected ({e}); press Refresh"))?;
    remember(&mut acc, Some(updated.clone()), None);
    Ok(updated)
}

#[tauri::command]
pub async fn sell_delete(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    id: String,
) -> Result<(), String> {
    main_only(&window)?;
    if !valid_id(&id) {
        return Err("unknown order".into());
    }
    let mut acc = state.0.lock().await;
    authed(&app, &client, &gate, &mut acc, reqwest::Method::DELETE, &format!("/order/{id}"), None).await?;
    remember(&mut acc, None, Some(&id));
    Ok(())
}

// ---------------------------------------------------------------- earnings

/// Sales the player marked in the app (Sold, or Traded in the sell window), kept on this computer.
/// warframe.market keeps its own record of closed orders; this is what the app saw, for the
/// Earnings figure.
const SALES_FILE: &str = "wfm-sales.json";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Sale {
    /// When it was marked (ms).
    at: u64,
    /// The warframe.market account it was sold from.
    user_id: String,
    #[serde(default)]
    item_id: Option<String>,
    /// Pieces sold.
    quantity: u32,
    /// Platinum received for them, in all.
    platinum: u64,
}

#[derive(Serialize, Deserialize, Default)]
struct Ledger {
    sales: Vec<Sale>,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Earnings {
    /// Platinum earned from sales so far.
    total: u64,
    /// Pieces sold.
    pieces: u32,
    /// Sales marked (one per press of Sold or Traded).
    sales: u32,
    /// When the first counted sale was marked (ms).
    since: Option<u64>,
}

/// What `quantity` pieces of a sell order bring in: its price is per trade, so a 6-a-trade bundle
/// at 30 p sells 6 pieces for 30 p.
pub fn sale_platinum(platinum: u32, per_trade: Option<u32>, quantity: u32) -> u64 {
    let per = per_trade.filter(|n| *n >= 1).unwrap_or(1);
    u64::from(platinum) * u64::from(quantity / per)
}

pub fn earnings_of(ledger: &[Sale], user_id: &str) -> Earnings {
    let mine = ledger.iter().filter(|s| s.user_id == user_id);
    let mut e = Earnings::default();
    for s in mine {
        e.total += s.platinum;
        e.pieces += s.quantity;
        e.sales += 1;
        e.since = Some(e.since.map_or(s.at, |t| t.min(s.at)));
    }
    e
}

fn sales_path(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join(SALES_FILE))
}

async fn load_ledger(app: &tauri::AppHandle) -> Ledger {
    let Some(path) = sales_path(app) else { return Ledger::default() };
    tokio::fs::read(&path).await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

async fn save_ledger(app: &tauri::AppHandle, ledger: &Ledger) -> Result<(), String> {
    let path = sales_path(app).ok_or("no app data folder")?;
    if let Some(dir) = path.parent() {
        tokio::fs::create_dir_all(dir).await.map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec(ledger).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(&tmp, &path).await.map_err(|e| e.to_string())
}

fn signed_in_id(acc: &Account) -> Option<String> {
    acc.session.as_ref().map(|s| s.me.id.clone())
}

/// Earnings of the signed-in account; nothing when signed out.
#[tauri::command]
pub async fn sell_earnings(window: tauri::Window, app: tauri::AppHandle, state: tauri::State<'_, SellState>) -> Result<Earnings, String> {
    main_only(&window)?;
    let id = {
        let mut acc = state.0.lock().await;
        ensure_loaded(&mut acc).await;
        signed_in_id(&acc)
    };
    let Some(id) = id else { return Ok(Earnings::default()) };
    Ok(earnings_of(&load_ledger(&app).await.sales, &id))
}

/// Starts the signed-in account's earnings from zero again.
#[tauri::command]
pub async fn sell_earnings_reset(window: tauri::Window, app: tauri::AppHandle, state: tauri::State<'_, SellState>) -> Result<Earnings, String> {
    main_only(&window)?;
    let id = signed_in_id(&*state.0.lock().await).ok_or("Sign in to warframe.market first.")?;
    let mut ledger = load_ledger(&app).await;
    ledger.sales.retain(|s| s.user_id != id);
    save_ledger(&app, &ledger).await?;
    diag::info("selling", "earnings reset");
    Ok(Earnings::default())
}

/// The order as the window knows it, for counting a sale when the app's own list doesn't have it.
#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClosedOrder {
    #[serde(rename = "type")]
    kind: String,
    platinum: u32,
    #[serde(default)]
    per_trade: Option<u32>,
    #[serde(default)]
    item_id: Option<String>,
}

/// Marks `quantity` of an order as sold: warframe.market lowers what is left, or removes the order
/// when all of it is gone, and counts the trade. A sell order's price for those pieces is added to
/// the earnings, which come back.
#[tauri::command]
pub async fn sell_close(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    id: String,
    quantity: u32,
    order: Option<ClosedOrder>,
) -> Result<Earnings, String> {
    main_only(&window)?;
    if !valid_id(&id) {
        return Err("unknown order".into());
    }
    check_numbers(None, Some(quantity), None)?;
    let mut acc = state.0.lock().await;
    // What was sold, from the app's own list when it has the order (the window's copy otherwise).
    let known = acc.orders.as_ref().and_then(|(_, l)| l.iter().find(|o| o.id == id)).map(|o| ClosedOrder { kind: o.kind.clone(), platinum: o.platinum, per_trade: o.per_trade, item_id: o.item_id.clone() });
    let sold = known.or(order);
    let body = serde_json::json!({ "quantity": quantity });
    authed(&app, &client, &gate, &mut acc, reqwest::Method::POST, &format!("/order/{id}/close"), Some(&body)).await?;
    let left = acc.orders.as_ref().and_then(|(_, l)| l.iter().find(|o| o.id == id)).map(|o| o.quantity.saturating_sub(quantity));
    match left {
        Some(n) if n > 0 => {
            if let Some(o) = acc.orders.as_mut().and_then(|(_, l)| l.iter_mut().find(|o| o.id == id)) {
                o.quantity = n;
            }
            acc.books.clear();
        }
        _ => remember(&mut acc, None, Some(&id)),
    }
    let Some(user_id) = signed_in_id(&acc) else { return Ok(Earnings::default()) };
    drop(acc);
    let mut ledger = load_ledger(&app).await;
    if let Some(o) = sold.filter(|o| o.kind == "sell") {
        let platinum = sale_platinum(o.platinum, o.per_trade, quantity);
        ledger.sales.push(Sale { at: crate::now_ms(), user_id: user_id.clone(), item_id: o.item_id, quantity, platinum });
        // The trade is done on warframe.market either way; a ledger that can't be written only loses the figure.
        if let Err(e) = save_ledger(&app, &ledger).await {
            diag::warn("selling", &format!("could not save the sale for Earnings: {e}"));
        }
    }
    Ok(earnings_of(&ledger.sales, &user_id))
}

/// Shows or hides every sell order at once (one request), for going offline or coming back.
#[tauri::command]
pub async fn sell_visibility_all(
    window: tauri::Window,
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    visible: bool,
) -> Result<u32, String> {
    main_only(&window)?;
    let mut acc = state.0.lock().await;
    let body = serde_json::json!({ "visible": visible, "type": "sell" });
    let data = authed(&app, &client, &gate, &mut acc, reqwest::Method::PATCH, "/orders/group/all", Some(&body)).await?;
    if let Some((_, list)) = acc.orders.as_mut() {
        for o in list.iter_mut().filter(|o| o.kind == "sell") {
            o.visible = visible;
        }
    }
    acc.books.clear();
    Ok(data.get("updated").and_then(|v| v.as_u64()).unwrap_or(0) as u32)
}

// ---------------------------------------------------------------- items and price lists

pub fn parse_item(data: &serde_json::Value) -> Option<ItemDetail> {
    let s = |k: &str| data.get(k).and_then(|v| v.as_str()).map(String::from);
    let n = |k: &str| data.get(k).and_then(|v| v.as_u64()).map(|v| v as u32);
    let en = data.pointer("/i18n/en");
    Some(ItemDetail {
        id: s("id")?,
        slug: s("slug")?,
        name: en.and_then(|e| e.get("name")).and_then(|v| v.as_str()).map(String::from).unwrap_or_default(),
        max_rank: n("maxRank"),
        max_charges: n("maxCharges"),
        subtypes: data.get("subtypes").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
        bulk_tradable: data.get("bulkTradable").and_then(|v| v.as_bool()).unwrap_or(false),
        max_amber_stars: n("maxAmberStars"),
        max_cyan_stars: n("maxCyanStars"),
        ducats: n("ducats"),
        thumb: en.and_then(|e| e.get("thumb")).and_then(|v| v.as_str()).map(String::from),
    })
}

/// The whole item (ranks, subtypes, bundles), fetched once per run of the app.
#[tauri::command]
pub async fn sell_item(
    window: tauri::Window,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    slug: String,
) -> Result<ItemDetail, String> {
    main_only(&window)?;
    if !market::valid_slug(&slug) {
        return Err("unknown item".into());
    }
    if let Some(it) = state.0.lock().await.items.get(&slug) {
        return Ok(it.clone());
    }
    let data = send(&client, &gate, reqwest::Method::GET, &format!("/item/{slug}"), None, None).await.map_err(Failure::text)?;
    let item = parse_item(&data).ok_or("warframe.market sent the item in an unexpected shape")?;
    state.0.lock().await.items.insert(slug, item.clone());
    Ok(item)
}

/// The online sellers and buyers of an item at one rank and subtype, cheapest sellers and best
/// buyers first, each order's price taken per item.
pub fn parse_book(data: &serde_json::Value, rank: Option<u32>, subtype: Option<&str>, me: Option<&str>, fetched_at: u64) -> Book {
    let mut sell = Vec::new();
    let mut buy = Vec::new();
    for o in data.as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        let status = o.pointer("/user/status").and_then(|v| v.as_str()).unwrap_or("");
        if !matches!(status, "ingame" | "online") || !o.get("visible").and_then(|v| v.as_bool()).unwrap_or(true) {
            continue;
        }
        let o_rank = o.get("rank").and_then(|v| v.as_u64()).map(|v| v as u32);
        if rank.is_some_and(|r| o_rank.unwrap_or(0) != r) {
            continue;
        }
        let o_sub = o.get("subtype").and_then(|v| v.as_str());
        if subtype.is_some_and(|s| o_sub.is_some_and(|x| x != s)) {
            continue;
        }
        let Some(plat) = o.get("platinum").and_then(|v| v.as_f64()) else { continue };
        let per_trade = o.get("perTrade").and_then(|v| v.as_u64()).filter(|n| *n >= 1).unwrap_or(1) as u32;
        let user_id = o.pointer("/user/id").and_then(|v| v.as_str());
        let row = BookOrder {
            platinum: ((plat / per_trade as f64).round() as u32).max(1),
            quantity: o.get("quantity").and_then(|v| v.as_u64()).unwrap_or(1) as u32,
            per_trade,
            rank: o_rank,
            subtype: o_sub.map(String::from),
            user: o.pointer("/user/ingameName").and_then(|v| v.as_str()).unwrap_or("?").to_string(),
            status: status.to_string(),
            reputation: o.pointer("/user/reputation").and_then(|v| v.as_i64()).unwrap_or(0),
            mine: me.is_some() && user_id == me,
        };
        match o.get("type").and_then(|v| v.as_str()) {
            Some("sell") => sell.push(row),
            Some("buy") => buy.push(row),
            _ => {}
        }
    }
    // Same price: players in game first, they can trade now.
    let ingame = |r: &BookOrder| if r.status == "ingame" { 0 } else { 1 };
    sell.sort_by(|a, b| a.platinum.cmp(&b.platinum).then(ingame(a).cmp(&ingame(b))));
    buy.sort_by(|a, b| b.platinum.cmp(&a.platinum).then(ingame(a).cmp(&ingame(b))));
    // Keep the player's own orders in the list even past the cut, so they can see where they stand.
    let cut = |list: Vec<BookOrder>| -> Vec<BookOrder> { list.into_iter().enumerate().filter(|(i, r)| *i < BOOK_ROWS || r.mine).map(|(_, r)| r).collect() };
    Book { sell: cut(sell), buy: cut(buy), fetched_at }
}

/// An item's current online orders, kept for two minutes, for the price list beside the sell
/// window and the undercut check.
#[tauri::command]
pub async fn sell_book(
    window: tauri::Window,
    client: tauri::State<'_, reqwest::Client>,
    gate: tauri::State<'_, MarketState>,
    state: tauri::State<'_, SellState>,
    slug: String,
    rank: Option<u32>,
    subtype: Option<String>,
) -> Result<Book, String> {
    main_only(&window)?;
    if !market::valid_slug(&slug) || subtype.as_deref().is_some_and(|s| !market::valid_slug(s)) {
        return Err("unknown item".into());
    }
    let (cached, me) = {
        let mut acc = state.0.lock().await;
        ensure_loaded(&mut acc).await;
        let me = acc.session.as_ref().map(|s| s.me.id.clone());
        (acc.books.get(&slug).filter(|(at, _, _)| at.elapsed() < BOOK_MAX_AGE).map(|(_, t, d)| (*t, d.clone())), me)
    };
    let (fetched_at, data) = match cached {
        Some(c) => c,
        None => {
            let data = send(&client, &gate, reqwest::Method::GET, &format!("/orders/item/{slug}"), None, None).await.map_err(Failure::text)?;
            let now = crate::now_ms();
            state.0.lock().await.books.insert(slug.clone(), (Instant::now(), now, data.clone()));
            (now, data)
        }
    };
    Ok(parse_book(&data, rank, subtype.as_deref(), me.as_deref(), fetched_at))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_cleaned_and_checked() {
        let t = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abc-DEF_123";
        assert_eq!(clean_token(t).as_deref(), Some(t));
        assert_eq!(clean_token(&format!("  JWT={t}\n")).as_deref(), Some(t));
        assert_eq!(clean_token(&format!("Bearer {t}")).as_deref(), Some(t));
        assert_eq!(clean_token(&format!("\"{t}\"")).as_deref(), Some(t));
        assert_eq!(clean_token("short"), None);
        assert_eq!(clean_token(&format!("{t}; Path=/")), None);
        assert_eq!(clean_token(&format!("{t}\r\nX-Evil: 1")), None);
    }

    #[test]
    fn reads_me() {
        let data = serde_json::json!({ "id": "5ab", "ingameName": "TennoPlayer", "slug": "tennoplayer", "platform": "pc", "reputation": 3 });
        let me = parse_me(&data).unwrap();
        assert_eq!(me.ingame_name, "TennoPlayer");
        assert_eq!(me.avatar, None);
        assert!(parse_me(&serde_json::json!({ "id": "x" })).is_none());
    }

    #[test]
    fn new_orders_send_only_what_the_item_uses() {
        let o = NewOrder { item_id: "54aae292e7798909064f1575".into(), kind: "sell".into(), platinum: 12, quantity: 3, visible: true, per_trade: None, rank: Some(0), charges: None, subtype: None, amber_stars: None, cyan_stars: None };
        let b = new_order_body(&o).unwrap();
        assert_eq!(b, serde_json::json!({ "itemId": "54aae292e7798909064f1575", "type": "sell", "platinum": 12, "quantity": 3, "visible": true, "rank": 0 }));
        let relic = NewOrder { per_trade: Some(3), rank: None, subtype: Some("radiant".into()), quantity: 6, ..o };
        let b = new_order_body(&relic).unwrap();
        assert_eq!(b["perTrade"], 3);
        assert_eq!(b["subtype"], "radiant");
        assert!(b.get("rank").is_none());
    }

    #[test]
    fn bad_orders_are_refused_before_sending() {
        let base = || NewOrder { item_id: "abc123".into(), kind: "sell".into(), platinum: 10, quantity: 1, visible: true, per_trade: None, rank: None, charges: None, subtype: None, amber_stars: None, cyan_stars: None };
        assert!(new_order_body(&NewOrder { platinum: 0, ..base() }).is_err());
        assert!(new_order_body(&NewOrder { quantity: 10_000, ..base() }).is_err());
        assert!(new_order_body(&NewOrder { kind: "steal".into(), ..base() }).is_err());
        assert!(new_order_body(&NewOrder { item_id: "../x".into(), ..base() }).is_err());
        assert!(new_order_body(&NewOrder { per_trade: Some(4), quantity: 6, ..base() }).is_err());
        assert!(new_order_body(&NewOrder { subtype: Some("a b".into()), ..base() }).is_err());
        assert!(change_body(&OrderChange::default()).is_err());
        assert_eq!(change_body(&OrderChange { platinum: Some(9), visible: Some(false), ..Default::default() }).unwrap(), serde_json::json!({ "platinum": 9, "visible": false }));
    }

    #[test]
    fn reads_own_orders() {
        let data = serde_json::json!([
            { "id": "o1", "type": "sell", "platinum": 15, "quantity": 2, "visible": true, "itemId": "i1", "rank": 0, "createdAt": "2026-12-19T10:00:00Z", "updatedAt": "2026-12-19T10:00:00Z" },
            { "id": "o2", "type": "buy", "platinum": 5, "quantity": 1, "visible": false, "itemId": "i2", "perTrade": 1, "subtype": "intact" },
            { "broken": true }
        ]);
        let list = parse_orders_list(&data);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].rank, Some(0));
        assert_eq!(list[1].subtype.as_deref(), Some("intact"));
        assert!(!list[1].visible);
    }

    #[test]
    fn reads_items() {
        let data = serde_json::json!({ "id": "i1", "slug": "axi_a1_relic", "subtypes": ["intact", "exceptional", "flawless", "radiant"], "bulkTradable": true,
            "i18n": { "en": { "name": "Axi A1 Relic", "thumb": "t.png" } } });
        let it = parse_item(&data).unwrap();
        assert_eq!(it.subtypes.len(), 4);
        assert!(it.bulk_tradable);
        assert_eq!(it.name, "Axi A1 Relic");
        assert_eq!(it.max_rank, None);
    }

    fn book_order(kind: &str, plat: u64, status: &str, user: &str, extra: serde_json::Value) -> serde_json::Value {
        let mut o = serde_json::json!({ "type": kind, "platinum": plat, "quantity": 1, "visible": true, "user": { "id": user, "ingameName": user, "status": status, "reputation": 1 } });
        for (k, v) in extra.as_object().unwrap() {
            o[k] = v.clone();
        }
        o
    }

    #[test]
    fn price_list_is_online_only_cheapest_first() {
        let none = serde_json::json!({});
        let data = serde_json::json!([
            book_order("sell", 20, "ingame", "a", none.clone()),
            book_order("sell", 12, "online", "b", none.clone()),
            book_order("sell", 12, "ingame", "c", none.clone()),
            book_order("sell", 3, "offline", "d", none.clone()),
            book_order("sell", 30, "ingame", "me", none.clone()),
            book_order("sell", 60, "ingame", "e", serde_json::json!({ "perTrade": 6 })),
            book_order("sell", 9, "ingame", "f", serde_json::json!({ "rank": 5 })),
            book_order("buy", 8, "ingame", "g", none.clone()),
            book_order("buy", 10, "online", "h", none.clone()),
        ]);
        let b = parse_book(&data, Some(0), None, Some("me"), 1);
        let sellers: Vec<_> = b.sell.iter().map(|r| (r.user.as_str(), r.platinum)).collect();
        assert_eq!(sellers, vec![("e", 10), ("c", 12), ("b", 12), ("a", 20), ("me", 30)]);
        assert!(b.sell.last().unwrap().mine);
        assert_eq!(b.buy[0].platinum, 10);
    }

    #[test]
    fn own_order_stays_in_a_long_list() {
        let mut list: Vec<serde_json::Value> = (1..=15).map(|p| book_order("sell", p, "ingame", &format!("u{p}"), serde_json::json!({}))).collect();
        list.push(book_order("sell", 99, "ingame", "me", serde_json::json!({})));
        let b = parse_book(&serde_json::Value::Array(list), None, None, Some("me"), 1);
        assert_eq!(b.sell.len(), BOOK_ROWS + 1);
        assert!(b.sell.last().unwrap().mine);
    }

    #[test]
    fn sales_add_up_per_account() {
        assert_eq!(sale_platinum(12, None, 1), 12);
        assert_eq!(sale_platinum(12, Some(1), 3), 36);
        // A bundle's price is per trade: 6 relics at 30 p a trade.
        assert_eq!(sale_platinum(30, Some(6), 6), 30);
        assert_eq!(sale_platinum(30, Some(6), 12), 60);
        let sale = |at, user: &str, quantity, platinum| Sale { at, user_id: user.into(), item_id: None, quantity, platinum };
        let ledger = vec![sale(5, "me", 1, 12), sale(3, "me", 6, 30), sale(1, "alt", 1, 99)];
        assert_eq!(earnings_of(&ledger, "me"), Earnings { total: 42, pieces: 7, sales: 2, since: Some(3) });
        assert_eq!(earnings_of(&ledger, "nobody"), Earnings::default());
    }

    #[test]
    fn errors_read_as_one_line() {
        let body = serde_json::json!({ "error": { "request": ["app.order.error.exceededOrderLimit"], "inputs": { "platinum": "app.field.tooSmall" } } });
        assert_eq!(error_text(400, &body), "warframe.market said: exceeded order limit; platinum: too small");
        assert_eq!(error_text(500, &serde_json::Value::Null), "warframe.market answered 500");
    }
}
