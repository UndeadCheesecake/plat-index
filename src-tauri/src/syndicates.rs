//! Syndicate rank and standing for the Chase tab, read from the game's Syndicates screen.
//!
//! The screen is Profile > Syndicates: its title band reads "S Y N D I C A T E S", the tab's name
//! sits under the title ("PRIMARY" for the six factions), and a row of icons switches tabs. Each
//! card shows the syndicate's emblem, a rank diamond and "standing/most" ("32,699/132,000",
//! "-11,488/-44,000" below zero), but no name. So:
//! - the most says the rank: 132,000 is rank 5, -44,000 is rank -2;
//! - the emblem above the figures says which syndicate it is, matched by outline against
//!   src/data/sigils.json (scripts/sigils.py), each emblem to one card;
//! - a tab that names one syndicate gives that name to its one card.
//!
//! Every figure is read a second time from a sharper, larger crop (red figures on the dark
//! cards are easy to misread), and kept only when two reads agree. The figures are checked against
//! the rank limits, so a misread is left out rather than saved. "Daily Standing Cap, N Remaining"
//! is kept with the tab. The player can always type rank and standing in by hand on the Chase tab.
//!
//! Only pictures are read: the app never touches the game, its memory, its files or its traffic.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::inventory_ocr::Word;
use crate::relic_ocr::normalize;
use image::RgbImage;
use crate::{diag, now_ms};

const DB_FILE: &str = "syndicates.json";

#[derive(Deserialize, Clone, Debug)]
pub struct SyndicateDef {
    pub id: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub ranks: Vec<String>,
    pub max: Vec<u32>,
    #[serde(default, rename = "negRanks")]
    pub neg_ranks: Vec<String>,
}

/// src/data/syndicates.json, shared with the Chase tab.
pub fn defs() -> &'static [SyndicateDef] {
    static DEFS: std::sync::OnceLock<Vec<SyndicateDef>> = std::sync::OnceLock::new();
    DEFS.get_or_init(|| serde_json::from_str(include_str!("../../src/data/syndicates.json")).expect("syndicates.json is valid"))
}

/// One syndicate as last read.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Standing {
    pub id: String,
    /// Below zero for a faction syndicate that dislikes the player (-1, -2).
    pub rank: i32,
    pub standing: i32,
    pub max: i32,
    pub at: u64,
    /// "scan" or "screenshot".
    pub source: String,
}

/// What one tab of the Syndicates screen showed.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TabRead {
    /// The tab's name as the game shows it ("PRIMARY"), upper case.
    pub name: String,
    pub at: u64,
    /// "Daily Standing Cap: N Remaining".
    pub cap_left: Option<u32>,
    /// The syndicates read on it.
    pub ids: Vec<String>,
    /// Cards whose figures were read but whose syndicate could not be told.
    pub unknown: u32,
}

/// One picture of the Syndicates screen, read.
#[derive(Clone, Debug, Default)]
pub struct Screen {
    pub tab: Option<String>,
    pub cap_left: Option<u32>,
    pub standings: Vec<Standing>,
    pub unknown: u32,
}

/// True when the title band names the Syndicates screen.
pub fn is_syndicates_title(lines: &[String]) -> bool {
    lines.iter().any(|l| normalize(l).replace(' ', "").contains("SYNDICATE"))
}

/// The most standing at each rank, rank 0 first.
const LIMITS: [i32; 6] = [5000, 22000, 44000, 70000, 99000, 132000];

/// "32,699/132,000", "-11,488/-44,000" or "12.345 / 44.000" in a text, with any junk before it:
/// the two numbers and how many characters of junk came first.
fn figures(text: &str) -> Option<(i32, i32, usize)> {
    let t: Vec<char> = text.chars().map(|c| if c == 'O' || c == 'o' { '0' } else { c }).filter(|c| *c != ' ').collect();
    let slash = t.iter().position(|c| *c == '/')?;
    let num = |part: &[char]| -> Option<i32> {
        let s: String = part.iter().collect();
        let groups: Vec<&str> = s.split([',', '.']).collect();
        if groups.iter().any(|g| g.is_empty() || !g.chars().all(|c| c.is_ascii_digit())) {
            return None;
        }
        if groups.len() > 1 && (groups[0].len() > 3 || groups[1..].iter().any(|g| g.len() != 3)) {
            return None;
        }
        let digits: String = groups.concat();
        if digits.len() > 6 {
            return None;
        }
        digits.parse().ok()
    };
    // Left of the slash: digits and separators back to the first thing that isn't.
    let mut a = slash;
    while a > 0 && (t[a - 1].is_ascii_digit() || t[a - 1] == ',' || t[a - 1] == '.') {
        a -= 1;
    }
    let neg_a = a > 0 && t[a - 1] == '-';
    let have = num(&t[a..slash])?;
    let mut start = if neg_a { a - 1 } else { a };
    while start > 0 && t[start - 1] == '-' {
        start -= 1;
    }
    let mut b = slash + 1;
    let neg_b = t.get(b) == Some(&'-');
    if neg_b {
        b += 1;
    }
    let mut e = b;
    while e < t.len() && (t[e].is_ascii_digit() || t[e] == ',' || t[e] == '.') {
        e += 1;
    }
    let most = num(&t[b..e])?;
    Some((if neg_a { -have } else { have }, if neg_b { -most } else { most }, start))
}

