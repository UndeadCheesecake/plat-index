//! Reads the item names off Warframe's relic reward screen ("Select a reward").
//!
//! The names sit in one row a little above the middle of the screen, one card per squad member
//! (up to four), and the row scales with the screen's height. So only that band is cut out and
//! read with `ocr` (in pure Rust, its models bundled with the app), the words are
//! grouped by card, and each card's text is matched against the names of everything a relic can
//! give. A fuzzy match is enough: the list of possible names is short and the OCR only has to get
//! most letters right.

use image::RgbImage;
use ocrs::TextItem;
use serde::Serialize;

use crate::ocr::Engine;

/// Where the reward names are, in pixels of a 1920x1080 screen, measured from the screen's middle.
/// The cards span about 1720 px; the band leaves room for names that wrap onto two lines.
const BAND_HALF_WIDTH: f32 = 900.0;
const BAND_TOP: f32 = 150.0;
const BAND_BOTTOM: f32 = 30.0;
/// The lowest similarity (0..1) a card's text needs to count as a match.
const MIN_SCORE: f32 = 0.72;

/// One name the reward screen can show.
#[derive(Clone, Debug)]
pub struct Candidate {
    pub name: String,
    pub slug: Option<String>,
    pub ducats: Option<u32>,
    pub(crate) key: String,
}

impl Candidate {
    pub fn new(name: &str, slug: Option<String>, ducats: Option<u32>) -> Candidate {
        Candidate { key: normalize(name), name: name.to_string(), slug, ducats }
    }
}

/// Relic rewards that warframe.market doesn't trade, so they are not in its item list.
pub const UNTRADED: &[&str] = &[
    "Forma Blueprint",
    "2X Forma Blueprint",
    "1200X Kuva",
    "Ayatan Amber Star",
    "Riven Sliver",
    "Exilus Warframe Adapter Blueprint",
    "Exilus Weapon Adapter Blueprint",
    "Kuva",
    "Void Traces",
];

/// One reward card as read from the screen.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Reward {
    /// What the OCR read on the card.
    pub text: String,
    /// The item it matched; None when nothing matched well enough.
    pub name: Option<String>,
    pub slug: Option<String>,
    pub ducats: Option<u32>,
    /// How sure the match is, 0..1.
    pub score: f32,
    /// Left and right edges of the card's name, in pixels of the picture.
    #[serde(skip)]
    pub left: f32,
    #[serde(skip)]
    pub right: f32,
    /// Top and bottom of the name, in pixels of the picture.
    #[serde(skip)]
    pub top: f32,
    #[serde(skip)]
    pub bottom: f32,
    /// Which card from the left this is, counting every card on the screen (unread ones too).
    pub slot: Option<usize>,
}

/// One look of the reward screen, in pixels of a 1080p screen. The row of cards is always centred
/// horizontally and scales with the screen's height (with its width on screens narrower than 16:9).
#[derive(Debug)]
struct Layout {
    /// Distance between the left edges of neighbouring cards, and a card's width.
    pitch: f32,
    width: f32,
    /// The name is centred on the card (else it starts `inset` right of the card's left edge).
    centred: bool,
    inset: f32,
    /// The price strip: its top, measured from the screen's middle, and its height.
    strip_top: f32,
    strip_height: f32,
}

const LAYOUTS: [Layout; 2] = [
    // "SELECT A REWARD": wide cards, upper-case names left-aligned at their foot, the squad's names
    // under them. Measured on 1440p and 3440x1440 screenshots.
    Layout { pitch: 432.0, width: 418.5, centred: false, inset: 11.0, strip_top: -5.0, strip_height: 112.0 },
    // The newer screen (a countdown on top, "Steel Path Bonus" and "Endless Bonus" under the row):
    // narrower cards, the name centred at the card's foot, a bar and the squad's names under it.
    // The strip goes between the squad's names and the bonus line. Measured on a 1440p screenshot.
    Layout { pitch: 242.5, width: 236.3, centred: true, inset: 0.0, strip_top: -12.0, strip_height: 100.0 },
];

/// Where the price strip goes under the cards, in pixels of the picture, and where each card is
/// within it (as fractions of its width, so the overlay page can lay them out at any scale).
#[derive(Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Strip {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    /// How many cards the screen shows.
    pub cards: usize,
    /// Distance between card edges, and card width, as fractions of the strip's width.
    pub pitch: f32,
    pub card_width: f32,
}

impl Layout {
    fn block(&self, n: usize) -> f32 {
        n as f32 * self.pitch - (self.pitch - self.width)
    }

    fn slot_left(&self, n: usize, i: usize, cx: f32, scale: f32) -> f32 {
        cx - self.block(n) * scale / 2.0 + i as f32 * self.pitch * scale
    }

    /// Where a reward's name puts its card's left edge.
    fn card_edge(&self, r: &Reward, scale: f32) -> f32 {
        if self.centred {
            (r.left + r.right) / 2.0 - self.width * scale / 2.0
        } else {
            r.left - self.inset * scale
        }
    }
}

/// The best (layout, card count, slot of each reward) for some rewards: the screen and card count
/// whose card edges fit the text best win.
fn fit(rewards: &[&Reward], w: u32, h: u32) -> Option<(usize, usize, Vec<usize>)> {
    if rewards.is_empty() {
        return None;
    }
    let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
    let cx = w as f32 / 2.0;
    let mut best: Option<(f32, usize, usize, Vec<usize>)> = None;
    for (li, layout) in LAYOUTS.iter().enumerate() {
        for n in rewards.len().min(4)..=4 {
            let mut cost = 0.0;
            let mut slots = Vec::new();
            for r in rewards {
                let edge = layout.card_edge(r, scale);
                let i = ((edge - layout.slot_left(n, 0, cx, scale)) / (layout.pitch * scale)).round().clamp(0.0, (n - 1) as f32) as usize;
                cost += (edge - layout.slot_left(n, i, cx, scale)).abs();
                slots.push(i);
            }
            // Two rewards on one card means this count is wrong.
            let mut seen = slots.clone();
            seen.sort();
            seen.dedup();
            if seen.len() != slots.len() {
                continue;
            }
            if best.as_ref().is_none_or(|b| cost < b.0 - 1.0) {
                best = Some((cost, li, n, slots));
            }
        }
    }
    best.map(|(_, li, n, slots)| (li, n, slots))
}

/// Where the strip goes for `n` cards of `layout`.
fn strip_for(layout: &Layout, n: usize, w: u32, h: u32) -> Strip {
    let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
    let cx = w as f32 / 2.0;
    let width = layout.block(n) * scale;
    Strip {
        x: layout.slot_left(n, 0, cx, scale).round() as i32,
        y: (h as f32 / 2.0 + layout.strip_top * scale).round() as i32,
        width: width.round() as u32,
        height: (layout.strip_height * scale).round() as u32,
        cards: n,
        pitch: layout.pitch * scale / width,
        card_width: layout.width * scale / width,
    }
}

