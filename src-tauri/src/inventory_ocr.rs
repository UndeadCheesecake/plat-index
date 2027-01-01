//! Reads item names and amounts off Warframe's inventory grids, for the Inventory tab.
//!
//! The screens it knows (measured on 2560x1440 screenshots; the interface scales with the
//! screen's height inside a 16:9 box, as on the relic reward screen):
//! - Inventory > Sell (from the Escape menu): six columns, scrolls up and down. The amount sits
//!   top-left behind a check mark ("✓ 3"); no badge means one. The header above the grid says
//!   which kind of item is shown (PRIME PARTS, MODS, ARCANES, RELICS, ...).
//! - Void Relics > Refinement and the Arcanes screen in the Orbiter: five columns, amounts as "x27".
//!
//! Names sit at the bottom of each tile, on one to three lines, with an arcane's rank diamonds
//! under them. The grid scrolls smoothly, so rows can stand anywhere: the columns are fixed, and
//! the rows are found from where the names are. Only whole tiles are read; a row cut off by the
//! top or bottom edge waits until it is scrolled into view.
//!
//! Nothing here touches the game: it only reads a picture of the screen.

use image::RgbImage;
use ocrs::TextItem;
use rten_imageproc::{BoundingRect, RectF, RotatedRect};
use serde::{Deserialize, Serialize};

use crate::ocr::Engine;
use crate::relic_ocr::{normalize, Candidate};

/// The lowest similarity (0..1) a tile's text needs to count as a match.
const MIN_SCORE: f32 = 0.75;

/// Which inventory screen a picture shows.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Screen {
    /// Inventory > Sell, from the Escape menu.
    Sell,
    /// Void Relics > Refinement in the Orbiter.
    Refinement,
    /// The Arcanes screen in the Orbiter.
    Arcanes,
    /// The Mods station: scrolls sideways and isn't read yet.
    ModsStation,
    /// The Arsenal's picker for a Warframe or a weapon: every tile is one you own, built.
    Arsenal,
}

/// What kind of items a screen lists; picks the names a tile is matched against.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    PrimePart,
    Mod,
    Arcane,
    Relic,
    /// Inventory > Sell > Resources (raw and refined, fish parts, gems).
    Resource,
    /// Inventory > Sell > Blueprints.
    Blueprint,
    /// Inventory > Sell > Components: built Warframe and weapon parts.
    Component,
    /// Any other filter of the Sell screen (All, Warframes, ...).
    Other,
}

/// A grid's geometry in 1080p units, left and top edges measured from the 16:9 box.
struct Layout {
    cols: usize,
    left: f32,
    pitch_x: f32,
    width: f32,
    height: f32,
    pitch_y: f32,
    /// The part of the screen the grid scrolls in.
    view_top: f32,
    view_bottom: f32,
    /// Where the amount is in a tile: left and right edges, top and bottom, from the tile's corner.
    count_box: (f32, f32, f32, f32),
    /// The middle of the scroll bar right of the grid, whose white handle shows how far down the
    /// list the page is.
    scroll_x: f32,
}

const SELL: Layout = Layout {
    cols: 6,
    left: 97.5,
    pitch_x: 206.25,
    width: 177.0,
    height: 177.0,
    pitch_y: 210.0,
    view_top: 198.0,
    view_bottom: 980.0,
    // Past the check mark, which the OCR reads as an O or a 0.
    // Wide enough for "914,549": a box only 50 wide cut big amounts after three digits.
    count_box: (32.0, 172.0, 1.0, 34.0),
    scroll_x: 1336.5,
};

const GRID5: Layout = Layout {
    cols: 5,
    left: 97.5,
    pitch_x: 216.0,
    width: 168.0,
    height: 168.0,
    pitch_y: 202.5,
    view_top: 198.0,
    view_bottom: 980.0,
    count_box: (2.0, 160.0, 1.0, 34.0),
    scroll_x: 1149.4,
};

/// The bottom edge of a tile is this far under its last line of text.
const TEXT_TO_BOTTOM: f32 = 7.5;
/// An arcane's rank diamonds: their middle this far above the tile's bottom edge, this far apart.
const DIAMOND_UP: f32 = 14.75;
const DIAMOND_PITCH: f32 = 20.6;

/// How much further down an arcane's text reaches with its rank diamonds than without.
const DIAMOND_LINE: f32 = 21.0;

/// What the parts of a picture that aren't text are painted over with.
const BADGE_PAPER: [u8; 3] = [24, 34, 44];

/// One tile as read from the screen.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Tile {
    /// What the OCR read as the name.
    pub text: String,
    /// The item it matched; None when nothing matched well enough.
    pub name: Option<String>,
    pub slug: Option<String>,
    pub ducats: Option<u32>,
    /// How sure the match is, 0..1.
    pub score: f32,
    /// How many the tile says (one when it shows no amount).
    pub count: u32,
    /// What the OCR read as the amount, when there was one.
    pub count_text: Option<String>,
    /// Filled rank diamonds, for arcanes.
    pub rank: Option<u32>,
    /// The tile in pixels of the picture.
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    /// Where the amount badge is, in pixels of the picture: x, y, width, height.
    #[serde(skip)]
    pub count_box: (f32, f32, f32, f32),
    /// The text read ends well above the tile's bottom: a line under it may have gone unread.
    #[serde(skip)]
    pub short: bool,
}

/// A read inventory page.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub screen: Screen,
    pub kind: Kind,
    pub tiles: Vec<Tile>,
    /// Tiles the page shows that could not be read or matched to an item.
    #[serde(skip)]
    pub missed: Vec<Missed>,
    /// The picture's size, so the overlay can place labels.
    pub width: u32,
    pub height: u32,
}