/// Standing and most made to agree, and the rank the most says.
/// A minus the OCR lost on the standing is put back when the most is below zero.
fn ranked(standing: i32, max: i32) -> Option<(i32, i32, i32)> {
    let i = LIMITS.iter().position(|l| *l == max.abs())? as i32;
    if max < 0 {
        // Rank 0 counts down to -5,000 too, but the game shows it as x/5,000.
        if i == 0 {
            return None;
        }
        let s = -standing.abs();
        return (s >= max).then_some((-i, s, max));
    }
    if standing < 0 && i != 0 {
        return None;
    }
    (standing <= max && standing >= -LIMITS[0]).then_some((i, standing, max))
}

/// A card: its figures and where they are.
#[derive(Clone, Debug, PartialEq)]
struct Card {
    rank: i32,
    standing: i32,
    max: i32,
    /// False when the first read's standing didn't fit its most: the second read decides.
    sure: bool,
    cx: f32,
    cy: f32,
    h: f32,
    /// The word's box, for the second read.
    left: f32,
    right: f32,
    top: f32,
    bottom: f32,
}

/// Every "standing/most" on the screen that fits a rank.
fn cards(words: &[Word]) -> Vec<Card> {
    let mut out = Vec::new();
    for (i, w) in words.iter().enumerate() {
        if !w.text.contains('/') {
            continue;
        }
        let h = (w.bottom - w.top).max(1.0);
        // "32,699" "/" "132,000" can come as three words: take the neighbours on the row.
        let mut row: Vec<&Word> = words
            .iter()
            .enumerate()
            .filter(|(j, x)| *j == i || (((x.top + x.bottom) - (w.top + w.bottom)).abs() < h && x.right > w.left - h * 6.0 && x.left < w.right + h * 6.0))
            .map(|(_, x)| x)
            .collect();
        row.sort_by(|a, b| a.left.total_cmp(&b.left));
        let read = figures(&w.text).map(|f| (f, w.left, w.right, w.text.chars().count())).or_else(|| {
            let text: String = row.iter().map(|x| x.text.as_str()).collect::<Vec<_>>().join(" ");
            figures(&text).map(|f| (f, row[0].left, row[row.len() - 1].right, text.chars().count()))
        });
        let Some(((s, m, junk), left, right, len)) = read else { continue };
        // A standing that doesn't fit is often a misread "-1" ("71,488/-44,000"): the most still
        // says there is a card here, and the second read has to get the standing.
        let (rank, standing, max, sure) = match ranked(s, m) {
            Some((r, st, mx)) => (r, st, mx, true),
            None => match ranked(0, m) {
                Some((r, _, mx)) => (r, 0, mx, false),
                None => continue,
            },
        };
        // Junk before the figures (an icon read as "$") moves the left edge.
        let left = left + (right - left) * junk as f32 / len.max(1) as f32;
        let c = Card { rank, standing, max, sure, cx: (left + right) / 2.0, cy: (w.top + w.bottom) / 2.0, h, left, right, top: w.top, bottom: w.bottom };
        if !out.iter().any(|o: &Card| (o.cx - c.cx).abs() < h * 2.0 && (o.cy - c.cy).abs() < h) {
            out.push(c);
        }
    }
    // All cards use one size of figures; an icon read with them makes a box taller, so the
    // middle height stands for all (the emblem box is measured in it).
    let mut hs: Vec<f32> = out.iter().map(|c| c.h).collect();
    hs.sort_by(|a, b| a.total_cmp(b));
    if let Some(mid) = hs.get(hs.len() / 2).copied() {
        for c in &mut out {
            c.h = c.h.min(mid);
        }
    }
    out
}

