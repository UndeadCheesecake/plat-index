//! The Inventory tab: builds up a list of what the player owns by reading the game's inventory
//! screens as they are scrolled, and shows prices over the tiles in the game.
//!
//! How it works:
//! - While Watch is on, the game's window is looked at through X11 a little more than once a
//!   second: first only its title band, which says whether an inventory screen is open. Nothing is
//!   read during play.
//! - On an inventory screen the grid is read once it stands still (the player scrolls, the app
//!   waits for the picture to stop moving), with `inventory_ocr`. Each read tile sets that item's
//!   amount in the saved inventory, so scrolling through a list fills it in.
//! - Steam screenshots (F12) of an inventory screen are read too, and "Scan now" reads on demand.
//! - The in-game labels are a transparent, click-through window over the game, hidden as soon as
//!   the grid moves or the screen closes.
//!
//! Only pictures are read: the app never touches the game, its memory, its files or its traffic.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use image::RgbImage;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::inventory_ocr::{self, Kind, Page, Screen};
use crate::relic_ocr::Candidate;
use crate::{diag, now_ms, relics};

const POLL: Duration = Duration::from_millis(800);
/// While the player is scanning (Scan now pressed), pages are looked at more often.
const SCAN_POLL: Duration = Duration::from_millis(350);
const DB_FILE: &str = "inventory.json";

// ---------------------------------------------------------------- the saved inventory

/// One owned item.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slug: Option<String>,
    pub kind: Kind,
    pub count: u32,
    /// For arcanes: the rank this many are at. Each rank is an entry of its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rank: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ducats: Option<u32>,
    /// When the amount was last read or set (ms).
    pub seen_at: u64,
    /// "scan", "screenshot", "manual" or "import".
    pub source: String,
}

impl Entry {
    pub fn key(&self) -> String {
        entry_key(&self.name, self.rank)
    }
}

pub fn entry_key(name: &str, rank: Option<u32>) -> String {
    match rank {
        Some(r) => format!("{}#{r}", name.to_lowercase()),
        None => name.to_lowercase(),
    }
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Db {
    pub items: BTreeMap<String, Entry>,
}

/// Puts a read page into the inventory: each matched tile sets its item's amount. Returns how
/// many entries were added or changed.
pub fn merge_page(db: &mut Db, page: &Page, source: &str, now: u64) -> usize {
    // One item can stand on several tiles of a page (a mod at two ranks): those add up. A tile
    // seen again on the next page, after scrolling, replaces the amount instead.
    let mut seen: BTreeMap<String, Entry> = BTreeMap::new();
    for t in &page.tiles {
        let Some(name) = &t.name else { continue };
        // A warframe.market item on the Resources, Blueprints or Components page (a Prime part or
        // its blueprint) keeps its market kind, so the Inventory tab still prices it.
        let kind = match page.kind {
            Kind::Other => guess_kind(name, t.ducats, t.slug.is_some()),
            Kind::Resource | Kind::Blueprint | Kind::Component if t.slug.is_some() => guess_kind(name, t.ducats, true),
            // These pages show each other's items (blueprints on Resources): each keeps its own kind.
            k @ (Kind::Resource | Kind::Blueprint | Kind::Component) => scan_names().iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map_or(k, |(_, k)| *k),
            k => k,
        };
        // Ranks only tell arcanes apart, and relics' refinements (1 Exceptional, 2 Flawless,
        // 3 Radiant); a mod's rank isn't read.
        let rank = if matches!(kind, Kind::Arcane | Kind::Relic) { t.rank } else { None };
        let entry = Entry { name: name.clone(), slug: t.slug.clone(), kind, count: t.count, rank, ducats: t.ducats, seen_at: now, source: source.into() };
        seen.entry(entry.key()).and_modify(|e| e.count += entry.count).or_insert(entry);
    }
    let mut changed = 0;
    // An arcane's ranks stand side by side on the page. When none of its tiles is the page's
    // first or last, all of them are in view: an older entry at a rank the page doesn't show
    // (a misread rank, or one since upgraded or sold) is gone.
    let named: Vec<&crate::inventory_ocr::Tile> = page.tiles.iter().filter(|t| t.name.is_some()).collect();
    let edge = |name: &str| named.first().is_some_and(|t| t.name.as_deref() == Some(name)) || named.last().is_some_and(|t| t.name.as_deref() == Some(name));
    let whole: BTreeSet<String> = seen.values().filter(|e| e.kind == Kind::Arcane && named.len() >= 3 && !edge(&e.name)).map(|e| e.name.to_lowercase()).collect();
    let stale: Vec<String> = db
        .items
        .iter()
        .filter(|(k, e)| e.kind == Kind::Arcane && whole.contains(&e.name.to_lowercase()) && !seen.contains_key(*k))
        .map(|(k, _)| k.clone())
        .collect();
    for k in stale {
        db.items.remove(&k);
        changed += 1;
    }
    for (key, entry) in seen {
        let same = db.items.get(&key).is_some_and(|e| e.count == entry.count && e.slug == entry.slug);
        if !same {
            changed += 1;
        }
        db.items.insert(key, entry);
    }
    changed
}

fn guess_kind(name: &str, ducats: Option<u32>, market: bool) -> Kind {
    if name.ends_with(" Relic") {
        Kind::Relic
    } else if ducats.is_some() {
        Kind::PrimePart
    } else if market {
        Kind::Other
    } else {
        scan_names().iter().find(|(n, _)| n.eq_ignore_ascii_case(name)).map_or(Kind::Other, |(_, k)| *k)
    }
}

/// Names warframe.market doesn't list, so the Resources, Blueprints and Components pages can be
/// read: from src/data/scanNames.json (scripts/chase-data.py, the Warframe wiki's recipes).
pub(crate) fn scan_names() -> &'static [(String, Kind)] {
    static NAMES: std::sync::OnceLock<Vec<(String, Kind)>> = std::sync::OnceLock::new();
    NAMES.get_or_init(|| {
        #[derive(Deserialize)]
        struct Lists {
            resource: Vec<String>,
            blueprint: Vec<String>,
            component: Vec<String>,
        }
        let lists: Lists = serde_json::from_str(include_str!("../../src/data/scanNames.json")).expect("scanNames.json is valid");
        #[derive(Deserialize)]
        struct Extra {
            blueprint: Vec<String>,
            component: Vec<String>,
        }
        // Parts with their item's name in front, every blueprint and the built items (from
        // WFCD warframe-items by scripts/scan-extra.py).
        let extra: Extra = serde_json::from_str(include_str!("../../src/data/scanExtra.json")).expect("scanExtra.json is valid");
        // Built Warframes and weapons with a one-word name ("Dante", "Brysko", "Cyte-09").
        let built: BTreeSet<String> = extra.component.iter().filter(|n| n.split_whitespace().count() == 1).map(|n| n.to_lowercase()).collect();
        let mut lists = lists;
        let mut seen: BTreeSet<String> = lists.blueprint.iter().chain(&lists.component).chain(&lists.resource).map(|n| n.to_lowercase()).collect();
        for (from, to) in [(extra.blueprint, &mut lists.blueprint), (extra.component, &mut lists.component)] {
            for n in from {
                if seen.insert(n.to_lowercase()) {
                    to.push(n);
                }
            }
        }
        let mut out = Vec::new();
        for (list, kind) in [(lists.resource, Kind::Resource), (lists.blueprint, Kind::Blueprint), (lists.component, Kind::Component)] {
            // Bare part names ("Chassis", "Barrel", "Systems") are no item a tile shows: they
            // only matched a tile by dropping its first word. Resources and built items keep
            // one-word names (this filter once dropped every one-word Warframe and weapon, so
            // "Dante" or "Brysko" never got a tick).
            let keep = |n: &String| kind == Kind::Resource || n.split_whitespace().count() >= 2 || (kind == Kind::Component && built.contains(&n.to_lowercase()));
            out.extend(list.into_iter().filter(|n| !n.starts_with('/') && keep(n)).map(|n| (n, kind)));
        }
        out
    })
}