/// Works out which reward screen this is, how many cards it shows and which card each reward is
/// on. The row is centred, so three cards sit half a card further right than four. The names that
/// matched an item decide (unmatched text can be two names the OCR ran together, or noise); an
/// unmatched reading then takes the card it sits on, unless a matched name has it already, and is
/// dropped otherwise. A card the OCR missed still counts, so the others keep their place.
pub fn place_cards(rewards: &mut Vec<Reward>, w: u32, h: u32) -> Option<Strip> {
    place(rewards, w, h).map(|(li, n)| strip_for(&LAYOUTS[li], n, w, h))
}

fn place(rewards: &mut Vec<Reward>, w: u32, h: u32) -> Option<(usize, usize)> {
    let named: Vec<&Reward> = rewards.iter().filter(|r| r.name.is_some()).collect();
    let deciding: Vec<&Reward> = if named.is_empty() { rewards.iter().collect() } else { named };
    let (li, n, _) = fit(&deciding, w, h)?;
    let layout = &LAYOUTS[li];
    let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
    let cx = w as f32 / 2.0;
    let slot_of = |r: &Reward| {
        let edge = layout.card_edge(r, scale);
        ((edge - layout.slot_left(n, 0, cx, scale)) / (layout.pitch * scale)).round().clamp(0.0, (n - 1) as f32) as usize
    };
    for r in rewards.iter_mut() {
        r.slot = Some(slot_of(r));
    }
    let taken: Vec<usize> = rewards.iter().filter(|r| r.name.is_some()).filter_map(|r| r.slot).collect();
    let mut seen = Vec::new();
    rewards.retain(|r| {
        let slot = r.slot.unwrap_or(0);
        if r.name.is_none() && (taken.contains(&slot) || seen.contains(&slot)) {
            return false;
        }
        seen.push(slot);
        true
    });
    rewards.sort_by_key(|r| r.slot);
    Some((li, n))
}

/// Upper-case letters and digits with single spaces: how names are compared.
pub fn normalize(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let c = if c == '&' { ' ' } else { c };
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_uppercase());
        } else if !out.ends_with(' ') && !out.is_empty() {
            out.push(' ');
        }
    }
    // "Silva & Aegis Prime" and "Silva and Aegis Prime" are the same item.
    out.trim_end().replace(" AND ", " ")
}

pub(crate) fn levenshtein(a: &[u8], b: &[u8]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut cur = vec![0; b.len() + 1];
    for (i, ca) in a.iter().enumerate() {
        cur[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            cur[j + 1] = (prev[j] + cost).min(prev[j + 1] + 1).min(cur[j] + 1);
        }
        std::mem::swap(&mut prev, &mut cur);
    }
    prev[b.len()]
}

/// 1 for the same text, 0 for nothing in common.
pub fn similarity(a: &str, b: &str) -> f32 {
    let longest = a.len().max(b.len());
    if longest == 0 {
        return 0.0;
    }
    1.0 - levenshtein(a.as_bytes(), b.as_bytes()) as f32 / longest as f32
}

/// The candidate closest to `text`, with its similarity.
pub fn best_match<'a>(text: &str, candidates: &'a [Candidate]) -> Option<(&'a Candidate, f32)> {
    let key = normalize(text);
    if key.len() < 4 {
        return None;
    }
    candidates
        .iter()
        .map(|c| (c, similarity(&key, &c.key)))
        .max_by(|a, b| a.1.total_cmp(&b.1))
}

/// Like `best_match`, but first among `pool` (what this mission's relics can give): a good match
/// there wins even when OCR noise makes some other item score a little higher.
pub fn best_match_in<'a>(text: &str, pool: &'a [Candidate], all: &'a [Candidate]) -> Option<(&'a Candidate, f32)> {
    if !pool.is_empty() {
        if let Some(hit) = best_match(text, pool).filter(|(_, score)| *score >= MIN_SCORE) {
            return Some(hit);
        }
    }
    best_match(text, all)
}

/// A line of text the OCR found, in pixels of the cut-out band.
#[derive(Clone, Debug)]
pub struct Line {
    pub text: String,
    pub left: f32,
    pub right: f32,
    pub top: f32,
    pub height: f32,
}

/// True when one of `names` is read in `lines`.
pub fn shows_any(lines: &[Line], scale: f32, names: &[String]) -> bool {
    let cands: Vec<Candidate> = names.iter().map(|n| Candidate::new(n, None, None)).collect();
    !cands.is_empty() && rewards_from_lines(lines, scale, &[], &cands).iter().any(|r| r.name.is_some())
}

/// The left and right edges of some lines.
fn span(lines: &[&Line]) -> (f32, f32) {
    (lines.iter().map(|l| l.left).fold(f32::MAX, f32::min), lines.iter().map(|l| l.right).fold(f32::MIN, f32::max))
}

/// The top and bottom of some lines.
fn rows(lines: &[&Line]) -> (f32, f32) {
    (lines.iter().map(|l| l.top).fold(f32::MAX, f32::min), lines.iter().map(|l| l.top + l.height).fold(f32::MIN, f32::max))
}

/// Text on or around the reward screen that is never a reward's name: a squad member still
/// choosing ("Selection Pending..."), the card's corner labels ("Owned", "7 Crafted"), the bonus
/// lines, and relic names (the endless missions' relic choice between rounds, "Lith Q2 Relic [Radiant]").
pub fn is_noise(text: &str) -> bool {
    let key = normalize(text);
    const WORDS: &[&str] = &["SELECTION", "PENDING", "NO RELIC", "OWNED", "CRAFTED", "STEEL PATH BONUS", "ENDLESS BONUS", "RELIC OPENED", "SELECT A REWARD", "RADIANT", "FLAWLESS", "EXCEPTIONAL", "INTACT"];
    if WORDS.iter().any(|w| key.contains(w)) {
        return true;
    }
    // "LITH Q2 RELIC", "MESO V15 RELIC", "REQUIEM IV RELIC": an era, a code, the word.
    let words: Vec<&str> = key.split(' ').collect();
    words.iter().any(|w| *w == "RELIC" || *w == "RELLC" || *w == "RELIG")
        && words.iter().any(|w| ["LITH", "MESO", "NEO", "AXI", "REQUIEM", "VANGUARD"].iter().any(|era| similarity(w, era) >= 0.75))
}