/// A tile that could not be read: what was made of its text, and where it is in the picture.
#[derive(Clone, Debug)]
pub struct Missed {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Missed {
    fn of(t: &Tile) -> Missed {
        Missed { text: t.text.clone(), x: t.x, y: t.y, w: t.w, h: t.h }
    }
}

/// A word or a run of words on one line, in pixels of the picture.
#[derive(Clone, Debug)]
pub struct Word {
    pub text: String,
    pub left: f32,
    pub right: f32,
    pub top: f32,
    pub bottom: f32,
}

/// Where the 16:9 interface box is in a picture, and its scale against 1080p.
#[derive(Clone, Copy, Debug)]
pub struct Frame {
    pub scale: f32,
    pub x0: f32,
    pub y0: f32,
}

impl Frame {
    pub fn of(w: u32, h: u32) -> Frame {
        let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
        Frame { scale, x0: (w as f32 - 1920.0 * scale) / 2.0, y0: (h as f32 - 1080.0 * scale) / 2.0 }
    }
    fn x(&self, u: f32) -> f32 {
        self.x0 + u * self.scale
    }
    fn y(&self, u: f32) -> f32 {
        self.y0 + u * self.scale
    }
}

/// The parts of the grid that show whether it moved: the left half of every column (the price
/// labels go in the right half), from the top of the grid to its bottom, in pixels.
pub fn still_area(screen: Screen, f: Frame) -> (Vec<(f32, f32)>, f32, f32) {
    if screen == Screen::ModsStation {
        // The cards' upper halves (names and amounts), card by card at the unscrolled places.
        let (vx, vy, _, vh) = mods_view();
        let cols = (0..MODS_COLS).map(|c| {
            let x = f.x(vx + c as f32 * MODS_PITCH_X);
            (x, x + MODS_CARD_W * f.scale)
        });
        return (cols.collect(), f.y(vy), f.y(vy + vh));
    }
    let lay = if screen == Screen::Sell { &SELL } else { &GRID5 };
    let cols = (0..lay.cols).map(|c| {
        let x = f.x(lay.left + c as f32 * lay.pitch_x);
        (x, x + lay.width * f.scale * 0.5)
    });
    (cols.collect(), f.y(lay.view_top), f.y(lay.view_bottom))
}

/// Where the scroll bar's white handle is, top and bottom in pixels: it moves whenever the list
/// does, even where a page scrolled by a row looks just like the one before (Void Relics: rows of
/// the same four relic pictures). None when no handle shows (a list too short to scroll).
pub fn scroll_handle(img: &RgbImage, screen: Screen) -> Option<(u32, u32)> {
    let f = Frame::of(img.width(), img.height());
    if screen == Screen::ModsStation {
        return mods_scroll_handle(img, f);
    }
    if screen == Screen::Arsenal {
        return None;
    }
    let lay = if screen == Screen::Sell { &SELL } else { &GRID5 };
    let x = f.x(lay.scroll_x);
    let xs: Vec<u32> = [-1.5f32, 0.0, 1.5].iter().map(|d| (x + d * f.scale).max(0.0) as u32).filter(|&x| x < img.width()).collect();
    if xs.is_empty() {
        return None;
    }
    let (y0, y1) = (f.y(lay.view_top - 10.0).max(0.0) as u32, (f.y(lay.view_bottom + 20.0) as u32).min(img.height()));
    let mut best: Option<(u32, u32)> = None;
    let mut run: Option<(u32, u32)> = None;
    for y in y0..y1 {
        let bright = xs.iter().all(|&x| img.get_pixel(x, y).0.iter().min().copied().unwrap_or(0) > 200);
        if bright {
            run = Some(run.map_or((y, y), |(t, _)| (t, y)));
        } else if let Some((t, b)) = run {
            // A short gap (the handle's grip lines) doesn't end it.
            if y > b + (6.0 * f.scale) as u32 {
                if best.is_none_or(|(bt, bb)| b - t > bb - bt) {
                    best = Some((t, b));
                }
                run = None;
            }
        }
    }
    if let Some((t, b)) = run {
        if best.is_none_or(|(bt, bb)| b - t > bb - bt) {
            best = Some((t, b));
        }
    }
    best.filter(|(t, b)| (b - t) as f32 >= 8.0 * f.scale)
}

/// The band at the top-left where the screen's title and the Sell screen's filter name are.
pub fn title_band(f: Frame) -> (u32, u32, u32, u32) {
    let (x0, y0) = (f.x(85.0).max(0.0), f.y(38.0).max(0.0));
    (x0 as u32, y0 as u32, (840.0 * f.scale) as u32, (106.0 * f.scale) as u32)
}

/// Which screen the title band shows, and the Sell screen's filter. `lines` come from
/// `title_band`, top to bottom.
pub fn screen_from_title(lines: &[String]) -> Option<(Screen, Kind)> {
    let all: Vec<String> = lines.iter().map(|l| normalize(l).replace(' ', "")).collect();
    let joined = all.join(" ");
    let has = |s: &str| joined.contains(s);
    let screen = if has("SELL") && (has("INVENT") || has("NVENTORY")) {
        Screen::Sell
    } else if has("RELICS") || has("REFIN") {
        Screen::Refinement
    } else if (has("INVENT") || has("NVENTORY")) && has("MODS") {
        Screen::ModsStation
    } else if has("ARCANES") {
        Screen::Arcanes
    } else {
        return None;
    };
    let kind = match screen {
        Screen::Refinement => Kind::Relic,
        Screen::Arcanes => Kind::Arcane,
        Screen::ModsStation => Kind::Mod,
        Screen::Arsenal => Kind::Component,
        Screen::Sell => {
            // The filter's name is the line under the title.
            let filter = all.iter().skip(1).find(|l| l.len() >= 3).cloned().unwrap_or_default();
            if filter.contains("PRIME") {
                Kind::PrimePart
            } else if filter.contains("ARCANE") {
                Kind::Arcane
            } else if filter.contains("RELIC") {
                Kind::Relic
            } else if filter.contains("MOD") {
                Kind::Mod
            } else if filter.contains("RESOURCE") {
                Kind::Resource
            } else if filter.contains("BLUEPRINT") {
                Kind::Blueprint
            } else if filter.contains("COMPONENT") {
                Kind::Component
            } else {
                Kind::Other
            }
        }
    };
    Some((screen, kind))
}

/// Reads an amount: "x27", "X|2", "3". The check mark is outside the box, but a stray O or a
/// bracket can come along.
pub fn parse_count(text: &str) -> Option<u32> {
    let mapped: String = text
        .chars()
        .map(|c| match c {
            '|' | 'l' | 'I' | ']' | '[' | '!' => '1',
            'O' | 'o' | 'D' | 'Q' => '0',
            'S' | 's' => '5',
            'B' => '8',
            'Z' | 'z' => '2',
            c => c,
        })
        .collect();
    // Drop a leading x and anything before it, then take the digits.
    let after_x = match mapped.rfind(['x', 'X']) {
        Some(i) => &mapped[i + 1..],
        None => mapped.as_str(),
    };
    let digits: String = after_x.chars().filter(|c| c.is_ascii_digit()).collect();
    let digits = digits.trim_start_matches('0');
    // Resources run to six or seven digits ("914,549" Salvage).
    if digits.is_empty() || digits.len() > 7 {
        return None;
    }
    digits.parse().ok().filter(|n| *n > 0)
}

/// True for a line that is only rank diamonds, which the OCR reads as O, 0, D, C and the like.
fn is_diamonds(text: &str) -> bool {
    let t: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    if !t.is_empty() && !t.chars().any(char::is_alphanumeric) {
        return true;
    }
    t.len() >= 2 && t.len() <= 7 && t.chars().all(|c| "O0oDQCcGUu".contains(c))
}

/// Which item kinds a tile on this page may be.
pub fn candidates_for(kind: Kind, all: &[(Candidate, Kind)]) -> Vec<&Candidate> {
    all.iter()
        .filter(|(_, k)| match kind {
            Kind::Other => true,
            // Prime parts and their blueprints are listed on these pages too, under their
            // warframe.market names.
            // The Sell screen's Resources filter lists the resources' blueprints too (Mutagen Mass
            // Blueprint, Voidrig Casing Blueprint), so these three pages take each other's names.
            Kind::Blueprint | Kind::Component | Kind::Resource => matches!(k, Kind::Blueprint | Kind::Component | Kind::Resource | Kind::PrimePart | Kind::Other),
            _ => *k == kind,
        })
        .map(|(c, _)| c)
        .collect()
}

/// Turns the words on the grid into tiles: names by column, rows snapped to the grid, amounts and
/// ranks by `rank_of`. Amounts are read afterwards by `read_counts`.
pub fn tiles_from_words(
    words: &[Word],
    f: Frame,
    screen: Screen,
    candidates: &[&Candidate],
    arcanes: bool,
    mut rank_of: impl FnMut(&Tile) -> Option<u32>,
) -> Vec<Tile> {
    let lay = match screen {
        Screen::Sell => &SELL,
        Screen::Refinement | Screen::Arcanes => &GRID5,
        Screen::ModsStation | Screen::Arsenal => return Vec::new(),
    };
    let s = f.scale;
    let col_left = |c: usize| f.x(lay.left + c as f32 * lay.pitch_x);
    let (view_top, view_bottom) = (f.y(lay.view_top), f.y(lay.view_bottom));
    // Name words, by the column their middle falls in.
    let mut cols: Vec<Vec<&Word>> = vec![Vec::new(); lay.cols];
    for w in words {
        let h = w.bottom - w.top;
        if h < 11.0 * s || h > 40.0 * s || w.top < view_top - 4.0 * s || w.bottom > view_bottom + 4.0 * s {
            continue;
        }
        let mid = (w.left + w.right) / 2.0;
        let Some(c) = (0..lay.cols).find(|&c| mid >= col_left(c) && mid <= col_left(c) + lay.width * s) else { continue };
        cols[c].push(w);
    }
    // In each column, words on the same line join; lines stacked closely make one tile's text.
    struct Group<'w> {
        col: usize,
        lines: Vec<(f32, f32, String)>,
        bottom: f32,
        words: Vec<&'w Word>,
    }
    let mut groups: Vec<Group> = Vec::new();
    for (c, list) in cols.iter_mut().enumerate() {
        list.sort_by(|a, b| a.top.total_cmp(&b.top).then(a.left.total_cmp(&b.left)));
        let mut lines: Vec<(f32, f32, Vec<&Word>)> = Vec::new();
        for w in list.iter() {
            let mid = (w.top + w.bottom) / 2.0;
            match lines.iter_mut().find(|(t, b, _)| mid > *t && mid < *b) {
                Some(line) => {
                    line.0 = line.0.min(w.top);
                    line.1 = line.1.max(w.bottom);
                    line.2.push(w);
                }
                None => lines.push((w.top, w.bottom, vec![w])),
            }
        }
        lines.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (top, bottom, mut ws) in lines {
            ws.sort_by(|a, b| a.left.total_cmp(&b.left));
            let text = ws.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
            // An amount badge sits at a tile's top-left; it is read on its own below.
            if parse_count(&text).is_some() && normalize(&text).chars().filter(|c| c.is_ascii_alphabetic()).count() <= 1 && !is_diamonds(&text) {
                continue;
            }
            match groups.last_mut() {
                Some(g) if g.col == c && top - g.bottom < 14.0 * s => {
                    g.lines.push((top, bottom, text));
                    g.bottom = g.bottom.max(bottom);
                    g.words.extend(ws);
                }
                _ => groups.push(Group { col: c, lines: vec![(top, bottom, text)], bottom, words: ws }),
            }
        }
    }
    // An arcane's name has its rank diamonds under it. The reader mostly sees no text in them;
    // the tile still ends below them, not below the name.
    if arcanes {
        for g in groups.iter_mut().filter(|g| !g.lines.last().is_some_and(|(_, _, t)| is_diamonds(t))) {
            g.bottom += DIAMOND_LINE * s;
        }
    }
    // The rows' phase: every tile's bottom edge lies on one grid; the middle estimate wins. Only
    // groups that are a name count when there are any: a group of stray text (the check mark
    // and amount at a tile's top, bits of the picture) sits higher in its tile, and enough of
    // them pulled the phase half a row off, so a page's tiles came out twice, once in the
    // wrong place (two ticks on each arcane, the lower one without an amount).
    let pitch = lay.pitch_y * s;
    let found: Vec<(String, Option<(&Candidate, f32)>)> = groups
        .iter()
        .map(|g| {
            let text = g.lines.iter().filter(|(_, _, t)| !is_diamonds(t)).map(|(_, _, t)| t.as_str()).collect::<Vec<_>>().join(" ");
            let m = if text.is_empty() { None } else { best_match_refs(&text, candidates) };
            (text, m)
        })
        .collect();
    let named: Vec<bool> = found.iter().map(|(_, m)| m.is_some_and(|(_, score)| score >= MIN_SCORE)).collect();
    let any_named = named.iter().any(|&n| n);
    let mut phases: Vec<f32> = groups.iter().zip(&named).filter(|(_, &n)| n || !any_named).map(|(g, _)| (g.bottom + TEXT_TO_BOTTOM * s).rem_euclid(pitch)).collect();
    if phases.is_empty() {
        return Vec::new();
    }
    phases.sort_by(f32::total_cmp);
    // Phases wrap around; centre them on the first one before taking the middle.
    let first = phases[0];
    let mut centred: Vec<f32> = phases.iter().map(|p| first + (p - first + pitch / 2.0).rem_euclid(pitch) - pitch / 2.0).collect();
    centred.sort_by(f32::total_cmp);
    let phase = centred[centred.len() / 2];
    let mut tiles = Vec::new();
    for (g, (text, found)) in groups.into_iter().zip(found) {
        let estimate = g.bottom + TEXT_TO_BOTTOM * s;
        let bottom = phase + ((estimate - phase) / pitch).round() * pitch;
        let top = bottom - lay.height * s;
        // Whole tiles only.
        if top < view_top - 3.0 * s || bottom > view_bottom + 3.0 * s {
            continue;
        }
        if text.is_empty() {
            continue;
        }
        let (name, slug, ducats, score) = match found {
            Some((c, score)) if score >= MIN_SCORE => (Some(c.name.clone()), c.slug.clone(), c.ducats, score),
            Some((_, score)) => (None, None, None, score),
            None => (None, None, None, 0.0),
        };
        let x = col_left(g.col);
        let (cl, cr, ct, cb) = lay.count_box;
        let count_box = (x + cl * s, top + ct * s, (cr - cl) * s, (cb - ct) * s);
        let short = bottom - estimate > 14.0 * s;
        let mut tile = Tile { text, name, slug, ducats, score, count: 1, count_text: None, rank: None, x, y: top, w: lay.width * s, h: lay.height * s, count_box, short };
        tile.rank = rank_of(&tile);
        tiles.push(tile);
    }
    // Bits of a tile's picture can read as stray letters: one tile per place, the best read.
    tiles.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)).then(b.score.total_cmp(&a.score)));
    tiles.dedup_by(|b, a| (a.x - b.x).abs() < 2.0 && (a.y - b.y).abs() < 2.0);
    tiles
}

/// The word before "Relic" is its code: a letter, then a number. Letters read in the number's
/// place are digits ("TT" is T1). Gives where the word stands and the code put right.
fn relic_code(words: &[&str]) -> Option<(usize, String)> {
    let at = words.iter().position(|w| w.eq_ignore_ascii_case("relic"))?.checked_sub(1)?;
    let mut chars = words[at].chars();
    let first = chars.next().filter(|c| c.is_ascii_alphabetic())?;
    let number: String = chars
        .map(|c| match c {
            'T' | 'I' | 'l' | 'i' | '|' | '!' => '1',
            'O' | 'o' | 'D' | 'Q' => '0',
            'Z' | 'z' => '2',
            'S' | 's' => '5',
            'B' => '8',
            c => c,
        })
        .collect();
    (matches!(number.len(), 1 | 2) && number.chars().all(|c| c.is_ascii_digit())).then(|| (at, format!("{first}{number}")))
}