fn db_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(DB_FILE))
}

fn load_db(app: &tauri::AppHandle) -> Db {
    db_path(app).and_then(|p| std::fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save_db(app: &tauri::AppHandle, db: &Db) {
    let Some(path) = db_path(app) else { return };
    let Ok(bytes) = serde_json::to_vec(db) else { return };
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, bytes).is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

// ---------------------------------------------------------------- state

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PageResult {
    pub at: u64,
    /// "Watch", "Steam screenshot" or "Scan now".
    pub source: String,
    pub page: Option<Page>,
    pub error: Option<String>,
    /// How many saved entries this page added or changed.
    pub changed: usize,
    /// Where the game's window is on the desktop and its size, when the picture came from it
    /// (not from a screenshot): the overlay goes there.
    pub window: Option<WindowRect>,
    /// The picture was the Syndicates screen, read for the Chase tab.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub syndicates: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
pub struct WindowRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct InventoryStatus {
    watching: bool,
    /// Scan mode is on.
    scanning: bool,
    /// Why watching can't work here, when it can't.
    note: Option<String>,
    last: Option<PageResult>,
}

/// Every name a tile can have, with its kind.
type Names = Arc<Vec<(Candidate, Kind)>>;

#[derive(Default)]
struct Inner {
    db: Option<Db>,
    candidates: Option<(u64, Names)>,
    watching: bool,
    /// Scan mode: the player pressed Scan now and is scrolling through their inventory.
    scanning: bool,
    last: Option<PageResult>,
}

#[derive(Default)]
pub struct InventoryState {
    inner: Mutex<Inner>,
    generation: AtomicU64,
}

/// True while Scan now is on.
pub fn is_scanning(app: &tauri::AppHandle) -> bool {
    app.state::<InventoryState>().inner.lock().unwrap().scanning
}

fn with_db<T>(app: &tauri::AppHandle, f: impl FnOnce(&mut Db) -> T) -> T {
    let state = app.state::<InventoryState>();
    let mut inner = state.inner.lock().unwrap();
    if inner.db.is_none() {
        inner.db = Some(load_db(app));
    }
    f(inner.db.as_mut().expect("loaded above"))
}

/// Every name a tile can have: warframe.market's items (sets left out), with their kind.
async fn candidates(app: &tauri::AppHandle) -> Result<Names, String> {
    let state = app.state::<InventoryState>();
    if let Some((at, c)) = state.inner.lock().unwrap().candidates.clone() {
        if now_ms().saturating_sub(at) < 24 * 3600 * 1000 {
            return Ok(c);
        }
    }
    let items = crate::market::market_items(app.clone(), app.state::<reqwest::Client>()).await?;
    let list: Vec<(Candidate, Kind)> = items
        .iter()
        .filter(|it| !it.tags.iter().any(|t| t == "set"))
        .map(|it| {
            let has = |t: &str| it.tags.iter().any(|x| x == t);
            let kind = if has("relic") {
                Kind::Relic
            } else if has("arcane_enhancement") {
                Kind::Arcane
            } else if has("mod") {
                Kind::Mod
            } else if it.ducats.is_some() {
                Kind::PrimePart
            } else {
                Kind::Other
            };
            (Candidate::new(&it.name, Some(it.slug.clone()), it.ducats), kind)
        })
        .collect();
    // Resources, blueprints and built parts that aren't traded, for the Chase tab.
    let mut list = list;
    let known: BTreeSet<String> = list.iter().map(|(c, _)| c.name.to_lowercase()).collect();
    list.extend(scan_names().iter().filter(|(n, _)| !known.contains(&n.to_lowercase())).map(|(n, k)| (Candidate::new(n, None, None), *k)));
    let list = Arc::new(list);
    state.inner.lock().unwrap().candidates = Some((now_ms(), list.clone()));
    Ok(list)
}

/// Reads a picture, saves what it shows and tells the window.
async fn read_and_publish(app: &tauri::AppHandle, img: RgbImage, source: &str, window: Option<WindowRect>) -> PageResult {
    // Kept for the Syndicates screen, which isn't an inventory screen (screenshots and Scan now).
    let img_copy = if source == "Watch" { RgbImage::new(0, 0) } else { img.clone() };
    let result = async {
        let cands = candidates(app).await?;
        let reader = relics::reader(app)?;
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let page = inventory_ocr::read_page(reader.engine(), &img, &cands)?;
            if let Some(p) = &page {
                crate::unread::keep(&app, &img, p);
            }
            Ok::<_, String>(page)
        })
            .await
            .map_err(|e| e.to_string())?
    }
    .await;
    let label = if source == "Steam screenshot" { "screenshot" } else { "scan" };
    if source != "Watch" && matches!(result, Ok(None)) && try_syndicates(app, &img_copy, source).await {
        return PageResult { at: now_ms(), source: source.into(), page: None, error: None, changed: 0, window, syndicates: true };
    }
    let out = match result {
        Ok(page) => {
            let changed = page.as_ref().map_or(0, |p| {
                let n = with_db(app, |db| merge_page(db, p, label, now_ms()));
                if n > 0 {
                    with_db(app, |db| save_db(app, db));
                }
                n
            });
            PageResult { at: now_ms(), source: source.into(), page, error: None, changed, window, syndicates: false }
        }
        Err(e) => PageResult { at: now_ms(), source: source.into(), page: None, error: Some(diag::scrub(&e)), changed: 0, window, syndicates: false },
    };
    match (&out.page, &out.error) {
        (_, Some(e)) => diag::warn("inventory", &format!("{source}: {e}")),
        (Some(p), None) => diag::info(
            "inventory",
            &format!("{source}: {:?} {:?}, {} of {} tiles named, {} changed", p.screen, p.kind, p.tiles.iter().filter(|t| t.name.is_some()).count(), p.tiles.len(), out.changed),
        ),
        (None, None) => {}
    }
    if out.window.is_some() && out.page.as_ref().is_some_and(|p| !p.tiles.is_empty()) {
        app.state::<InventoryOverlayState>().current.store(out.at, Ordering::SeqCst);
    }
    if out.page.is_some() || out.error.is_some() {
        app.state::<InventoryState>().inner.lock().unwrap().last = Some(out.clone());
        let _ = app.emit("inventory-page", &out);
    }
    out
}

/// A cheap fingerprint of part of a picture: a coarse grid of average brightness.
fn fingerprint(img: &RgbImage, x0: u32, y0: u32, w: u32, h: u32) -> Vec<u8> {
    const N: u32 = 24;
    let mut out = Vec::with_capacity((N * N) as usize);
    for gy in 0..N {
        for gx in 0..N {
            let x = (x0 + gx * w / N + w / (2 * N)).min(img.width().saturating_sub(1));
            let y = (y0 + gy * h / N + h / (2 * N)).min(img.height().saturating_sub(1));
            let p = img.get_pixel(x, y).0;
            out.push(((u16::from(p[0]) + u16::from(p[1]) + u16::from(p[2])) / 3 / 8) as u8);
        }
    }
    out
}

/// The grid's fingerprint, from the left half of each column only, so the price labels (in the
/// right half) never make the grid look as if it moved.
fn grid_fingerprint(img: &RgbImage, screen: Screen) -> Vec<u8> {
    let f = inventory_ocr::Frame::of(img.width(), img.height());
    let (cols, top, bottom) = inventory_ocr::still_area(screen, f);
    let mut out = Vec::new();
    for (x0, x1) in cols {
        let (x0, x1) = (x0.max(0.0) as u32, (x1.max(0.0) as u32).min(img.width()));
        if x1 > x0 + 4 {
            out.extend(fingerprint(img, x0, top.max(0.0) as u32, x1 - x0, (bottom - top).max(1.0) as u32));
        }
    }
    out
}

fn differs(a: &[u8], b: &[u8]) -> bool {
    a.len() != b.len() || a.iter().zip(b).filter(|(x, y)| x.abs_diff(**y) > 2).count() > a.len() / 50
}

/// True when the grid moved: much of it changed, not just a tile lighting up under the cursor.
fn moved(a: &[u8], b: &[u8]) -> bool {
    a.len() != b.len() || a.iter().zip(b).filter(|(x, y)| x.abs_diff(**y) > 2).count() > a.len() / 8
}

/// How long a newly opened screen is left to fade in before it is read.
const SCREEN_SETTLE_MS: u64 = 1500;

async fn watch(app: tauri::AppHandle, generation: u64) {
    use crate::gamecap;
    let state = app.state::<InventoryState>();
    let shot_dirs = relics::screenshot_dirs();
    let mut last_shot = relics::newest_screenshot(&shot_dirs).map(|(_, t)| t);
    let mut game: Option<gamecap::Game> = None;
    let mut game_at = 0u64;
    let mut title_print: Vec<u8> = Vec::new();
    let mut screen: Option<(Screen, Kind)> = None;
    let mut grid_print: Vec<u8> = Vec::new();
    let mut read_print: Vec<u8> = Vec::new();
    // The scroll bar's handle now and when the page was read: it tells a scroll apart from a page
    // that only looks the same.
    let mut grid_handle: Option<(u32, u32)> = None;
    let mut read_handle: Option<(u32, u32)> = None;
    // Where an Arsenal picker's grid is, when one is on screen.
    let mut arsenal: Option<(f32, f32, f32, f32)> = None;
    // Labels are up for the page read last (`read_print`), which was published as `read_at`.
    let mut labels_up = false;
    let mut read_at = 0u64;
    let mut settle_until = 0u64;
    // The Syndicates screen, for the Chase tab: read once each time it stands still showing
    // something new.
    let mut on_syndicates = false;
    let mut syndicates_print: Vec<u8> = Vec::new();
    let mut syndicates_moving: Vec<u8> = Vec::new();
    while state.generation.load(Ordering::SeqCst) == generation {
        let scanning = state.inner.lock().unwrap().scanning;
        tokio::time::sleep(if scanning { SCAN_POLL } else { POLL }).await;
        // Steam screenshots of an inventory screen.
        if let Some((path, time)) = relics::newest_screenshot(&shot_dirs) {
            if last_shot.is_none_or(|t| time > t) {
                last_shot = Some(time);
                tokio::time::sleep(Duration::from_millis(500)).await;
                if let Ok(img) = image::open(&path).map(|i| i.into_rgb8()) {
                    read_and_publish(&app, img, "Steam screenshot", None).await;
                }
            }
        }
        // The game's window, looked up again every 10 s (it moves, or the game restarts).
        if game.is_none() || now_ms().saturating_sub(game_at) > 10_000 {
            game = tauri::async_runtime::spawn_blocking(gamecap::find_game).await.ok().and_then(|r| r.ok());
            game_at = now_ms();
        }
        let Some(g) = game else {
            overlay_close(&app);
            labels_up = false;
            continue;
        };
        let f = inventory_ocr::Frame::of(g.width, g.height);
        let (bx, by, bw, bh) = inventory_ocr::title_band(f);
        let band = tauri::async_runtime::spawn_blocking(move || gamecap::grab(&g, bx, by, bw, bh)).await.ok().and_then(|r| r.ok());
        let Some(band) = band else {
            game = None;
            continue;
        };
        let print = fingerprint(&band, 0, 0, band.width(), band.height());
        if differs(&print, &title_print) {
            title_print = print;
            // The screen changed (the inventory closed, or another opened): the labels go now,
            // before the new screen is worked out, and a page still being read or priced can't
            // put them back. They stayed up for seconds after closing the inventory.
            if labels_up || app.state::<InventoryOverlayState>().current.load(Ordering::SeqCst) != 0 {
                overlay_clear(&app);
                labels_up = false;
            }
            let reader = match relics::reader(&app) {
                Ok(r) => r,
                Err(e) => {
                    diag::warn("inventory", &e);
                    continue;
                }
            };
            let scale = f.scale;
            (screen, on_syndicates) = tauri::async_runtime::spawn_blocking(move || {
                let lines = inventory_ocr::read_lines(reader.engine(), &inventory_ocr::title_sized(&band, scale)).unwrap_or_default();
                (inventory_ocr::screen_from_title(&lines), crate::syndicates::is_syndicates_title(&lines))
            })
            .await
            .unwrap_or((None, false));
            // No inventory title: an Arsenal picker shows none, it is known by its search box.
            arsenal = None;
            if screen.is_none() && !on_syndicates {
                if let (Ok(reader), Some(full)) = (relics::reader(&app), tauri::async_runtime::spawn_blocking(move || gamecap::grab(&g, 0, 0, g.width, g.height)).await.ok().and_then(|r| r.ok())) {
                    arsenal = tauri::async_runtime::spawn_blocking(move || inventory_ocr::arsenal_area(reader.engine(), &full).ok().flatten()).await.ok().flatten();
                    if arsenal.is_some() {
                        screen = Some((Screen::Arsenal, Kind::Component));
                    }
                }
            }
            syndicates_print.clear();
            read_print.clear();
            read_at = 0;
            grid_print.clear();
            (grid_handle, read_handle) = (None, None);
            // A new screen fades in over the old one: for a moment the new names stand over the
            // old screen's amounts (Arcanes over Void Relics gave Magus Cloud the x9 of Neo V13).
            // Nothing is read until it has settled.
            settle_until = now_ms() + SCREEN_SETTLE_MS;
        }
        if now_ms() < settle_until {
            continue;
        }
        if on_syndicates {
            overlay_close(&app);
            labels_up = false;
            read_syndicates(&app, g, &mut syndicates_moving, &mut syndicates_print).await;
            continue;
        }
        let Some((now_screen, _)) = screen else {
            // Not an inventory screen: the label window goes away entirely.
            overlay_close(&app);
            labels_up = false;
            continue;
        };
        let full = tauri::async_runtime::spawn_blocking(move || gamecap::grab(&g, 0, 0, g.width, g.height)).await.ok().and_then(|r| r.ok());
        let Some(full) = full else { continue };
        let (print, handle) = match (now_screen, arsenal) {
            (Screen::Arsenal, Some((x, y, w, h))) => (fingerprint(&full, x as u32, y as u32, w as u32, h as u32), None),
            _ => (grid_fingerprint(&full, now_screen), inventory_ocr::scroll_handle(&full, now_screen)),
        };
        let handle_moved = |a: Option<(u32, u32)>, b: Option<(u32, u32)>| match (a, b) {
            (Some((at, ab)), Some((bt, bb))) => at.abs_diff(bt) > 2 || ab.abs_diff(bb) > 2,
            (None, None) => false,
            _ => true,
        };
        let scrolling = handle_moved(handle, grid_handle);
        grid_handle = handle;
        if moved(&print, &grid_print) || scrolling {
            // Scrolling: the labels would sit on the wrong tiles. They are cleared, not closed,
            // so the window isn't mapped and unmapped over the game every time.
            grid_print = print;
            if labels_up {
                overlay_clear(&app);
                labels_up = false;
            }
            continue;
        }
        grid_print = print.clone();
        // The same page as read last, unless the scroll bar says the list has moved since: rows of
        // relics look alike enough that a scroll by a row or two passed for the same page, and
        // the new relics were never read.
        if !read_print.is_empty() && !moved(&print, &read_print) && !handle_moved(handle, read_handle) {
            // The page read last is back (a hover or the cursor came and went): its labels again.
            if !labels_up {
                labels_up = overlay_restore(&app, read_at);
            }
            continue;
        }
        read_print = print;
        read_handle = handle;
        let rect = WindowRect { x: g.origin.0, y: g.origin.1, width: g.width, height: g.height };
        let out = read_and_publish(&app, full, "Watch", Some(rect)).await;
        read_at = out.at;
        labels_up = out.page.as_ref().is_some_and(|p| !p.tiles.is_empty());
    }
    overlay_close(&app);
}

/// One look at the Syndicates screen: read it when it has stood still since the last look and
/// differs from what was read last.
async fn read_syndicates(app: &tauri::AppHandle, g: crate::gamecap::Game, moving: &mut Vec<u8>, read: &mut Vec<u8>) {
    let full = tauri::async_runtime::spawn_blocking(move || crate::gamecap::grab(&g, 0, 0, g.width, g.height)).await.ok().and_then(|r| r.ok());
    let Some(full) = full else { return };
    let print = fingerprint(&full, 0, 0, full.width(), full.height());
    let still = !moving.is_empty() && !moved(&print, moving);
    *moving = print.clone();
    if !still || (!read.is_empty() && !differs(&print, read)) {
        return;
    }
    *read = print;
    let reader = match relics::reader(app) {
        Ok(r) => r,
        Err(e) => return diag::warn("syndicates", &e),
    };
    match tauri::async_runtime::spawn_blocking(move || crate::syndicates::read_picture(reader.engine(), &full, "scan")).await {
        Ok(Ok(got)) => crate::syndicates::save(app, got),
        Ok(Err(e)) => diag::warn("syndicates", &e),
        Err(e) => diag::warn("syndicates", &e.to_string()),
    }
}

/// A Steam screenshot or Scan now that shows the Syndicates screen instead of an inventory screen.
async fn try_syndicates(app: &tauri::AppHandle, img: &RgbImage, source: &str) -> bool {
    let Ok(reader) = relics::reader(app) else { return false };
    let img = img.clone();
    let label = if source == "Steam screenshot" { "screenshot" } else { "scan" };
    let got = tauri::async_runtime::spawn_blocking(move || {
        let f = inventory_ocr::Frame::of(img.width(), img.height());
        let (x, y, w, h) = inventory_ocr::title_band(f);
        let band = image::imageops::crop_imm(&img, x, y, w.min(img.width().saturating_sub(x)), h.min(img.height().saturating_sub(y))).to_image();
        let lines = inventory_ocr::read_lines(reader.engine(), &inventory_ocr::title_sized(&band, f.scale)).unwrap_or_default();
        if !crate::syndicates::is_syndicates_title(&lines) {
            return None;
        }
        crate::syndicates::read_picture(reader.engine(), &img, label).ok()
    })
    .await
    .ok()
    .flatten();
    match got {
        Some(screen) => {
            crate::syndicates::save(app, screen);
            true
        }
        None => false,
    }
}

pub fn watch_note() -> Option<String> {
    if cfg!(windows) {
        return None;
    }
    if !cfg!(target_os = "linux") {
        return Some("Watching works on Linux and Windows only. Press F12 in the game: Steam screenshots are read.".into());
    }
    relics::overlay_note().map(|_| "Watching and the in-game labels need XWayland: turn on Run through XWayland in Settings, Rendering, and restart. Until then, F12 screenshots and Scan now work.".to_string())
}

fn status(state: &InventoryState) -> InventoryStatus {
    let inner = state.inner.lock().unwrap();
    InventoryStatus { watching: inner.watching, scanning: inner.scanning, note: watch_note(), last: inner.last.clone() }
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn inventory_watch(app: tauri::AppHandle, state: tauri::State<'_, InventoryState>, enabled: bool) -> Result<InventoryStatus, String> {
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let can = watch_note().is_none();
    let scanning = {
        let mut inner = state.inner.lock().unwrap();
        inner.watching = enabled && can;
        inner.scanning
    };
    if (enabled || scanning) && can {
        tauri::async_runtime::spawn(watch(app.clone(), generation));
        diag::info("inventory", "watching for inventory screens");
    } else {
        overlay_close(&app);
    }
    Ok(status(&state))
}

/// Starts or stops scan mode: the game window is followed (even with Watch off) and every page is
/// read as soon as it stops moving, while the player scrolls through their inventory.
#[tauri::command]
pub async fn inventory_scan_mode(app: tauri::AppHandle, state: tauri::State<'_, InventoryState>, enabled: bool) -> Result<InventoryStatus, String> {
    if let Some(why) = watch_note() {
        return Err(why);
    }
    let start = {
        let mut inner = state.inner.lock().unwrap();
        let was = inner.scanning || inner.watching;
        inner.scanning = enabled;
        enabled && !was
    };
    diag::info("inventory", if enabled { "scan started" } else { "scan stopped" });
    if start {
        let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
        tauri::async_runtime::spawn(watch(app.clone(), generation));
    } else if !enabled && !state.inner.lock().unwrap().watching {
        // Watch is off: the loop that scan mode started stops.
        state.generation.fetch_add(1, Ordering::SeqCst);
        overlay_close(&app);
    }
    Ok(status(&state))
}

#[tauri::command]
pub fn inventory_status(state: tauri::State<'_, InventoryState>) -> InventoryStatus {
    status(&state)
}

/// Reads the screen now (after `delay_ms`, to switch back to the game).
#[tauri::command]
pub async fn inventory_scan_now(app: tauri::AppHandle, delay_ms: Option<u64>) -> Result<PageResult, String> {
    tokio::time::sleep(Duration::from_millis(delay_ms.unwrap_or(0).min(10_000))).await;
    let tmp = app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&tmp);
    overlay_clear(&app);
    let (img, _, origin) = tauri::async_runtime::spawn_blocking(move || relics::capture(&tmp)).await.map_err(|e| e.to_string())??;
    let window = Some(WindowRect { x: origin.0, y: origin.1, width: img.width(), height: img.height() });
    let out = read_and_publish(&app, img, "Scan now", window).await;
    // Without Watch nothing notices the grid move: the labels go after a while.
    let (timer, at) = (app.clone(), out.at);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(30)).await;
        if timer.state::<InventoryOverlayState>().current.load(Ordering::SeqCst) == at && !timer.state::<InventoryState>().inner.lock().unwrap().watching {
            overlay_close(&timer);
        }
    });
    if out.page.is_none() && out.error.is_none() && !out.syndicates {
        return Err("no inventory screen was open: open Inventory, Sell (Escape menu), Void Relics, Arcanes or Syndicates in the game".into());
    }
    Ok(out)
}

