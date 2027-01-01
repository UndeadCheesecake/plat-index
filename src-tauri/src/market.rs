//! Item prices from warframe.market, for the Plat Farm tab.
//!
//! warframe.market asks third-party tools (https://docs.warframe.market/docs/rules/overview/) to stay
//! under 3 requests a second, to send a descriptive User-Agent, and to cache what they fetch rather
//! than poll. So everything here goes through one gate that spaces requests at least
//! `REQUEST_GAP` apart, prices are kept for `PRICE_MAX_AGE` (in memory and on disk), the item list
//! for a day, and a 429 or 509 answer makes the app back off for a while instead of retrying.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::Manager;
use tokio::sync::Mutex;

use crate::{diag, now_ms};

pub(crate) const API: &str = "https://api.warframe.market/v2";
const USER_AGENT: &str = concat!(
    "PlatIndex/",
    env!("CARGO_PKG_VERSION"),
    " (desktop Warframe world-state tracker; Plat Farm price list)"
);
/// At most 2.5 requests a second, under the documented limit of 3.
const REQUEST_GAP: Duration = Duration::from_millis(400);
/// A price is fetched again only when it is older than this. Older prices still show at once while
/// the new ones come in, so opening the tab never waits on the network.
const PRICE_MAX_AGE_MS: u64 = 3 * 60 * 60 * 1000;
/// The Refresh button may fetch prices again sooner, but not more often than this.
const PRICE_MIN_AGE_MS: u64 = 10 * 60 * 1000;
/// Sales counts change slowly, and their answer is large, so they are fetched less often.
const VOLUME_MAX_AGE_MS: u64 = 12 * 60 * 60 * 1000;
/// Prices older than this are dropped from the disk cache.
const PRICE_KEEP_MS: u64 = 7 * 24 * 60 * 60 * 1000;
const ITEMS_MAX_AGE: Duration = Duration::from_secs(24 * 3600);
/// v2: items carry their warframe.market id, which orders name them by.
const ITEMS_CACHE: &str = "market-items-v2.json";
/// v3: bundle orders priced per item (v2 took a bundle's price as one item's); v1 held prices from
/// `/top`, which could be far too high.
const PRICES_CACHE: &str = "market-prices-v3.json";
/// The most prices one call fetches; the UI asks in small batches so rows fill in as they arrive.
const MAX_PER_CALL: usize = 12;