/// Groups lines into cards (lines whose horizontal spans overlap belong to one card), then reads
/// each card's name: the run of one to three stacked lines that best matches a known name.
/// `pool` is what this mission's relics can give, when EE.log said; it may be empty.
pub fn rewards_from_lines(lines: &[Line], scale: f32, pool: &[Candidate], candidates: &[Candidate]) -> Vec<Reward> {
    // Names are 18-30 px tall at 1080p; anything far off is an icon, a count or noise.
    let mut lines: Vec<&Line> = lines
        .iter()
        .filter(|l| l.height >= 11.0 * scale && l.height <= 45.0 * scale && normalize(&l.text).len() >= 3 && !is_noise(&l.text))
        .collect();
    lines.sort_by(|a, b| a.left.total_cmp(&b.left));
    let mut cards: Vec<Vec<&Line>> = Vec::new();
    let mut card_right = f32::MIN;
    for line in lines {
        match cards.last_mut() {
            Some(card) if line.left <= card_right => {
                card.push(line);
                card_right = card_right.max(line.right);
            }
            _ => {
                cards.push(vec![line]);
                card_right = line.right;
            }
        }
    }
    let mut out = Vec::new();
    for mut card in cards {
        card.sort_by(|a, b| a.top.total_cmp(&b.top));
        let mut best: Option<(String, &Candidate, f32, (f32, f32), (f32, f32))> = None;
        let mut fallback = String::new();
        for start in 0..card.len() {
            for end in start + 1..=(start + 3).min(card.len()) {
                let text = card[start..end].iter().map(|l| l.text.trim()).collect::<Vec<_>>().join(" ");
                if text.len() > fallback.len() {
                    fallback = text.clone();
                }
                if let Some((cand, score)) = best_match_in(&text, pool, candidates) {
                    if best.as_ref().is_none_or(|b| score > b.2) {
                        best = Some((text, cand, score, span(&card[start..end]), rows(&card[start..end])));
                    }
                }
            }
        }
        match best {
            Some((text, cand, score, (left, right), (top, bottom))) if score >= MIN_SCORE => out.push(Reward {
                text,
                name: Some(cand.name.clone()),
                slug: cand.slug.clone(),
                ducats: cand.ducats,
                score,
                left,
                right,
                top,
                bottom,
                slot: None,
            }),
            // A card of short noise (a lone letter of the artwork) is not a reward, nor a lone word:
            // every reward name has two words or more, a squad member's name has one.
            _ if normalize(&fallback).len() >= 8 && fallback.split_whitespace().count() >= 2 => out.push(Reward {
                text: fallback,
                name: None,
                slug: None,
                ducats: None,
                score: best.map_or(0.0, |b| b.2),
                left: span(&card).0,
                right: span(&card).1,
                top: rows(&card).0,
                bottom: rows(&card).1,
                slot: None,
            }),
            _ => {}
        }
    }
    out
}

/// The OCR engine, loaded once from the model files.
pub struct Reader {
    engine: Engine,
}

impl Reader {
    /// The engine, for the inventory reader.
    pub fn engine(&self) -> &Engine {
        &self.engine
    }

    pub fn load(detection: &std::path::Path, recognition: &std::path::Path) -> Result<Reader, String> {
        let engine = Engine::load(detection, recognition)?;
        Ok(Reader { engine })
    }

    /// The lines of text in the band of the screen where reward names are.
    /// Also returns the screen's scale against 1080p and the band's left edge in the picture.
    pub fn read_band(&self, screen: &RgbImage) -> Result<(Vec<Line>, f32, f32), String> {
        let (w, h) = screen.dimensions();
        if w < 640 || h < 360 {
            return Err(format!("the picture is too small ({w}x{h}) to be a game screen"));
        }
        // The interface fits a 16:9 box in the middle of the screen: ultrawide screens scale by
        // height, 16:10 ones by width.
        let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
        let cx = w as f32 / 2.0;
        let x0 = (cx - BAND_HALF_WIDTH * scale).max(0.0) as u32;
        let x1 = ((cx + BAND_HALF_WIDTH * scale) as u32).min(w);
        let (y0, y1) = band_rows(w, h);
        let band = image::imageops::crop_imm(screen, x0, y0, x1 - x0, y1 - y0).to_image();
        Ok((self.read_lines(&band, scale)?, scale, x0 as f32))
    }

    /// Whether a picture still shows the reward screen that was read: one of the names it matched
    /// (`names`) is read again where the names are. Hover and pick frames don't change the names,
    /// so this only turns false once the screen has gone.
    pub fn still_shows(&self, img: &RgbImage, names: &[String]) -> Result<bool, String> {
        let (lines, scale, _) = self.read_band(img)?;
        Ok(shows_any(&lines, scale, names))
    }

    /// The lines of text in a picture.
    fn read_lines(&self, img: &RgbImage, scale: f32) -> Result<Vec<Line>, String> {
        let input = self.engine.prepare(img)?;
        let words = self.engine.detect_words(&input)?;
        let found = self.engine.find_text_lines(&input, &words);
        let texts = self.engine.recognize_text(&input, &found)?;
        // The OCR can run the names of two neighbouring cards into one line; a gap much wider than
        // a space splits them again.
        let max_gap = 28.0 * scale;
        let mut lines: Vec<Line> = Vec::new();
        for text_line in texts.into_iter().flatten() {
            let mut current: Option<Line> = None;
            for word in text_line.words() {
                let r = word.bounding_rect();
                let (left, right, top, bottom) = (r.left() as f32, r.right() as f32, r.top() as f32, r.bottom() as f32);
                match current.as_mut() {
                    Some(line) if left - line.right <= max_gap => {
                        line.text.push(' ');
                        line.text.push_str(&word.to_string());
                        let line_bottom = (line.top + line.height).max(bottom);
                        line.top = line.top.min(top);
                        line.height = line_bottom - line.top;
                        line.right = line.right.max(right);
                    }
                    _ => {
                        lines.extend(current.take());
                        current = Some(Line { text: word.to_string(), left, right, top, height: bottom - top });
                    }
                }
            }
            lines.extend(current);
        }
        Ok(lines)
    }