fn best_match_refs<'a>(text: &str, candidates: &[&'a Candidate]) -> Option<(&'a Candidate, f32)> {
    // Bits of the item's picture can read as a stray word before or after the name, and an
    // arcane's diamonds as "00": try the text with up to two words dropped at either end.
    let mut words: Vec<&str> = text.split_whitespace().filter(|w| !is_diamonds(w)).collect();
    // A blueprint that makes a batch says how many: "Adramal Alloy X 20 Blueprint". The batch
    // isn't part of the name we know it by ("Adramal Alloy Blueprint"); a trailing "X" or "X 20"
    // whose "Blueprint" line went unread still says it is the blueprint.
    // Not a relic's code, though: "Meso X1 Relic" is no batch of one.
    let relic = words.iter().any(|w| w.eq_ignore_ascii_case("relic"));
    let code = if relic { relic_code(&words) } else { None };
    if let Some((at, code)) = &code {
        words[*at] = code;
    }
    let mut batch = false;
    let mut i = 0;
    while i < words.len() && !relic {
        let x = words[i].eq_ignore_ascii_case("x") && i > 0;
        let number = |w: &str| !w.is_empty() && w.chars().all(|c| c.is_ascii_digit());
        if x && words.get(i + 1).is_some_and(|w| number(w)) {
            words.drain(i..i + 2);
            batch = true;
        } else if x && i + 1 == words.len() {
            words.pop();
            batch = true;
        } else if i > 0 && words[i].len() > 1 && (words[i].starts_with('X') || words[i].starts_with('x')) && number(&words[i][1..]) {
            words.remove(i);
            batch = true;
        } else if i > 0 && number(words[i]) && words.get(i + 1).is_some_and(|w| blueprint_piece(w)) {
            // "Devolved Namalon 20 Blueprint": the X went unread.
            words.remove(i);
            batch = true;
        } else {
            i += 1;
        }
    }
    if batch && !words.iter().any(|w| blueprint_piece(w)) {
        words.push("Blueprint");
    }
    // A refined relic says so on a line of its own: "Meso K9 Relic [Exceptional]". The
    // refinement is kept apart (`refinement_of`), not matched as part of the name.
    while words.len() > 1 && words.last().is_some_and(|w| refinement_word(w).is_some()) {
        words.pop();
    }
    // A built Warframe or weapon shows its rank after the name: "Dante [30]", read as "(30]",
    // "30]" or "130". It isn't part of the name, so it goes before matching (dropped as a word it
    // cost so much that "Dante [30]" matched nothing).
    while words.len() > 1 && words.last().is_some_and(|w| is_rank_tag(w)) {
        words.pop();
    }
    let n = words.len();
    let mut best: Option<(&'a Candidate, f32)> = None;
    for i in 0..=n.min(2) {
        for j in (i + 1).max(n.saturating_sub(2))..=n {
            if j <= i {
                continue;
            }
            let part = words[i..j].join(" ");
            // Dropping costs by how much of the text goes: a stray "Il" from the picture costs
            // next to nothing, a real word a lot. Otherwise "Octavia Prime Chassis Bueprnt" met
            // "Octavia Prime Chassis" (the built part, not tradable) by dropping the misread
            // "Blueprint", and "Miter Chassis" met a bare "Chassis".
            let total: usize = words.iter().map(|w| w.len()).sum();
            // One or two letters are picture noise ("C", "Il"): they cost only the flat bit.
            let dropped: usize = words[..i].iter().chain(&words[j..]).map(|w| w.len()).filter(|&n| n > 2).sum();
            let cost = 0.01 * (i + n - j) as f32 + 0.8 * dropped as f32 / total.max(1) as f32;
            let key = normalize(&part);
            if key.len() < 4 {
                continue;
            }
            for c in candidates {
                // The length difference alone caps the similarity: most names are skipped
                // without the full comparison (there are thousands).
                let longest = key.len().max(c.key.len()) as f32;
                let cap = 1.0 - key.len().abs_diff(c.key.len()) as f32 / longest - cost;
                if best.is_some_and(|b| cap <= b.1) {
                    continue;
                }
                let score = 1.0 - crate::relic_ocr::levenshtein(key.as_bytes(), c.key.as_bytes()) as f32 / longest - cost;
                if best.is_none_or(|b| score > b.1) {
                    best = Some((c, score));
                }
            }
        }
    }
    best
}

/// Filled rank diamonds under an arcane's name: a filled one is bright in the middle.
pub fn rank_from_pixels(img: &RgbImage, tile: &Tile, scale: f32) -> u32 {
    let cy = tile.y + tile.h - DIAMOND_UP * scale;
    let cx = tile.x + tile.w / 2.0;
    let mut filled = 0;
    for i in -2i32..=2 {
        let x = cx + i as f32 * DIAMOND_PITCH * scale;
        let mut sum = 0u32;
        let mut n = 0u32;
        for dy in -1i32..=1 {
            for dx in -1i32..=1 {
                let (px, py) = ((x as i32 + dx).max(0) as u32, (cy as i32 + dy).max(0) as u32);
                if px < img.width() && py < img.height() {
                    let p = img.get_pixel(px, py).0;
                    sum += (u32::from(p[0]) + u32::from(p[1]) + u32::from(p[2])) / 3;
                    n += 1;
                }
            }
        }
        if n > 0 && sum / n > 170 {
            filled += 1;
        }
    }
    filled
}

/// How many of the five rank diamond places under an arcane's name have a diamond drawn, filled
/// or only outlined (a bright edge somewhere in the diamond's square). The Arcanes screen lists
/// every arcane; one you don't own is dimmed and shows no rank diamonds.
pub fn diamonds_drawn(img: &RgbImage, tile: &Tile, scale: f32) -> u32 {
    let cy = tile.y + tile.h - DIAMOND_UP * scale;
    let cx = tile.x + tile.w / 2.0;
    let r = (DIAMOND_PITCH * 0.45 * scale).max(3.0) as i32;
    (-2i32..=2)
        .filter(|i| {
            let x = (cx + *i as f32 * DIAMOND_PITCH * scale) as i32;
            let mut bright = 0;
            for dy in -r..=r {
                for dx in -r..=r {
                    let (px, py) = (x + dx, cy as i32 + dy);
                    if px >= 0 && py >= 0 && (px as u32) < img.width() && (py as u32) < img.height() && img.get_pixel(px as u32, py as u32).0.iter().min().copied().unwrap_or(0) >= DIAMOND_EDGE {
                        bright += 1;
                    }
                }
            }
            bright >= 3
        })
        .count() as u32
}

/// How bright (lowest channel) a rank diamond's outline is at least: a grey-blue about (110, 125, 134) on a background about (43, 66, 79).
const DIAMOND_EDGE: u8 = 95;

/// Like `read_words`, with the picture's words found once and then kept apart at `cuts` (x
/// positions between columns) before they are joined into lines: a line can't run on into the
/// next tile. Finding the words is the cheap part; this does it once for the whole grid where
/// reading column by column did it six times. Lines shorter than `min_h` or taller than `max_h`
/// (bits of the item pictures) aren't read at all.
pub fn read_words_split(engine: &Engine, img: &RgbImage, cuts: &[f32], min_h: f32, max_h: f32) -> Result<Vec<Word>, String> {
    let input = engine.prepare(img)?;
    let words = engine.detect_words(&input)?;
    let mut groups: Vec<Vec<_>> = vec![Vec::new(); cuts.len() + 1];
    for w in words {
        let r = w.bounding_rect();
        let mid = (r.left() + r.right()) as f32 / 2.0;
        groups[cuts.iter().filter(|&&c| c < mid).count()].push(w);
    }
    let mut lines = Vec::new();
    for g in groups {
        for line in engine.find_text_lines(&input, &g) {
            let (top, bottom) = line.iter().map(|w| w.bounding_rect()).fold((f32::MAX, f32::MIN), |(t, b), r| (t.min(r.top() as f32), b.max(r.bottom() as f32)));
            let h = bottom - top;
            if h >= min_h && h <= max_h {
                lines.push(line);
            }
        }
    }
    let texts = engine.recognize_text(&input, &lines)?;
    let mut out = Vec::new();
    for line in texts.into_iter().flatten() {
        for w in line.words() {
            let r = w.bounding_rect();
            out.push(Word { text: w.to_string(), left: r.left() as f32, right: r.right() as f32, top: r.top() as f32, bottom: r.bottom() as f32 });
        }
    }
    Ok(out)
}

/// Like `read_words_split`, with the cuts found in the picture itself: wherever no word stands
/// over a stretch of x at least `min_gap` times the words' height, top to bottom. For grids whose
/// columns aren't known (the Arsenal pickers come three or six across).
pub fn read_words_gaps(engine: &Engine, img: &RgbImage, min_gap: f32) -> Result<Vec<Word>, String> {
    let input = engine.prepare(img)?;
    let words = engine.detect_words(&input)?;
    let rects: Vec<_> = words.iter().map(|w| w.bounding_rect()).collect();
    let mut heights: Vec<f32> = rects.iter().map(|r| (r.bottom() - r.top()) as f32).filter(|h| *h > 4.0).collect();
    heights.sort_by(f32::total_cmp);
    let tall = heights.get(heights.len() / 2).copied().unwrap_or(20.0);
    let width = img.width() as usize;
    let mut used = vec![false; width + 1];
    for r in &rects {
        for x in (r.left().max(0.0) as usize)..=(r.right().max(0.0) as usize).min(width) {
            used[x] = true;
        }
    }
    let mut cuts = Vec::new();
    let mut run_start: Option<usize> = None;
    for (x, &u) in used.iter().enumerate() {
        match (u, run_start) {
            (false, None) => run_start = Some(x),
            (true, Some(st)) => {
                if (x - st) as f32 >= min_gap * tall && st > 0 {
                    cuts.push((st + x) as f32 / 2.0);
                }
                run_start = None;
            }
            _ => {}
        }
    }
    let mut groups: Vec<Vec<_>> = vec![Vec::new(); cuts.len() + 1];
    for (w, r) in words.into_iter().zip(&rects) {
        let mid = (r.left() + r.right()) as f32 / 2.0;
        groups[cuts.iter().filter(|&&c| c < mid).count()].push(w);
    }
    let mut lines = Vec::new();
    for g in groups {
        lines.extend(engine.find_text_lines(&input, &g));
    }
    let texts = engine.recognize_text(&input, &lines)?;
    let mut out = Vec::new();
    for line in texts.into_iter().flatten() {
        for w in line.words() {
            let r = w.bounding_rect();
            out.push(Word { text: w.to_string(), left: r.left() as f32, right: r.right() as f32, top: r.top() as f32, bottom: r.bottom() as f32 });
        }
    }
    Ok(out)
}

/// Words and lines the OCR finds in a picture (or a part of it), in that picture's pixels.
pub fn read_words(engine: &Engine, img: &RgbImage) -> Result<Vec<Word>, String> {
    let input = engine.prepare(img)?;
    let words = engine.detect_words(&input)?;
    let found = engine.find_text_lines(&input, &words);
    let texts = engine.recognize_text(&input, &found)?;
    let mut out = Vec::new();
    for line in texts.into_iter().flatten() {
        for w in line.words() {
            let r = w.bounding_rect();
            out.push(Word { text: w.to_string(), left: r.left() as f32, right: r.right() as f32, top: r.top() as f32, bottom: r.bottom() as f32 });
        }
    }
    Ok(out)
}

/// The lines of text in a picture, top to bottom.
pub fn read_lines(engine: &Engine, img: &RgbImage) -> Result<Vec<String>, String> {
    let input = engine.prepare(img)?;
    let words = engine.detect_words(&input)?;
    let found = engine.find_text_lines(&input, &words);
    let texts = engine.recognize_text(&input, &found)?;
    let mut lines: Vec<(f32, String)> = texts.into_iter().flatten().map(|l| (l.bounding_rect().top() as f32, l.to_string())).collect();
    lines.sort_by(|a, b| a.0.total_cmp(&b.0));
    Ok(lines.into_iter().map(|(_, t)| t).collect())
}

fn crop(img: &RgbImage, x: f32, y: f32, w: f32, h: f32) -> Option<RgbImage> {
    let (iw, ih) = img.dimensions();
    let x0 = x.max(0.0) as u32;
    let y0 = y.max(0.0) as u32;
    let x1 = ((x + w) as u32).min(iw);
    let y1 = ((y + h) as u32).min(ih);
    (x1 > x0 + 4 && y1 > y0 + 4).then(|| image::imageops::crop_imm(img, x0, y0, x1 - x0, y1 - y0).to_image())
}

/// The title's tall, widely spaced letters read best at about two thirds of their 1080p size.
pub fn title_sized(band: &RgbImage, scale: f32) -> RgbImage {
    let k = (0.667 / scale).min(1.0);
    let (w, h) = ((band.width() as f32 * k) as u32, (band.height() as f32 * k) as u32);
    image::imageops::resize(band, w.max(1), h.max(1), image::imageops::FilterType::Triangle)
}

/// The badge's digits are white; the tile's art and its background's thin grey lines are not.
/// Keeps only the bright pixels, so the lines can't be read as "|||" (111), and gives None when
/// there is too little white for a number: the tile then has no amount and counts as one.
/// `badge_text`; with `colored`, digits in a mod's rarity colour count too (bronze, silver,
/// gold on the Mods screen), not white ones only.
fn badge_text_by(mut part: RgbImage, colored: bool) -> Option<RgbImage> {
    let (w, h) = part.dimensions();
    if w < 4 || h < 4 {
        return None;
    }
    let bright: Vec<bool> = part
        .pixels()
        .map(|p| {
            let (lo, hi) = (p.0.iter().min().copied().unwrap_or(0), p.0.iter().max().copied().unwrap_or(0));
            let mean = p.0.iter().map(|&c| u32::from(c)).sum::<u32>() / 3;
            lo >= BADGE_WHITE || (colored && hi >= 170 && mean >= 140)
        })
        .collect();
    // The white bits, as connected pieces.
    let mut label = vec![usize::MAX; bright.len()];
    let mut pieces: Vec<Piece> = Vec::new();
    for start in 0..bright.len() {
        if !bright[start] || label[start] != usize::MAX {
            continue;
        }
        let id = pieces.len();
        let mut piece = Piece { left: w, right: 0, top: h, bottom: 0, pixels: 0 };
        let mut stack = vec![start];
        label[start] = id;
        while let Some(i) = stack.pop() {
            let (x, y) = ((i as u32) % w, (i as u32) / w);
            piece.left = piece.left.min(x);
            piece.right = piece.right.max(x);
            piece.top = piece.top.min(y);
            piece.bottom = piece.bottom.max(y);
            piece.pixels += 1;
            for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
                let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                if nx >= 0 && ny >= 0 && (nx as u32) < w && (ny as u32) < h {
                    let j = (ny as u32 * w + nx as u32) as usize;
                    if bright[j] && label[j] == usize::MAX {
                        label[j] = id;
                        stack.push(j);
                    }
                }
            }
        }
        pieces.push(piece);
    }
    // Digits stand free inside the box. A piece touching its top or bottom edge is the tile's
    // picture or a background line running through; one on the left edge is the check mark.
    // A digit is at least a third of the box tall.
    let digit = |p: &Piece| p.top > 0 && p.bottom < h - 1 && p.left > 0 && (p.bottom - p.top + 1) as f32 >= h as f32 * 0.33 && p.pixels >= 6;
    let mut order: Vec<usize> = (0..pieces.len()).filter(|&i| digit(&pieces[i])).collect();
    order.sort_by_key(|&i| pieces[i].left);
    // The amount is the first run of digits from the left: anything after a wide gap is not it.
    let mut keep: Vec<usize> = Vec::new();
    for i in order {
        match keep.last() {
            Some(&last) => {
                let gap = pieces[i].left as i32 - pieces[last].right as i32;
                let tall = (pieces[last].bottom - pieces[last].top + 1) as i32;
                // A thousands comma or point between two digits ("914,549") widens the gap; it
                // is a small piece low in the line, in the gap.
                let (l, r) = (pieces[last].right, pieces[i].left);
                let line_mid = (pieces[last].top + pieces[last].bottom) / 2;
                let separated = pieces.iter().any(|p| p.left > l && p.right < r && p.top >= line_mid && (p.bottom - p.top + 1) as i32 <= tall / 2 && p.pixels >= 2);
                if gap > tall * 2 / 3 && !(separated && gap <= tall * 3 / 2) {
                    break;
                }
                keep.push(i);
            }
            None => keep.push(i),
        }
    }
    let ink: u32 = keep.iter().map(|&i| pieces[i].pixels).sum();
    // Against a box of the old, narrow width: a lone 1 must still count in the wide box.
    let area = w.min(h * 3 / 2) as f32 * h as f32;
    if keep.is_empty() || (ink as f32) < area * BADGE_MIN_INK {
        return None;
    }
    for (i, p) in part.pixels_mut().enumerate() {
        if label[i] == usize::MAX || !keep.contains(&label[i]) {
            *p = image::Rgb(BADGE_PAPER);
        }
    }
    Some(part)
}

/// A connected piece of white in an amount box, in the box's pixels.
struct Piece {
    left: u32,
    right: u32,
    top: u32,
    bottom: u32,
    pixels: u32,
}

