//! The Foundry, for the Chase tab: each card there is a blueprint you own, with "have/need" for
//! every part and resource it takes and "N BLUEPRINTS LEFT". One look at the Foundry (any tab:
//! Warframe, weapons, companions) says what is built, what blueprints are owned and how much of
//! each material there is.
//!
//! A card's title is matched against the bundled recipes (src/data/chaseData.json). Its figures
//! are read in the order the card lays them out, left to right and row by row, which is the
//! recipe's order; every "need" has to agree with the recipe, so a misread card is left out.
//! Only the parts the recipe names are saved, so an icon the OCR can't tell apart doesn't matter.
//!
//! This runs on its own, apart from the inventory scan: while Chase has something that is
//! crafted and the Inventory tab's Watch is on, the top of the game window is looked at for the
//! FOUNDRY title about once a second, and F12 screenshots of the Foundry are read too.
//! Only pictures are read: the app never touches the game, its memory, its files or its traffic.

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use image::RgbImage;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::inventory_ocr::Word;
use crate::relic_ocr::normalize;
use crate::{diag, now_ms, relics};

const DB_FILE: &str = "foundry.json";
const POLL: Duration = Duration::from_millis(1000);

// ---------------------------------------------------------------- recipes

#[derive(Deserialize)]
struct Recipe {
    parts: Vec<(String, u32)>,
}

#[derive(Deserialize)]
struct Data {
    items: BTreeMap<String, Recipe>,
}

/// Recipes by their normalized name ("BARUUKCHASSIS"), from the Chase tab's data.
fn recipes() -> &'static HashMap<String, (String, Vec<(String, u32)>)> {
    static R: std::sync::OnceLock<HashMap<String, (String, Vec<(String, u32)>)>> = std::sync::OnceLock::new();
    R.get_or_init(|| {
        let data: Data = serde_json::from_str(include_str!("../../src/data/chaseData.json")).expect("chaseData.json is valid");
        data.items.into_iter().map(|(name, r)| (key(&name), (name, r.parts))).collect()
    })
}

fn key(s: &str) -> String {
    normalize(s).chars().filter(|c| c.is_ascii_alphanumeric()).collect()
}

// ---------------------------------------------------------------- reading a picture

/// One thing the Foundry showed an amount of.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Seen {
    pub name: String,
    /// "blueprint", "component" or "resource", like the inventory's kinds.
    pub kind: String,
    pub count: u32,
    pub seen_at: u64,
    pub source: String,
}

struct Line {
    text: String,
    left: f32,
    right: f32,
    cy: f32,
    h: f32,
}

/// Words on one row and close together make a line. Rows first (the OCR's words of one line can
/// come in any order), then each row split where the gap is wider than a couple of letters.
fn lines_of(words: &[Word]) -> Vec<Line> {
    let mut sorted: Vec<&Word> = words.iter().collect();
    sorted.sort_by(|a, b| (a.top + a.bottom).total_cmp(&(b.top + b.bottom)));
    let mut rows: Vec<Vec<&Word>> = Vec::new();
    for w in sorted {
        let mid = (w.top + w.bottom) / 2.0;
        let h = (w.bottom - w.top).max(1.0);
        match rows.last_mut() {
            Some(r) if {
                let rm = r.iter().map(|x| (x.top + x.bottom) / 2.0).sum::<f32>() / r.len() as f32;
                (rm - mid).abs() < h * 0.45
            } => r.push(w),
            _ => rows.push(vec![w]),
        }
    }
    let mut out = Vec::new();
    for mut row in rows {
        row.sort_by(|a, b| a.left.total_cmp(&b.left));
        let mut group: Vec<&Word> = Vec::new();
        let flush = |g: &mut Vec<&Word>, out: &mut Vec<Line>| {
            if g.is_empty() {
                return;
            }
            out.push(Line {
                text: g.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" "),
                left: g.iter().map(|w| w.left).fold(f32::MAX, f32::min),
                right: g.iter().map(|w| w.right).fold(f32::MIN, f32::max),
                cy: g.iter().map(|w| (w.top + w.bottom) / 2.0).sum::<f32>() / g.len() as f32,
                h: g.iter().map(|w| w.bottom - w.top).fold(0.0, f32::max),
            });
            g.clear();
        };
        for w in row {
            if let Some(last) = group.last() {
                let h = (w.bottom - w.top).max(last.bottom - last.top).max(1.0);
                if w.left - last.right > h * 1.5 {
                    flush(&mut group, &mut out);
                }
            }
            group.push(w);
        }
        flush(&mut group, &mut out);
    }
    out
}