    /// Reads cards' names one by one: cut out just each card's column of the band (`lefts`, all
    /// `width` wide), so a long neighbouring name can't run into it, as it is and made plainer
    /// for UI themes whose text colour is close to the card art behind it. Every cut-out goes
    /// into one tall picture, so the OCR runs once however many there are.
    fn read_cards(&self, screen: &RgbImage, lefts: &[f32], width: f32, ink: Option<[u8; 3]>, thorough: bool, pool: &[Candidate], candidates: &[Candidate]) -> Vec<Option<Reward>> {
        let (w, h) = screen.dimensions();
        let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
        let (y0, y1) = band_rows(w, h);
        let mut kinds = vec![Plain::AsIs, Plain::LightText];
        if let Some(c) = ink {
            kinds.push(Plain::Ink(c));
        }
        if thorough {
            kinds.extend([Plain::Stretched, Plain::Inverted]);
        }
        let cw = (width.round() as u32).max(1);
        let ch = y1 - y0;
        let gap = (24.0 * scale) as u32;
        // (which card, its left edge in the picture, where it starts in the tall picture)
        let mut pieces: Vec<(usize, u32, u32)> = Vec::new();
        let mut tall_h = 0;
        for (i, &left) in lefts.iter().enumerate() {
            let x0 = left.max(0.0) as u32;
            if x0 + 8 >= w {
                continue;
            }
            for _ in &kinds {
                pieces.push((i, x0, tall_h));
                tall_h += ch + gap;
            }
        }
        let mut out: Vec<Option<Reward>> = vec![None; lefts.len()];
        if pieces.is_empty() {
            return out;
        }
        let mut tall = RgbImage::new(cw, tall_h);
        let mut k = 0;
        for &left in lefts {
            let x0 = left.max(0.0) as u32;
            if x0 + 8 >= w {
                continue;
            }
            let crop = image::imageops::crop_imm(screen, x0, y0, cw.min(w - x0), ch).to_image();
            for &kind in &kinds {
                let img = plainer(&crop, kind);
                let top = pieces[k].2;
                // The gap takes the cut-out's corner colour, so it reads as more background.
                let fill = *img.get_pixel(0, 0);
                for y in top..(top + ch + gap).min(tall_h) {
                    for x in 0..cw {
                        tall.put_pixel(x, y, fill);
                    }
                }
                image::imageops::replace(&mut tall, &img, 0, i64::from(top));
                k += 1;
            }
        }
        let Ok(lines) = self.read_lines(&tall, scale) else { return out };
        for &(i, x0, top) in &pieces {
            let mine: Vec<Line> = lines
                .iter()
                .filter(|l| {
                    let mid = l.top + l.height / 2.0;
                    mid >= top as f32 && mid < (top + ch) as f32
                })
                .map(|l| Line { top: l.top - top as f32, ..l.clone() })
                .collect();
            for mut r in rewards_from_lines(&mine, scale, pool, candidates) {
                r.left += x0 as f32;
                r.right += x0 as f32;
                r.top += y0 as f32;
                r.bottom += y0 as f32;
                if out[i].as_ref().is_none_or(|f| (r.name.is_some(), r.score) > (f.name.is_some(), f.score)) {
                    out[i] = Some(r);
                }
            }
        }
        out
    }

    /// The rewards on the screen, each placed on its card, and where a price strip under the cards goes.
    pub fn rewards(&self, screen: &RgbImage, pool: &[Candidate], candidates: &[Candidate]) -> Result<(Vec<Reward>, Option<Strip>), String> {
        let (w, h) = screen.dimensions();
        let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
        let cx = w as f32 / 2.0;
        let (lines, _, x0) = self.read_band(screen)?;
        let mut rewards = rewards_from_lines(&lines, scale, pool, candidates);
        let (y0, _) = band_rows(w, h);
        for r in &mut rewards {
            r.left += x0;
            r.right += x0;
            r.top += y0 as f32;
            r.bottom += y0 as f32;
        }
        // The colour of the names the theme uses, from the clearest name read.
        let ink = rewards.iter().filter(|r| r.name.is_some()).max_by(|a, b| a.score.total_cmp(&b.score)).and_then(|r| ink_colour(screen, r));
        // Takes a card-by-card reading of card `i` when it beats what is there.
        let take = |rewards: &mut Vec<Reward>, i: usize, r: Option<Reward>| {
            let Some(mut r) = r else { return };
            r.slot = Some(i);
            let had = rewards.iter().find(|o| o.slot == Some(i)).map(|o| (o.name.is_some(), o.score));
            if had.is_none_or(|old| (r.name.is_some(), r.score) > old) {
                rewards.retain(|o| o.slot != Some(i));
                rewards.push(r);
                rewards.sort_by_key(|o| o.slot);
            }
        };
        // How well a reading of the screen as `n` cards of layout `li` went: the matched names'
        // scores, a name cut off by its card's edge counting half (the cards are elsewhere).
        let quality = |rewards: &[Reward], li: usize, n: usize| -> f32 {
            let layout = &LAYOUTS[li];
            rewards
                .iter()
                .filter(|r| r.name.is_some())
                .map(|r| {
                    let left = layout.slot_left(n, r.slot.unwrap_or(0), cx, scale);
                    let right = left + layout.width * scale;
                    let cut = r.left - left < 3.0 || right - r.right < 3.0;
                    if cut { r.score / 2.0 } else { r.score }
                })
                .sum()
        };
        let clear = |r: &Reward| r.name.is_some() && r.score >= 0.9;
        let all_clear = |rewards: &[Reward], n: usize| (0..n).all(|i| rewards.iter().any(|r| r.slot == Some(i) && clear(r)));
        let mut best: Option<(f32, Vec<Reward>, usize, usize)> = None;
        if rewards.iter().any(|r| r.name.is_some()) {
            // The matched names say which screen this is: read every other card on its own.
            if let Some((li, n)) = place(&mut rewards, w, h) {
                let layout = &LAYOUTS[li];
                // A clear name stays; a weak one may have caught part of its neighbour's.
                let todo: Vec<usize> = (0..n).filter(|&i| !rewards.iter().any(|r| r.slot == Some(i) && clear(r))).collect();
                let lefts: Vec<f32> = todo.iter().map(|&i| layout.slot_left(n, i, cx, scale)).collect();
                for (i, r) in todo.into_iter().zip(self.read_cards(screen, &lefts, layout.width * scale, ink, true, pool, candidates)) {
                    take(&mut rewards, i, r);
                }
                // Clear names placed the row: no other layout needs trying.
                let placed_by_clear = rewards.iter().filter(|r| r.name.is_some()).all(|r| r.score >= 0.85);
                if all_clear(&rewards, n) || placed_by_clear {
                    return Ok((rewards, Some(strip_for(layout, n, w, h))));
                }
                best = Some((quality(&rewards, li, n), rewards.clone(), li, n));
            }
        }
        // No text, or text but no name matched, or only weak matches that may have put the row in the wrong
        // place (two names run together, a colour theme the OCR reads poorly): read the screen
        // card by card as each layout and card count, and keep the reading that went best. Card
        // positions repeat between counts (two cards sit where the middle two of four do), so
        // each place is read once.
        for (li, layout) in LAYOUTS.iter().enumerate() {
            let configs: Vec<(usize, Vec<f32>)> = (1..=4).map(|n| (n, (0..n).map(|i| layout.slot_left(n, i, cx, scale)).collect())).collect();
            let mut places: Vec<f32> = Vec::new();
            for (_, lefts) in &configs {
                for &l in lefts {
                    if !places.iter().any(|p| (p - l).abs() < 2.0) {
                        places.push(l);
                    }
                }
            }
            let read = self.read_cards(screen, &places, layout.width * scale, ink, false, pool, candidates);
            for (n, lefts) in configs {
                if best.as_ref().is_some_and(|b| b.2 == li && b.3 == n) {
                    continue;
                }
                let mut tried: Vec<Reward> = Vec::new();
                for (i, l) in lefts.iter().enumerate() {
                    let p = places.iter().position(|p| (p - l).abs() < 2.0).unwrap_or(0);
                    take(&mut tried, i, read[p].clone());
                }
                let q = quality(&tried, li, n);
                if q > 0.0 && best.as_ref().is_none_or(|b| q > b.0 + 0.05) {
                    best = Some((q, tried, li, n));
                }
            }
        }
        match best {
            Some((_, found, li, n)) => Ok((found, Some(strip_for(&LAYOUTS[li], n, w, h)))),
            None => {
                let strip = place_cards(&mut rewards, w, h);
                Ok((rewards, strip))
            }
        }
    }
}