/// Reads the newest Steam screenshot of Warframe.
#[tauri::command]
pub async fn inventory_scan_screenshot(app: tauri::AppHandle) -> Result<PageResult, String> {
    let (path, _) = relics::newest_screenshot(&relics::screenshot_dirs()).ok_or("no Steam screenshot of Warframe found: press F12 in the game first")?;
    let img = image::open(&path).map_err(|e| format!("could not open the screenshot: {e}"))?.into_rgb8();
    let out = read_and_publish(&app, img, "Steam screenshot", None).await;
    if out.page.is_none() && out.error.is_none() && !out.syndicates {
        return Err("the newest screenshot doesn't show an inventory screen".into());
    }
    Ok(out)
}

#[tauri::command]
pub fn inventory_items(app: tauri::AppHandle) -> Vec<Entry> {
    with_db(&app, |db| db.items.values().cloned().collect())
}

/// Adds or changes one entry (by name and rank); a count of 0 removes it.
#[tauri::command]
pub fn inventory_set(app: tauri::AppHandle, entry: Entry, old_key: Option<String>) -> Vec<Entry> {
    with_db(&app, |db| {
        if let Some(k) = old_key {
            db.items.remove(&k);
        }
        if entry.count == 0 {
            db.items.remove(&entry.key());
        } else {
            db.items.insert(entry.key(), entry);
        }
        save_db(&app, db);
        db.items.values().cloned().collect()
    })
}