/// "908,673/3,250" (a check mark after it is fine): have and need.
fn fraction(text: &str) -> Option<(u32, u32)> {
    let t: String = text.chars().map(|c| if c == 'O' || c == 'o' { '0' } else { c }).collect();
    let (a, b) = t.split_once('/')?;
    let num = |s: &str| -> Option<u32> {
        let d: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
        if d.is_empty() || d.len() > 9 { None } else { d.parse().ok() }
    };
    let a: String = a.trim_end().chars().rev().take_while(|c| c.is_ascii_digit() || matches!(c, ',' | '.')).collect::<String>().chars().rev().collect();
    let b: String = b.trim_start().chars().take_while(|c| c.is_ascii_digit() || matches!(c, ',' | '.')).collect();
    // A thousands separator is followed by exactly three digits; "1,5" isn't a number here.
    let ok = |s: &str| s.split([',', '.']).skip(1).all(|g| g.len() == 3);
    if !ok(a.trim()) || !ok(&b) {
        return None;
    }
    Some((num(a.trim())?, num(&b)?))
}

/// "1 BLUEPRINT LEFT", "6 BLUEPRINTS LEFT".
fn blueprints_left(text: &str) -> Option<u32> {
    let k = normalize(text);
    let at = k.find("BLUEPRINT")?;
    if !k[at..].contains("LEF") {
        return None;
    }
    k[..at].split_whitespace().last()?.replace(['O', 'o'], "0").parse().ok()
}

struct Card<'a> {
    name: &'a str,
    parts: &'a [(String, u32)],
    left: f32,
    cy: f32,
    h: f32,
    figures: Vec<(f32, f32, u32, u32)>,
    left_count: Option<u32>,
    /// Figures with the part's name written over them: (part, have, need).
    labelled: Vec<(String, u32, u32)>,
}

/// Everything a picture of the Foundry shows, by card. `width` is the picture's width.
pub fn parse(words: &[Word], width: f32, now: u64, source: &str) -> Vec<Seen> {
    let lines = lines_of(words);
    let recipes = recipes();
    // Card titles: a whole line that is a recipe's name.
    let mut cards: Vec<Card> = lines
        .iter()
        .filter_map(|l| {
            let k = key(&l.text);
            if k.len() < 3 {
                return None;
            }
            let (name, parts) = recipes.get(&k)?;
            // A part's name over its figure on a Warframe's card ("Baruuk Chassis" over "0/1") is a
            // label, not a card of its own.
            let label = lines.iter().any(|f| fraction(&f.text).is_some() && f.cy > l.cy && f.cy - l.cy < l.h * 1.8 && (f.left - l.left).abs() < l.h * 2.5);
            (!label).then(|| Card { name, parts, left: l.left, cy: l.cy, h: l.h, figures: Vec::new(), left_count: None, labelled: Vec::new() })
        })
        .collect();
    if cards.is_empty() {
        return Vec::new();
    }
    // Each figure belongs to the nearest title above it in its column: a card is about half the
    // screen wide, its figures start a little left of the title (under the picture) or right of it.
    let owner = |x: f32, cy: f32, cards: &[Card]| -> Option<usize> {
        cards
            .iter()
            .enumerate()
            .filter(|(_, c)| cy > c.cy + c.h * 0.5 && cy - c.cy < width * 0.16 && x > c.left - width * 0.12 && x < c.left + width * 0.36)
            .min_by(|a, b| (cy - a.1.cy).total_cmp(&(cy - b.1.cy)))
            .map(|(i, _)| i)
    };
    for l in &lines {
        if let Some((have, need)) = fraction(&l.text) {
            if let Some(i) = owner(l.left, l.cy, &cards) {
                let label = lines.iter().find(|n| n.cy < l.cy && l.cy - n.cy < n.h * 1.8 && (l.left - n.left).abs() < n.h * 2.5 && fraction(&n.text).is_none());
                let named = label.and_then(|n| cards[i].parts.iter().find(|(p, _)| key(p) == key(&n.text))).map(|(p, _)| p.clone());
                match named {
                    Some(p) => cards[i].labelled.push((p, have, need)),
                    None => cards[i].figures.push((l.cy, l.left, have, need)),
                }
            }
        } else if let Some(n) = blueprints_left(&l.text) {
            if let Some(i) = owner((l.left + l.right) / 2.0, l.cy, &cards).or_else(|| owner(l.left, l.cy, &cards)) {
                cards[i].left_count = Some(n);
            }
        }
    }
    let mut out = Vec::new();
    let mut seen_names = std::collections::BTreeSet::new();
    for c in &mut cards {
        if !seen_names.insert(c.name.to_string()) {
            continue;
        }
        // Row by row (rows are about a line apart), left to right.
        let row = c.h.max(8.0) * 1.2;
        c.figures.sort_by(|a, b| ((a.0 / row).round()).total_cmp(&(b.0 / row).round()).then(a.1.total_cmp(&b.1)));
        let bp = format!("{} Blueprint", c.name);
        out.push(Seen { name: bp, kind: "blueprint".into(), count: c.left_count.unwrap_or(1).max(1), seen_at: now, source: source.into() });
        let mut push = |name: &str, have: u32| {
            let kind = if recipes.contains_key(&key(name)) { "component" } else { "resource" };
            out.push(Seen { name: name.to_string(), kind: kind.into(), count: have, seen_at: now, source: source.into() });
        };
        for (name, have, need) in &c.labelled {
            if c.parts.iter().any(|(p, n)| p == name && n == need) {
                push(name, *have);
            }
        }
        if !c.labelled.is_empty() {
            continue;
        }
        let needs: Vec<u32> = c.figures.iter().map(|f| f.3).collect();
        let want: Vec<u32> = c.parts.iter().map(|p| p.1).collect();
        if needs == want {
            for (f, (name, _)) in c.figures.iter().zip(c.parts.iter()) {
                push(name, f.2);
            }
        } else {
            // A figure missed or misread: keep the ones whose need only one part of the recipe has.
            for (name, need) in c.parts.iter() {
                if want.iter().filter(|w| *w == need).count() != 1 {
                    continue;
                }
                let hits: Vec<_> = c.figures.iter().filter(|f| f.3 == *need).collect();
                if hits.len() == 1 {
                    push(name, hits[0].2);
                }
            }
        }
    }
    // One amount per material: the same resource shows on several cards with the same total.
    let mut by: BTreeMap<String, Seen> = BTreeMap::new();
    for s in out {
        by.entry(s.name.to_lowercase()).or_insert(s);
    }
    by.into_values().collect()
}