/// The tab's name under the title, and "N Remaining" of the daily cap.
fn screen_text(words: &[Word]) -> (Option<String>, Option<u32>) {
    let title = words.iter().filter(|w| normalize(&w.text).replace(' ', "").contains("SYNDICATE")).min_by(|a, b| a.top.total_cmp(&b.top));
    let tab = title.and_then(|t| {
        let th = (t.bottom - t.top).max(1.0);
        let mut below: Vec<&Word> = words
            .iter()
            .filter(|w| w.top > t.bottom - th * 0.2 && w.top < t.bottom + th * 2.0 && w.left < t.right + th * 4.0 && w.text.chars().filter(|c| c.is_alphabetic()).count() >= 3)
            .collect();
        below.sort_by(|a, b| a.top.total_cmp(&b.top).then(a.left.total_cmp(&b.left)));
        let first = below.first()?;
        let row: Vec<&str> = below.iter().filter(|w| (w.top - first.top).abs() < (first.bottom - first.top) * 0.5).map(|w| w.text.as_str()).collect();
        let name = normalize(&row.join(" "));
        (!name.is_empty()).then_some(name)
    });
    let cap = words.iter().find(|w| normalize(&w.text).starts_with("REMAINING")).and_then(|r| {
        let h = (r.bottom - r.top).max(1.0);
        words
            .iter()
            .filter(|w| w.right <= r.left + h * 0.5 && w.right > r.left - h * 6.0 && w.bottom > r.top - h && w.top < r.bottom)
            .filter_map(|w| {
                let t: String = w.text.chars().map(|c| if c == 'O' || c == 'o' { '0' } else { c }).collect();
                let digits: String = t.chars().filter(|c| c.is_ascii_digit()).collect();
                let clean = t.chars().all(|c| c.is_ascii_digit() || c == ',' || c == '.' || c == '-');
                (clean && !digits.is_empty() && digits.len() <= 6).then(|| (w.right, digits.parse::<u32>().ok()))
            })
            .max_by(|a, b| a.0.total_cmp(&b.0))
            .and_then(|(_, n)| n)
    });
    (tab, cap)
}

// ---------------------------------------------------------------- emblems

const N: usize = 32;
type Mask = [u32; N];

/// src/data/sigils.json: each syndicate's emblem outline, 32 rows of 32 bits.
fn sigils() -> &'static [(String, Mask)] {
    static S: std::sync::OnceLock<Vec<(String, Mask)>> = std::sync::OnceLock::new();
    S.get_or_init(|| {
        let raw: BTreeMap<String, Vec<String>> = serde_json::from_str(include_str!("../../src/data/sigils.json")).expect("sigils.json is valid");
        raw.into_iter()
            .map(|(id, rows)| {
                let mut m = [0u32; N];
                for (i, r) in rows.iter().take(N).enumerate() {
                    m[i] = u32::from_str_radix(r, 16).unwrap_or(0);
                }
                (id, m)
            })
            .collect()
    })
}

fn count(m: &Mask) -> u32 {
    m.iter().map(|r| r.count_ones()).sum()
}

/// Grown by one pixel each way.
fn grow(m: &Mask) -> Mask {
    let mut o = [0u32; N];
    for y in 0..N {
        let r = m[y] | m[y] << 1 | m[y] >> 1;
        o[y] |= r;
        if y > 0 {
            o[y - 1] |= r;
        }
        if y + 1 < N {
            o[y + 1] |= r;
        }
    }
    o
}

/// How alike two outlines are, a pixel out of place forgiven: 1 is the same.
fn likeness(a: &Mask, b: &Mask) -> f32 {
    let (ga, gb) = (grow(a), grow(b));
    let (na, nb) = (count(a), count(b));
    if na == 0 || nb == 0 {
        return 0.0;
    }
    let ab: u32 = (0..N).map(|y| (a[y] & gb[y]).count_ones()).sum();
    let ba: u32 = (0..N).map(|y| (b[y] & ga[y]).count_ones()).sum();
    0.5 * (ab as f32 / na as f32 + ba as f32 / nb as f32)
}