/// How bright (lowest channel) a pixel of an amount's digits is at least.
const BADGE_WHITE: u8 = 165;
/// The share of an amount box the digits cover at least: a lone 1 covers about 4 %.
const BADGE_MIN_INK: f32 = 0.012;

#[cfg(test)]
pub(crate) fn badge_for_test(part: RgbImage) -> Option<RgbImage> {
    badge_text_by(part, false)
}

/// The box round a badge's digits (left, top, right, bottom), once `badge_text_by` has painted
/// everything else over.
fn ink_box(part: &RgbImage) -> Option<(u32, u32, u32, u32)> {
    let ink = part.enumerate_pixels().filter(|(_, _, p)| p.0 != BADGE_PAPER);
    ink.fold(None, |b: Option<(u32, u32, u32, u32)>, (x, y, _)| {
        let (l, t, r, d) = b.unwrap_or((x, y, x, y));
        Some((l.min(x), t.min(y), r.max(x + 1), d.max(y + 1)))
    })
}

/// Reads every tile's amount badge in one go: the badges are cut out, stacked into one picture
/// with room between them and read together, which is much faster than one read per badge.
pub fn read_counts(engine: &Engine, img: &RgbImage, tiles: &mut [Tile]) -> Result<(), String> {
    read_counts_by(engine, img, tiles, false)
}

/// `read_counts`, with `colored` as in `badge_text_by`.
fn read_counts_by(engine: &Engine, img: &RgbImage, tiles: &mut [Tile], colored: bool) -> Result<(), String> {
    let parts: Vec<Option<RgbImage>> = tiles.iter().map(|t| crop(img, t.count_box.0, t.count_box.1, t.count_box.2, t.count_box.3).and_then(|p| badge_text_by(p, colored))).collect();
    let (cw, ch) = parts.iter().flatten().fold((0, 0), |(w, h), p| (w.max(p.width()), h.max(p.height())));
    if cw == 0 {
        return Ok(());
    }
    let gap = ch;
    let pad = ch / 2;
    let mut sheet = RgbImage::from_pixel(cw + 2 * pad, pad + parts.len() as u32 * (ch + gap), image::Rgb(BADGE_PAPER));
    for (i, p) in parts.iter().enumerate() {
        if let Some(p) = p {
            image::imageops::overlay(&mut sheet, p, i64::from(pad), i64::from(pad + i as u32 * (ch + gap)));
        }
    }
    // Where each badge's digits stand is known: they are read there, not looked for again, which
    // lost a thin 1 in front ("156" as "56").
    let (mut at, mut lines) = (Vec::new(), Vec::new());
    for (i, p) in parts.iter().enumerate() {
        let Some((l, t, r, b)) = p.as_ref().and_then(ink_box) else { continue };
        let (x, y) = (pad as f32, (pad + i as u32 * (ch + gap)) as f32);
        at.push(i);
        lines.push(vec![RotatedRect::from_rect(RectF::from_tlbr(y + t as f32, x + l as f32, y + b as f32, x + r as f32))]);
    }
    let texts = engine.recognize_text(&engine.prepare(&sheet)?, &lines)?;
    for (i, line) in at.into_iter().zip(texts) {
        let text: String = line.map(|l| l.to_string().split_whitespace().collect()).unwrap_or_default();
        if !text.is_empty() {
            tiles[i].count = parse_count(&text).unwrap_or(1);
            tiles[i].count_text = Some(text);
        }
    }
    Ok(())
}

/// Which inventory screen a picture shows, from its title.
pub fn screen_of(engine: &Engine, img: &RgbImage) -> Result<Option<(Screen, Kind)>, String> {
    let f = Frame::of(img.width(), img.height());
    let (x, y, w, h) = title_band(f);
    let Some(band) = crop(img, x as f32, y as f32, w as f32, h as f32) else { return Ok(None) };
    Ok(screen_from_title(&read_lines(engine, &title_sized(&band, f.scale))?))
}


/// A relic's refinement from a word of its tile ("[Exceptional]", "Flawless]"): 1 Exceptional,
/// 2 Flawless, 3 Radiant. None for any other word.
fn refinement_word(word: &str) -> Option<u32> {
    let w: String = word.chars().filter(|c| c.is_ascii_alphabetic()).collect::<String>().to_lowercase();
    if w.len() < 5 {
        return None;
    }
    let close = |target: &str| crate::relic_ocr::levenshtein(w.as_bytes(), target.as_bytes()) <= target.len() / 4;
    [("exceptional", 1), ("flawless", 2), ("radiant", 3)].iter().find(|(t, _)| close(t)).map(|(_, r)| *r)
}

/// The refinement a relic tile shows, if any (see `refinement_word`).
pub fn refinement_of(text: &str) -> Option<u32> {
    text.split_whitespace().last().and_then(refinement_word)
}

/// True for a rank tag after a built item's name: "[30]", "(30]", "30]", "[0]", and "130" or
/// "[30" with a bracket read as a 1 or lost.
fn is_rank_tag(word: &str) -> bool {
    let bracket = |c: char| "[](){}|".contains(c);
    let digits: String = word.chars().filter(|c| c.is_ascii_digit()).collect();
    let others = word.chars().filter(|c| !c.is_ascii_digit() && !bracket(*c)).count();
    if others > 0 || digits.is_empty() || digits.len() > 4 {
        return false;
    }
    let has_bracket = word.chars().any(bracket);
    // Ranks go up to 40; a "1" in front or behind is a misread bracket ("130", "[341").
    let fits = |d: &str| d.parse::<u32>().is_ok_and(|r| r <= 40);
    let unbracketed = (digits.len() == 3 && ((digits.starts_with('1') && fits(&digits[1..])) || (digits.ends_with('1') && fits(&digits[..2]))))
        // Both brackets read as 1s: "1301" is [30].
        || (digits.len() == 4 && digits.starts_with('1') && digits.ends_with('1') && fits(&digits[1..3]));
    (has_bracket && (fits(&digits) || unbracketed)) || (!has_bracket && unbracketed)
}

/// True for a word that is a piece of "Blueprint" as OCR mangles it: "Bi", "Bl", "Bluepr", "Bprint".
fn blueprint_piece(word: &str) -> bool {
    let w: String = word.chars().filter(|c| c.is_ascii_alphabetic()).collect::<String>().to_lowercase();
    if !w.starts_with('b') {
        return false;
    }
    // Run together with itself or another read ("BeprintBleprintBlueprint").
    if w.len() > 10 {
        return w.contains("print") || w.contains("bluep");
    }
    // Its letters in Blueprint's order (letters dropped, none added), or close to the whole word.
    let mut rest = "blueprint".chars();
    w.chars().all(|c| rest.any(|r| r == c)) || crate::relic_ocr::similarity(&w, "blueprint") >= 0.6
}

/// A tile matched to a part ("Nyx Systems") whose text also has a piece of "Blueprint" in it
/// ("Nyx Bi Systems") is the blueprint: the word was there, only misread.
fn prefer_blueprint(t: &mut Tile, candidates: &[&Candidate]) {
    let Some(name) = &t.name else { return };
    if name.ends_with(" Blueprint") || !t.text.split_whitespace().any(blueprint_piece) {
        return;
    }
    let want = format!("{name} Blueprint").to_lowercase();
    if let Some(c) = candidates.iter().find(|c| c.name.to_lowercase() == want) {
        t.name = Some(c.name.clone());
        t.slug = c.slug.clone();
        t.ducats = c.ducats;
    }
}

/// How good a read is: its match score, and a little for every letter of the name it matched.
/// OCR drops words far more often than it makes them up, so of two reads about as good, the one
/// that found the longer name ("Octavia Prime Chassis Blueprint", not "Octavia Chassis") wins.
fn quality(name: Option<&str>, score: f32) -> f32 {
    match name {
        Some(n) => score + 0.004 * n.len() as f32,
        None => -1.0,
    }
}

/// True when a tile's read is worth a second look: nothing matched, the match is shaky, or it
/// matched a name that is the start of a longer one ("Octavia Prime" when the lines under it,
/// over bright art, weren't read: "Octavia Prime Neuroptics Blueprint").
fn unclear(t: &Tile, candidates: &[&Candidate]) -> bool {
    match &t.name {
        None => !t.text.trim().is_empty(),
        Some(n) => {
            // A name that is the start of a longer one ("Miter Blade", "Miter Blade Blueprint") is
            // only in doubt when the text stops short of the tile's bottom: with no line missing,
            // a third look found the same name and cost a fifth of a second a tile.
            let prefix = format!("{} ", n.to_lowercase());
            t.score < 0.97 || (t.short && candidates.iter().any(|c| c.name.to_lowercase().starts_with(&prefix)))
        }
    }
}

/// Reads an unclear tile's name again, from its lower part with everything but the white
/// letters blacked out, so bright art behind the name can't hide a line.
fn reread_unclear(engine: &Engine, img: &RgbImage, tiles: &mut [(Tile, bool)], candidates: &[&Candidate]) -> Result<(), String> {
    reread_where(engine, img, tiles, candidates, |t, doubt| doubt || unclear(t, candidates))
}

/// `reread_unclear` for the tiles `which` picks.
fn reread_where(engine: &Engine, img: &RgbImage, tiles: &mut [(Tile, bool)], candidates: &[&Candidate], which: impl Fn(&Tile, bool) -> bool) -> Result<(), String> {
    // Each tile is read on its own; a few at a time, side by side.
    let todo: Vec<&mut Tile> = tiles.iter_mut().filter(|(t, doubt)| which(t, *doubt)).map(|(t, _)| t).collect();
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 4);
    let chunk = todo.len().div_ceil(threads).max(1);
    let mut todo = todo;
    std::thread::scope(|scope| {
        let handles: Vec<_> = todo.chunks_mut(chunk).map(|part| scope.spawn(move || part.iter_mut().try_for_each(|t| reread_one(engine, img, t, candidates)))).collect();
        handles.into_iter().try_for_each(|h| h.join().unwrap_or_else(|_| Err("a reading thread failed".into())))
    })
}

fn reread_one(engine: &Engine, img: &RgbImage, t: &mut Tile, candidates: &[&Candidate]) -> Result<(), String> {
    {
        let top = t.y + t.h * 0.3;
        let Some(mut part) = crop(img, t.x, top, t.w, t.y + t.h - top) else { return Ok(()) };
        for p in part.pixels_mut() {
            if p.0.iter().min().copied().unwrap_or(0) < NAME_WHITE {
                *p = image::Rgb(BADGE_PAPER);
            }
        }
        // Room around it: a line right at the edge of a picture is easily missed.
        let pad = (t.h * 0.15) as u32;
        let mut padded = RgbImage::from_pixel(part.width() + 2 * pad, part.height() + 2 * pad, image::Rgb(BADGE_PAPER));
        image::imageops::overlay(&mut padded, &part, i64::from(pad), i64::from(pad));
        // And bigger: small letters over art read better at about 1440p size.
        let up = (354.0 / t.h.max(1.0)).clamp(1.0, 2.0);
        let padded = image::imageops::resize(&padded, (padded.width() as f32 * up) as u32, (padded.height() as f32 * up) as u32, image::imageops::FilterType::CatmullRom);
        let mut words = read_words(engine, &padded)?;
        words.sort_by(|a, b| a.top.total_cmp(&b.top).then(a.left.total_cmp(&b.left)));
        // Words into lines, top to bottom.
        let mut lines: Vec<(f32, f32, Vec<&Word>)> = Vec::new();
        for w in &words {
            let mid = (w.top + w.bottom) / 2.0;
            match lines.iter_mut().find(|(t, b, _)| mid > *t && mid < *b) {
                Some(l) => l.2.push(w),
                None => lines.push((w.top, w.bottom, vec![w])),
            }
        }
        let text = lines
            .iter_mut()
            .map(|(_, _, ws)| {
                ws.sort_by(|a, b| a.left.total_cmp(&b.left));
                ws.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ")
            })
            .filter(|l| !is_diamonds(l) && !(parse_count(l).is_some() && normalize(l).chars().filter(|c| c.is_ascii_alphabetic()).count() <= 1))
            .collect::<Vec<_>>()
            .join(" ");
        let Some((c, score)) = best_match_refs(&text, candidates) else { return Ok(()) };
        if score < MIN_SCORE {
            return Ok(());
        }
        if t.name.is_none() || quality(Some(&c.name), score) > quality(t.name.as_deref(), t.score) {
            // A "Blueprint" the first reads saw stays with the text, for `prefer_blueprint`: the
            // letters-only look can lose it ("N Nyx BSystems" after "N Systems Blueprint").
            let pieces: Vec<&str> = t.text.split_whitespace().filter(|w| blueprint_piece(w)).collect();
            let text = if pieces.is_empty() || text.split_whitespace().any(blueprint_piece) { text } else { format!("{text} {}", pieces.join(" ")) };
            t.text = text;
            t.name = Some(c.name.clone());
            t.slug = c.slug.clone();
            t.ducats = c.ducats;
            t.score = score;
        }
    }
    Ok(())
}