/// True when the band at the top shows the Foundry's title.
pub fn is_foundry_title(lines: &[String]) -> bool {
    lines.iter().any(|l| {
        let k = key(l);
        k.contains("FOUNDRY") || k.contains("F0UNDRY")
    })
}

/// The band at the top middle where the Foundry's title is (in the picture's pixels).
fn title_band(w: u32, h: u32) -> (u32, u32, u32, u32) {
    (w * 3 / 10, 0, w * 4 / 10, (h / 12).max(40).min(h))
}

pub fn read_picture(engine: &crate::ocr::Engine, img: &RgbImage, source: &str, check_title: bool) -> Result<Option<Vec<Seen>>, String> {
    if check_title {
        let (x, y, w, h) = title_band(img.width(), img.height());
        let band = image::imageops::crop_imm(img, x, y, w, h).to_image();
        if !is_foundry_title(&crate::inventory_ocr::read_lines(engine, &band)?) {
            return Ok(None);
        }
    }
    let words = crate::inventory_ocr::read_words(engine, img)?;
    Ok(Some(parse(&words, img.width() as f32, now_ms(), source)))
}

// ---------------------------------------------------------------- saved readings

#[derive(Default)]
pub struct FoundryState {
    db: Mutex<Option<BTreeMap<String, Seen>>>,
    generation: AtomicU64,
}

fn db_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(DB_FILE))
}

fn with_db<T>(app: &tauri::AppHandle, f: impl FnOnce(&mut BTreeMap<String, Seen>) -> T) -> T {
    let state = app.state::<FoundryState>();
    let mut db = state.db.lock().unwrap();
    if db.is_none() {
        *db = Some(db_path(app).and_then(|p| std::fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default());
    }
    f(db.as_mut().expect("loaded above"))
}

fn save(app: &tauri::AppHandle, read: Vec<Seen>) {
    diag::info("foundry", &format!("Foundry: {} amounts read", read.len()));
    if read.is_empty() {
        return;
    }
    let all = with_db(app, |db| {
        for s in read {
            db.insert(s.name.to_lowercase(), s);
        }
        if let (Some(path), Ok(bytes)) = (db_path(app), serde_json::to_vec(&*db)) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, bytes).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
        db.values().cloned().collect::<Vec<_>>()
    });
    let _ = app.emit("foundry-read", &all);
}

