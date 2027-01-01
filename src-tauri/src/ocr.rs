//! The app's text reader: finds the words in a picture and reads them.
//!
//! Finding uses ocrs' detection model; reading uses PaddleOCR's English recognition model, which
//! reads the game's small, thin letters far better than ocrs' own did ("[30]" came back as "130"
//! or "1301", "Akjagara" as "Aklagara"). Both run in rten, in pure Rust: nothing to install.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use image::RgbImage;
use ocrs::{ImageSource, OcrEngine, OcrEngineParams, OcrInput, TextChar, TextLine};
use rten::{RunOptions, ThreadPool};
use rten_imageproc::{BoundingRect, Rect, RotatedRect};
use rten_tensor::prelude::*;
use rten_tensor::NdTensor;

/// The height the recognition model takes its lines at.
const LINE_H: usize = 48;
/// Every character the recognition model knows, one a line, in its order.
const CHARS: &str = include_str!("../resources/ocr/recognition-chars.txt");

pub struct Engine {
    detector: OcrEngine,
    recognizer: rten::Model,
    chars: Vec<char>,
    /// One processor core each, for reading lines side by side.
    pools: Vec<Arc<ThreadPool>>,
}

/// A picture made ready for the reader.
pub struct Input<'a> {
    img: &'a RgbImage,
    detection: OcrInput,
}

impl Engine {
    pub fn load(detection: &std::path::Path, recognition: &std::path::Path) -> Result<Engine, String> {
        let load = |p: &std::path::Path| rten::Model::load_file(p).map_err(|e| format!("could not load the OCR model {}: {e}", p.display()));
        let detector = OcrEngine::new(OcrEngineParams { detection_model: Some(load(detection)?), ..Default::default() }).map_err(|e| format!("could not start the OCR engine: {e}"))?;
        // Index 0 of the model's output is "nothing here"; a space comes after the listed characters.
        let chars = CHARS.lines().filter_map(|l| l.chars().next()).chain([' ']).collect();
        let cores = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 8);
        let pools = (0..cores).map(|_| Arc::new(ThreadPool::with_num_threads(1))).collect();
        Ok(Engine { detector, recognizer: load(recognition)?, chars, pools })
    }

    pub fn prepare<'a>(&self, img: &'a RgbImage) -> Result<Input<'a>, String> {
        let source = ImageSource::from_bytes(img.as_raw(), img.dimensions()).map_err(|e| e.to_string())?;
        Ok(Input { img, detection: self.detector.prepare_input(source).map_err(|e| e.to_string())? })
    }

    /// Where the words are, in no order.
    pub fn detect_words(&self, input: &Input) -> Result<Vec<RotatedRect>, String> {
        self.detector.detect_words(&input.detection).map_err(|e| e.to_string())
    }

    /// Words put together into lines.
    pub fn find_text_lines(&self, input: &Input, words: &[RotatedRect]) -> Vec<Vec<RotatedRect>> {
        self.detector.find_text_lines(&input.detection, words)
    }

    /// Reads lines; None for one with no text in it. A line with a wide gap in it is read, and
    /// comes back, as the pieces on either side: the model runs words with a gap between them
    /// together ("72 HOURS1 BLUEPRINT LEFT").
    pub fn recognize_text(&self, input: &Input, lines: &[Vec<RotatedRect>]) -> Result<Vec<Option<TextLine>>, String> {
        let lines: Vec<Vec<RotatedRect>> = lines.iter().flat_map(|l| pieces(l)).collect();
        let strips: Vec<Option<Strip>> = lines.iter().map(|l| Strip::cut(input.img, l)).collect();
        let mut order: Vec<usize> = (0..strips.len()).filter(|&i| strips[i].is_some()).collect();
        order.sort_by_key(|&i| std::cmp::Reverse(strips[i].as_ref().map_or(0, |s| s.width)));
        let mut out: Vec<Option<TextLine>> = lines.iter().map(|_| None).collect();
        // Several lines at once, each worker on one processor core: faster than one line after
        // another spread over all of them. The longest go first, so no worker ends up alone with one.
        let next = AtomicUsize::new(0);
        let work = |pool: &Arc<ThreadPool>| {
            let mut mine = Vec::new();
            while let Some(&i) = order.get(next.fetch_add(1, Ordering::SeqCst)) {
                if let Some(s) = &strips[i] {
                    mine.push((i, self.read_strip(s, pool)?));
                }
            }
            Ok(mine)
        };
        let read = std::thread::scope(|scope| {
            let workers: Vec<_> = self.pools.iter().take(order.len()).map(|p| scope.spawn(|| work(p))).collect();
            workers.into_iter().map(|w| w.join().unwrap_or_else(|_| Err("a reading thread failed".into()))).collect::<Result<Vec<Vec<_>>, String>>()
        })?;
        for (i, line) in read.into_iter().flatten() {
            out[i] = line;
        }
        Ok(out)
    }

    fn read_strip(&self, strip: &Strip, pool: &Arc<ThreadPool>) -> Result<Option<TextLine>, String> {
        let width = strip.width.next_multiple_of(8);
        let mut data = vec![0.0f32; 3 * LINE_H * width];
        for (x, y, p) in strip.img.enumerate_pixels() {
            // The model was trained on blue, green, red.
            for (c, v) in [p.0[2], p.0[1], p.0[0]].into_iter().enumerate() {
                data[(c * LINE_H + y as usize) * width + x as usize] = f32::from(v) / 127.5 - 1.0;
            }
        }
        let input = NdTensor::from_data([1, 3, LINE_H, width], data);
        let opts = RunOptions::default().with_thread_pool(Some(pool.clone()));
        let read: NdTensor<f32, 3> = self.recognizer.run_one(input.view().into(), Some(opts)).map_err(|e| e.to_string())?.try_into().map_err(|_| "the recognition model gave an unexpected result".to_string())?;
        let [_, steps, classes] = read.shape();
        if classes != self.chars.len() + 1 {
            return Err(format!("the recognition model knows {classes} characters, not {}", self.chars.len() + 1));
        }
        Ok(self.decode(strip, read.slice(0), steps, width))
    }

    /// The most likely character at each step, repeats and "nothing here" dropped. Plain letters
    /// only: the game's English has no accents, and "Blúeprint" is a bright line over the u.
    fn decode(&self, strip: &Strip, read: rten_tensor::NdTensorView<f32, 2>, steps: usize, width: usize) -> Option<TextLine> {
        let step = width as f32 / steps as f32 / strip.scale;
        let mut chars: Vec<TextChar> = Vec::new();
        let mut last = 0;
        for t in 0..steps {
            let best = read.slice(t).iter().enumerate().filter(|(i, _)| *i == 0 || self.chars[i - 1].is_ascii()).max_by(|a, b| a.1.total_cmp(b.1)).map_or(0, |(i, _)| i);
            if best != 0 && best != last {
                // Steps say about where a character stands; a word's ends are close enough.
                let left = strip.left + t as f32 * step;
                let (top, bottom) = strip.height_at(left + step / 2.0);
                let rect = Rect::from_tlbr(top, left as i32, bottom, (left + step).min(strip.right).max(left + 1.0) as i32);
                chars.push(TextChar { char: self.chars[best - 1], rect });
            } else if best != 0 {
                if let Some(c) = chars.last_mut() {
                    let right = (strip.left + (t + 1) as f32 * step).min(strip.right) as i32;
                    c.rect = Rect::from_tlbr(c.rect.top(), c.rect.left(), c.rect.bottom(), right.max(c.rect.right()));
                }
            }
            last = best;
        }
        chars.iter().any(|c| c.char != ' ').then(|| TextLine::new(chars))
    }
}