/// The rows of the band where reward names are.
fn band_rows(w: u32, h: u32) -> (u32, u32) {
    let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
    let cy = h as f32 / 2.0;
    ((cy - BAND_TOP * scale).max(0.0) as u32, ((cy - BAND_BOTTOM * scale) as u32).min(h))
}

/// Ways to make a card's text stand out before it is read again.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Plain {
    AsIs,
    /// The darkest of the three colours: white or pale text stays bright, coloured art (gold,
    /// blue, the Prime parts' yellow) goes dark.
    LightText,
    /// The brightness spread over the whole range: dim or coloured text on a dim card.
    Stretched,
    /// Stretched and flipped: text darker than the art behind it.
    Inverted,
    /// How close each pixel is to the theme's text colour, as read off a name that matched:
    /// dark red, teal or magenta themes whose text is no brighter than the card behind it.
    Ink([u8; 3]),
}

/// The colour of a name's letters: of the pixels in its box, the fifth that differ most from
/// the box's usual colour (the card behind the letters).
fn ink_colour(screen: &RgbImage, r: &Reward) -> Option<[u8; 3]> {
    let (w, h) = screen.dimensions();
    let (x0, x1) = (r.left.max(0.0) as u32, (r.right as u32).min(w));
    let (y0, y1) = (r.top.max(0.0) as u32, (r.bottom as u32).min(h));
    if x1 <= x0 + 4 || y1 <= y0 + 4 {
        return None;
    }
    let mut px: Vec<[u8; 3]> = Vec::new();
    for y in y0..y1 {
        for x in x0..x1 {
            px.push(screen.get_pixel(x, y).0);
        }
    }
    let median = |c: usize| {
        let mut v: Vec<u8> = px.iter().map(|p| p[c]).collect();
        v.sort_unstable();
        v[v.len() / 2]
    };
    let bg = [median(0), median(1), median(2)];
    let dist = |p: &[u8; 3]| p.iter().zip(bg).map(|(&a, b)| (i32::from(a) - i32::from(b)).abs()).sum::<i32>();
    px.sort_by_key(|p| std::cmp::Reverse(dist(p)));
    let top = &px[..(px.len() / 5).max(1)];
    if dist(&top[top.len() - 1]) < 30 {
        return None;
    }
    // The letters are one colour, edges and art behind them are many: the commonest coarse colour
    // among the distinct pixels is the ink.
    let mut counts = std::collections::HashMap::<[u8; 3], (u32, [u32; 3])>::new();
    for p in top {
        let e = counts.entry([p[0] / 32, p[1] / 32, p[2] / 32]).or_insert((0, [0; 3]));
        e.0 += 1;
        for c in 0..3 {
            e.1[c] += u32::from(p[c]);
        }
    }
    let (n, sum) = counts.into_values().max_by_key(|(n, _)| *n)?;
    Some([(sum[0] / n) as u8, (sum[1] / n) as u8, (sum[2] / n) as u8])
}

fn plainer(img: &RgbImage, kind: Plain) -> RgbImage {
    if kind == Plain::AsIs {
        return img.clone();
    }
    let grey: Vec<u8> = img
        .pixels()
        .map(|p| {
            let [r, g, b] = p.0;
            match kind {
                Plain::LightText => r.min(g).min(b),
                // Near the ink: dark letters on white.
                Plain::Ink(c) => {
                    let d: i32 = [r, g, b].iter().zip(c).map(|(&a, b)| (i32::from(a) - i32::from(b)).abs()).sum();
                    (d * 2).min(255) as u8
                }
                _ => ((u32::from(r) * 299 + u32::from(g) * 587 + u32::from(b) * 114) / 1000) as u8,
            }
        })
        .collect();
    // Spread the 2nd..98th percentile over 0..255.
    let mut hist = [0usize; 256];
    for &v in &grey {
        hist[v as usize] += 1;
    }
    let total = grey.len().max(1);
    let (mut lo, mut hi, mut acc) = (0u8, 255u8, 0usize);
    for (v, &c) in hist.iter().enumerate() {
        acc += c;
        if acc * 50 < total {
            lo = v as u8;
        }
        if acc * 50 <= total * 49 {
            hi = v as u8;
        }
    }
    let span = f32::from(hi.saturating_sub(lo)).max(1.0);
    let mut out = RgbImage::new(img.width(), img.height());
    for (px, &v) in out.pixels_mut().zip(&grey) {
        let mut s = ((f32::from(v.saturating_sub(lo)) / span) * 255.0).min(255.0) as u8;
        if kind == Plain::Inverted {
            s = 255 - s;
        }
        px.0 = [s, s, s];
    }
    out
}