/// How bright (lowest channel) a tile name's letters are at least.
const NAME_WHITE: u8 = 170;

/// Puts two reads of one page together: for every tile place, the read that matched best.
/// Also says, for each tile, whether it needs a second look: the two reads disagreed on its
/// name, or only one of them found it.
fn better_reads(a: Vec<Tile>, b: Vec<Tile>) -> Vec<(Tile, bool)> {
    // One place: closer than half a tile across, and less than a row apart up and down (tiles in
    // a column are a whole row apart, so two reads of one tile never stay two).
    let same = |x: &Tile, y: &Tile| (x.x - y.x).abs() < x.w / 2.0 && (x.y - y.y).abs() < x.h * 0.85;
    let mut out: Vec<(Tile, bool, u8)> = Vec::new();
    for t in a.into_iter().chain(b) {
        match out.iter_mut().find(|(o, _, _)| same(o, &t)) {
            Some((o, differ, reads)) => {
                *differ |= o.name != t.name;
                *reads += 1;
                if quality(t.name.as_deref(), t.score) > quality(o.name.as_deref(), o.score) {
                    *o = t;
                }
            }
            None => out.push((t, false, 1)),
        }
    }
    // A read that matched a whole name letter for letter needs no third look, even when the other
    // read found less (it lost "Blueprint") or nothing: most third looks went to such tiles and
    // took half the page's time. A name that is the start of a longer one still gets one
    // (`unclear`).
    let mut out: Vec<(Tile, bool)> = out.into_iter().map(|(t, differ, reads)| { let exact = t.score >= 0.99; (t, (differ || reads < 2) && !exact) }).collect();
    out.sort_by(|a, b| a.0.y.total_cmp(&b.0.y).then(a.0.x.total_cmp(&b.0.x)));
    out
}

/// True when the icon in front of a Sell tile's first number is the little figure with a hammer
/// (how many of the finished item you own), not the ticked circle (how many of this tile you
/// have). Fieldron Blueprint shows both, ticked 26 over hammer 34: 26 blueprints, 34 Fieldron.
/// A reusable blueprint ("Adramal Alloy X 20 Blueprint", ∞ in its corner) has only the hammer
/// number. The circle is a hollow ring, lighter at its top left than its top right; the figure
/// is solid, heaviest at its bottom right.
fn made_mark(img: &RgbImage, t: &Tile, scale: f32) -> bool {
    let Some(part) = crop(img, t.x + 2.0 * scale, t.y + 1.0 * scale, 30.0 * scale, 25.0 * scale) else { return false };
    let bright = |x: u32, y: u32| part.get_pixel(x, y).0.iter().min().copied().unwrap_or(0) > BADGE_WHITE;
    let (mut x0, mut x1, mut y0, mut y1) = (u32::MAX, 0, u32::MAX, 0);
    for y in 0..part.height() {
        for x in 0..part.width() {
            if bright(x, y) {
                (x0, x1, y0, y1) = (x0.min(x), x1.max(x), y0.min(y), y1.max(y));
            }
        }
    }
    if x0 == u32::MAX || x1 - x0 < 8 || y1 - y0 < 8 {
        return false;
    }
    let fill = |xa: u32, xb: u32, ya: u32, yb: u32| {
        let n = ((xb - xa) * (yb - ya)).max(1) as f32;
        (ya..yb).flat_map(|y| (xa..xb).map(move |x| (x, y))).filter(|&(x, y)| bright(x, y)).count() as f32 / n
    };
    let (mx, my) = ((x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2);
    let all = fill(x0, x1 + 1, y0, y1 + 1);
    let top_right = fill(mx, x1 + 1, y0, my);
    let bottom_right = fill(mx, x1 + 1, my, y1 + 1);
    all >= 0.42 && bottom_right > top_right
}

/// The Mods screen (Inventory > Mods): three rows of cards that scroll sideways, in 1080p units.
const MODS_LEFT: f32 = 96.0;
const MODS_PITCH_X: f32 = 249.75;
const MODS_CARD_W: f32 = 222.0;
const MODS_TOP: f32 = 552.0;
const MODS_PITCH_Y: f32 = 132.0;
const MODS_ROWS: usize = 3;
/// Seven whole cards fit across; an eighth shows cut off at the right edge.
const MODS_COLS: usize = 7;

/// The part of the Mods screen the cards scroll in: x, y, width, height in 1080p units.
fn mods_view() -> (f32, f32, f32, f32) {
    (MODS_LEFT, MODS_TOP, (MODS_COLS - 1) as f32 * MODS_PITCH_X + MODS_CARD_W, MODS_ROWS as f32 * MODS_PITCH_Y)
}

/// The Mods screen's scroll bar runs along the bottom: its handle's left and right edge in pixels.
fn mods_scroll_handle(img: &RgbImage, f: Frame) -> Option<(u32, u32)> {
    let (vx, _, vw, _) = mods_view();
    let ys: Vec<u32> = [-1.5f32, 0.0, 1.5].iter().map(|d| f.y(969.4 + d).max(0.0) as u32).filter(|&y| y < img.height()).collect();
    if ys.is_empty() {
        return None;
    }
    let (x0, x1) = (f.x(vx - 10.0).max(0.0) as u32, (f.x(vx + vw + 10.0) as u32).min(img.width()));
    let mut best: Option<(u32, u32)> = None;
    let mut run: Option<(u32, u32)> = None;
    let close = |run: (u32, u32), best: &mut Option<(u32, u32)>| {
        if best.is_none_or(|(l, r)| run.1 - run.0 > r - l) {
            *best = Some(run);
        }
    };
    for x in x0..x1 {
        let bright = ys.iter().any(|&y| img.get_pixel(x, y).0.iter().min().copied().unwrap_or(0) > 200);
        if bright {
            run = Some(run.map_or((x, x), |(l, _)| (l, x)));
        } else if let Some((l, r)) = run {
            if x > r + (6.0 * f.scale) as u32 {
                close((l, r), &mut best);
                run = None;
            }
        }
    }
    if let Some(r) = run {
        close(r, &mut best);
    }
    best.filter(|(l, r)| (r - l) as f32 >= 8.0 * f.scale)
}

/// The cards of the Mods screen: each mod's name (one or two lines, in the card's middle) and
/// how many copies (the number at its top left, after the little card icon). The list scrolls
/// sideways, so where the columns stand is worked out from the names; a card cut off at either
/// edge, and a card with no name (a portrait), is left out.
fn read_mods(engine: &Engine, img: &RgbImage, f: Frame, cands: &[&Candidate]) -> Result<Vec<Tile>, String> {
    let s = f.scale;
    let (vx, vy, vw, vh) = mods_view();
    // The grid out to the picture's right edge, where the cut-off column is.
    let gx = f.x(vx - 20.0).max(0.0).floor();
    let gy = f.y(vy - 6.0).max(0.0).floor();
    let gw = (img.width() as f32 - gx).max(1.0);
    let gh = vh * s + 12.0 * s;
    let Some(grid) = crop(img, gx, gy, gw, gh) else { return Ok(Vec::new()) };
    let mut words = read_words_gaps(engine, &grid, 1.0)?;
    for w in &mut words {
        w.left += gx;
        w.right += gx;
        w.top += gy;
        w.bottom += gy;
    }
    // Words of a card's name: in a row's middle band, and of a name's height.
    let row_of = |mid_y: f32| -> Option<usize> {
        let in_row = (mid_y - f.y(MODS_TOP)) / (MODS_PITCH_Y * s);
        let r = in_row.floor();
        let at = (in_row - r) * MODS_PITCH_Y;
        (r >= 0.0 && (r as usize) < MODS_ROWS && (36.0..90.0).contains(&at)).then_some(r as usize)
    };
    let names: Vec<&Word> = words.iter().filter(|w| (w.bottom - w.top) >= 11.0 * s && (w.bottom - w.top) <= 34.0 * s && row_of((w.top + w.bottom) / 2.0).is_some()).collect();
    // Lines: words side by side on one row's line, close together.
    struct Line {
        left: f32,
        right: f32,
        top: f32,
        bottom: f32,
        text: String,
    }
    // Left to right, so a word set a little higher than the one before it doesn't come first
    // ("Skin Diamond").
    let mut sorted = names.clone();
    sorted.sort_by(|a, b| a.left.total_cmp(&b.left));
    let mut lines: Vec<Line> = Vec::new();
    for w in sorted {
        let mid = (w.top + w.bottom) / 2.0;
        let tall = w.bottom - w.top;
        match lines.iter_mut().find(|l| mid > l.top && mid < l.bottom && w.left - l.right < 1.2 * tall) {
            Some(l) => {
                l.right = l.right.max(w.right);
                l.top = l.top.min(w.top);
                l.bottom = l.bottom.max(w.bottom);
                l.text = format!("{} {}", l.text, w.text);
            }
            None => lines.push(Line { left: w.left, right: w.right, top: w.top, bottom: w.bottom, text: w.text.clone() }),
        }
    }
    if lines.is_empty() {
        return Ok(Vec::new());
    }
    // The columns' phase: names stand in their card's middle.
    let pitch = MODS_PITCH_X * s;
    let first_mid = f.x(MODS_LEFT + MODS_CARD_W / 2.0);
    let mut phases: Vec<f32> = lines.iter().map(|l| ((l.left + l.right) / 2.0 - first_mid).rem_euclid(pitch)).collect();
    phases.sort_by(f32::total_cmp);
    let p0 = phases[0];
    let mut centred: Vec<f32> = phases.iter().map(|p| p0 + (p - p0 + pitch / 2.0).rem_euclid(pitch) - pitch / 2.0).collect();
    centred.sort_by(f32::total_cmp);
    let phase = centred[centred.len() / 2];
    // Lines to cards: (column, row) -> lines top to bottom.
    let mut cards: std::collections::BTreeMap<(i32, usize), Vec<Line>> = std::collections::BTreeMap::new();
    for l in lines {
        let mid = (l.left + l.right) / 2.0;
        let col = ((mid - first_mid - phase) / pitch).round() as i32;
        let Some(row) = row_of((l.top + l.bottom) / 2.0) else { continue };
        cards.entry((col, row)).or_default().push(l);
    }
    let (view_left, view_right) = (f.x(vx) - 4.0 * s, f.x(vx + vw) + 4.0 * s);
    let mut tiles = Vec::new();
    for ((col, row), mut ls) in cards {
        let x = first_mid + phase + col as f32 * pitch - MODS_CARD_W * s / 2.0;
        let w = MODS_CARD_W * s;
        // Whole cards only: one cut off at the left or right edge is read when it scrolls in.
        if x < view_left || x + w > view_right {
            continue;
        }
        ls.sort_by(|a, b| a.top.total_cmp(&b.top));
        let text = ls.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join(" ");
        let y = f.y(MODS_TOP) + row as f32 * MODS_PITCH_Y * s;
        let h = (MODS_PITCH_Y - 26.0) * s;
        let found = best_match_refs(&text, cands);
        let (name, slug, ducats, score) = match found {
            Some((c, score)) if score >= MIN_SCORE => (Some(c.name.clone()), c.slug.clone(), c.ducats, score),
            Some((_, score)) => (None, None, None, score),
            None => (None, None, None, 0.0),
        };
        // The number after the card icon, at the card's top left.
        // Room above and below: the cards stand a few pixels higher or lower on some screens.
        let count_box = (x + 17.0 * s, y + 7.0 * s, 58.0 * s, 25.0 * s);
        tiles.push(Tile { text, name, slug, ducats, score, count: 1, count_text: None, rank: None, x, y, w, h, count_box, short: false });
    }
    Ok(tiles)
}

/// Where an Arsenal picker's grid is (x, y, width, height in pixels), when the picture shows one.
/// The picker has no title: it is known by its search box with the chosen item's "Max Rank" or
/// "Rank 12" above it, and the grid is under the search and sort boxes.
pub fn arsenal_area(engine: &Engine, img: &RgbImage) -> Result<Option<(f32, f32, f32, f32)>, String> {
    let (w, h) = (img.width() as f32, img.height() as f32);
    let Some(region) = crop(img, 0.0, 0.0, w * 0.5, h * 0.45) else { return Ok(None) };
    let words = read_words(engine, &region)?;
    let Some(search) = words.iter().find(|wd| normalize(&wd.text).starts_with("SEARCH")) else { return Ok(None) };
    if !words.iter().any(|wd| normalize(&wd.text) == "RANK" && wd.bottom < search.top) {
        return Ok(None);
    }
    // The sort box ("USAGE", "NAME") on the search box's line: the grid is as wide as both.
    let line = search.bottom - search.top;
    // The sort box starts halfway across the grid; its arrow isn't text, so its right edge is
    // taken as far right again.
    let sort = words.iter().filter(|wd| wd.left > search.right && (wd.top - search.top).abs() < line).map(|wd| wd.left).fold(f32::INFINITY, f32::min);
    let half = if sort.is_finite() { sort - search.left } else { 16.0 * line };
    let left = (search.left - 2.0 * line).max(0.0);
    // The picker can show more columns than the search and sort boxes span (three or six
    // across): the grid is read to the picture's right edge, and only tiles named with a rank
    // count, so the panels beside it add nothing.
    let _ = half;
    let right = w;
    let top = search.bottom + 0.5 * line;
    Ok((right > left + 10.0 && top < h - 10.0).then_some((left, top, right - left, h - top)))
}

/// A rank after a name in an Arsenal picker, where every tile has one: a bracket lost on both
/// sides ("Volt Prime 30") still counts.
fn arsenal_rank(word: &str) -> bool {
    // A bracket can also read as l, I, ! or 1 ("Baruuk Prime 30l").
    let trimmed = word.trim_matches(|c| "lI!|".contains(c));
    if trimmed != word && !trimmed.is_empty() && trimmed.chars().all(|c| c.is_ascii_digit() || "[](){}".contains(c)) {
        return arsenal_rank(trimmed);
    }
    is_rank_tag(word) || (word.len() <= 2 && word.chars().all(|c| c.is_ascii_digit()) && word.parse::<u32>().is_ok_and(|r| r <= 40))
}

/// The tiles of an Arsenal picker: each name with its rank after it ("Saryn Prime [30]", "Coda
/// Bassocyst" over "[40]"), sometimes with a Lich's or Sister's name in front ("Grakk Obrin
/// Kuva Bramma"). Forma and other badges, and the "None" tile, carry no rank and are left out.
/// Also gives the tiles missed: a rank after a name no item has, or an item's name with no rank.
fn read_arsenal(engine: &Engine, img: &RgbImage, area: (f32, f32, f32, f32), all: &[(Candidate, Kind)]) -> Result<(Vec<Tile>, Vec<Missed>), String> {
    let (ax, ay, aw, ah) = area;
    // Read once, the words kept apart wherever a clear gap runs top to bottom: read as one
    // picture a name ran on into the next tile's ("Wisp Prime [30Khora Prime [30]"), and cutting
    // at three fixed columns sliced through tiles when the picker shows six across ("Kuva Hek"
    // and "Kuva Karak" were missed).
    let Some(grid) = crop(img, ax, ay, aw, ah) else { return Ok((Vec::new(), Vec::new())) };
    let mut words = read_words_gaps(engine, &grid, 1.0)?;
    // A bracket read on its own next to "[40" would hide that the name ends in a rank.
    words.retain(|wd| wd.text.chars().any(char::is_alphanumeric));
    for wd in &mut words {
        wd.left += ax.floor();
        wd.right += ax.floor();
        wd.top += ay.floor();
        wd.bottom += ay.floor();
    }
    words.sort_by(|a, b| a.top.total_cmp(&b.top).then(a.left.total_cmp(&b.left)));
    // Words into lines, and lines cut where a wide gap parts two tiles.
    let mut lines: Vec<Vec<&Word>> = Vec::new();
    for wd in &words {
        let mid = (wd.top + wd.bottom) / 2.0;
        match lines.iter_mut().find(|l| l.iter().any(|o| mid > o.top && mid < o.bottom)) {
            Some(l) => l.push(wd),
            None => lines.push(vec![wd]),
        }
    }
    struct Seg {
        left: f32,
        right: f32,
        top: f32,
        bottom: f32,
        text: String,
        /// How tall its last line is (a group's lines are stacked).
        line: f32,
    }
    let mut segs: Vec<Seg> = Vec::new();
    for mut l in lines {
        l.sort_by(|a, b| a.left.total_cmp(&b.left));
        let mut cur: Option<Seg> = None;
        for wd in l {
            let tall = wd.bottom - wd.top;
            match cur.as_mut() {
                Some(c) if wd.left - c.right < 1.2 * tall => {
                    c.right = c.right.max(wd.right);
                    c.top = c.top.min(wd.top);
                    c.bottom = c.bottom.max(wd.bottom);
                    c.text = format!("{} {}", c.text, wd.text);
                    c.line = c.bottom - c.top;
                }
                _ => {
                    segs.extend(cur.take());
                    cur = Some(Seg { left: wd.left, right: wd.right, top: wd.top, bottom: wd.bottom, text: wd.text.clone(), line: tall });
                }
            }
        }
        segs.extend(cur);
    }
    segs.sort_by(|a, b| a.top.total_cmp(&b.top));
    // Lines stacked closely, one over the other, are one tile's.
    let mut groups: Vec<Seg> = Vec::new();
    for sg in segs {
        let tall = sg.bottom - sg.top;
        // A name ends at its rank: the badges of the tile under it are not part of it. And a
        // name's lines are about as tall as each other: as its last line, not as the lines so
        // far together ("[30]" under "Ooliju Diato" and "Kuva Ghoulsaw" was left out).
        let open = |g: &Seg| !g.text.split_whitespace().last().is_some_and(arsenal_rank);
        let gtall = |g: &Seg| g.line;
        match groups.iter_mut().rev().find(|g| open(g) && sg.left < g.right && sg.right > g.left && sg.top >= g.top && sg.top - g.bottom < 0.8 * tall && (tall - gtall(g)).abs() < 0.4 * gtall(g).max(tall) && ((sg.left + sg.right) - (g.left + g.right)).abs() / 2.0 < 0.3 * (g.right - g.left).max(sg.right - sg.left)) {
            Some(g) => {
                g.left = g.left.min(sg.left);
                g.right = g.right.max(sg.right);
                g.bottom = g.bottom.max(sg.bottom);
                g.text = format!("{} {}", g.text, sg.text);
                g.line = tall;
            }
            None => groups.push(sg),
        }
    }
    let cands: Vec<&Candidate> = all.iter().filter(|(_, k)| matches!(k, Kind::Component | Kind::Other)).map(|(c, _)| c).collect();
    let (mut tiles, mut missed) = (Vec::new(), Vec::new());
    for g in groups {
        let mut ws: Vec<&str> = g.text.split_whitespace().collect();
        let mut ranked = false;
        while ws.len() > 1 && ws.last().is_some_and(|w| arsenal_rank(w)) {
            ws.pop();
            ranked = true;
        }
        // The name is the end of the text: a Lich's or Sister's name ("Vorn Takk Kuva Hek"), or
        // an icon read as letters, may stand in front of it. Of the ends that match about as well,
        // the longest wins: "Kuva Hek", not "Hek".
        let mut per_start: Vec<(usize, &Candidate, f32)> = Vec::new();
        for i in 0..ws.len() {
            let key = normalize(&ws[i..].join(" "));
            if key.len() < 3 {
                continue;
            }
            let mut here: Option<(&Candidate, f32)> = None;
            for c in &cands {
                let longest = key.len().max(c.key.len()) as f32;
                let cap = 1.0 - key.len().abs_diff(c.key.len()) as f32 / longest;
                if here.is_some_and(|b| cap <= b.1) {
                    continue;
                }
                let score = 1.0 - crate::relic_ocr::levenshtein(key.as_bytes(), c.key.as_bytes()) as f32 / longest;
                if here.is_none_or(|b| score > b.1) {
                    here = Some((c, score));
                }
            }
            if let Some((c, score)) = here {
                per_start.push((i, c, score));
            }
        }
        let top = per_start.iter().map(|p| p.2).fold(0.0f32, f32::max);
        let best: Option<(&Candidate, f32)> = per_start.iter().find(|p| p.2 >= top - 0.04).map(|p| (p.1, p.2));
        let (name, score) = match best {
            Some((c, score)) if score >= 0.85 => (Some(c.name.clone()), score),
            // A rank badge's digits read as "S 3" are no tile: a name has a few letters.
            Some((_, score)) if ranked && ws.iter().any(|w| w.len() >= 4 && w.chars().all(char::is_alphabetic)) => (None, score),
            _ => continue,
        };
        // Placed below, once the tile size is known; for now the name's middle and bottom.
        let tall = g.bottom - g.top;
        // Built and owned: never priced, whatever warframe.market lists by that name.
        let tile = Tile { text: g.text.clone(), name, slug: None, ducats: None, score, count: 1, count_text: None, rank: None, x: (g.left + g.right) / 2.0, y: g.bottom + 0.2 * tall, w: tall, h: tall, count_box: (0.0, 0.0, 0.0, 0.0), short: false };
        if ranked && tile.name.is_some() { tiles.push(tile) } else { missed.push(tile) }
    }
    // One tile size for the picker, from how far apart the names' middles stand: sized by each
    // name, the ticks sat at a different spot on every tile, and a wide read made a big one.
    let mut xs: Vec<f32> = tiles.iter().map(|t| t.x).collect();
    xs.sort_by(f32::total_cmp);
    let mut talls: Vec<f32> = tiles.iter().map(|t| t.h).collect();
    talls.sort_by(f32::total_cmp);
    // A two-line name's group is twice as tall: the shortest is one line.
    let tall = talls.first().copied().unwrap_or(1.0).max(1.0);
    let mut gaps: Vec<f32> = xs.windows(2).map(|p| p[1] - p[0]).filter(|d| *d > 5.0 * tall).collect();
    gaps.sort_by(f32::total_cmp);
    let pitch = gaps.first().copied().unwrap_or(9.0 * tall);
    let size = pitch * 0.95;
    for t in tiles.iter_mut().chain(&mut missed) {
        let (mid, bottom) = (t.x, t.y);
        (t.x, t.y, t.w, t.h) = (mid - size / 2.0, bottom - size, size, size);
        t.count_box = (t.x, t.y, 0.0, 0.0);
    }
    // One tile per place.
    tiles.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)).then(b.score.total_cmp(&a.score)));
    tiles.dedup_by(|b, a| (a.x - b.x).abs() < size / 2.0 && (a.y - b.y).abs() < size / 2.0);
    missed.retain(|m| !tiles.iter().any(|t| (t.x - m.x).abs() < size / 2.0 && (t.y - m.y).abs() < size / 2.0));
    Ok((tiles, missed.iter().map(Missed::of).collect()))
}