/// Adds imported entries (each replaces the same item), or replaces everything.
#[tauri::command]
pub fn inventory_import(app: tauri::AppHandle, entries: Vec<Entry>, replace: bool) -> Vec<Entry> {
    with_db(&app, |db| {
        if replace {
            db.items.clear();
        }
        for e in entries.into_iter().filter(|e| e.count > 0 && !e.name.trim().is_empty()) {
            db.items.insert(e.key(), e);
        }
        save_db(&app, db);
        db.items.values().cloned().collect()
    })
}

/// Forgets one kind of item (to scan it again from scratch), or everything.
#[tauri::command]
pub fn inventory_clear(app: tauri::AppHandle, kind: Option<Kind>) -> Vec<Entry> {
    with_db(&app, |db| {
        match kind {
            Some(k) => db.items.retain(|_, e| e.kind != k),
            None => db.items.clear(),
        }
        save_db(&app, db);
        db.items.values().cloned().collect()
    })
}

// ---------------------------------------------------------------- the in-game labels

const OVERLAY: &str = "inventory-overlay";
const OVERLAY_TITLE: &str = "Plat Index inventory prices";

#[derive(Default)]
pub struct InventoryOverlayState {
    /// The labels of the newest page priced, by the page's `at`, and where the game window was.
    last: Mutex<Option<(u64, WindowRect, serde_json::Value)>>,
    /// What the label window shows now (an empty list while the grid moves).
    payload: Mutex<Option<serde_json::Value>>,
    /// The page (its `at`) whose labels may show: set when a page is read, cleared as soon as the
    /// grid moves or the screen closes, so labels priced late never land on the wrong tiles.
    current: AtomicU64,
    /// Where the label window is now, while it is mapped.
    placed: Mutex<Option<(i32, i32, u32, u32)>>,
}