/// True when a capture came back (nearly) black, as some compositors hand out for other apps' windows.
pub fn is_blank(img: &RgbImage) -> bool {
    let total = img.pixels().len().max(1);
    let step = (total / 4000).max(1);
    let mut lit = 0usize;
    let mut seen = 0usize;
    for p in img.pixels().step_by(step) {
        seen += 1;
        if p.0.iter().any(|&c| c > 24) {
            lit += 1;
        }
    }
    lit * 50 < seen
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cands() -> Vec<Candidate> {
        let mut c: Vec<Candidate> = [
            ("Braton Prime Stock", 15),
            ("Kronen Prime Handle", 45),
            ("Kronen Prime Blueprint", 45),
            ("Destreza Prime Handle", 15),
            ("Hydroid Prime Chassis Blueprint", 15),
            ("Mesa Prime Blueprint", 45),
            ("Paris Prime String", 15),
            ("Silva & Aegis Prime Hilt", 45),
            ("Equinox Prime Chassis Blueprint", 15),
        ]
        .iter()
        .map(|(n, d)| Candidate::new(n, Some(n.to_lowercase().replace(' ', "_")), Some(*d)))
        .collect();
        c.extend(UNTRADED.iter().map(|n| Candidate::new(n, None, None)));
        c
    }

    fn line(text: &str, left: f32, top: f32, width: f32) -> Line {
        Line { text: text.into(), left, right: left + width, top, height: 22.0 }
    }

    #[test]
    fn names_compare_loosely() {
        assert_eq!(normalize("Silva & Aegis Prime Hilt"), "SILVA AEGIS PRIME HILT");
        assert_eq!(normalize("silva and aegis prime  hilt"), "SILVA AEGIS PRIME HILT");
        assert!(similarity("KRONEN PRIME HANDLE", "KRONEN PRIME HANDLE") > 0.99);
        assert!(similarity("KR0NEN PRIME HANOLE", "KRONEN PRIME HANDLE") > 0.85);
    }

    #[test]
    fn reads_a_four_card_screen() {
        // What the OCR found on a 2560x1440 screenshot of the reward screen.
        let lines = vec![
            line("Tenno003 Ti", 84.0, 38.0, 291.0),
            line("FORMA BLUEPRINT", 46.0, 83.0, 267.0),
            line("KRONEN PRIME HANDLE", 623.0, 83.0, 343.0),
            line("BRATON PRIME STOCK", 1197.0, 82.0, 316.0),
            line("DESTREZA PRIME HANDLE", 1772.0, 83.0, 363.0),
            Line { text: "M".into(), left: 906.0, right: 975.0, top: 122.0, height: 11.0 },
        ];
        let r = rewards_from_lines(&lines, 1.333, &[], &cands());
        let names: Vec<_> = r.iter().map(|x| x.name.clone().unwrap_or_default()).collect();
        assert_eq!(names, ["Forma Blueprint", "Kronen Prime Handle", "Braton Prime Stock", "Destreza Prime Handle"]);
        assert_eq!(r[1].ducats, Some(45));
        assert_eq!(r[0].slug, None);
    }

    #[test]
    fn joins_names_on_two_lines() {
        let lines = vec![line("EQUINOX PRIME CHASSIS", 100.0, 50.0, 300.0), line("BLUEPRINT", 160.0, 76.0, 140.0), line("SILVA & AEGIS PRIME HILT", 600.0, 76.0, 330.0)];
        let r = rewards_from_lines(&lines, 1.0, &[], &cands());
        assert_eq!(r[0].name.as_deref(), Some("Equinox Prime Chassis Blueprint"));
        assert_eq!(r[1].name.as_deref(), Some("Silva & Aegis Prime Hilt"));
    }

    #[test]
    fn the_missions_relics_come_first() {
        // "KRONEN PRIME BL" is as close to Handle as to Blueprint for a noisy read; the pool decides.
        let all = cands();
        let pool = vec![Candidate::new("Kronen Prime Blueprint", Some("kronen_prime_blueprint".into()), Some(45))];
        let hit = best_match_in("KRONEN PRIME HANOLE", &pool, &all).unwrap();
        assert_eq!(hit.0.name, "Kronen Prime Handle", "a poor pool match falls back to everything");
        let hit = best_match_in("KRONEN PRIME BLUEPRNT", &pool, &all).unwrap();
        assert_eq!(hit.0.name, "Kronen Prime Blueprint");
    }

    #[test]
    fn unknown_text_is_kept_unmatched() {
        let lines = vec![line("SOMETHING ELSE ENTIRELY", 100.0, 50.0, 300.0), line("x", 700.0, 50.0, 10.0)];
        let r = rewards_from_lines(&lines, 1.0, &[], &cands());
        assert_eq!(r.len(), 1);
        assert!(r[0].name.is_none());
    }

    fn at(left: f32) -> Reward {
        // A name as wide as "KRONEN PRIME HANDLE" at 1440p.
        Reward { text: String::new(), name: None, slug: None, ducats: None, score: 0.0, left, right: left + 343.0, top: 0.0, bottom: 0.0, slot: None }
    }

    fn centred(left: f32, right: f32) -> Reward {
        Reward { right, ..at(left) }
    }

    #[test]
    fn places_rewards_on_their_cards() {
        // Text edges the OCR found on a 2560x1440 four-card screenshot.
        let mut four = vec![at(152.0), at(727.0), at(1303.0), at(1878.0)];
        let strip = place_cards(&mut four, 2560, 1440).unwrap();
        assert_eq!(strip.cards, 4);
        assert_eq!(four.iter().map(|r| r.slot.unwrap()).collect::<Vec<_>>(), [0, 1, 2, 3]);
        assert!((strip.x - 137).abs() <= 2 && (strip.width as i32 - 2286).abs() <= 3, "{strip:?}");
        assert!((strip.y - 713).abs() <= 2);
        // Three readable cards of four: the unread one keeps its place.
        let mut gap = vec![at(152.0), at(1303.0), at(1878.0)];
        assert_eq!(place_cards(&mut gap, 2560, 1440).unwrap().cards, 4);
        assert_eq!(gap.iter().map(|r| r.slot.unwrap()).collect::<Vec<_>>(), [0, 2, 3]);
        // A squad of three: the row is centred, so its cards are half a card further right.
        let half = 216.0 * 1.3333;
        let mut three = vec![at(152.0 + half), at(727.0 + half), at(1303.0 + half)];
        let strip = place_cards(&mut three, 2560, 1440).unwrap();
        assert_eq!(strip.cards, 3);
        assert_eq!(three.iter().map(|r| r.slot.unwrap()).collect::<Vec<_>>(), [0, 1, 2]);
    }

    #[test]
    fn notices_the_screen_going() {
        let names = vec!["Venato Prime Handle".to_string(), "Forma Blueprint".to_string()];
        let open = vec![line("Venato Prime Handle", 100.0, 50.0, 250.0), line("SomePlayer", 450.0, 90.0, 110.0), line("Forma Blueprint", 700.0, 50.0, 190.0)];
        assert!(shows_any(&open, 1.0, &names));
        // The pick frame or the mouse can hide one name; one is enough.
        assert!(shows_any(&open[1..], 1.0, &names));
        // The next screen: other text, or none.
        let next = vec![line("Mission Progress", 300.0, 50.0, 260.0), line("Lith A1 Relic", 700.0, 50.0, 190.0)];
        assert!(!shows_any(&next, 1.0, &names));
        assert!(!shows_any(&[], 1.0, &names));
        assert!(!shows_any(&open, 1.0, &[]));
    }

    #[test]
    fn places_rewards_on_the_newer_screen() {
        // Name edges the OCR found on a 2560x1440 screenshot of the newer reward screen, where the
        // names are centred on narrower cards.
        let names = [(669.0, 922.0), (1002.0, 1235.0), (1348.0, 1537.0), (1649.0, 1883.0)];
        let mut four: Vec<Reward> = names.iter().map(|&(l, r)| centred(l, r)).collect();
        let strip = place_cards(&mut four, 2560, 1440).unwrap();
        assert_eq!(strip.cards, 4);
        assert_eq!(four.iter().map(|r| r.slot.unwrap()).collect::<Vec<_>>(), [0, 1, 2, 3]);
        assert!((strip.x - 637).abs() <= 3 && (strip.width as i32 - 1285).abs() <= 4, "{strip:?}");
        // Only the first card read (the others still sliding in): it stays on the first of four.
        let mut first = vec![centred(669.0, 922.0)];
        let strip = place_cards(&mut first, 2560, 1440).unwrap();
        assert_eq!((strip.cards, first[0].slot), (4, Some(0)));
        // A short name on the third card. Alone it fits the second of two cards as well, which is
        // the same place on the screen.
        let mut third = vec![centred(1348.0, 1537.0)];
        let strip = place_cards(&mut third, 2560, 1440).unwrap();
        let left = strip.x as f32 + third[0].slot.unwrap() as f32 * strip.pitch * strip.width as f32;
        assert!((left - (637.0 + 2.0 * 323.3)).abs() <= 3.0, "{strip:?} {:?}", third[0].slot);
        // Three squad members: the row is centred.
        let half = 121.25 * 1.3333;
        let mut three: Vec<Reward> = names[..3].iter().map(|&(l, r)| centred(l + half, r + half)).collect();
        let strip = place_cards(&mut three, 2560, 1440).unwrap();
        assert_eq!(strip.cards, 3);
        assert_eq!(three.iter().map(|r| r.slot.unwrap()).collect::<Vec<_>>(), [0, 1, 2]);
    }

    #[test]
    fn squad_names_and_relic_names_are_not_rewards() {
        assert!(is_noise("Somebody Selection Pending... Another"));
        assert!(is_noise("Lith Q2 Relic [Radiant]"));
        assert!(is_noise("Meso V15 Rellc"));
        assert!(is_noise("7 Crafted"));
        assert!(!is_noise("Paris Prime Grip"));
        assert!(!is_noise("Akjagara Prime Link"));
        // A lone word (a squad member's name) is no card; the reward next to it still is.
        let lines = vec![line("Some?ody+f", 100.0, 80.0, 120.0), line("PARIS PRIME GRIP", 600.0, 50.0, 200.0), line("Neo K9 Relic", 900.0, 50.0, 150.0)];
        let r = rewards_from_lines(&lines, 1.0, &[], &cands_with(&["Paris Prime Grip"]));
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].name.as_deref(), Some("Paris Prime Grip"));
    }

    fn cands_with(extra: &[&str]) -> Vec<Candidate> {
        let mut c = cands();
        c.extend(extra.iter().map(|n| Candidate::new(n, None, None)));
        c
    }

    #[test]
    fn matched_names_place_the_row() {
        // The newer screen at 1080p, three cards: the second and third names ran together into
        // one unmatched reading, which alone fits two cards. The matched first name decides.
        let mut r = vec![
            Reward { name: Some("Paris Prime Grip".into()), score: 1.0, ..centred(645.0, 791.0) },
            centred(871.0, 1293.0),
        ];
        let strip = place_cards(&mut r, 1920, 1080).unwrap();
        assert_eq!(strip.cards, 3, "{strip:?}");
        assert_eq!(r[0].slot, Some(0));
    }

    #[test]
    fn endless_bonus_line_counts_relics() {
        assert_eq!(relics_opened("Endless Bonus Affinity Booster | 1 Relic Opened"), Some(1));
        assert_eq!(relics_opened("l Relic Opened"), Some(1));
        assert_eq!(relics_opened("Endless Bonus Affinity Booster | 12 Relics Opened"), Some(12));
        assert_eq!(relics_opened("Steel Path Bonus +1 Steel Essence"), None);
        assert_eq!(relics_opened("Relic Opened"), None);
    }

    #[test]
    fn player_name_is_found_under_its_card() {
        assert!(is_player_name("TennoPlayer", "TennoPlayer"));
        assert!(is_player_name("TennoPlayer E", "TennoPlayer"));
        assert!(is_player_name("[TAG] TennoPlayer", "TennoPlayer"));
        assert!(is_player_name("TennoPlayec", "TennoPlayer"));
        assert!(!is_player_name("Somebody", "TennoPlayer"));
        assert!(!is_player_name("Selection Pending...", "TennoPlayer"));
        let strip = Strip { x: 100, y: 0, width: 400, height: 50, cards: 2, pitch: 0.52, card_width: 0.48 };
        assert_eq!(slot_at(&strip, 150.0), Some(0));
        assert_eq!(slot_at(&strip, 450.0), Some(1));
        assert_eq!(slot_at(&strip, 50.0), None);
        assert_eq!(slot_at(&strip, 520.0), None);
    }

    #[test]
    fn no_relic_is_noise() {
        assert!(is_noise("No Relic"));
    }

    #[test]
    fn black_captures_are_noticed() {
        assert!(is_blank(&RgbImage::new(100, 100)));
        assert!(!is_blank(&RgbImage::from_pixel(100, 100, image::Rgb([90, 80, 70]))));
    }

    /// Reads real screenshots when RELIC_SAMPLES points at a folder of them and models are in
    /// RELIC_MODELS: `RELIC_SAMPLES=... RELIC_MODELS=... cargo test --release relic_ocr -- --nocapture`.
    #[test]
    fn reads_sample_screenshots() {
        let (Ok(dir), Ok(models)) = (std::env::var("RELIC_SAMPLES"), std::env::var("RELIC_MODELS")) else { return };
        let models = std::path::Path::new(&models);
        let reader = Reader::load(&models.join("text-detection.onnx"), &models.join("text-recognition.onnx")).unwrap();
        let mut all = cands();
        if let Ok(extra) = std::env::var("RELIC_NAMES") {
            all.extend(std::fs::read_to_string(extra).unwrap().lines().filter(|l| !l.is_empty()).map(|n| Candidate::new(n, None, None)));
        }
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let img = image::open(&path).unwrap().into_rgb8();
            let started = std::time::Instant::now();
            let (r, strip) = reader.rewards(&img, &[], &all).unwrap();
            println!("{} ({:?}) {strip:?}", path.display(), started.elapsed());
            for x in r {
                println!("   {:?} -> {:?} ({:.2}) card {:?} at {}..{}", x.text, x.name, x.score, x.slot, x.left, x.right);
            }
            if let Some(s) = &strip {
                println!("   frames {:?} -> picked {:?}", card_frames(&img, s), picked_card(&img, s));
                if let Ok(name) = std::env::var("RELIC_PLAYER") {
                    println!("   {name} is under card {:?}", reader.picked_by_name(&img, s, &name));
                }
            }
            println!("   endless relics opened: {:?}", reader.endless_relics_opened(&img));
        }
    }
}