fn otsu(px: &[u8]) -> u8 {
    let mut hist = [0f64; 256];
    for p in px {
        hist[*p as usize] += 1.0;
    }
    let total = px.len() as f64;
    let sum: f64 = (0..256).map(|i| i as f64 * hist[i]).sum();
    let (mut wb, mut sb, mut best, mut th) = (0.0, 0.0, 0.0, 0u8);
    for t in 0..256 {
        wb += hist[t];
        if wb == 0.0 {
            continue;
        }
        let wf = total - wb;
        if wf == 0.0 {
            break;
        }
        sb += t as f64 * hist[t];
        let (mb, mf) = (sb / wb, (sum - sb) / wf);
        let v = wb * wf * (mb - mf) * (mb - mf);
        if v > best {
            best = v;
            th = t as u8;
        }
    }
    th
}

/// The emblem above a card's figures, as an outline: the bright part of the box over the figures
/// (the rank diamond's corner left out), cropped to its size, made square and scaled to 32 x 32.
fn emblem(img: &RgbImage, c: &Card) -> Mask {
    let h = c.h;
    let x0 = (c.cx - 5.5 * h).max(0.0) as u32;
    let x1 = ((c.cx + 5.5 * h) as u32).min(img.width());
    let y0 = (c.cy - 9.8 * h).max(0.0) as u32;
    let y1 = ((c.cy - 0.9 * h).max(0.0) as u32).min(img.height());
    if x1 <= x0 + 4 || y1 <= y0 + 4 {
        return [0; N];
    }
    let (w, hh) = ((x1 - x0) as usize, (y1 - y0) as usize);
    let mut lum = vec![0u8; w * hh];
    for y in 0..hh {
        for x in 0..w {
            let p = img.get_pixel(x0 + x as u32, y0 + y as u32).0;
            lum[y * w + x] = (p[0] as f32 * 0.3 + p[1] as f32 * 0.59 + p[2] as f32 * 0.11).min(255.0) as u8;
        }
    }
    let th = otsu(&lum);
    let mut on = vec![false; w * hh];
    let (mut bx0, mut bx1, mut by0, mut by1) = (usize::MAX, 0, usize::MAX, 0);
    for y in 0..hh {
        for x in 0..w {
            let (ax, ay) = ((x0 as usize + x) as f32, (y0 as usize + y) as f32);
            if ax < c.cx - 3.0 * h && ay < c.cy - 7.3 * h {
                continue;
            }
            if lum[y * w + x] > th {
                on[y * w + x] = true;
                bx0 = bx0.min(x);
                bx1 = bx1.max(x);
                by0 = by0.min(y);
                by1 = by1.max(y);
            }
        }
    }
    if bx0 == usize::MAX {
        return [0; N];
    }
    let (bw, bh) = (bx1 - bx0 + 1, by1 - by0 + 1);
    let side = bw.max(bh) as f32;
    let (ox, oy) = (bx0 as f32 - (side - bw as f32) / 2.0, by0 as f32 - (side - bh as f32) / 2.0);
    let mut m = [0u32; N];
    let cell = side / N as f32;
    for gy in 0..N {
        for gx in 0..N {
            // The share of the cell that is bright.
            let (sx, sy) = (ox + gx as f32 * cell, oy + gy as f32 * cell);
            let (mut n, mut lit) = (0u32, 0u32);
            let steps = (cell.ceil() as usize).clamp(1, 8);
            for iy in 0..steps {
                for ix in 0..steps {
                    let px = sx + (ix as f32 + 0.5) * cell / steps as f32;
                    let py = sy + (iy as f32 + 0.5) * cell / steps as f32;
                    n += 1;
                    if px >= 0.0 && py >= 0.0 && (px as usize) < w && (py as usize) < hh && on[py as usize * w + px as usize] {
                        lit += 1;
                    }
                }
            }
            if lit * 5 >= n * 2 {
                m[gy] |= 1 << (N - 1 - gx);
            }
        }
    }
    m
}