fn overlay_window(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        return Ok(w);
    }
    let window = tauri::WebviewWindowBuilder::new(app, OVERLAY, tauri::WebviewUrl::App("index.html?overlay=inventory".into()))
        .title(OVERLAY_TITLE)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .focusable(false)
        .visible(false)
        .inner_size(800.0, 600.0)
        .build()
        .map_err(|e| format!("could not open the overlay: {e}"))?;
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::{GtkWindowExt, WidgetExt};
        if let Ok(gtk_window) = window.gtk_window() {
            // As for the relic strip: never takes focus, stacked above a full-screen game.
            gtk_window.set_accept_focus(false);
            gtk_window.realize();
            if let Some(gdk_window) = gtk_window.window() {
                gdk_window.set_override_redirect(true);
                gdk_window.set_type_hint(gtk::gdk::WindowTypeHint::Utility);
            }
        }
    }
    let _ = window.set_ignore_cursor_events(true);
    Ok(window)
}

/// Puts the label window over the game at `rect` and shows `payload` in it. The window is mapped
/// once and then left alone while it stays in place: mapping and unmapping a window over the game
/// again and again is what can make a game let go of the mouse.
async fn overlay_put(app: &tauri::AppHandle, rect: WindowRect, payload: serde_json::Value) -> Result<(), String> {
    let state = app.state::<InventoryOverlayState>();
    *state.payload.lock().unwrap() = Some(payload.clone());
    let want = (rect.x, rect.y, rect.width, rect.height);
    let already = *state.placed.lock().unwrap() == Some(want) && app.get_webview_window(OVERLAY).is_some_and(|w| w.is_visible().unwrap_or(false));
    if !already {
        let app2 = app.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let result = overlay_window(&app2).and_then(|w| {
                w.set_size(tauri::PhysicalSize::new(rect.width, rect.height)).map_err(|e| e.to_string())?;
                w.set_position(tauri::PhysicalPosition::new(rect.x, rect.y)).map_err(|e| e.to_string())?;
                let _ = w.set_ignore_cursor_events(true);
                w.show().map_err(|e| e.to_string())?;
                let _ = w.set_always_on_top(true);
                Ok(())
            });
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv().map_err(|e| e.to_string())??;
        #[cfg(target_os = "linux")]
        if relics::overlay_note().is_none() {
            tokio::time::sleep(Duration::from_millis(60)).await;
            if let Err(e) = tauri::async_runtime::spawn_blocking(move || relics::x11::place_own_window(OVERLAY_TITLE, rect.x, rect.y, rect.width, rect.height))
                .await
                .map_err(|e| e.to_string())
                .and_then(|r| r)
            {
                diag::warn("inventory", &format!("could not size the overlay: {e}"));
            }
        }
        *state.placed.lock().unwrap() = Some(want);
    }
    let _ = app.emit_to(OVERLAY, "inventory-overlay", payload);
    Ok(())
}