/// Which card the player has picked (or is pointing at): the game draws a thin bright frame
/// round it. Looks for two thin bright vertical lines a card's width apart across the row of
/// cards (`strip`, in pixels of the picture) and says which card they enclose. None when no card
/// has a clear frame.
pub fn picked_card(img: &RgbImage, strip: &Strip) -> Option<usize> {
    let mut frames = card_frames(img, strip);
    frames.sort_by(|a, b| b.1.total_cmp(&a.1));
    let &(slot, top) = frames.first()?;
    let second = frames.iter().find(|f| f.0 != slot).map_or(0.0, |f| f.1);
    (top >= 0.6 && top >= second + 0.2).then_some(slot)
}

/// True when a line the OCR read is the player's in-game name: the name, maybe with a clan tag or
/// the platform's mark run into it, or one word of the line close enough to it.
pub fn is_player_name(text: &str, name: &str) -> bool {
    let want = normalize(name).replace(' ', "");
    if want.len() < 3 {
        return false;
    }
    let got = normalize(text);
    if got.replace(' ', "").contains(&want) {
        return true;
    }
    let need = if want.len() <= 5 { 0.8 } else { 0.75 };
    got.split(' ').any(|w| similarity(w, &want) >= need)
}

/// The card a line of text sits under, from where its middle is.
pub fn slot_at(strip: &Strip, mid: f32) -> Option<usize> {
    let pitch = strip.pitch * strip.width as f32;
    if pitch <= 0.0 {
        return None;
    }
    let card_w = strip.card_width * strip.width as f32;
    let rel = mid - strip.x as f32;
    let slot = (rel / pitch).floor();
    if slot < 0.0 || slot as usize >= strip.cards.max(1) {
        return None;
    }
    // Between two cards is under neither.
    (rel - slot * pitch <= card_w + 4.0).then_some(slot as usize)
}