fn fingerprint(img: &RgbImage) -> Vec<u8> {
    const N: u32 = 24;
    let (w, h) = (img.width().max(1), img.height().max(1));
    let mut out = Vec::with_capacity((N * N) as usize);
    for gy in 0..N {
        for gx in 0..N {
            let p = img.get_pixel((gx * w / N + w / (2 * N)).min(w - 1), (gy * h / N + h / (2 * N)).min(h - 1)).0;
            out.push(((u16::from(p[0]) + u16::from(p[1]) + u16::from(p[2])) / 3 / 8) as u8);
        }
    }
    out
}

fn changed(a: &[u8], b: &[u8], part: usize) -> bool {
    a.len() != b.len() || a.iter().zip(b).filter(|(x, y)| x.abs_diff(**y) > 2).count() > a.len() / part
}

async fn watch(app: tauri::AppHandle, generation: u64) {
    use crate::gamecap;
    let state = app.state::<FoundryState>();
    let shot_dirs = relics::screenshot_dirs();
    let mut last_shot = relics::newest_screenshot(&shot_dirs).map(|(_, t)| t);
    let mut game: Option<gamecap::Game> = None;
    let mut game_at = 0u64;
    let mut band_print: Vec<u8> = Vec::new();
    let mut on_foundry = false;
    let mut moving: Vec<u8> = Vec::new();
    let mut read: Vec<u8> = Vec::new();
    while state.generation.load(Ordering::SeqCst) == generation {
        tokio::time::sleep(POLL).await;
        let Ok(reader) = relics::reader(&app) else { continue };
        if let Some((path, time)) = relics::newest_screenshot(&shot_dirs) {
            if last_shot.is_none_or(|t| time > t) {
                last_shot = Some(time);
                tokio::time::sleep(Duration::from_millis(500)).await;
                if let Ok(img) = image::open(&path).map(|i| i.into_rgb8()) {
                    let r = reader.clone();
                    if let Ok(Ok(Some(got))) = tauri::async_runtime::spawn_blocking(move || read_picture(r.engine(), &img, "screenshot", true)).await {
                        save(&app, got);
                    }
                }
            }
        }
        if game.is_none() || now_ms().saturating_sub(game_at) > 10_000 {
            game = tauri::async_runtime::spawn_blocking(gamecap::find_game).await.ok().and_then(|r| r.ok());
            game_at = now_ms();
        }
        let Some(g) = game else { continue };
        let (bx, by, bw, bh) = title_band(g.width, g.height);
        let Some(band) = tauri::async_runtime::spawn_blocking(move || gamecap::grab(&g, bx, by, bw, bh)).await.ok().and_then(|r| r.ok()) else {
            game = None;
            continue;
        };
        let print = fingerprint(&band);
        if changed(&print, &band_print, 50) {
            band_print = print;
            let r = reader.clone();
            on_foundry = tauri::async_runtime::spawn_blocking(move || crate::inventory_ocr::read_lines(r.engine(), &band).map(|l| is_foundry_title(&l)).unwrap_or(false)).await.unwrap_or(false);
            moving.clear();
            read.clear();
        }
        if !on_foundry {
            continue;
        }
        // Read once the cards stand still, and again only when they show something new.
        let Some(full) = tauri::async_runtime::spawn_blocking(move || gamecap::grab(&g, 0, 0, g.width, g.height)).await.ok().and_then(|r| r.ok()) else { continue };
        let print = fingerprint(&full);
        let still = !moving.is_empty() && !changed(&print, &moving, 8);
        moving = print.clone();
        if !still || (!read.is_empty() && !changed(&print, &read, 50)) {
            continue;
        }
        read = print;
        let r = reader.clone();
        match tauri::async_runtime::spawn_blocking(move || read_picture(r.engine(), &full, "scan", false)).await {
            Ok(Ok(Some(got))) => save(&app, got),
            Ok(Err(e)) => diag::warn("foundry", &e),
            _ => {}
        }
    }
}

// ---------------------------------------------------------------- commands

/// Starts or stops looking for the Foundry. The Chase tab turns it on while something crafted is
/// chased and the Inventory tab's Watch is on.
#[tauri::command]
pub fn foundry_watch(app: tauri::AppHandle, state: tauri::State<'_, FoundryState>, enabled: bool) -> bool {
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let can = crate::inventory::watch_note().is_none();
    if enabled && can {
        tauri::async_runtime::spawn(watch(app, generation));
        diag::info("foundry", "watching for the Foundry");
    }
    enabled && can
}

