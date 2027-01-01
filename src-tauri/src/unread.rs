//! Pictures of the inventory tiles the scanner could not read, so a miss can be looked into
//! without taking a screenshot of it by hand.
//!
//! Only the tile itself is cut out, never the whole screen. The pictures stay in `unread-tiles` in
//! the app's data folder: the app sends them nowhere. The newest `KEEP` are kept. On at first;
//! Settings has a switch, a button that opens the folder and one that deletes the pictures.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use image::RgbImage;
use serde::Serialize;
use tauri::Manager;

use crate::diag;
use crate::inventory_ocr::{Kind, Missed, Page};

const FOLDER: &str = "unread-tiles";
/// There while saving is switched off.
const OFF_FILE: &str = "unread-tiles.off";
/// At about 100 KB each this stays around 10 MB.
const KEEP: usize = 100;
/// The same tile is read again whenever its page comes back: pictures this alike are one tile.
const LOOK: u32 = 12;

/// Coarse pictures of the tiles saved since the app started.
static SAVED: Mutex<Vec<Vec<u8>>> = Mutex::new(Vec::new());

#[derive(Serialize)]
pub struct UnreadTiles {
    enabled: bool,
    /// The folder, with the home folder written as `~`.
    folder: String,
    count: usize,
}

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn enabled(data: &Path) -> bool {
    !data.join(OFF_FILE).exists()
}