/// "Endless Bonus Affinity Booster | 3 Relics Opened" -> 3. The OCR may read a 1 as l, I or |.
pub fn relics_opened(text: &str) -> Option<u32> {
    let key = normalize(&text.replace('|', " | "));
    let words: Vec<&str> = key.split(' ').collect();
    let at = words.iter().position(|w| w.starts_with("OPEN") || similarity(w, "OPENED") >= 0.7)?;
    if at < 2 || !(similarity(words[at - 1], "RELIC") >= 0.7 || similarity(words[at - 1], "RELICS") >= 0.7) {
        return None;
    }
    let digits: String = words[at - 2].chars().map(|c| match c {
        'L' | 'I' => '1',
        'O' => '0',
        other => other,
    }).collect();
    digits.parse().ok().filter(|&n| n > 0 && n < 1000)
}

impl Reader {
    /// The card the player picked on the newer reward screen: the squad's names show under the
    /// card each of them took. Reads the row of names under the cards and finds `name` in it.
    pub fn picked_by_name(&self, img: &RgbImage, strip: &Strip, name: &str) -> Option<usize> {
        let (w, h) = img.dimensions();
        let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
        let cy = h as f32 / 2.0;
        let y0 = (cy - 56.0 * scale).max(0.0) as u32;
        let y1 = ((cy - 4.0 * scale) as u32).min(h);
        let x0 = (strip.x as f32 - 10.0 * scale).max(0.0) as u32;
        let x1 = ((strip.x as f32 + strip.width as f32 + 10.0 * scale) as u32).min(w);
        if y1 <= y0 + 8 || x1 <= x0 + 8 {
            return None;
        }
        let row = image::imageops::crop_imm(img, x0, y0, x1 - x0, y1 - y0).to_image();
        let lines = self.read_lines(&row, scale).ok()?;
        let mut slots: Vec<usize> = lines
            .iter()
            .filter(|l| is_player_name(&l.text, name))
            .filter_map(|l| slot_at(strip, x0 as f32 + (l.left + l.right) / 2.0))
            .collect();
        slots.dedup();
        // The name under two cards would be a misreading.
        (slots.len() == 1).then(|| slots[0])
    }

    /// How many relics an endless mission has opened so far, from the "Endless Bonus" line under
    /// the newer reward screen; None on a screen without it (a mission that isn't endless).
    pub fn endless_relics_opened(&self, img: &RgbImage) -> Option<u32> {
        let (w, h) = img.dimensions();
        let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
        let (cx, cy) = (w as f32 / 2.0, h as f32 / 2.0);
        let y0 = (cy + 195.0 * scale) as u32;
        let y1 = ((cy + 275.0 * scale) as u32).min(h);
        let x0 = (cx - 700.0 * scale).max(0.0) as u32;
        let x1 = ((cx + 700.0 * scale) as u32).min(w);
        if y1 <= y0 + 8 || x1 <= x0 + 8 {
            return None;
        }
        let band = image::imageops::crop_imm(img, x0, y0, x1 - x0, y1 - y0).to_image();
        let lines = self.read_lines(&band, scale).ok()?;
        lines.iter().find_map(|l| relics_opened(&l.text))
    }
}

/// Every framed card found: its slot and how clear the frame is (the share of the card's height
/// the weaker of its two sides covers).
pub fn card_frames(img: &RgbImage, strip: &Strip) -> Vec<(usize, f32)> {
    let (w, h) = img.dimensions();
    let scale = (h as f32 / 1080.0).min(w as f32 / 1920.0);
    let cy = h as f32 / 2.0;
    let y0 = (cy - 280.0 * scale).max(0.0) as u32;
    let y1 = ((cy - 100.0 * scale) as u32).min(h);
    let d = (3.0 * scale).round().max(2.0) as i64;
    let lum = |x: i64, y: u32| {
        let x = x.clamp(0, i64::from(w) - 1) as u32;
        let p = img.get_pixel(x, y).0;
        i32::from(p[0].max(p[1]).max(p[2]))
    };
    let ys: Vec<u32> = (y0..y1).step_by(2).collect();
    if ys.is_empty() {
        return Vec::new();
    }
    let sw = strip.width as f32;
    let margin = 30.0 * scale;
    let x0 = (strip.x as f32 - margin).max(0.0) as i64;
    let x1 = ((strip.x as f32 + sw + margin) as i64).min(i64::from(w) - 1);
    // How much of the height each column is a thin bright line.
    let share: Vec<(i64, f32)> = (x0..=x1)
        .map(|x| {
            let lit = ys.iter().filter(|&&y| {
                let v = lum(x, y);
                v - lum(x - d, y) > 30 && v - lum(x + d, y) > 30
            });
            (x, lit.count() as f32 / ys.len() as f32)
        })
        .collect();
    let lines: Vec<(i64, f32)> = share
        .iter()
        .enumerate()
        .filter(|&(i, &(_, s))| s >= 0.4 && (i == 0 || share[i - 1].1 <= s) && share.get(i + 1).is_none_or(|n| n.1 < s))
        .map(|(_, &l)| l)
        .collect();
    let card_w = strip.card_width * sw;
    let pitch = strip.pitch * sw;
    let mut out: Vec<(usize, f32)> = Vec::new();
    for (i, &(a, sa)) in lines.iter().enumerate() {
        for &(b, sb) in &lines[i + 1..] {
            let gap = (b - a) as f32;
            if (gap - card_w).abs() > card_w * 0.06 {
                continue;
            }
            let slot = ((a as f32 - strip.x as f32) / pitch).round().clamp(0.0, (strip.cards.max(1) - 1) as f32) as usize;
            let s = sa.min(sb);
            match out.iter_mut().find(|o| o.0 == slot) {
                Some(o) => o.1 = o.1.max(s),
                None => out.push((slot, s)),
            }
        }
    }
    out
}