#[tauri::command]
pub fn foundry_items(app: tauri::AppHandle) -> Vec<Seen> {
    with_db(&app, |db| db.values().cloned().collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(text: &str, left: f32, top: f32) -> Word {
        Word { text: text.into(), left, right: left + text.len() as f32 * 14.0, top, bottom: top + 24.0 }
    }

    #[test]
    fn reads_figures() {
        assert_eq!(fraction("908,673/3,250"), Some((908673, 3250)));
        assert_eq!(fraction("6/3 ✓"), Some((6, 3)));
        assert_eq!(fraction("50/100"), Some((50, 100)));
        assert_eq!(fraction("152/1 v"), Some((152, 1)));
        assert_eq!(fraction("12 HOURS"), None);
        assert_eq!(blueprints_left("1 BLUEPRINT LEFT"), Some(1));
        assert_eq!(blueprints_left("6 BLUEPRINTS LEFT"), Some(6));
        assert!(is_foundry_title(&["FOUNDRY".into()]));
    }

    /// The layout of the Foundry's Warframe tab: two columns of cards, a title, two rows of two
    /// figures, then the bar with "1 BLUEPRINT LEFT" (from a real 2397 wide screenshot).
    #[test]
    fn reads_cards() {
        let words = vec![
            w("BARUUK", 1484.0, 222.0),
            w("1/1", 1570.0, 330.0),
            w("0/1", 1964.0, 330.0),
            w("0/1", 1570.0, 384.0),
            w("152/1", 1964.0, 384.0),
            w("1", 1608.0, 424.0),
            w("BLUEPRINT", 1630.0, 424.0),
            w("LEFT", 1780.0, 424.0),
            w("BARUUK", 347.0, 550.0),
            w("CHASSIS", 450.0, 550.0),
            w("6/3", 432.0, 616.0),
            w("908,673/3,250", 828.0, 616.0),
            w("50/100", 432.0, 672.0),
            w("6/5", 828.0, 672.0),
            w("1", 470.0, 724.0),
            w("BLUEPRINT", 490.0, 724.0),
            w("LEFT", 640.0, 724.0),
            w("BARUUK", 1484.0, 550.0),
            w("SYSTEMS", 1590.0, 550.0),
            w("16/3", 1570.0, 616.0),
            w("894,215/2,500", 1964.0, 616.0),
            w("4/10", 1570.0, 672.0),
            w("6/5", 1964.0, 672.0),
        ];
        let got: BTreeMap<String, (String, u32)> = parse(&words, 2397.0, 1, "scan").into_iter().map(|s| (s.name, (s.kind, s.count))).collect();
        let c = |n: &str| got.get(n).map(|(k, c)| (k.as_str(), *c));
        assert_eq!(c("Baruuk Blueprint"), Some(("blueprint", 1)));
        assert_eq!(c("Baruuk Neuroptics"), Some(("component", 1)));
        assert_eq!(c("Baruuk Chassis"), Some(("component", 0)));
        assert_eq!(c("Orokin Cell"), Some(("resource", 152)));
        assert_eq!(c("Baruuk Chassis Blueprint"), Some(("blueprint", 1)));
        assert_eq!(c("Vega Toroid"), Some(("resource", 6)));
        assert_eq!(c("Salvage"), Some(("resource", 908673)));
        assert_eq!(c("Hespazym Alloy"), Some(("resource", 50)));
        assert_eq!(c("Calda Toroid"), Some(("resource", 16)));
        assert_eq!(c("Tromyzon Entroplasma"), Some(("resource", 4)));
        assert_eq!(c("Radiant Zodian"), Some(("resource", 6)));
    }

    /// The real screenshot, with the real OCR: FOUNDRY_SAMPLE=path RELIC_MODELS=dir cargo test.
    #[test]
    fn reads_the_sample_screenshot() {
        let (Ok(file), Ok(models)) = (std::env::var("FOUNDRY_SAMPLE"), std::env::var("RELIC_MODELS")) else { return };
        let models = std::path::Path::new(&models);
        let reader = crate::relic_ocr::Reader::load(&models.join("text-detection.onnx"), &models.join("text-recognition.onnx")).unwrap();
        let img = image::open(file).unwrap().into_rgb8();
        let got = read_picture(reader.engine(), &img, "screenshot", true).unwrap().expect("the Foundry title");
        for s in &got {
            println!("{} ({}) = {}", s.name, s.kind, s.count);
        }
        let c = |n: &str| got.iter().find(|s| s.name == n).map(|s| s.count);
        assert_eq!(c("Baruuk Blueprint"), Some(1));
        assert_eq!(c("Baruuk Neuroptics"), Some(1));
        assert_eq!(c("Vega Toroid"), Some(6));
        assert_eq!(c("Hespazym Alloy"), Some(50));
        assert_eq!(c("Tromyzon Entroplasma"), Some(4));
        assert_eq!(c("Caliban Neuroptics Blueprint"), Some(6));
    }
}