/// Which syndicate each card is. A tab named for one syndicate names its one card; otherwise the
/// emblems are matched, the best pairs first and each emblem to one card.
fn identify(masks: &[Mask], tab: Option<&str>, defs: &[SyndicateDef]) -> Vec<Option<String>> {
    if let Some(tab) = tab {
        let key = tab.replace(' ', "");
        let named = defs.iter().find(|d| d.aliases.iter().chain(std::iter::once(&d.name)).any(|a| normalize(a).replace(' ', "") == key));
        if let (Some(d), 1) = (named, masks.len()) {
            return vec![Some(d.id.clone())];
        }
    }
    let sig = sigils();
    let mut pairs: Vec<(f32, usize, usize)> = Vec::new();
    for (ci, m) in masks.iter().enumerate() {
        for (si, (_, s)) in sig.iter().enumerate() {
            let l = likeness(m, s);
            // The right emblem scores 0.87 to 1 on the sample, others up to 0.88 and lose to their own.
            if l >= 0.85 {
                pairs.push((l, ci, si));
            }
        }
    }
    pairs.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut out = vec![None; masks.len()];
    let mut used = vec![false; sig.len()];
    for (_, ci, si) in pairs {
        if out[ci].is_none() && !used[si] {
            used[si] = true;
            out[ci] = Some(sig[si].0.clone());
        }
    }
    out
}

/// The card's figures read again from a crop made sharper (the brightest of red, green and blue,
/// so red figures come out white) and larger. Kept when two of the reads agree.
fn reread(engine: &crate::ocr::Engine, img: &RgbImage, c: &Card) -> Option<(i32, i32, i32)> {
    let h = c.bottom - c.top;
    let x0 = (c.left - h * 2.0).max(0.0) as u32;
    let y0 = (c.top - h * 0.5).max(0.0) as u32;
    let x1 = ((c.right + h) as u32).min(img.width());
    let y1 = ((c.bottom + h * 0.5) as u32).min(img.height());
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    let mut crop = image::imageops::crop_imm(img, x0, y0, x1 - x0, y1 - y0).to_image();
    for p in crop.pixels_mut() {
        let v = p.0[0].max(p.0[1]).max(p.0[2]);
        *p = image::Rgb([v, v, v]);
    }
    let at = |k: u32| -> Option<(i32, i32, i32)> {
        let big = image::imageops::resize(&crop, crop.width() * k, crop.height() * k, image::imageops::FilterType::CatmullRom);
        let words = crate::inventory_ocr::read_words(engine, &big).ok()?;
        let text: String = words.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
        figures(&text).and_then(|(s, m, _)| ranked(s, m))
    };
    let first = c.sure.then_some((c.rank, c.standing, c.max));
    let two = at(2);
    if two.is_some() && two == first {
        return two;
    }
    let three = at(3);
    if three.is_some() && (three == two || three == first) {
        return three;
    }
    None
}

/// Reads a whole picture of the Syndicates screen with the OCR.
pub fn read_picture(engine: &crate::ocr::Engine, img: &RgbImage, source: &str) -> Result<Screen, String> {
    let words = crate::inventory_ocr::read_words(engine, img)?;
    let (tab, cap_left) = screen_text(&words);
    let mut found = cards(&words);
    found.retain_mut(|c| match reread(engine, img, c) {
        Some((rank, standing, max)) => {
            (c.rank, c.standing, c.max, c.sure) = (rank, standing, max, true);
            true
        }
        None => false,
    });
    let masks: Vec<Mask> = found.iter().map(|c| emblem(img, c)).collect();
    let ids = identify(&masks, tab.as_deref(), defs());
    Ok(assemble(&found, &ids, tab, cap_left, now_ms(), source))
}

fn assemble(found: &[Card], ids: &[Option<String>], tab: Option<String>, cap_left: Option<u32>, now: u64, source: &str) -> Screen {
    let mut out = Screen { tab, cap_left, ..Default::default() };
    for (c, id) in found.iter().zip(ids) {
        let Some(id) = id else {
            out.unknown += 1;
            continue;
        };
        let Some(d) = defs().iter().find(|d| d.id == *id) else { continue };
        // Necraloid has fewer ranks than the others.
        if c.rank >= d.ranks.len() as i32 || (c.rank < 0 && (-c.rank) as usize > d.neg_ranks.len()) {
            out.unknown += 1;
            continue;
        }
        out.standings.push(Standing { id: id.clone(), rank: c.rank, standing: c.standing, max: c.max, at: now, source: source.into() });
    }
    out
}

// ---------------------------------------------------------------- saved readings

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Saved {
    #[serde(default)]
    standings: BTreeMap<String, Standing>,
    #[serde(default)]
    tabs: BTreeMap<String, TabRead>,
}

/// What the window gets: every syndicate and every tab read so far.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Readings {
    pub standings: Vec<Standing>,
    pub tabs: Vec<TabRead>,
}

#[derive(Default)]
pub struct SyndicateState {
    db: Mutex<Option<Saved>>,
}