/// Shows the labels of the page read at `at` over the game's window at `rect` (desktop pixels),
/// unless that page has gone from the screen since; they are kept to show again if it comes back.
#[tauri::command]
pub async fn inventory_overlay_show(app: tauri::AppHandle, at: u64, rect: WindowRect, payload: serde_json::Value) -> Result<(), String> {
    let state = app.state::<InventoryOverlayState>();
    {
        let mut last = state.last.lock().unwrap();
        if last.as_ref().is_none_or(|(t, _, _)| *t <= at) {
            *last = Some((at, rect, payload.clone()));
        }
    }
    if state.current.load(Ordering::SeqCst) != at {
        return Ok(());
    }
    overlay_put(&app, rect, payload).await
}

#[tauri::command]
pub fn inventory_overlay_data(state: tauri::State<'_, InventoryOverlayState>) -> Option<serde_json::Value> {
    state.payload.lock().unwrap().clone()
}

/// Takes the labels off (the grid moves) but keeps the window where it is.
fn overlay_clear(app: &tauri::AppHandle) {
    let state = app.state::<InventoryOverlayState>();
    state.current.store(0, Ordering::SeqCst);
    let empty = serde_json::json!({ "labels": [] });
    *state.payload.lock().unwrap() = Some(empty.clone());
    let _ = app.emit_to(OVERLAY, "inventory-overlay", empty);
}