/// One item of warframe.market's list, cut down to what the app uses.
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MarketItem {
    /// warframe.market's id for the item: orders name their item by it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) id: Option<String>,
    pub(crate) slug: String,
    pub(crate) name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    game_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_rank: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) ducats: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thumb: Option<String>,
    #[serde(default)]
    pub(crate) tags: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Price {
    /// Cheapest sell order from a player who is online now.
    sell: Option<u32>,
    /// Median of the (up to five) cheapest online sell orders: what an item really goes for.
    sell_median: Option<u32>,
    /// Best buy order from a player who is online now.
    buy: Option<u32>,
    /// How many online sell orders the answer held (at most five).
    sellers: u32,
    /// Milliseconds since the epoch when this was fetched.
    fetched_at: u64,
    /// Trades closed on warframe.market in the last 24 hours, every rank counted.
    #[serde(default)]
    sold24h: Option<u32>,
    /// When `sold24h` was fetched (ms); 0 when never.
    #[serde(default)]
    volume_at: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceRequest {
    slug: String,
    /// Mods and arcanes are listed at every rank; ask for unranked ones so prices compare.
    #[serde(default)]
    ranked: bool,
    /// Items sold in several states, like relics ("intact", "radiant"): price this one.
    #[serde(default)]
    subtype: Option<String>,
    /// Price this rank only (a maxed arcane); cached apart from the unranked price.
    #[serde(default)]
    rank: Option<u32>,
}

impl PriceRequest {
    /// Where the price is kept: the slug, or "slug@r5" for a ranked price.
    fn key(&self) -> String {
        match (self.rank, self.subtype.as_deref()) {
            (Some(r), _) if r > 0 => format!("{}@r{r}", self.slug),
            // A refined relic is priced apart from the intact one.
            (_, Some(sub)) if sub != "intact" => format!("{}#{sub}", self.slug),
            _ => self.slug.clone(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceAnswer {
    prices: HashMap<String, Price>,
    /// Set when warframe.market asked us to slow down; no new prices until this time (ms).
    paused_until: Option<u64>,
    error: Option<String>,
    /// Asked items still waiting for a price or a sales count; ask again to fetch more.
    pending: u32,
}

#[derive(Default)]
struct Inner {
    loaded: bool,
    prices: HashMap<String, Price>,
    last_request: Option<Instant>,
    paused_until_ms: u64,
    backoff_secs: u64,
}

/// Shared by every call, so two views asking at once still keep to one request at a time.
#[derive(Default)]
pub struct MarketState(Mutex<Inner>);

/// Waits for this app's turn to send one request to warframe.market: every request the app makes,
/// prices and selling alike, goes through here, so together they stay under the site's limit.
/// Refused while warframe.market has asked the app to slow down.
pub(crate) async fn take_turn(state: &MarketState) -> Result<(), String> {
    let mut inner = state.0.lock().await;
    let now = now_ms();
    if now < inner.paused_until_ms {
        return Err(format!("warframe.market asked the app to slow down; try again in {} s", (inner.paused_until_ms - now).div_ceil(1000)));
    }
    if let Some(last) = inner.last_request {
        let wait = REQUEST_GAP.saturating_sub(last.elapsed());
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
        }
    }
    inner.last_request = Some(Instant::now());
    Ok(())
}

/// After a 429 or 509: no requests for a minute, then two, four... up to fifteen.
fn back_off(inner: &mut Inner, message: &str) {
    let secs = (inner.backoff_secs * 2).clamp(60, 900);
    inner.backoff_secs = secs;
    inner.paused_until_ms = now_ms() + secs * 1000;
    diag::warn("warframe.market", &format!("{message}; pausing requests for {secs} s"));
}

/// Tells the gate how a request went: a 429 or 509 pauses every request, a success resets the pause.
pub(crate) async fn note_answer(state: &MarketState, status: u16) {
    let mut inner = state.0.lock().await;
    if matches!(status, 429 | 509) {
        back_off(&mut inner, &format!("warframe.market answered {status}"));
    } else if status < 400 {
        inner.backoff_secs = 0;
    }
}

fn cache_file(app: &tauri::AppHandle, name: &str) -> Option<PathBuf> {
    app.path().app_cache_dir().ok().map(|dir| dir.join(name))
}

async fn write_atomic(path: &PathBuf, bytes: &[u8]) {
    if let Some(dir) = path.parent() {
        let _ = tokio::fs::create_dir_all(dir).await;
    }
    let tmp = path.with_extension("tmp");
    if tokio::fs::write(&tmp, bytes).await.is_ok() {
        let _ = tokio::fs::rename(&tmp, path).await;
    }
}

pub(crate) fn valid_slug(slug: &str) -> bool {
    !slug.is_empty() && slug.len() <= 120 && slug.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn request(client: &reqwest::Client, url: &str) -> reqwest::RequestBuilder {
    client
        .get(url)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .header(reqwest::header::ACCEPT, "application/json")
        .header("Platform", "pc")
        .header("Language", "en")
}

/// Cuts warframe.market's `/v2/items` answer down to the fields the app uses.
pub fn parse_items(body: &serde_json::Value) -> Result<Vec<MarketItem>, String> {
    let list = body
        .get("data")
        .and_then(|d| d.as_array())
        .ok_or("warframe.market sent an item list in an unexpected shape")?;
    let items: Vec<MarketItem> = list
        .iter()
        .filter_map(|it| {
            let slug = it.get("slug")?.as_str()?.to_string();
            let en = it.get("i18n")?.get("en")?;
            let name = en.get("name")?.as_str()?.to_string();
            let num = |k: &str| it.get(k).and_then(|v| v.as_u64()).map(|v| v as u32);
            Some(MarketItem {
                id: it.get("id").and_then(|v| v.as_str()).map(String::from),
                slug,
                name,
                game_ref: it.get("gameRef").and_then(|v| v.as_str()).map(String::from),
                max_rank: num("maxRank"),
                ducats: num("ducats"),
                thumb: en.get("thumb").and_then(|v| v.as_str()).map(String::from),
                tags: it
                    .get("tags")
                    .and_then(|v| v.as_array())
                    .map(|a| a.iter().filter_map(|t| t.as_str().map(String::from)).collect())
                    .unwrap_or_default(),
            })
        })
        .collect();
    if items.is_empty() {
        return Err("warframe.market sent an empty item list".into());
    }
    Ok(items)
}

/// Every tradable item on warframe.market (name, slug, picture, max rank, ducats), kept for a day.
#[tauri::command]
pub async fn market_items(app: tauri::AppHandle, client: tauri::State<'_, reqwest::Client>) -> Result<Vec<MarketItem>, String> {
    let path = cache_file(&app, ITEMS_CACHE);
    let cached = async {
        let bytes = tokio::fs::read(path.as_ref()?).await.ok()?;
        serde_json::from_slice::<Vec<MarketItem>>(&bytes).ok()
    }
    .await;
    if let (Some(items), Some(path)) = (&cached, &path) {
        let fresh = tokio::fs::metadata(path)
            .await
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|m| m.elapsed().ok())
            .is_some_and(|age| age < ITEMS_MAX_AGE);
        if fresh {
            return Ok(items.clone());
        }
    }
    let downloaded = async {
        let response = request(&client, &format!("{API}/items"))
            .send()
            .await
            .map_err(|e| format!("could not reach warframe.market: {e}"))?;
        if !response.status().is_success() {
            return Err(format!("warframe.market answered {}", response.status()));
        }
        let body: serde_json::Value = response.json().await.map_err(|e| format!("warframe.market sent something that is not JSON: {e}"))?;
        parse_items(&body)
    }
    .await;
    diag::track("warframe.market items", downloaded.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    match downloaded {
        Ok(items) => {
            if let (Some(path), Ok(bytes)) = (&path, serde_json::to_vec(&items)) {
                write_atomic(path, &bytes).await;
            }
            Ok(items)
        }
        // An old list is fine: items are added a few times a year.
        Err(error) => cached.ok_or(error),
    }
}

/// How many of the cheapest online sellers the shown price is the middle of.
const CHEAPEST: usize = 5;

/// Reads `/orders/item/{slug}` (every order) into a price: the cheapest sellers who are in game or
/// online now, for the wanted rank and subtype. `/top` is not used: its five orders are not the
/// cheapest ones, so a few old high listings could set the price (Neo A17 showed 18 p while 3 to 5 p
/// sellers were online).
pub fn parse_orders(body: &serde_json::Value, rank: Option<u64>, subtype: Option<&str>, fetched_at: u64) -> Option<Price> {
    let orders = body.get("data")?.as_array()?;
    let mut sells: Vec<f64> = Vec::new();
    let mut buys: Vec<f64> = Vec::new();
    for o in orders {
        let online = matches!(o.pointer("/user/status").and_then(|v| v.as_str()), Some("ingame" | "online"));
        let visible = o.get("visible").and_then(|v| v.as_bool()).unwrap_or(true);
        let rank_ok = rank.is_none_or(|r| o.get("rank").and_then(|v| v.as_u64()).unwrap_or(0) == r);
        let sub_ok = subtype.is_none_or(|s| o.get("subtype").and_then(|v| v.as_str()).is_none_or(|x| x == s));
        let Some(plat) = o.get("platinum").and_then(|p| p.as_f64()) else { continue };
        // A bundle ("6 per trade") lists the price of the whole bundle: compare it per item.
        let per_trade = o.get("perTrade").and_then(|v| v.as_f64()).filter(|n| *n >= 1.0).unwrap_or(1.0);
        let unit = plat / per_trade;
        if !(online && visible && rank_ok && sub_ok) {
            continue;
        }
        match o.get("type").and_then(|t| t.as_str()) {
            Some("sell") => sells.push(unit),
            Some("buy") => buys.push(unit),
            _ => {}
        }
    }
    sells.sort_by(f64::total_cmp);
    sells.truncate(CHEAPEST);
    // Whole platinum, never below 1, so a 6-for-17 bundle reads as 3 p each.
    let whole = |p: f64| (p.round() as u32).max(1);
    let sell_median = if sells.is_empty() { None } else { Some(whole(sells[(sells.len() - 1) / 2])) };
    Some(Price {
        sell: sells.first().copied().map(whole),
        sell_median,
        buy: buys.iter().copied().reduce(f64::max).map(whole),
        sellers: sells.len() as u32,
        fetched_at,
        sold24h: None,
        volume_at: 0,
    })
}

/// Days since the Unix epoch for a civil date (Howard Hinnant's algorithm), to read timestamps without a date crate.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// Milliseconds since the epoch for "2026-12-15T12:00:00.000+00:00" (UTC hours, as the statistics use).
fn parse_hour(s: &str) -> Option<u64> {
    let num = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let days = days_from_civil(num(0..4)?, num(5..7)?, num(8..10)?);
    let ms = (days * 86_400 + num(11..13)? * 3600 + num(14..16)? * 60) * 1000;
    u64::try_from(ms).ok()
}

/// Trades closed in the 24 hours before `now`, from the legacy `/v1/items/{slug}/statistics` answer
/// (warframe.market's own sales history; v2 has no equivalent yet).
pub fn parse_volume(body: &serde_json::Value, now: u64) -> Option<u32> {
    let hours = body.get("payload")?.get("statistics_closed")?.get("48hours")?.as_array()?;
    let since = now.saturating_sub(24 * 3600 * 1000);
    Some(
        hours
            .iter()
            .filter(|h| h.get("datetime").and_then(|d| d.as_str()).and_then(parse_hour).is_some_and(|t| t >= since))
            .filter_map(|h| h.get("volume").and_then(|v| v.as_u64()))
            .sum::<u64>() as u32,
    )
}

async fn load_prices(app: &tauri::AppHandle) -> HashMap<String, Price> {
    let Some(path) = cache_file(app, PRICES_CACHE) else { return HashMap::new() };
    let Ok(bytes) = tokio::fs::read(&path).await else { return HashMap::new() };
    serde_json::from_slice(&bytes).unwrap_or_default()
}

/// Every saved price of the asked items, however old, without a request: the tab shows these the
/// moment it opens. While a fetch holds the cache, the copy on disk is read instead.
#[tauri::command]
pub async fn market_cached(app: tauri::AppHandle, state: tauri::State<'_, MarketState>, slugs: Vec<String>) -> Result<HashMap<String, Price>, String> {
    let all = match state.0.try_lock() {
        Ok(mut inner) => {
            if !inner.loaded {
                inner.prices = load_prices(&app).await;
                inner.loaded = true;
            }
            inner.prices.clone()
        }
        Err(_) => load_prices(&app).await,
    };
    Ok(slugs.into_iter().filter_map(|s| all.get(&s).map(|p| (s, p.clone()))).collect())
}

/// Prices for the asked items. Fresh cached prices come back at once; at most `MAX_PER_CALL` stale
/// ones are fetched, one at a time. Whatever could not be fetched comes back from the cache, old or not.
#[tauri::command]
pub async fn market_prices(
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    state: tauri::State<'_, MarketState>,
    items: Vec<PriceRequest>,
    force: Option<bool>,
    volume: Option<bool>,
) -> Result<PriceAnswer, String> {
    // The relic reward screen needs prices now and has no use for sales counts: skip that request.
    let want_volume = volume.unwrap_or(true);
    let mut inner = state.0.lock().await;
    if !inner.loaded {
        inner.prices = load_prices(&app).await;
        inner.loaded = true;
    }
    let max_age = if force.unwrap_or(false) { PRICE_MIN_AGE_MS } else { PRICE_MAX_AGE_MS };
    let mut fetched = 0usize;
    let mut changed = false;
    let mut error = None;
    // Two passes: prices first, then the sales counts of items whose price is now fresh.
    for req in items.iter().chain(items.iter()).filter(|r| valid_slug(&r.slug)) {
        let now = now_ms();
        let key = req.key();
        let cached = inner.prices.get(&key).cloned();
        let price_fresh = cached.as_ref().is_some_and(|p| now.saturating_sub(p.fetched_at) < max_age);
        let volume_fresh = !want_volume || cached.as_ref().is_some_and(|p| now.saturating_sub(p.volume_at) < VOLUME_MAX_AGE_MS);
        if (price_fresh && volume_fresh) || fetched >= MAX_PER_CALL || now < inner.paused_until_ms {
            continue;
        }
        let subtype = req.subtype.as_deref().filter(|s| valid_slug(s));
        let url = if price_fresh {
            format!("https://api.warframe.market/v1/items/{}/statistics", req.slug)
        } else {
            format!("{API}/orders/item/{}", req.slug)
        };
        if let Some(last) = inner.last_request {
            let wait = REQUEST_GAP.saturating_sub(last.elapsed());
            if !wait.is_zero() {
                tokio::time::sleep(wait).await;
            }
        }
        inner.last_request = Some(Instant::now());
        fetched += 1;
        let result = async {
            let response = request(&client, &url).send().await.map_err(|e| (None, format!("could not reach warframe.market: {e}")))?;
            let status = response.status();
            if !status.is_success() {
                return Err((Some(status.as_u16()), format!("warframe.market answered {status}")));
            }
            let body: serde_json::Value = response.json().await.map_err(|e| (None, e.to_string()))?;
            let now = now_ms();
            if price_fresh {
                // Only the sales count was missing: keep the price, add the count.
                let mut price = cached.clone().expect("fresh price is cached");
                // A count the old API can't give is remembered as unknown, so it isn't asked again for a while.
                price.sold24h = parse_volume(&body, now);
                price.volume_at = now;
                Ok(price)
            } else {
                let mut price = parse_orders(&body, req.rank.map(u64::from).or(req.ranked.then_some(0)), subtype, now).ok_or((None, "warframe.market sent orders in an unexpected shape".to_string()))?;
                if let Some(old) = &cached {
                    price.sold24h = old.sold24h;
                    price.volume_at = old.volume_at;
                }
                Ok(price)
            }
        }
        .await;
        match result {
            Ok(price) => {
                inner.prices.insert(key.clone(), price);
                inner.backoff_secs = 0;
                changed = true;
            }
            Err((Some(429 | 509), message)) => {
                back_off(&mut inner, &message);
                error = Some(message);
            }
            // An item warframe.market does not know: remember "no price" so it isn't asked again soon.
            Err((Some(404), _)) => {
                let now = now_ms();
                let mut price = cached.unwrap_or(Price { sell: None, sell_median: None, buy: None, sellers: 0, fetched_at: now, sold24h: None, volume_at: 0 });
                if price_fresh {
                    price.volume_at = now;
                } else {
                    price.fetched_at = now;
                }
                inner.prices.insert(key.clone(), price);
                changed = true;
            }
            Err((_, message)) => {
                error = Some(message);
                break;
            }
        }
        if error.is_some() {
            break;
        }
    }
    if changed {
        let now = now_ms();
        inner.prices.retain(|_, p| now.saturating_sub(p.fetched_at) < PRICE_KEEP_MS);
        if let (Some(path), Ok(bytes)) = (cache_file(&app, PRICES_CACHE), serde_json::to_vec(&inner.prices)) {
            write_atomic(&path, &bytes).await;
        }
    }
    let prices = items.iter().filter_map(|r| inner.prices.get(&r.key()).map(|p| (r.key(), p.clone()))).collect();
    let now = now_ms();
    let paused_until = (inner.paused_until_ms > now).then_some(inner.paused_until_ms);
    let pending = items
        .iter()
        .filter(|r| valid_slug(&r.slug))
        .filter(|r| {
            inner
                .prices
                .get(&r.key())
                .is_none_or(|p| now.saturating_sub(p.fetched_at) >= max_age || (want_volume && now.saturating_sub(p.volume_at) >= VOLUME_MAX_AGE_MS))
        })
        .count() as u32;
    Ok(PriceAnswer { prices, paused_until, error, pending })
}

// ---------------------------------------------------------------- every Prime part at once

/// WFCD's daily price list of every Prime part and set, worked out from warframe.market's own
/// statistics (the list WFInfo uses). One request covers all of them, so the reward screen can show
/// a price the moment it is read; the live prices of the four rewards follow from warframe.market.
const BULK_URL: &str = "https://api.warframestat.us/wfinfo/prices/";
const BULK_CACHE: &str = "prime-prices.json";
/// The list is rebuilt about once a day; asking every six hours keeps it current.
const BULK_MAX_AGE: Duration = Duration::from_secs(6 * 3600);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BulkPrice {
    name: String,
    /// Average price of the recent trades, in platinum.
    plat: f32,
    /// Trades yesterday and so far today.
    volume: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkAnswer {
    prices: Vec<BulkPrice>,
    /// When the list was downloaded (ms).
    fetched_at: u64,
    error: Option<String>,
}

fn loose_number(v: Option<&serde_json::Value>) -> Option<f64> {
    match v? {
        serde_json::Value::Number(n) => n.as_f64(),
        serde_json::Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

/// Reads the WFCD price list: `[{ "name": "...", "custom_avg": 6.3, "yesterday_vol": 17, "today_vol": 19 }]`
/// (numbers sometimes come as strings).
pub fn parse_bulk(body: &serde_json::Value) -> Result<Vec<BulkPrice>, String> {
    let list = body.as_array().ok_or("the Prime price list came in an unexpected shape")?;
    let prices: Vec<BulkPrice> = list
        .iter()
        .filter_map(|it| {
            let name = it.get("name")?.as_str()?.trim().to_string();
            let plat = loose_number(it.get("custom_avg"))? as f32;
            let vol = |k| loose_number(it.get(k)).unwrap_or(0.0).max(0.0) as u32;
            Some(BulkPrice { name, plat, volume: vol("yesterday_vol") + vol("today_vol") })
        })
        .collect();
    if prices.is_empty() {
        return Err("the Prime price list was empty".into());
    }
    Ok(prices)
}

#[derive(Serialize, Deserialize)]
struct BulkCache {
    fetched_at: u64,
    prices: Vec<BulkPrice>,
}

/// Daily average prices of every Prime part, from one cached request.
#[tauri::command]
pub async fn prime_prices(app: tauri::AppHandle, client: tauri::State<'_, reqwest::Client>) -> Result<BulkAnswer, String> {
    let path = cache_file(&app, BULK_CACHE);
    let cached = async { serde_json::from_slice::<BulkCache>(&tokio::fs::read(path.as_ref()?).await.ok()?).ok() }.await;
    if let Some(c) = &cached {
        if now_ms().saturating_sub(c.fetched_at) < BULK_MAX_AGE.as_millis() as u64 {
            return Ok(BulkAnswer { prices: c.prices.clone(), fetched_at: c.fetched_at, error: None });
        }
    }
    let downloaded = async {
        let response = client
            .get(BULK_URL)
            .header(reqwest::header::USER_AGENT, USER_AGENT)
            .send()
            .await
            .map_err(|e| format!("could not reach the Prime price list: {e}"))?;
        if !response.status().is_success() {
            return Err(format!("the Prime price list answered {}", response.status()));
        }
        let body: serde_json::Value = response.json().await.map_err(|e| format!("the Prime price list is not JSON: {e}"))?;
        parse_bulk(&body)
    }
    .await;
    diag::track("Prime price list", downloaded.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    match downloaded {
        Ok(prices) => {
            let entry = BulkCache { fetched_at: now_ms(), prices };
            if let (Some(path), Ok(bytes)) = (&path, serde_json::to_vec(&entry)) {
                write_atomic(path, &bytes).await;
            }
            Ok(BulkAnswer { prices: entry.prices, fetched_at: entry.fetched_at, error: None })
        }
        Err(error) => match cached {
            Some(c) => Ok(BulkAnswer { prices: c.prices, fetched_at: c.fetched_at, error: Some(error) }),
            None => Err(error),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(kind: &str, plat: u64, status: &str, extra: serde_json::Value) -> serde_json::Value {
        let mut o = serde_json::json!({ "type": kind, "platinum": plat, "visible": true, "user": { "status": status } });
        for (k, v) in extra.as_object().unwrap() {
            o[k] = v.clone();
        }
        o
    }

    #[test]
    fn reads_the_prime_price_list() {
        let body = serde_json::json!([
            { "name": "Zephyr Prime Chassis Blueprint", "yesterday_vol": 17, "today_vol": "19", "custom_avg": "6.3" },
            { "name": "Redeemer Prime Blade", "yesterday_vol": 6, "today_vol": 7, "custom_avg": 5.1 },
            { "name": "Broken" }
        ]);
        let p = parse_bulk(&body).unwrap();
        assert_eq!(p.len(), 2);
        assert_eq!(p[0], BulkPrice { name: "Zephyr Prime Chassis Blueprint".into(), plat: 6.3, volume: 36 });
        assert!(parse_bulk(&serde_json::json!([])).is_err());
    }

    #[test]
    fn prices_from_the_cheapest_online_sellers() {
        // Like Neo A17 on 2026-12-18: three 18 p listings and cheap sellers in between.
        let none = serde_json::json!({});
        let intact = serde_json::json!({ "subtype": "intact" });
        let body = serde_json::json!({ "data": [
            order("sell", 18, "ingame", intact.clone()), order("sell", 18, "ingame", intact.clone()), order("sell", 18, "ingame", intact.clone()),
            order("sell", 3, "ingame", intact.clone()), order("sell", 4, "ingame", intact.clone()), order("sell", 5, "online", intact.clone()),
            order("sell", 9, "ingame", intact.clone()), order("sell", 10, "ingame", intact.clone()),
            order("sell", 1, "offline", intact.clone()), order("sell", 2, "ingame", serde_json::json!({ "subtype": "radiant" })),
            order("buy", 12, "ingame", intact.clone()), order("buy", 40, "offline", intact.clone()), order("buy", 7, "ingame", none.clone()),
        ]});
        let p = parse_orders(&body, None, Some("intact"), 1).unwrap();
        assert_eq!(p.sell, Some(3));
        assert_eq!(p.sell_median, Some(5));
        assert_eq!(p.buy, Some(12));
        assert_eq!(p.sellers, 5);
    }

    #[test]
    fn bundles_are_priced_per_item() {
        // Neo C12 on 2026-12-18: 6 relics for 120 p is 20 p each, not 120.
        let body = serde_json::json!({ "data": [
            order("sell", 120, "ingame", serde_json::json!({ "perTrade": 6 })),
            order("sell", 25, "ingame", serde_json::json!({ "perTrade": 1 })),
            order("sell", 17, "ingame", serde_json::json!({ "perTrade": 6 })),
            order("buy", 60, "ingame", serde_json::json!({ "perTrade": 6 })),
        ]});
        let p = parse_orders(&body, None, None, 1).unwrap();
        assert_eq!((p.sell, p.sell_median, p.buy, p.sellers), (Some(3), Some(20), Some(10), 3));
    }

    #[test]
    fn ranked_items_are_priced_unranked() {
        let body = serde_json::json!({ "data": [
            order("sell", 300, "ingame", serde_json::json!({ "rank": 5 })), order("sell", 30, "ingame", serde_json::json!({ "rank": 0 })),
            order("buy", 250, "ingame", serde_json::json!({ "rank": 5 })),
        ]});
        let p = parse_orders(&body, Some(0), None, 1).unwrap();
        assert_eq!((p.sell, p.sell_median, p.buy, p.sellers), (Some(30), Some(30), None, 1));
    }

    #[test]
    fn no_online_sellers() {
        let body = serde_json::json!({ "data": [] });
        let p = parse_orders(&body, None, None, 1).unwrap();
        assert_eq!(p.sell, None);
        assert_eq!(p.sell_median, None);
        assert_eq!(p.sellers, 0);
    }

    #[test]
    fn reads_item_list() {
        let body = serde_json::json!({ "data": [
            { "slug": "arcane_energize", "gameRef": "/Lotus/X", "tags": ["arcane_enhancement"], "maxRank": 5,
              "i18n": { "en": { "name": "Arcane Energize", "thumb": "items/images/en/thumbs/a.png" } } },
            { "slug": "broken" }
        ]});
        let items = parse_items(&body).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, None);
        assert_eq!(items[0].max_rank, Some(5));
        assert_eq!(items[0].name, "Arcane Energize");
    }

    #[test]
    fn counts_sales_of_the_last_day() {
        let now = parse_hour("2026-12-17T12:00:00.000+00:00").unwrap();
        let body = serde_json::json!({ "payload": { "statistics_closed": { "48hours": [
            { "datetime": "2026-12-16T10:00:00.000+00:00", "volume": 50, "mod_rank": 0 },
            { "datetime": "2026-12-16T12:00:00.000+00:00", "volume": 3, "mod_rank": 0 },
            { "datetime": "2026-12-17T11:00:00.000+00:00", "volume": 2, "mod_rank": 5 }
        ]}}});
        assert_eq!(parse_volume(&body, now), Some(5));
        assert_eq!(parse_hour("1970-01-02T00:00:00.000+00:00"), Some(86_400_000));
    }

    #[test]
    fn slugs_are_checked() {
        assert!(valid_slug("ash_prime_set"));
        assert!(!valid_slug("../etc"));
        assert!(!valid_slug("a b"));
        assert!(!valid_slug(""));
    }
}