fn db_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(DB_FILE))
}

/// The file, or 0.9.7's (a plain map of standings).
fn load(bytes: &[u8]) -> Saved {
    #[derive(Deserialize)]
    struct Old {
        id: String,
        rank: i32,
        standing: i64,
        max: i64,
        at: u64,
        source: String,
    }
    if let Ok(s) = serde_json::from_slice::<Saved>(bytes) {
        if !s.standings.is_empty() || !s.tabs.is_empty() {
            return s;
        }
    }
    let old: BTreeMap<String, Old> = serde_json::from_slice(bytes).unwrap_or_default();
    Saved {
        standings: old
            .into_iter()
            .map(|(k, o)| (k, Standing { id: o.id, rank: o.rank, standing: o.standing as i32, max: o.max as i32, at: o.at, source: o.source }))
            .collect(),
        tabs: BTreeMap::new(),
    }
}

fn with_db<T>(app: &tauri::AppHandle, f: impl FnOnce(&mut Saved) -> T) -> T {
    let state = app.state::<SyndicateState>();
    let mut db = state.db.lock().unwrap();
    if db.is_none() {
        *db = Some(db_path(app).and_then(|p| std::fs::read(p).ok()).map(|b| load(&b)).unwrap_or_default());
    }
    f(db.as_mut().expect("loaded above"))
}

fn readings(db: &Saved) -> Readings {
    Readings { standings: db.standings.values().cloned().collect(), tabs: db.tabs.values().cloned().collect() }
}

/// Saves what a picture of the Syndicates screen showed and tells the window.
pub fn save(app: &tauri::AppHandle, read: Screen) {
    if read.standings.is_empty() && read.unknown == 0 {
        diag::info("syndicates", "Syndicates screen: no standing read");
        return;
    }
    diag::info(
        "syndicates",
        &format!("Syndicates screen, tab {}: {} read, {} not told apart", read.tab.as_deref().unwrap_or("?"), read.standings.len(), read.unknown),
    );
    let all = with_db(app, |db| {
        let at = read.standings.first().map(|s| s.at).unwrap_or_else(now_ms);
        if let Some(name) = &read.tab {
            db.tabs.insert(
                name.clone(),
                TabRead { name: name.clone(), at, cap_left: read.cap_left, ids: read.standings.iter().map(|s| s.id.clone()).collect(), unknown: read.unknown },
            );
        }
        for s in read.standings {
            db.standings.insert(s.id.clone(), s);
        }
        if let (Some(path), Ok(bytes)) = (db_path(app), serde_json::to_vec(&*db)) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, bytes).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
        readings(db)
    });
    let _ = app.emit("syndicate-standing", &all);
}