/// Shows the labels of the page read at `read_at` again (the grid is back where it was). False when
/// that page has none: the labels kept are then another page's, and they stay down. An Arsenal
/// picker gets no labels, so the ones kept were the Void Relics screen's from before, and they
/// came back over the picker each time it stood still.
fn overlay_restore(app: &tauri::AppHandle, read_at: u64) -> bool {
    let state = app.state::<InventoryOverlayState>();
    let Some((at, rect, payload)) = state.last.lock().unwrap().clone() else { return false };
    if !restorable(at, read_at) {
        return false;
    }
    state.current.store(at, Ordering::SeqCst);
    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = overlay_put(&app2, rect, payload).await;
    });
    true
}

/// True when the labels kept, for the page published at `labels_at`, are those of the page on
/// screen, published at `read_at`.
fn restorable(labels_at: u64, read_at: u64) -> bool {
    read_at != 0 && labels_at == read_at
}

/// Closes the label window (no inventory screen, or the feature was turned off).
fn overlay_close(app: &tauri::AppHandle) {
    let state = app.state::<InventoryOverlayState>();
    state.current.store(0, Ordering::SeqCst);
    let was = state.placed.lock().unwrap().take();
    if was.is_some() {
        if let Some(w) = app.get_webview_window(OVERLAY) {
            let _ = w.hide();
        }
    }
}