/// Places in a grid before its last tile where no tile was found: the grid has no holes, so there
/// is one whose text wasn't seen at all.
fn empty_places(tiles: &[Tile], f: Frame, screen: Screen) -> Vec<Missed> {
    let lay = if screen == Screen::Sell { &SELL } else { &GRID5 };
    let (Some(top), Some(last)) = (tiles.iter().map(|t| t.y).reduce(f32::min), tiles.last()) else { return Vec::new() };
    let (px, py) = (lay.pitch_x * f.scale, lay.pitch_y * f.scale);
    let place = |t: &Tile| (((t.y - top) / py).round() as usize * lay.cols) + ((t.x - f.x(lay.left)) / px).round().max(0.0) as usize;
    let taken: std::collections::BTreeSet<usize> = tiles.iter().map(place).collect();
    (0..place(last))
        .filter(|p| !taken.contains(p))
        .map(|p| Missed { text: String::new(), x: f.x(lay.left) + (p % lay.cols) as f32 * px, y: top + (p / lay.cols) as f32 * py, w: lay.width * f.scale, h: lay.height * f.scale })
        .collect()
}

/// Reads a whole inventory page. `all` is every name a tile can have, with its kind.
pub fn read_page(engine: &Engine, img: &RgbImage, all: &[(Candidate, Kind)]) -> Result<Option<Page>, String> {
    let (w, h) = img.dimensions();
    if w < 640 || h < 360 {
        return Err(format!("the picture is too small ({w}x{h}) to be a game screen"));
    }
    let Some((screen, kind)) = screen_of(engine, img)? else {
        // No inventory title: perhaps an Arsenal picker, which has none.
        let Some(area) = arsenal_area(engine, img)? else { return Ok(None) };
        let (tiles, missed) = read_arsenal(engine, img, area, all)?;
        return Ok(Some(Page { screen: Screen::Arsenal, kind: Kind::Component, tiles, missed, width: w, height: h }));
    };
    let f = Frame::of(w, h);
    let tiles = if screen == Screen::ModsStation {
        let cands = candidates_for(kind, all);
        let tiles = read_mods(engine, img, f, &cands)?;
        // A card whose name matched nothing gets a second look on its own, letters only. Not
        // every name short of letter for letter: the cards' art makes most of them so, and
        // looking at all of them again doubled the page's time.
        let mut looked: Vec<(Tile, bool)> = tiles.into_iter().map(|t| (t, false)).collect();
        reread_where(engine, img, &mut looked, &cands, |t, _| t.name.is_none() && !t.text.trim().is_empty())?;
        let mut tiles: Vec<Tile> = looked.into_iter().map(|(t, _)| t).collect();
        read_counts_by(engine, img, &mut tiles, true)?;
        tiles
    } else {
        let lay = if screen == Screen::Sell { &SELL } else { &GRID5 };
        let gy = f.y(lay.view_top - 6.0);
        let gh = (lay.view_bottom - lay.view_top + 12.0) * f.scale;
        let cands = candidates_for(kind, all);
        let rank = |t: &Tile| (kind == Kind::Arcane).then(|| rank_from_pixels(img, t, f.scale));
        // One read of the whole grid, its words kept apart by column so a line can't run on into
        // the next tile (it once took two: the grid whole and column by column, about twice the
        // time). Tiles not read letter for letter get a third look below.
        let gx = f.x(lay.left - 4.0);
        let gw = (lay.cols as f32 * lay.pitch_x + 8.0) * f.scale;
        let grid = crop(img, gx, gy, gw, gh).ok_or("the grid is outside the picture")?;
        let cuts: Vec<f32> = (1..lay.cols).map(|c| f.x(lay.left + c as f32 * lay.pitch_x - (lay.pitch_x - lay.width) / 2.0) - gx.max(0.0).floor()).collect();
        let mut whole = read_words_split(engine, &grid, &cuts, 8.0 * f.scale, 50.0 * f.scale)?;
        for wd in &mut whole {
            wd.left += gx.max(0.0).floor();
            wd.right += gx.max(0.0).floor();
            wd.top += gy.max(0.0).floor();
            wd.bottom += gy.max(0.0).floor();
        }
        let a = tiles_from_words(&whole, f, screen, &cands, kind == Kind::Arcane, rank);
        let mut tiles = better_reads(a, Vec::new());
        reread_unclear(engine, img, &mut tiles, &cands)?;
        let mut tiles: Vec<Tile> = tiles.into_iter().map(|(t, _)| t).collect();
        for t in &mut tiles {
            prefer_blueprint(t, &cands);
        }
        if screen == Screen::Arcanes {
            // Arcanes you don't own: listed, but without rank diamonds.
            tiles.retain(|t| diamonds_drawn(img, t, f.scale) >= 4);
        }
        read_counts(engine, img, &mut tiles)?;
        // Refined relics are their own items: "[Exceptional]" under the name gives the rank.
        for t in &mut tiles {
            if t.name.as_deref().is_some_and(|n| n.ends_with(" Relic")) {
                t.rank = refinement_of(&t.text);
            }
        }
        if screen == Screen::Sell {
            for t in &mut tiles {
                if t.count_text.is_some() && made_mark(img, t, f.scale) {
                    // The first number is how many of the finished item you have, not of this
                    // blueprint: a reusable blueprint (∞), owned once.
                    t.count = 1;
                    t.count_text = None;
                }
            }
        }
        tiles
    };
    let mut missed: Vec<Missed> = tiles.iter().filter(|t| t.name.is_none()).map(Missed::of).collect();
    // The Arcanes screen lists the ones you don't own too, and cards on the Mods screen can be
    // portraits: a place without a tile says nothing there.
    if matches!(screen, Screen::Sell | Screen::Refinement) {
        missed.extend(empty_places(&tiles, f, screen));
    }
    Ok(Some(Page { screen, kind, tiles, missed, width: w, height: h }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_amounts() {
        assert_eq!(parse_count("x27"), Some(27));
        assert_eq!(parse_count("X|2"), Some(12));
        assert_eq!(parse_count("x 1 1"), Some(11));
        assert_eq!(parse_count("3"), Some(3));
        assert_eq!(parse_count("914549"), Some(914549));
        assert_eq!(parse_count("903,047"), Some(903047));
        assert_eq!(parse_count("x"), None);
        assert_eq!(parse_count(""), None);
    }

    #[test]
    fn finds_the_scroll_handle() {
        let Ok(dir) = std::env::var("INVENTORY_SAMPLES") else { return };
        let at = |f: &str, screen| scroll_handle(&image::open(std::path::Path::new(&dir).join(f)).unwrap().into_rgb8(), screen);
        let (t, b) = at("sell-relics.png", Screen::Sell).unwrap();
        assert!(t.abs_diff(268) <= 3 && b.abs_diff(417) <= 3, "{t} {b}");
        let (t, b) = at("relics-refinement.png", Screen::Refinement).unwrap();
        assert!(t.abs_diff(268) <= 3 && b.abs_diff(310) <= 3, "{t} {b}");
        // The Mods screen's runs along the bottom.
        let (l, r) = at("mods-machine.png", Screen::ModsStation).unwrap();
        assert!(l.abs_diff(126) <= 3 && r.abs_diff(168) <= 3, "{l} {r}");
    }

    #[test]
    fn a_hole_in_the_grid_is_a_missed_tile() {
        let f = Frame::of(1920, 1080);
        let at = |col: usize, row: usize| Tile {
            text: "x".into(), name: Some("x".into()), slug: None, ducats: None, score: 1.0, count: 1, count_text: None, rank: None,
            x: f.x(SELL.left) + col as f32 * SELL.pitch_x, y: 210.0 + row as f32 * SELL.pitch_y, w: SELL.width, h: SELL.height,
            count_box: (0.0, 0.0, 0.0, 0.0), short: false,
        };
        // Two rows, the second ending after four tiles, with one hole in the first.
        let tiles: Vec<Tile> = (0..10).filter(|i| *i != 2).map(|i| at(i % 6, i / 6)).collect();
        let holes = empty_places(&tiles, f, Screen::Sell);
        assert_eq!(holes.len(), 1);
        assert!((holes[0].x - at(2, 0).x).abs() < 1.0 && (holes[0].y - 210.0).abs() < 1.0);
        assert!(empty_places(&[], f, Screen::Sell).is_empty());
    }

    #[test]
    fn relic_codes() {
        let all = [Candidate::new("Meso X1 Relic", None, None), Candidate::new("Meso T1 Relic", None, None), Candidate::new("Meso T2 Relic", None, None), Candidate::new("Requiem Eterna Relic", None, None)];
        let refs: Vec<&Candidate> = all.iter().collect();
        let read = |t: &str| best_match_refs(t, &refs).map(|(c, _)| c.name.as_str());
        assert_eq!(read("Meso X1 Relic"), Some("Meso X1 Relic"));
        assert_eq!(read("Meso TT Relic"), Some("Meso T1 Relic"));
        assert_eq!(read("Meso T2 Relic [Exceptional]"), Some("Meso T2 Relic"));
        assert_eq!(read("Requiem Eterna Relic"), Some("Requiem Eterna Relic"));
    }

    #[test]
    fn refinements() {
        assert_eq!(refinement_of("Meso K9 Relic [Exceptional]"), Some(1));
        assert_eq!(refinement_of("Lith G1 Relic Flawless]"), Some(2));
        assert_eq!(refinement_of("Axi A2 Relic [Radiamt]"), Some(3));
        assert_eq!(refinement_of("Meso K9 Relic"), None);
    }

    #[test]
    fn rank_tags() {
        for w in ["[30]", "(30]", "30]", "[0]", "130", "[40]", "{30}", "[341", "301", "1301"] {
            assert!(is_rank_tag(w), "{w}");
        }
        for w in ["Relic", "A22", "30", "1200", "Cyte-09", "x3", "[99]", "551", "1501", "1991"] {
            assert!(!is_rank_tag(w), "{w}");
        }
    }

    #[test]
    fn pieces_of_blueprint() {
        for w in ["Bi", "B", "Bl", "Blueprnt", "Bprint", "BeprintBleprintBlueprint", "Bueprnt"] {
            assert!(blueprint_piece(w), "{w}");
        }
        for w in ["Barrel", "Blade", "Systems", "Nyx", "Bo"] {
            assert!(!blueprint_piece(w), "{w}");
        }
    }

    #[test]
    fn grid_lines_are_not_an_amount() {
        // A tile's background: dark with thin grey lines, which OCR reads as "|||".
        let mut lines = RgbImage::from_pixel(60, 30, image::Rgb([40, 60, 70]));
        for x in (5..60).step_by(9) {
            for y in 0..30 {
                lines.put_pixel(x, y, image::Rgb([120, 135, 140]));
            }
        }
        assert!(badge_for_test(lines.clone()).is_none());
        // A white digit on it: kept, and the lines are gone.
        for x in 10..14 {
            for y in 5..25 {
                lines.put_pixel(x, y, image::Rgb([250, 250, 250]));
            }
        }
        let kept = badge_for_test(lines).unwrap();
        assert_eq!(kept.get_pixel(23, 10).0, [24, 34, 44]);
        assert_eq!(kept.get_pixel(11, 10).0, [250, 250, 250]);
    }

    #[test]
    fn knows_the_screens() {
        let t = |a: &[&str]| screen_from_title(&a.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(t(&["T+ INVENTORY/SELL o", "PRIME PARTS"]), Some((Screen::Sell, Kind::PrimePart)));
        assert_eq!(t(&["*+NVENTORY/SELL", "ARCANES"]), Some((Screen::Sell, Kind::Arcane)));
        assert_eq!(t(&["T+ INVENTORY/SELL", "RELICS"]), Some((Screen::Sell, Kind::Relic)));
        assert_eq!(t(&["T+ INVENTORY/SELL", "WARFRAMES"]), Some((Screen::Sell, Kind::Other)));
        assert_eq!(t(&["T+ INVENTORY/SELL", "RESOURCES"]), Some((Screen::Sell, Kind::Resource)));
        assert_eq!(t(&["T+ INVENTORY/SELL", "BLUEPRINTS"]), Some((Screen::Sell, Kind::Blueprint)));
        assert_eq!(t(&["T+ INVENTORY/SELL", "COMPONENTS"]), Some((Screen::Sell, Kind::Component)));
        assert_eq!(t(&["+ VO D RELICS/REFINFMFNT o", "ALL"]), Some((Screen::Refinement, Kind::Relic)));
        assert_eq!(t(&["T+ARCANES O", "ALL"]), Some((Screen::Arcanes, Kind::Arcane)));
        assert_eq!(t(&["T+ INVENTORYMODS"]), Some((Screen::ModsStation, Kind::Mod)));
        assert_eq!(t(&["MARKET"]), None);
    }

    #[test]
    fn diamonds_are_not_names() {
        assert!(is_diamonds("ODDDD"));
        assert!(is_diamonds("00OOO"));
        assert!(!is_diamonds("Arcane Aegis"));
    }
    /// The reader, and every name on warframe.market with its kind.
    fn load(models: &str, items: &str) -> (crate::relic_ocr::Reader, Vec<(Candidate, Kind)>) {
        let models = std::path::Path::new(models);
        let reader = crate::relic_ocr::Reader::load(&models.join("text-detection.onnx"), &models.join("text-recognition.onnx")).unwrap();
        let body: serde_json::Value = serde_json::from_slice(&std::fs::read(items).unwrap()).unwrap();
        let all: Vec<(Candidate, Kind)> = crate::market::parse_items(&body)
            .unwrap()
            .into_iter()
            .filter(|it| !it.tags.iter().any(|t| t == "set"))
            .map(|it| {
                let has = |t: &str| it.tags.iter().any(|x| x == t);
                let kind = if has("relic") { Kind::Relic } else if has("arcane_enhancement") { Kind::Arcane } else if has("mod") { Kind::Mod } else if it.ducats.is_some() { Kind::PrimePart } else { Kind::Other };
                (Candidate::new(&it.name, Some(it.slug.clone()), it.ducats), kind)
            })
            .collect();
        (reader, all)
    }

    /// Extra pictures (INVENTORY_EXTRA, a folder): every tile printed with what its amount read as.
    #[test]
    fn reads_extra_pictures() {
        let (Ok(extra), Ok(models), Ok(items)) = (std::env::var("INVENTORY_EXTRA"), std::env::var("RELIC_MODELS"), std::env::var("INVENTORY_ITEMS")) else { return };
        let (reader, mut all) = load(&models, &items);
        let known: std::collections::BTreeSet<String> = all.iter().map(|(c, _)| c.name.to_lowercase()).collect();
        all.extend(crate::inventory::scan_names().iter().filter(|(n, _)| !known.contains(&n.to_lowercase())).map(|(n, k)| (Candidate::new(n, None, None), *k)));
        let mut files: Vec<_> = std::fs::read_dir(&extra).unwrap().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "png")).collect();
        files.sort();
        for f in files {
            let img = image::open(&f).unwrap().into_rgb8();
            let started = std::time::Instant::now();
            let page = match read_page(reader.engine(), &img, &all) { Ok(p) => p, Err(e) => { println!("{}: {e}", f.display()); continue } };
            let Some(page) = page else { println!("{}: not an inventory screen", f.display()); continue };
            println!("{}: {:?} {:?} in {} ms", f.display(), page.screen, page.kind, started.elapsed().as_millis());
            for m in &page.missed {
                println!("  missed {:?} at {:.0},{:.0} {:.0}x{:.0}", m.text, m.x, m.y, m.w, m.h);
            }
            for t in &page.tiles {
                println!("  {:?} x{} <- {:?} count {:?} ({:.2}) at {:.0},{:.0} rank {:?}", t.name, t.count, t.text, t.count_text, t.score, t.x, t.y, t.rank);
            }
        }
    }

    /// Reads real screenshots when INVENTORY_SAMPLES points at the folder of them (mods-machine.png,
    /// relics-refinement.png, arcanes-machine.png, sell-arcanes.png, sell-prime-parts.png,
    /// user-sell-all-1.png, user-sell-all-2.png (optional),
    /// sell-relics.png), RELIC_MODELS at the OCR models and INVENTORY_ITEMS at a saved
    /// warframe.market `/v2/items` answer: `cargo test --release inventory_ocr -- --nocapture`.
    #[test]
    fn reads_sample_screenshots() {
        let (Ok(dir), Ok(models), Ok(items)) = (std::env::var("INVENTORY_SAMPLES"), std::env::var("RELIC_MODELS"), std::env::var("INVENTORY_ITEMS")) else { return };
        let (reader, all) = load(&models, &items);
        let read = |f: &str| {
            let img = image::open(std::path::Path::new(&dir).join(f)).unwrap().into_rgb8();
            let page = read_page(reader.engine(), &img, &all).unwrap().unwrap();
            for t in &page.tiles {
                println!("{f}: {:?} x{} r{:?} <- {:?} ({:.2}) count {:?}", t.name, t.count, t.rank, t.text, t.score, t.count_text);
            }
            page
        };
        let find = |p: &Page, name: &str| p.tiles.iter().find(|t| t.name.as_deref() == Some(name)).cloned();

        let p = read("sell-relics.png");
        assert_eq!((p.screen, p.kind, p.tiles.len()), (Screen::Sell, Kind::Relic, 18));
        assert_eq!(find(&p, "Axi A22 Relic").unwrap().count, 2);
        assert_eq!(find(&p, "Axi C12 Relic").unwrap().count, 1);
        assert_eq!(find(&p, "Lith E2 Relic").unwrap().count, 9);

        let p = read("sell-prime-parts.png");
        assert_eq!((p.screen, p.kind), (Screen::Sell, Kind::PrimePart));
        assert!(p.tiles.iter().filter(|t| t.name.is_some()).count() >= 16);
        assert_eq!(find(&p, "Astilla Prime Receiver").unwrap().count, 3);
        assert_eq!(find(&p, "Caliban Prime Chassis Blueprint").unwrap().count, 2);
        // The cut-off bottom row is left for later.
        assert!(find(&p, "Dual Zoren Prime Blade").is_none() && find(&p, "Dual Zoren Prime Handle").is_none());

        let p = read("sell-arcanes.png");
        assert_eq!((p.kind, p.tiles.len()), (Kind::Arcane, 18));
        assert_eq!(find(&p, "Arcane Energize").unwrap().rank, Some(5));

        let p = read("relics-refinement.png");
        assert_eq!((p.screen, p.tiles.len()), (Screen::Refinement, 20));
        assert_eq!(find(&p, "Meso V15 Relic").unwrap().count, 27);
        assert_eq!(find(&p, "Requiem Eterna Relic").unwrap().count, 17);
        assert_eq!(find(&p, "Neo C11 Relic").unwrap().count, 11);

        let p = read("arcanes-machine.png");
        assert_eq!(p.screen, Screen::Arcanes);
        assert_eq!(find(&p, "Arcane Aegis").unwrap().rank, Some(5));
        assert_eq!(find(&p, "Arcane Bellicose").map(|t| t.rank), Some(Some(5)));
        let akimbo: Vec<_> = p.tiles.iter().filter(|t| t.name.as_deref() == Some("Akimbo Slip Shot")).map(|t| (t.count, t.rank)).collect();
        assert_eq!(akimbo, vec![(1, Some(1)), (3, Some(0))]);

        // Real Sell > All screens (screenshots put into a 1440p frame): every tile named,
        // built parts told from blueprints, and amounts without extra digits.
        if std::path::Path::new(&dir).join("user-sell-all-1.png").exists() {
            let mut all = all.clone();
            let known: std::collections::BTreeSet<String> = all.iter().map(|(c, _)| c.name.to_lowercase()).collect();
            all.extend(crate::inventory::scan_names().iter().filter(|(n, _)| !known.contains(&n.to_lowercase())).map(|(n, k)| (Candidate::new(n, None, None), *k)));
            let page = |f: &str| read_page(reader.engine(), &image::open(std::path::Path::new(&dir).join(f)).unwrap().into_rgb8(), &all).unwrap().unwrap();
            let p = page("user-sell-all-1.png");
            assert_eq!(p.tiles.len(), 18);
            for (name, count) in [("Miter Barrel", 1), ("Miter Chassis", 2), ("Mutagen Mass Blueprint", 26), ("Nekros Neuroptics Blueprint", 1), ("Nekros Systems Blueprint", 1), ("Oberon Neuroptics Blueprint", 6), ("Oberon Systems Blueprint", 7)] {
                assert_eq!(find(&p, name).map(|t| t.count), Some(count), "{name}");
            }
            let p = page("user-sell-all-2.png");
            assert_eq!(p.tiles.len(), 18);
            for (name, count) in [("Octavia Prime Chassis Blueprint", 1), ("Octavia Prime Neuroptics Blueprint", 2), ("Octavia Prime Systems Blueprint", 1), ("Odonata Harness Blueprint", 1), ("Orvius Disc", 24), ("Parallax Fuselage Blueprint", 4)] {
                assert_eq!(find(&p, name).map(|t| t.count), Some(count), "{name}");
            }
            assert!(p.tiles.iter().all(|t| t.name.is_some()));
            assert_eq!(find(&page("user-sell-all-1.png"), "Nyx Systems Blueprint").map(|t| t.count), Some(6));
            // Four Prime tiles over the second row: Akjagara Prime Blueprint, which
            // showed no tick in the game, among them.
            if std::path::Path::new(&dir).join("sell-akjagara.png").exists() {
                let p = page("sell-akjagara.png");
                assert_eq!(p.tiles.len(), 18);
                for name in ["Acceltra Prime Blueprint", "Akbolto Prime Blueprint", "Akjagara Prime Blueprint"] {
                    assert_eq!(find(&p, name).map(|t| t.count), Some(1), "{name}");
                }
            }
        }

        // Built frames (one-word names, a "[30]" rank after the name) with two amounts
        // drawn in: a big one with a thousands comma and a lone digit. And his arcanes page,
        // which showed each tile twice.
        if std::path::Path::new(&dir).join("user-frames.png").exists() {
            let mut all = all.clone();
            let known: std::collections::BTreeSet<String> = all.iter().map(|(c, _)| c.name.to_lowercase()).collect();
            all.extend(crate::inventory::scan_names().iter().filter(|(n, _)| !known.contains(&n.to_lowercase())).map(|(n, k)| (Candidate::new(n, None, None), *k)));
            let page = |f: &str| read_page(reader.engine(), &image::open(std::path::Path::new(&dir).join(f)).unwrap().into_rgb8(), &all).unwrap().unwrap();
            let p = page("user-frames.png");
            assert_eq!(p.tiles.len(), 12);
            assert!(p.tiles.iter().all(|t| t.name.is_some()));
            for name in ["Ash Prime", "Baruuk Prime", "Cyte-09", "Dante", "Follie", "Ember Prime"] {
                assert!(find(&p, name).is_some(), "{name}");
            }
            // A drawn-in amount on the first tile; the Ayatan's 60 stands by the hammer figure, so
            // it is the stars owned, not blueprints.
            assert_eq!(p.tiles.iter().find(|t| t.name.as_deref() == Some("Secondary Surge")).map(|t| t.count), Some(419_263));
            assert_eq!(find(&p, "Ayatan Amber Star Blueprint").map(|t| t.count), Some(1));
            assert_eq!(find(&p, "Brysko").map(|t| t.count), Some(4));
            let p = page("user-sell-arcanes.png");
            assert_eq!(p.tiles.len(), 12);
            for (name, count) in [("Arcane Camisado", 1), ("Arcane Concentration", 11), ("Arcane Crepuscular", 19), ("Arcane Ice Storm", 3), ("Arcane Power Ramp", 2)] {
                assert_eq!(find(&p, name).map(|t| t.count), Some(count), "{name}");
            }
        }

        // The Mods screen: cards that scroll sideways, the copies at each card's top left in the
        // card's colour. Cards cut off at the right edge and nameless portrait cards are left out.
        let mods = |f: &str| -> Option<Page> { std::path::Path::new(&dir).join(f).exists().then(|| read(f)) };
        let count_of = |p: &Page, name: &str| p.tiles.iter().find(|t| t.name.as_deref() == Some(name)).map(|t| t.count);
        if let Some(p) = mods("mods-machine.png") {
            assert_eq!(p.screen, Screen::ModsStation);
            assert!(p.tiles.len() >= 18 && p.tiles.len() <= 19, "{}", p.tiles.len());
            for (name, count) in [("Redirection", 221), ("Detonation Injector", 207), ("Slip Magazine", 198), ("Intruder", 192), ("Calculated Redirection", 179), ("Revenge", 156), ("Cleanse Infested", 154), ("Shocking Touch", 159)] {
                assert_eq!(count_of(&p, name), Some(count), "{name}");
            }
        }
        if let Some(p) = mods("user-mods-warframe.png") {
            for (name, count) in [("Redirection", 264), ("Warm Coat", 170), ("Diamond Skin", 161), ("Steel Fiber", 75), ("Flame Repellent", 68), ("Regenerating Vitality", 40), ("Thief's Wit", 36), ("Summoner's Wrath", 26), ("Streamline", 23)] {
                assert_eq!(count_of(&p, name), Some(count), "{name}");
            }
            assert!(p.tiles.len() == 21, "{}", p.tiles.len());
        }
        if let Some(p) = mods("user-mods-all.png") {
            for (name, count) in [("Redirection", 264), ("Detonation Injector", 218), ("Expel Infested", 204), ("Calculated Redirection", 179), ("Revenge", 189), ("Shocking Touch", 166), ("Fast Hands", 169)] {
                assert_eq!(count_of(&p, name), Some(count), "{name}");
            }
            // 21 cards less the two portraits.
            assert_eq!(p.tiles.len(), 19);
        }

        // A refined relic, its refinement on a second line: its own entry, rank 1.
        if std::path::Path::new(&dir).join("user-relics-refined.png").exists() {
            let p = read("user-relics-refined.png");
            let got: Vec<(Option<String>, u32, Option<u32>)> = p.tiles.iter().map(|t| (t.name.clone(), t.count, t.rank)).collect();
            assert_eq!(got, vec![(Some("Meso K9 Relic".into()), 15, None), (Some("Meso K9 Relic".into()), 1, Some(1)), (Some("Meso L4 Relic".into()), 20, None)]);
        }

        // Real Arsenal pickers (pictures put into a 1440p frame).
        if std::path::Path::new(&dir).join("arsenal-frames.png").exists() {
            let mut all = all.clone();
            let known: std::collections::BTreeSet<String> = all.iter().map(|(c, _)| c.name.to_lowercase()).collect();
            all.extend(crate::inventory::scan_names().iter().filter(|(n, _)| !known.contains(&n.to_lowercase())).map(|(n, k)| (Candidate::new(n, None, None), *k)));
            let names = |f: &str| {
                let p = read_page(reader.engine(), &image::open(std::path::Path::new(&dir).join(f)).unwrap().into_rgb8(), &all).unwrap().unwrap();
                assert_eq!(p.screen, Screen::Arsenal);
                let mut n: Vec<String> = p.tiles.iter().map(|t| t.name.clone().unwrap_or_else(|| format!("? {}", t.text))).collect();
                n.sort();
                n
            };
            assert_eq!(names("arsenal-frames.png"), ["Khora Prime", "Mesa Prime", "Nokko", "Octavia Prime", "Saryn Prime", "Titania Prime", "Volt Prime", "Wisp Prime", "Wukong Prime"]);
            // Six across, three of them Kuva weapons with their Lich's name above.
            assert_eq!(names("arsenal-kuva.png"), ["Ignis Wraith", "Komorex", "Kuva Bramma", "Kuva Hek", "Kuva Karak", "Lanka"]);
            assert_eq!(names("arsenal-frames-2.png"), ["Baruuk Prime", "Equinox Prime", "Gauss Prime", "Hydroid", "Loki Prime", "Mag Prime", "Mesa", "Oberon Prime", "Styanax Prime"]);
            // Kuva weapons again, one with its rank on a third line, and "[30]" read as "1301".
            if std::path::Path::new(&dir).join("arsenal-kuva-2.png").exists() {
                assert_eq!(names("arsenal-kuva-2.png"), ["Komorex", "Kompressa Prime", "Kronen Prime", "Kuva Bramma", "Kuva Ghoulsaw", "Kuva Hek"]);
            }
            // A syandana picker: nothing there is in the inventory lists, so nothing is labelled.
            if std::path::Path::new(&dir).join("arsenal-syandanas.png").exists() {
                assert!(names("arsenal-syandanas.png").is_empty());
            }
            assert_eq!(names("arsenal-weapons.png"), ["Boar Prime", "Cedo Prime", "Coda Bassocyst", "Coda Bubonico", "Ignis Wraith", "Kuva Bramma", "Latron Prime", "Torid"]);
        }
    }
}