#[tauri::command]
pub fn syndicate_standings(app: tauri::AppHandle) -> Readings {
    with_db(&app, |db| readings(db))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(text: &str, left: f32, top: f32) -> Word {
        let width = text.len() as f32 * 11.0;
        Word { text: text.into(), left, right: left + width, top, bottom: top + 20.0 }
    }

    #[test]
    fn reads_figures() {
        assert_eq!(figures("31,200 / 44,000"), Some((31200, 44000, 0)));
        assert_eq!(figures("9.800/22.000"), Some((9800, 22000, 0)));
        assert_eq!(figures("$32,699/132,000"), Some((32699, 132000, 1)));
        assert_eq!(figures("-11,488/-44,000"), Some((-11488, -44000, 0)));
        assert_eq!(figures("E-44,000/-44,000"), Some((-44000, -44000, 1)));
        assert_eq!(figures("--11,488/-44,000"), Some((-11488, -44000, 0)));
        assert_eq!(figures("1,23/44,000"), None);
        assert_eq!(figures("no figures here"), None);
    }

    #[test]
    fn the_most_says_the_rank() {
        assert_eq!(ranked(32699, 132000), Some((5, 32699, 132000)));
        assert_eq!(ranked(-11488, -44000), Some((-2, -11488, -44000)));
        // A lost minus is put back.
        assert_eq!(ranked(44000, -44000), Some((-2, -44000, -44000)));
        assert_eq!(ranked(-3000, -22000), Some((-1, -3000, -22000)));
        assert_eq!(ranked(-1200, 5000), Some((0, -1200, 5000)));
        // Over the most, or a most that isn't a rank limit: a misread.
        assert_eq!(ranked(71488, -44000), None);
        assert_eq!(ranked(140000, 132000), None);
        assert_eq!(ranked(1000, 50000), None);
    }

    #[test]
    fn reads_cards_tab_and_cap() {
        let words = vec![
            w("SYNDICATES", 169.0, 30.0),
            w("PRIMARY", 39.0, 70.0),
            w("$32,699/132,000", 103.0, 549.0),
            w("67,340", 532.0, 554.0),
            w("/", 600.0, 554.0),
            w("132,000", 612.0, 554.0),
            w("-11,488/-44,000", 932.0, 949.0),
            w("71.488/-44,000", 932.0, 1300.0),
            w("Daily", 155.0, 1048.0),
            w("0", 120.0, 1080.0),
            w("Remaining", 183.0, 1082.0),
            w("(4h)", 300.0, 1082.0),
        ];
        let got: Vec<(i32, i32, i32, bool)> = cards(&words).iter().map(|c| (c.rank, c.standing, c.max, c.sure)).collect();
        assert_eq!(got, vec![(5, 32699, 132000, true), (5, 67340, 132000, true), (-2, -11488, -44000, true), (-2, 0, -44000, false)]);
        assert_eq!(screen_text(&words), (Some("PRIMARY".into()), Some(0)));
    }

    #[test]
    fn matches_emblems_one_to_one() {
        let sig = sigils();
        let at = |id: &str| sig.iter().find(|(i, _)| i == id).unwrap().1;
        // Each faction's own outline finds it, wherever the cards come.
        let masks = vec![at("veil"), at("steel"), at("loka")];
        assert_eq!(identify(&masks, Some("PRIMARY"), defs()), vec![Some("veil".into()), Some("steel".into()), Some("loka".into())]);
        // A blank card is no one.
        assert_eq!(identify(&[[0; N]], None, defs()), vec![None]);
        // A tab named for one syndicate names its card.
        assert_eq!(identify(&[[0; N]], Some("OSTRON"), defs()), vec![Some("ostron".into())]);
        assert!(likeness(&at("steel"), &at("steel")) > 0.99);
    }

    #[test]
    fn knows_the_title() {
        assert!(is_syndicates_title(&["S Y N D I C A T E S".into()]));
        assert!(is_syndicates_title(&["T+ SYNDICATES".into()]));
        assert!(!is_syndicates_title(&["T+ INVENTORY/SELL".into()]));
    }

    #[test]
    fn reads_0_9_7_files() {
        let old = br#"{"ostron":{"id":"ostron","rank":3,"standing":31200,"max":70000,"at":5,"source":"scan"}}"#;
        let s = load(old);
        assert_eq!(s.standings["ostron"].standing, 31200);
        let new = serde_json::to_vec(&s).unwrap();
        assert_eq!(load(&new).standings["ostron"].rank, 3);
    }

    /// SYNDICATES_SAMPLE=path/to/profile-syndicates.png with RELIC_MODELS: the Primary tab.
    #[test]
    fn reads_the_sample_screenshot() {
        let (Ok(file), Ok(models)) = (std::env::var("SYNDICATES_SAMPLE"), std::env::var("RELIC_MODELS")) else { return };
        let models = std::path::Path::new(&models);
        let reader = crate::relic_ocr::Reader::load(&models.join("text-detection.onnx"), &models.join("text-recognition.onnx")).unwrap();
        let img = image::open(file).unwrap().into_rgb8();
        let got = read_picture(reader.engine(), &img, "screenshot").unwrap();
        for s in &got.standings {
            println!("{} rank {} {}/{}", s.id, s.rank, s.standing, s.max);
        }
        println!("tab {:?} cap {:?} unknown {}", got.tab, got.cap_left, got.unknown);
        let by = |id: &str| got.standings.iter().find(|s| s.id == id).map(|s| (s.rank, s.standing, s.max));
        assert_eq!(got.tab.as_deref(), Some("PRIMARY"));
        assert_eq!(got.cap_left, Some(0));
        assert_eq!(by("loka"), Some((5, 32699, 132000)));
        assert_eq!(by("veil"), Some((5, 67340, 132000)));
        assert_eq!(by("perrin"), Some((5, 33765, 132000)));
        assert_eq!(by("hexis"), Some((-2, -44000, -44000)));
        assert_eq!(by("suda"), Some((-2, -44000, -44000)));
        assert_eq!(by("steel"), Some((-2, -11488, -44000)));
        assert_eq!(got.unknown, 0);
    }
}