#[tauri::command]
pub fn inventory_overlay_hide(app: tauri::AppHandle) {
    overlay_close(&app);
}

#[cfg(test)]
mod tests {
    #[test]
    fn labels_come_back_only_for_their_page() {
        // The Void Relics screen's labels (published at 100) don't come back over an Arsenal
        // picker read later (at 200) that has none of its own.
        assert!(!super::restorable(100, 200));
        assert!(!super::restorable(100, 0));
        assert!(super::restorable(200, 200));
    }

    use super::*;
    use crate::inventory_ocr::Tile;

    fn tile(name: Option<&str>, count: u32, rank: Option<u32>) -> Tile {
        Tile {
            text: name.unwrap_or("?").into(),
            name: name.map(String::from),
            slug: name.map(|n| n.to_lowercase().replace(' ', "_")),
            ducats: None,
            score: 1.0,
            count,
            count_text: None,
            rank,
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
            short: false,
            count_box: (0.0, 0.0, 0.0, 0.0),
        }
    }

    #[test]
    fn pages_set_amounts() {
        let mut db = Db::default();
        let page = |kind, tiles| Page { screen: Screen::Sell, kind, tiles, missed: Vec::new(), width: 1920, height: 1080 };
        let p1 = page(Kind::Relic, vec![tile(Some("Axi A22 Relic"), 2, None), tile(None, 3, None)]);
        assert_eq!(merge_page(&mut db, &p1, "scan", 1), 1);
        assert_eq!(db.items["axi a22 relic"].count, 2);
        // The same page again changes nothing; a new amount replaces the old one.
        assert_eq!(merge_page(&mut db, &p1, "scan", 2), 0);
        assert_eq!(merge_page(&mut db, &page(Kind::Relic, vec![tile(Some("Axi A22 Relic"), 5, None)]), "scan", 3), 1);
        assert_eq!(db.items["axi a22 relic"].count, 5);
        // Arcanes are kept per rank.
        let p2 = page(Kind::Arcane, vec![tile(Some("Arcane Barrier"), 1, Some(5)), tile(Some("Arcane Barrier"), 3, Some(0))]);
        assert_eq!(merge_page(&mut db, &p2, "scan", 4), 2);
        assert_eq!(db.items["arcane barrier#5"].count, 1);
        assert_eq!(db.items["arcane barrier#0"].count, 3);
        // Two tiles of one mod on a page add up.
        let p3 = page(Kind::Mod, vec![tile(Some("Thumper"), 4, None), tile(Some("Thumper"), 1, None)]);
        merge_page(&mut db, &p3, "scan", 5);
        assert_eq!(db.items["thumper"].count, 5);
    }

    #[test]
    fn a_whole_arcane_drops_ranks_it_no_longer_shows() {
        let mut db = Db::default();
        let page = |tiles| Page { screen: Screen::Arcanes, kind: Kind::Arcane, tiles, missed: Vec::new(), width: 1920, height: 1080 };
        let a = |n: &str, c, r| tile(Some(n), c, Some(r));
        merge_page(&mut db, &page(vec![a("Arcane Aegis", 1, 5), a("Arcane Barrier", 2, 3), a("Arcane Fury", 1, 0)]), "scan", 1);
        assert!(db.items.contains_key("arcane barrier#3"));
        // Read again at rank 5 in the middle of a page: rank 3 goes.
        merge_page(&mut db, &page(vec![a("Arcane Aegis", 1, 5), a("Arcane Barrier", 2, 5), a("Arcane Fury", 1, 0)]), "scan", 2);
        assert!(db.items.contains_key("arcane barrier#5") && !db.items.contains_key("arcane barrier#3"));
        // On the page's edge more of it may be off screen: kept.
        merge_page(&mut db, &page(vec![a("Arcane Aegis", 1, 4), a("Arcane Barrier", 2, 5), a("Arcane Fury", 1, 0)]), "scan", 3);
        assert!(db.items.contains_key("arcane aegis#5") && db.items.contains_key("arcane aegis#4"));
    }

    #[test]
    fn fingerprints_notice_movement() {
        let mut img = RgbImage::from_pixel(200, 100, image::Rgb([40, 40, 40]));
        let a = fingerprint(&img, 0, 0, 200, 100);
        assert!(!differs(&a, &fingerprint(&img, 0, 0, 200, 100)));
        for x in 0..200 {
            for y in 0..30 {
                img.put_pixel(x, y, image::Rgb([220, 220, 220]));
            }
        }
        assert!(differs(&a, &fingerprint(&img, 0, 0, 200, 100)));
        assert!(moved(&a, &fingerprint(&img, 0, 0, 200, 100)));
        // A tile lighting up under the cursor is not the grid moving.
        let mut hover = RgbImage::from_pixel(200, 100, image::Rgb([40, 40, 40]));
        for x in 0..30 {
            for y in 0..20 {
                hover.put_pixel(x, y, image::Rgb([220, 220, 220]));
            }
        }
        assert!(!moved(&a, &fingerprint(&hover, 0, 0, 200, 100)));
    }
}