/// A line's words, parted wherever the gap between two is wider than they are tall.
fn pieces(line: &[RotatedRect]) -> Vec<Vec<RotatedRect>> {
    let mut words: Vec<&RotatedRect> = line.iter().collect();
    words.sort_by(|a, b| a.bounding_rect().left().total_cmp(&b.bounding_rect().left()));
    let mut out: Vec<Vec<RotatedRect>> = Vec::new();
    let mut end: Option<(f32, f32)> = None;
    for w in words {
        let r = w.bounding_rect();
        let tall = r.bottom() - r.top();
        match (end, out.last_mut()) {
            (Some((right, h)), Some(piece)) if r.left() - right <= tall.max(h) * WIDE_GAP => {
                piece.push(*w);
                end = Some((right.max(r.right()), tall));
            }
            _ => {
                out.push(vec![*w]);
                end = Some((r.right(), tall));
            }
        }
    }
    out
}

/// A gap this many times the words' height parts a line.
const WIDE_GAP: f32 = 1.2;

/// Room at each end of a line, times its height.
const SIDE: f32 = 0.3;

/// One line cut out of the picture, at the model's height.
struct Strip {
    img: RgbImage,
    width: usize,
    /// Pixels of the strip per pixel of the picture.
    scale: f32,
    left: f32,
    right: f32,
    /// The words found in it: left, right, top and bottom, without the room round them.
    words: Vec<(f32, f32, i32, i32)>,
}

impl Strip {
    /// Top and bottom of the word nearest to `x`: a tall icon in front of a line doesn't make
    /// its letters taller.
    fn height_at(&self, x: f32) -> (i32, i32) {
        let away = |w: &(f32, f32, i32, i32)| (w.0 - x).max(x - w.1).max(0.0);
        self.words.iter().min_by(|a, b| away(a).total_cmp(&away(b))).map_or((0, 0), |w| (w.2, w.3))
    }

    fn cut(img: &RgbImage, words: &[RotatedRect]) -> Option<Strip> {
        let (mut l, mut t, mut r, mut b) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for w in words {
            let q = w.bounding_rect();
            (l, t, r, b) = (l.min(q.left()), t.min(q.top()), r.max(q.right()), b.max(q.bottom()));
        }
        if r - l < 3.0 || b - t < 5.0 {
            return None;
        }
        let words = words.iter().map(|w| w.bounding_rect()).map(|q| (q.left(), q.right(), q.top() as i32, q.bottom() as i32)).collect();
        // Room at the ends for a thin digit the word's box left out ("152" boxed as "52").
        let (room, side) = ((b - t) * 0.12, (b - t) * SIDE);
        let x0 = (l - side).max(0.0) as u32;
        let y0 = (t - room).max(0.0) as u32;
        let x1 = ((r + side).ceil() as u32).min(img.width());
        let y1 = ((b + room).ceil() as u32).min(img.height());
        if x1 <= x0 + 2 || y1 <= y0 + 4 {
            return None;
        }
        let scale = LINE_H as f32 / (y1 - y0) as f32;
        let width = (((x1 - x0) as f32 * scale).round() as usize).max(16);
        let part = image::imageops::crop_imm(img, x0, y0, x1 - x0, y1 - y0).to_image();
        let img = image::imageops::resize(&part, width as u32, LINE_H as u32, image::imageops::FilterType::Triangle);
        Some(Strip { img, width, scale, left: x0 as f32, right: x1 as f32, words })
    }
}