fn set_enabled(data: &Path, on: bool) -> Result<(), String> {
    let marker = data.join(OFF_FILE);
    if !on {
        std::fs::create_dir_all(data).and_then(|()| std::fs::write(marker, "")).map_err(|e| e.to_string())
    } else if marker.exists() {
        std::fs::remove_file(marker).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

/// This app's own pictures in the folder, oldest first: their names start with the time in ms.
fn pictures(folder: &Path) -> Vec<PathBuf> {
    let ours = |p: &PathBuf| {
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        name.ends_with(".png") && name.split_once('-').is_some_and(|(t, _)| t.len() == 13 && t.bytes().all(|b| b.is_ascii_digit()))
    };
    let mut out: Vec<PathBuf> = std::fs::read_dir(folder).map(|d| d.flatten().map(|e| e.path()).filter(ours).collect()).unwrap_or_default();
    out.sort();
    out
}

/// "mod-thumpr": the kind of list and what was read, for the file's name.
fn label(kind: Kind, text: &str) -> String {
    let read: String = text.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).take(40).collect();
    let read = read.split('-').filter(|w| !w.is_empty()).collect::<Vec<_>>().join("-");
    let kind = format!("{kind:?}").to_lowercase();
    if read.is_empty() { format!("{kind}-no-text") } else { format!("{kind}-{read}") }
}

fn look(tile: &RgbImage) -> Vec<u8> {
    image::imageops::thumbnail(&image::imageops::grayscale(tile), LOOK, LOOK).into_raw()
}

fn alike(a: &[u8], b: &[u8]) -> bool {
    a.iter().zip(b).map(|(x, y)| u32::from(x.abs_diff(*y))).sum::<u32>() < 4 * LOOK * LOOK
}

/// Saves the page's missed tiles that weren't saved before. Gives how many were.
fn save(data: &Path, saved: &mut Vec<Vec<u8>>, img: &RgbImage, kind: Kind, missed: &[Missed], now: u64) -> Result<usize, String> {
    if missed.is_empty() || !enabled(data) {
        return Ok(0);
    }
    let folder = data.join(FOLDER);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let mut count = 0;
    for (i, m) in missed.iter().enumerate() {
        let (x, y) = (m.x.max(0.0) as u32, m.y.max(0.0) as u32);
        let (right, bottom) = (((m.x + m.w).max(0.0) as u32).min(img.width()), ((m.y + m.h).max(0.0) as u32).min(img.height()));
        if right < x + 16 || bottom < y + 16 {
            continue;
        }
        let tile = image::imageops::crop_imm(img, x, y, right - x, bottom - y).to_image();
        let this = look(&tile);
        if saved.iter().any(|s| alike(s, &this)) {
            continue;
        }
        tile.save(folder.join(format!("{now:013}-{i:02}-{}.png", label(kind, &m.text)))).map_err(|e| e.to_string())?;
        saved.push(this);
        count += 1;
    }
    let all = pictures(&folder);
    for old in &all[..all.len().saturating_sub(KEEP)] {
        let _ = std::fs::remove_file(old);
    }
    let extra = saved.len().saturating_sub(KEEP);
    saved.drain(..extra);
    Ok(count)
}

/// Saves what a read page missed, when the switch in Settings is on.
pub fn keep(app: &tauri::AppHandle, img: &RgbImage, page: &Page) {
    let Ok(data) = data_dir(app) else { return };
    let mut saved = SAVED.lock().unwrap_or_else(|e| e.into_inner());
    match save(&data, &mut saved, img, page.kind, &page.missed, crate::now_ms()) {
        Ok(0) => {}
        Ok(n) => diag::info("inventory", &format!("saved {n} pictures of tiles that could not be read")),
        Err(e) => diag::warn("inventory", &format!("could not save pictures of unread tiles: {e}")),
    }
}

fn state(data: &Path) -> UnreadTiles {
    let folder = data.join(FOLDER);
    UnreadTiles { enabled: enabled(data), count: pictures(&folder).len(), folder: diag::scrub(&folder.display().to_string()) }
}

#[tauri::command]
pub fn unread_tiles(app: tauri::AppHandle) -> Result<UnreadTiles, String> {
    Ok(state(&data_dir(&app)?))
}

#[tauri::command]
pub fn set_unread_tiles(app: tauri::AppHandle, enabled: bool) -> Result<UnreadTiles, String> {
    let data = data_dir(&app)?;
    set_enabled(&data, enabled)?;
    diag::info("settings", if enabled { "pictures of unread tiles on" } else { "pictures of unread tiles off" });
    Ok(state(&data))
}

#[tauri::command]
pub fn delete_unread_tiles(app: tauri::AppHandle) -> Result<UnreadTiles, String> {
    let data = data_dir(&app)?;
    for p in pictures(&data.join(FOLDER)) {
        std::fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    SAVED.lock().unwrap_or_else(|e| e.into_inner()).clear();
    Ok(state(&data))
}

#[tauri::command]
pub fn open_unread_tiles(app: tauri::AppHandle) -> Result<(), String> {
    let folder = data_dir(&app)?.join(FOLDER);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let folder = folder.display().to_string();
    #[cfg(target_os = "linux")]
    if crate::linux::open_url(&folder).is_ok() {
        return Ok(());
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_path(folder, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hk-unread-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn picture(seed: u32) -> RgbImage {
        RgbImage::from_fn(200, 100, |x, y| image::Rgb([((x / 20 * 37 + y / 20 * 91) * seed % 251) as u8; 3]))
    }

    fn missed(x: f32, text: &str) -> Missed {
        Missed { text: text.into(), x, y: 0.0, w: 100.0, h: 100.0 }
    }

    #[test]
    fn saves_only_the_tile_once_and_only_when_on() {
        let dir = folder("once");
        let (data, mut saved) = (dir.as_path(), Vec::new());
        let img = picture(3);
        assert!(enabled(data), "on at first");
        set_enabled(data, false).unwrap();
        assert_eq!(save(data, &mut saved, &img, Kind::Mod, &[missed(0.0, "a")], 1_700_000_000_000), Ok(0));
        assert!(!data.join(FOLDER).exists());
        set_enabled(data, true).unwrap();
        // The second stands half outside the picture; the third is no tile at all.
        let tiles = [missed(0.0, "Thum/../per"), missed(150.0, ""), missed(500.0, "x")];
        assert_eq!(save(data, &mut saved, &img, Kind::Mod, &tiles, 1_700_000_000_000), Ok(2));
        let names: Vec<String> = pictures(&data.join(FOLDER)).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["1700000000000-00-mod-thum-per.png", "1700000000000-01-mod-no-text.png"]);
        let first = image::open(data.join(FOLDER).join(&names[0])).unwrap();
        assert_eq!((first.width(), first.height()), (100, 100));
        // The page read again saves nothing new.
        assert_eq!(save(data, &mut saved, &img, Kind::Mod, &tiles, 1_700_000_000_001), Ok(0));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn keeps_the_newest_and_leaves_other_files_alone() {
        let dir = folder("newest");
        let folder = dir.join(FOLDER);
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("my-own.png"), "").unwrap();
        for i in 0..KEEP {
            std::fs::write(folder.join(format!("{:013}-00-mod-x.png", 1_600_000_000_000u64 + i as u64)), "").unwrap();
        }
        assert_eq!(save(&dir, &mut Vec::new(), &picture(3), Kind::Mod, &[missed(0.0, "new")], 1_700_000_000_000), Ok(1));
        let left = pictures(&folder);
        assert_eq!(left.len(), KEEP);
        assert!(left.last().unwrap().ends_with("1700000000000-00-mod-new.png"));
        assert!(!folder.join("1600000000000-00-mod-x.png").exists());
        assert!(folder.join("my-own.png").exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
