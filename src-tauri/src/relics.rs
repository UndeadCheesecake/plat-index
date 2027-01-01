//! Relic reward prices: notices the relic reward screen, reads the reward names off it and hands
//! them to the UI, which shows their warframe.market prices and ducats.
//!
//! How the screen is noticed:
//! - Warframe writes a line to its log file, EE.log, when the reward screen opens. The app follows
//!   the end of that file (a read every 0.7 s of whatever was added, nothing more).
//! - A Steam screenshot (F12) of the game is read too. That is the way in Gaming Mode, where no
//!   other app can see the game's picture, and whenever EE.log is late (the game writes it in chunks).
//! - "Scan now" in the Relics tab reads the screen on demand.
//!
//! How the screen is read: on Linux the game's window is copied through X11 (Warframe runs under
//! XWayland with Proton), and when that comes back black, KDE's Spectacle or grim takes the
//! screenshot instead. The text is read by `relic_ocr`.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use image::RgbImage;
use serde::Serialize;
use tauri::{Emitter, Manager};

use crate::relic_ocr::{self, Candidate, Reader, Reward, Strip};
use crate::{diag, now_ms};

/// Lines Warframe writes to EE.log when the relic reward screen opens.
const TRIGGERS: &[&str] = &["Created /Lotus/Interface/ProjectionRewardChoice.swf", "Got rewards", "Pause countdown done"];
const POLL: Duration = Duration::from_millis(700);
/// The cards slide in; reading too early catches them half drawn.
const SETTLE: Duration = Duration::from_millis(1200);
/// One reward screen writes several trigger lines; they all count as one.
const SAME_SCREEN_MS: u64 = 15_000;
const WARFRAME_APP_ID: &str = "230410";
/// Lines Warframe writes to EE.log when a mission is over (the squad leaves, or the end-of-mission
/// screen opens): the mission summary is complete and this mission's relics are forgotten.
const MISSION_END: &[&str] = &["MatchingService::EndSession", "EndOfMatch.lua: Initialize"];
/// The reward screen lasts about 15 seconds (a little longer while the squad picks); the pick is
/// looked for this long at most.
const PICK_WATCH_MS: u64 = 25_000;
const PICK_LOOK_MS: u64 = 500;
/// Endless missions (Survival, Defense, ...) can write a mission-end line after a round, too. So
/// such a line only ends the mission if nothing says it goes on within this long: the relic
/// choice for the next round, a relic loading, another reward screen.
const END_GRACE_MS: u64 = 90_000;
/// A mission that went on after a mission-end line ends after all when no reward screen follows
/// for this long (an endless round takes about five minutes).
const ROUND_GAP_MS: u64 = 15 * 60_000;
/// Where EE.log names the player: `Sys [Info]: Logged in Name (5a1b...)`.
const LOGGED_IN: &str = "Logged in ";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    /// When the scan finished, ms since the epoch.
    at: u64,
    /// What set it off: "EE.log", "Steam screenshot" or "Scan now".
    source: String,
    /// How the picture was taken ("X11 window", "Spectacle", "grim", "Steam screenshot").
    method: Option<String>,
    rewards: Vec<Reward>,
    error: Option<String>,
    /// Where a price strip under the cards goes, in desktop pixels; None for a Steam screenshot,
    /// which says nothing about where the game is now.
    strip: Option<Strip>,
    /// The card the player had picked (framed) when the picture was taken, from the left.
    picked: Option<usize>,
    /// How many relics the endless mission has opened, from the screen's "Endless Bonus" line
    /// (1 on its first reward screen); None on a screen without that line.
    relics_opened: Option<u32>,
    /// The strip in pixels of the picture, to look for the pick in later pictures of the window.
    #[serde(skip)]
    window_strip: Option<Strip>,
}

/// Sent when the card the player picked on a reward screen is known (or changes).
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RelicPick {
    /// The scan the pick belongs to (its `at`).
    at: u64,
    slot: usize,
}

/// Looking at the reward screen while it is open, for the card the player picks.
struct PickWatch {
    at: u64,
    strip: Strip,
    until: u64,
    slot: Option<usize>,
    /// The slot came from the player's name under the card (sure), not the frame (which also
    /// follows the mouse).
    by_name: bool,
    last_look: u64,
    /// The names the scan matched; once none of them is on the screen, the screen has closed.
    names: Vec<String>,
    /// Looks in a row that didn't find them.
    misses: u8,
}

/// A mission-end line was seen while the mission had reward screens: it ends unless the mission
/// goes on.
struct PendingEnd {
    at: u64,
    line: String,
    /// When something said the mission goes on after the line.
    continued_at: Option<u64>,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct RelicStatus {
    watching: bool,
    /// The EE.log being followed, home folder written as `~`.
    ee_log: Option<String>,
    /// Folders of Steam screenshots of Warframe being watched.
    screenshot_dirs: Vec<String>,
    last: Option<ScanResult>,
    /// Why the in-game overlay can't be drawn, when it can't.
    overlay_note: Option<String>,
}

#[derive(Default)]
struct Inner {
    reader: Option<Arc<Reader>>,
    candidates: Option<(u64, Arc<Vec<Candidate>>)>,
    ee_log: Option<PathBuf>,
    shot_dirs: Vec<PathBuf>,
    watching: bool,
    last: Option<ScanResult>,
    last_scan_ms: u64,
    /// What each relic can give, by its game path; loaded once a day at most.
    catalog: Option<(u64, Arc<RelicCatalog>)>,
    /// The relics EE.log says were loaded for this mission (cleared when the mission ends; an
    /// endless mission may not load a relic again for its next rounds).
    pool_relics: Vec<String>,
    /// Reward screens read since the mission started.
    rounds: usize,
    /// The player's in-game name, from EE.log; their name shows under the card they pick.
    player_name: Option<String>,
    end_pending: Option<PendingEnd>,
}

#[derive(Default)]
pub struct RelicState {
    inner: Mutex<Inner>,
    /// Bumped to stop the running watcher.
    generation: AtomicU64,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)
}

fn steam_roots() -> Vec<PathBuf> {
    let Some(home) = home() else { return Vec::new() };
    let mut roots = Vec::new();
    let mut candidates: Vec<PathBuf> = [".local/share/Steam", ".steam/steam", ".steam/root", ".var/app/com.valvesoftware.Steam/.local/share/Steam"].iter().map(|rel| home.join(rel)).collect();
    // Windows: Steam's usual folder.
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(pf) = std::env::var_os(var) {
            candidates.push(PathBuf::from(pf).join("Steam"));
        }
    }
    for p in candidates {
        if let Ok(real) = p.canonicalize() {
            if !roots.contains(&real) {
                roots.push(real);
            }
        }
    }
    roots
}

/// The `"path"` entries of Steam's libraryfolders.vdf: every folder games can be installed in.
pub fn library_paths(vdf: &str) -> Vec<PathBuf> {
    vdf.lines()
        .filter_map(|l| {
            let l = l.trim();
            let rest = l.strip_prefix("\"path\"")?.trim();
            let p = rest.strip_prefix('"')?.strip_suffix('"')?;
            Some(PathBuf::from(p.replace("\\\\", "\\")))
        })
        .collect()
}

/// Where Warframe keeps EE.log: under Proton, inside the prefix of whichever Steam library holds the game.
pub fn find_ee_log() -> Option<PathBuf> {
    if cfg!(windows) {
        let p = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Warframe").join("EE.log");
        return p.exists().then_some(p);
    }
    let mut libraries = Vec::new();
    for root in steam_roots() {
        libraries.push(root.clone());
        if let Ok(vdf) = std::fs::read_to_string(root.join("steamapps/libraryfolders.vdf")) {
            libraries.extend(library_paths(&vdf));
        }
    }
    libraries
        .into_iter()
        .map(|lib| lib.join("steamapps/compatdata").join(WARFRAME_APP_ID).join("pfx/drive_c/users/steamuser/AppData/Local/Warframe/EE.log"))
        .filter(|p| p.exists())
        .max_by_key(|p| p.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH))
}

/// Steam's screenshot folders for Warframe, one per Steam account on this computer.
pub(crate) fn screenshot_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for root in steam_roots() {
        let Ok(users) = std::fs::read_dir(root.join("userdata")) else { continue };
        for user in users.flatten() {
            let dir = user.path().join("760/remote").join(WARFRAME_APP_ID).join("screenshots");
            if dir.is_dir() {
                dirs.push(dir);
            }
        }
    }
    dirs
}

pub(crate) fn newest_screenshot(dirs: &[PathBuf]) -> Option<(PathBuf, SystemTime)> {
    dirs.iter()
        .filter_map(|d| std::fs::read_dir(d).ok())
        .flat_map(|rd| rd.flatten())
        .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("jpg") || x.eq_ignore_ascii_case("png")))
        .filter_map(|e| Some((e.path(), e.metadata().ok()?.modified().ok()?)))
        .max_by_key(|(_, t)| *t)
}

/// The line Warframe writes when the reward screen closes (a reward was picked or time ran out).
const CLOSED: &str = "Relic reward screen shut down";

/// True when a line of EE.log means the reward screen just closed.
pub fn is_closed(line: &str) -> bool {
    line.contains(CLOSED)
}

/// True when a line of EE.log means the mission is over.
pub fn is_mission_end(line: &str) -> bool {
    MISSION_END.iter().any(|t| line.contains(t))
}

/// The player's name, when a line of EE.log is the game's "Logged in Name (id)".
pub fn logged_in_name(line: &str) -> Option<&str> {
    let rest = &line[line.find(LOGGED_IN)? + LOGGED_IN.len()..];
    let name = rest.split(" (").next()?.trim();
    (name.len() >= 2 && !name.contains(' ')).then_some(name)
}

/// The name the player last logged in with, from the whole of EE.log (read once, at the start:
/// following the log starts at its end).
fn player_from_log(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    text.lines().rev().find_map(logged_in_name).map(String::from)
}

/// The player's in-game name: from EE.log, else from the warframe.market sign-in.
fn player_name(app: &tauri::AppHandle) -> Option<String> {
    let state = app.state::<RelicState>();
    let known = state.inner.lock().unwrap().player_name.clone();
    known.or_else(|| crate::selling::ingame_name(app))
}

/// True when a line of EE.log means the reward screen just opened.
pub fn is_trigger(line: &str) -> bool {
    TRIGGERS.iter().any(|t| line.contains(t))
}

/// Follows the end of a growing log file.
struct Tail {
    path: PathBuf,
    offset: u64,
    partial: String,
}

impl Tail {
    /// Starts at the current end: what the game wrote before the app started is old news.
    fn new(path: PathBuf) -> Tail {
        let offset = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        Tail { path, offset, partial: String::new() }
    }

    /// Complete lines added since the last call.
    fn read(&mut self) -> Vec<String> {
        use std::io::{Read, Seek, SeekFrom};
        let Ok(mut file) = std::fs::File::open(&self.path) else { return Vec::new() };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        if len < self.offset {
            // The game started again and began a new log.
            self.offset = 0;
            self.partial.clear();
        }
        if len == self.offset {
            return Vec::new();
        }
        // After a long pause only the last 256 KB matter.
        let start = self.offset.max(len.saturating_sub(256 * 1024));
        let mut bytes = Vec::new();
        if file.seek(SeekFrom::Start(start)).is_err() || file.take(len - start).read_to_end(&mut bytes).is_err() {
            return Vec::new();
        }
        self.offset = start + bytes.len() as u64;
        self.partial.push_str(&String::from_utf8_lossy(&bytes));
        let mut lines: Vec<String> = self.partial.split('\n').map(|l| l.trim_end_matches('\r').to_string()).collect();
        self.partial = lines.pop().unwrap_or_default();
        lines
    }
}

// ---------------------------------------------------------------- taking the picture

#[cfg(target_os = "linux")]
pub(crate) mod x11 {
    use image::RgbImage;
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ConnectionExt, ImageFormat, MapState, Window};

    fn text_prop(conn: &impl Connection, win: Window, prop: u32, kind: u32) -> String {
        conn.get_property(false, win, prop, kind, 0, 256)
            .ok()
            .and_then(|c| c.reply().ok())
            .map(|r| String::from_utf8_lossy(&r.value).to_lowercase())
            .unwrap_or_default()
    }

    /// The game's window: by its class (Proton names it after the Steam app) or its title.
    fn find(conn: &impl Connection, root: Window) -> Option<(Window, u16, u16)> {
        let utf8 = conn.intern_atom(false, b"UTF8_STRING").ok()?.reply().ok()?.atom;
        let net_name = conn.intern_atom(false, b"_NET_WM_NAME").ok()?.reply().ok()?.atom;
        let mut stack = vec![root];
        let mut best: Option<(Window, u16, u16)> = None;
        while let Some(win) = stack.pop() {
            if let Ok(Ok(tree)) = conn.query_tree(win).map(|c| c.reply()) {
                stack.extend(tree.children);
            }
            if win == root {
                continue;
            }
            let class = text_prop(conn, win, AtomEnum::WM_CLASS.into(), AtomEnum::STRING.into());
            let mut name = text_prop(conn, win, net_name, utf8);
            if name.is_empty() {
                name = text_prop(conn, win, AtomEnum::WM_NAME.into(), AtomEnum::STRING.into());
            }
            let is_game = class.contains("steam_app_230410") || class.contains("warframe") || name.trim() == "warframe" || class.starts_with("gamescope");
            if !is_game {
                continue;
            }
            let Ok(Ok(attrs)) = conn.get_window_attributes(win).map(|c| c.reply()) else { continue };
            if attrs.map_state != MapState::VIEWABLE {
                continue;
            }
            let Ok(Ok(geo)) = conn.get_geometry(win).map(|c| c.reply()) else { continue };
            if geo.width < 640 || geo.height < 360 {
                continue;
            }
            if best.is_none_or(|b| u32::from(geo.width) * u32::from(geo.height) > u32::from(b.1) * u32::from(b.2)) {
                best = Some((win, geo.width, geo.height));
            }
        }
        best
    }

    /// Moves and sizes this app's own window titled `title` directly on the X server. GTK won't
    /// make a web view window shorter than WebKit's minimum, which is taller than the strip.
    pub fn place_own_window(title: &str, x: i32, y: i32, w: u32, h: u32) -> Result<(), String> {
        use x11rb::protocol::xproto::ConfigureWindowAux;
        let (conn, screen) = x11rb::connect(None).map_err(|e| e.to_string())?;
        let root = conn.setup().roots[screen].root;
        let utf8 = conn.intern_atom(false, b"UTF8_STRING").map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?.atom;
        let net_name = conn.intern_atom(false, b"_NET_WM_NAME").map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?.atom;
        let want = title.to_lowercase();
        let mut stack = vec![root];
        let mut found = Vec::new();
        while let Some(win) = stack.pop() {
            if let Ok(Ok(tree)) = conn.query_tree(win).map(|c| c.reply()) {
                stack.extend(tree.children);
            }
            let mut name = text_prop(&conn, win, net_name, utf8);
            if name.is_empty() {
                name = text_prop(&conn, win, AtomEnum::WM_NAME.into(), AtomEnum::STRING.into());
            }
            if name == want {
                found.push(win);
            }
        }
        if found.is_empty() {
            return Err("the overlay window was not found".into());
        }
        let aux = ConfigureWindowAux::new().x(x).y(y).width(w).height(h);
        for win in found {
            conn.configure_window(win, &aux).map_err(|e| e.to_string())?;
        }
        conn.flush().map_err(|e| e.to_string())?;
        Ok(())
    }

    /// The window's picture and where its top-left corner is on the X11 screen.
    pub fn capture() -> Result<(RgbImage, (i32, i32)), String> {
        let (conn, screen) = x11rb::connect(None).map_err(|e| format!("no X11 display: {e}"))?;
        let root = conn.setup().roots[screen].root;
        let (win, w, h) = find(&conn, root).ok_or("the Warframe window was not found")?;
        let img = conn
            .get_image(ImageFormat::Z_PIXMAP, win, 0, 0, w, h, !0)
            .map_err(|e| e.to_string())?
            .reply()
            .map_err(|e| format!("X11 would not copy the window: {e}"))?;
        let origin = conn
            .translate_coordinates(win, root, 0, 0)
            .ok()
            .and_then(|c| c.reply().ok())
            .map_or((0, 0), |t| (i32::from(t.dst_x), i32::from(t.dst_y)));
        let (w, h) = (u32::from(w), u32::from(h));
        if img.data.len() < (w * h * 4) as usize {
            return Err(format!("X11 sent a {}-bit picture this app can't read", img.depth));
        }
        // 24- and 32-bit windows come as BGRX.
        let mut rgb = RgbImage::new(w, h);
        for (px, chunk) in rgb.pixels_mut().zip(img.data.chunks_exact(4)) {
            px.0 = [chunk[2], chunk[1], chunk[0]];
        }
        Ok((rgb, origin))
    }

    /// The game's window: its id, size and where its top-left corner is on the X11 screen.
    /// Looking it up walks every window, so callers keep the answer for a while.
    pub fn find_game() -> Result<(u32, u16, u16, (i32, i32)), String> {
        let (conn, screen) = x11rb::connect(None).map_err(|e| format!("no X11 display: {e}"))?;
        let root = conn.setup().roots[screen].root;
        let (win, w, h) = find(&conn, root).ok_or("the Warframe window was not found")?;
        let origin = conn
            .translate_coordinates(win, root, 0, 0)
            .ok()
            .and_then(|c| c.reply().ok())
            .map_or((0, 0), |t| (i32::from(t.dst_x), i32::from(t.dst_y)));
        Ok((win, w, h, origin))
    }

    /// A part of a window's picture.
    pub fn grab(win: u32, x: u16, y: u16, w: u16, h: u16) -> Result<RgbImage, String> {
        let (conn, _) = x11rb::connect(None).map_err(|e| format!("no X11 display: {e}"))?;
        let img = conn
            .get_image(ImageFormat::Z_PIXMAP, win, x as i16, y as i16, w, h, !0)
            .map_err(|e| e.to_string())?
            .reply()
            .map_err(|e| format!("X11 would not copy the window: {e}"))?;
        let (w, h) = (u32::from(w), u32::from(h));
        if img.data.len() < (w * h * 4) as usize {
            return Err(format!("X11 sent a {}-bit picture this app can't read", img.depth));
        }
        let mut rgb = RgbImage::new(w, h);
        for (px, chunk) in rgb.pixels_mut().zip(img.data.chunks_exact(4)) {
            px.0 = [chunk[2], chunk[1], chunk[0]];
        }
        Ok(rgb)
    }
}

/// Runs a screenshot tool that writes a file, and reads the file.
#[cfg(target_os = "linux")]
fn screenshot_tool(program: &str, args: &[&str], out: &Path) -> Result<RgbImage, String> {
    use std::process::{Command, Stdio};
    let _ = std::fs::remove_file(out);
    let mut child = Command::new(program)
        .args(args)
        .arg(out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("{program} could not run: {e}"))?;
    let started = std::time::Instant::now();
    loop {
        if let Ok(Some(_)) = child.try_wait() {
            break;
        }
        if started.elapsed() > Duration::from_secs(6) {
            let _ = child.kill();
            return Err(format!("{program} took too long"));
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let img = image::open(out).map_err(|e| format!("{program} made no picture: {e}"))?.into_rgb8();
    let _ = std::fs::remove_file(out);
    Ok(img)
}

/// A picture of the game screen, how it was taken, and where its top-left corner is on the
/// desktop (a whole-monitor screenshot is taken to start at 0,0).
pub(crate) fn capture(tmp: &Path) -> Result<(RgbImage, &'static str, (i32, i32)), String> {
    #[cfg(target_os = "linux")]
    {
        let mut why = Vec::new();
        match x11::capture() {
            Ok((img, origin)) if !relic_ocr::is_blank(&img) => return Ok((img, "X11 window", origin)),
            Ok(_) => why.push("the X11 copy of the window was black".to_string()),
            Err(e) => why.push(e),
        }
        let out = tmp.join("relic-screen.png");
        let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
        // Spectacle (KDE, Bazzite's default desktop): current screen, in the background, no notification.
        let tools: &[(&str, &[&str], &'static str)] = &[("spectacle", &["-b", "-n", "-m", "-o"], "Spectacle"), ("grim", &[], "grim")];
        for (program, args, label) in tools {
            if *program == "grim" && !wayland {
                continue;
            }
            match screenshot_tool(program, args, &out) {
                Ok(img) if !relic_ocr::is_blank(&img) => return Ok((img, label, (0, 0))),
                Ok(_) => why.push(format!("{program} gave a black picture")),
                Err(e) => why.push(e),
            }
        }
        Err(format!("could not take a picture of the game ({}). Press F12 in the game for a Steam screenshot instead; the app reads those too.", why.join("; ")))
    }
    #[cfg(windows)]
    {
        let _ = tmp;
        let (img, g) = crate::gamecap::capture().map_err(|e| format!("could not take a picture of the game ({e}). Press F12 in the game for a Steam screenshot instead; the app reads those too."))?;
        Ok((img, "Window copy", g.origin))
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    {
        let _ = tmp;
        Err("reading the screen works on Linux and Windows only; press F12 in the game for a Steam screenshot, the app reads those".into())
    }
}

// ---------------------------------------------------------------- reading it

fn model_path(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    app.path()
        .resolve(format!("ocr/{name}"), tauri::path::BaseDirectory::Resource)
        .map_err(|e| format!("could not find the OCR models: {e}"))
}

pub(crate) fn reader(app: &tauri::AppHandle) -> Result<Arc<Reader>, String> {
    let state = app.state::<RelicState>();
    if let Some(r) = state.inner.lock().unwrap().reader.clone() {
        return Ok(r);
    }
    let r = Arc::new(Reader::load(&model_path(app, "text-detection.onnx")?, &model_path(app, "text-recognition.onnx")?)?);
    state.inner.lock().unwrap().reader = Some(r.clone());
    Ok(r)
}

/// Every name the reward screen can show: warframe.market's Prime parts (the items with a ducat
/// value) and the few rewards it doesn't trade. Rebuilt once a day.
async fn candidates(app: &tauri::AppHandle) -> Result<Arc<Vec<Candidate>>, String> {
    let state = app.state::<RelicState>();
    if let Some((at, c)) = state.inner.lock().unwrap().candidates.clone() {
        if now_ms().saturating_sub(at) < 24 * 3600 * 1000 {
            return Ok(c);
        }
    }
    let items = crate::market::market_items(app.clone(), app.state::<reqwest::Client>()).await?;
    let mut list: Vec<Candidate> = items
        .iter()
        .filter(|it| it.ducats.is_some() && !it.tags.iter().any(|t| t == "set"))
        .map(|it| Candidate::new(&it.name, Some(it.slug.clone()), it.ducats))
        .collect();
    list.extend(relic_ocr::UNTRADED.iter().map(|n| Candidate::new(n, None, None)));
    let list = Arc::new(list);
    state.inner.lock().unwrap().candidates = Some((now_ms(), list.clone()));
    Ok(list)
}

// ---------------------------------------------------------------- this mission's relics

/// WFCD's relic list: every relic and refinement, with what it can give. TennoScope reads the
/// same file. About 9 MB, so it is cut down to names and kept on disk for a week.
const RELICS_URL: &str = "https://raw.githubusercontent.com/WFCD/warframe-items/master/data/json/Relics.json";
const RELICS_CACHE: &str = "relic-catalog.json";
const RELICS_MAX_AGE_MS: u64 = 7 * 24 * 3600 * 1000;
/// Where EE.log names a relic it loads, e.g.
/// `Resource load completed (/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDBronze)`.
const PROJECTION_PREFIX: &str = "/Lotus/Types/Game/Projections/";

#[derive(Serialize, serde::Deserialize, Clone, Debug, Default, PartialEq)]
pub struct RelicEntry {
    /// "Lith A1", without the refinement.
    pub name: String,
    /// Reward names, as the reward screen shows them.
    pub rewards: Vec<String>,
    /// Each reward's chance in percent, in the same order. Empty in a list saved before 0.9.6.
    #[serde(default)]
    pub chances: Vec<f32>,
    /// "Intact", "Exceptional", "Flawless" or "Radiant".
    #[serde(default)]
    pub refinement: String,
}

/// Relic game path (each refinement has its own) -> name and rewards.
pub type RelicCatalog = std::collections::HashMap<String, RelicEntry>;

#[derive(Serialize, serde::Deserialize)]
struct CatalogCache {
    fetched_at: u64,
    relics: RelicCatalog,
}

/// Cuts WFCD's Relics.json down to what the reward screen needs.
pub fn parse_catalog(body: &serde_json::Value) -> Result<RelicCatalog, String> {
    let list = body.as_array().ok_or("the relic list came in an unexpected shape")?;
    let mut out = RelicCatalog::new();
    for relic in list {
        let Some(path) = relic.get("uniqueName").and_then(|v| v.as_str()).filter(|p| p.starts_with(PROJECTION_PREFIX)) else { continue };
        let full = relic.get("name").and_then(|v| v.as_str()).unwrap_or_default();
        let refinement = ["Intact", "Exceptional", "Flawless", "Radiant"].into_iter().find(|r| full.ends_with(r)).unwrap_or("Intact").to_string();
        let name = ["Intact", "Exceptional", "Flawless", "Radiant"].iter().fold(full.to_string(), |n, r| n.trim_end_matches(r).trim_end().to_string());
        let pairs: Vec<(String, f32)> = relic
            .get("rewards")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|r| Some((r.get("item")?.get("name")?.as_str()?.to_string(), r.get("chance").and_then(|c| c.as_f64()).unwrap_or(0.0) as f32))).collect())
            .unwrap_or_default();
        if !pairs.is_empty() {
            let (rewards, chances) = pairs.into_iter().unzip();
            out.insert(path.to_string(), RelicEntry { name, rewards, chances, refinement });
        }
    }
    if out.is_empty() {
        return Err("the relic list was empty".into());
    }
    Ok(out)
}

/// The relic path a line of EE.log names, if it names one.
pub fn relic_path(line: &str) -> Option<&str> {
    let start = line.find(PROJECTION_PREFIX)?;
    let rest = &line[start..];
    let end = rest.find(|c: char| c == ')' || c.is_ascii_whitespace()).unwrap_or(rest.len());
    let path = &rest[..end];
    (path.len() > PROJECTION_PREFIX.len()).then_some(path)
}

async fn catalog(app: &tauri::AppHandle) -> Option<Arc<RelicCatalog>> {
    let state = app.state::<RelicState>();
    if let Some((at, c)) = state.inner.lock().unwrap().catalog.clone() {
        if now_ms().saturating_sub(at) < RELICS_MAX_AGE_MS {
            return Some(c);
        }
    }
    let path = app.path().app_cache_dir().ok().map(|d| d.join(RELICS_CACHE));
    let cached = async { serde_json::from_slice::<CatalogCache>(&tokio::fs::read(path.as_ref()?).await.ok()?).ok() }.await;
    // A list saved before the chances were kept is fetched again.
    let fresh = cached.as_ref().is_some_and(|c| now_ms().saturating_sub(c.fetched_at) < RELICS_MAX_AGE_MS && c.relics.values().all(|e| !e.chances.is_empty()));
    let chosen = if fresh {
        cached
    } else {
        let client = app.state::<reqwest::Client>();
        let downloaded = async {
            let response = client.get(RELICS_URL).send().await.map_err(|e| format!("could not reach the relic list: {e}"))?;
            if !response.status().is_success() {
                return Err(format!("the relic list answered {}", response.status()));
            }
            let body: serde_json::Value = response.json().await.map_err(|e| format!("the relic list is not JSON: {e}"))?;
            parse_catalog(&body)
        }
        .await;
        diag::track("relic list", downloaded.as_ref().map(|_| ()).map_err(|e| e.as_str()));
        match downloaded {
            Ok(relics) => {
                let entry = CatalogCache { fetched_at: now_ms(), relics };
                if let (Some(path), Ok(bytes)) = (&path, serde_json::to_vec(&entry)) {
                    if let Some(dir) = path.parent() {
                        let _ = tokio::fs::create_dir_all(dir).await;
                    }
                    let _ = tokio::fs::write(path, bytes).await;
                }
                Some(entry)
            }
            // An old list beats none: new relics come a few times a year.
            Err(_) => cached,
        }
    }?;
    let c = Arc::new(chosen.relics);
    state.inner.lock().unwrap().catalog = Some((now_ms(), c.clone()));
    Some(c)
}

/// One refinement of a relic and what it gives, for the average value of opening it.
#[derive(Serialize, Clone, Debug)]
pub struct RelicDrops {
    /// "Lith A1".
    pub name: String,
    pub refinement: String,
    /// Reward name and chance in percent.
    pub rewards: Vec<(String, f32)>,
}

/// Every relic's drop table (WFCD's relic list, cached a week).
#[tauri::command]
pub async fn relic_drop_tables(app: tauri::AppHandle) -> Result<Vec<RelicDrops>, String> {
    let c = catalog(&app).await.ok_or("the relic list could not be loaded")?;
    let mut out: Vec<RelicDrops> = c
        .values()
        .map(|e| RelicDrops { name: e.name.clone(), refinement: e.refinement.clone(), rewards: e.rewards.iter().cloned().zip(e.chances.iter().copied()).collect() })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name).then(a.refinement.cmp(&b.refinement)));
    Ok(out)
}

/// What this mission's relics can give, as candidates with their market slugs and ducats.
fn pool_candidates(relics: &[String], catalog: Option<&RelicCatalog>, all: &[Candidate]) -> Vec<Candidate> {
    let Some(catalog) = catalog else { return Vec::new() };
    let mut names: Vec<String> = relics.iter().filter_map(|p| catalog.get(p)).flat_map(|e| e.rewards.iter().map(|n| relic_ocr::normalize(n))).collect();
    names.sort();
    names.dedup();
    all.iter().filter(|c| names.binary_search(&relic_ocr::normalize(&c.name)).is_ok()).cloned().collect()
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PoolItem {
    name: String,
    slug: Option<String>,
    ducats: Option<u32>,
}

/// Sent when EE.log names a relic for this mission: the relics so far and what they can give, so
/// the UI can fetch live prices before the reward screen opens.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RelicPool {
    relics: Vec<String>,
    items: Vec<PoolItem>,
}

async fn announce_pool(app: &tauri::AppHandle) {
    let relics = app.state::<RelicState>().inner.lock().unwrap().pool_relics.clone();
    let (Some(catalog), Ok(all)) = (catalog(app).await, candidates(app).await) else { return };
    let mut names: Vec<String> = relics.iter().filter_map(|p| catalog.get(p).map(|e| e.name.clone())).collect();
    names.dedup();
    let items = pool_candidates(&relics, Some(&catalog), &all)
        .into_iter()
        .map(|c| PoolItem { name: c.name, slug: c.slug, ducats: c.ducats })
        .collect::<Vec<_>>();
    diag::info("relics", &format!("this mission's relics: {} ({} tradable rewards)", names.join(", "), items.iter().filter(|i| i.slug.is_some()).count()));
    let _ = app.emit("relic-pool", RelicPool { relics: names, items });
}

/// Reads a picture (taken now, or a screenshot file) and reports the rewards on it.
async fn scan(app: &tauri::AppHandle, source: &str, file: Option<PathBuf>) -> ScanResult {
    let tmp = app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&tmp);
    let result = async {
        let cands = candidates(app).await?;
        let relics = app.state::<RelicState>().inner.lock().unwrap().pool_relics.clone();
        let cat = if relics.is_empty() { None } else { catalog(app).await };
        let pool = pool_candidates(&relics, cat.as_deref(), &cands);
        let app2 = app.clone();
        let player = player_name(app);
        tauri::async_runtime::spawn_blocking(move || -> Result<(Vec<Reward>, String, Option<Strip>, Option<Strip>, Option<usize>, Option<u32>), String> {
            let from_file = file.is_some();
            let (img, method, origin) = match file {
                Some(path) => (image::open(&path).map_err(|e| format!("could not open the screenshot: {e}"))?.into_rgb8(), "Steam screenshot", (0, 0)),
                None => capture(&tmp)?,
            };
            let reader = reader(&app2)?;
            let (rewards, strip) = reader.rewards(&img, &pool, &cands)?;
            let read_any = rewards.iter().any(|r| r.name.is_some());
            // The player's name under a card says which they took; else the frame round it.
            let picked = strip.as_ref().filter(|_| read_any).and_then(|s| player.as_deref().and_then(|n| reader.picked_by_name(&img, s, n)).or_else(|| relic_ocr::picked_card(&img, s)));
            let relics_opened = if read_any { reader.endless_relics_opened(&img) } else { None };
            let window_strip = strip.clone().filter(|_| !from_file);
            let strip = strip.filter(|_| !from_file).map(|s| Strip { x: s.x + origin.0, y: s.y + origin.1, ..s });
            Ok((rewards, method.to_string(), strip, window_strip, picked, relics_opened))
        })
        .await
        .map_err(|e| e.to_string())?
    }
    .await;
    let out = match result {
        Ok((rewards, method, strip, window_strip, picked, relics_opened)) => ScanResult { at: now_ms(), source: source.into(), method: Some(method), rewards, error: None, strip, picked, relics_opened, window_strip },
        Err(error) => ScanResult { at: now_ms(), source: source.into(), method: None, rewards: Vec::new(), error: Some(diag::scrub(&error)), strip: None, picked: None, relics_opened: None, window_strip: None },
    };
    let named = out.rewards.iter().filter(|r| r.name.is_some()).count();
    match &out.error {
        Some(e) => diag::warn("relics", &format!("{source}: {e}")),
        None => diag::info(
            "relics",
            &format!(
                "{source}: {named} of {} rewards read ({}), picked card {}{}",
                out.rewards.len(),
                out.method.as_deref().unwrap_or("?"),
                out.picked.map_or("not seen".to_string(), |s| (s + 1).to_string()),
                out.relics_opened.map_or(String::new(), |n| format!(", endless: {n} relic(s) opened")),
            ),
        ),
    }
    out
}

fn publish(app: &tauri::AppHandle, result: &ScanResult) {
    let state = app.state::<RelicState>();
    let found = found_any(result);
    if found && result.source == "EE.log" {
        // What the screen's "N Relics Opened" says about the mission so far: 1 is the first round
        // of a new endless mission, so an earlier mission is over; more is the same endless
        // mission, whatever the log said in between; no such line (not an endless mission) after
        // a mission-end line is a new mission.
        let (pending, rounds) = {
            let inner = state.inner.lock().unwrap();
            (inner.end_pending.as_ref().map(|p| (p.at, p.line.clone())), inner.rounds)
        };
        match (result.relics_opened, pending) {
            (Some(n), Some(p)) if n > 1 => {
                diag::info("relics", &format!("the mission went on ({n} relics opened) after: {}", p.1));
                state.inner.lock().unwrap().end_pending = None;
            }
            (Some(1), _) if rounds > 0 => end_mission(app, now_ms().saturating_sub(1), "the next reward screen says 1 relic opened"),
            (_, Some((at, line))) => end_mission(app, at, &line),
            _ => {}
        }
    }
    {
        let mut inner = state.inner.lock().unwrap();
        inner.last = Some(result.clone());
        if found {
            inner.rounds += 1;
        }
    }
    let _ = app.emit("relic-scan", result);
}

/// The mission is over: its relics are forgotten and the UI closes its summary.
fn end_mission(app: &tauri::AppHandle, at: u64, line: &str) {
    let rounds = {
        let state = app.state::<RelicState>();
        let mut inner = state.inner.lock().unwrap();
        inner.pool_relics.clear();
        inner.end_pending = None;
        std::mem::take(&mut inner.rounds)
    };
    if rounds > 0 {
        diag::info("relics", &format!("mission over after {rounds} reward screen(s): {line}"));
        let _ = app.emit("relic-mission-end", at);
    }
}

fn found_any(r: &ScanResult) -> bool {
    named(r) > 0
}

fn named(r: &ScanResult) -> usize {
    r.rewards.iter().filter(|x| x.name.is_some()).count()
}

/// True when every card on the screen was read and matched.
fn all_read(r: &ScanResult) -> bool {
    r.error.is_none() && r.strip.as_ref().is_some_and(|s| s.cards == r.rewards.len()) && named(r) == r.rewards.len()
}

/// A picture of the game window for the pick watch: only the cheap window copy, never a
/// screenshot tool (they flash or make noise, and the watch looks every 0.7 s).
fn window_picture() -> Option<RgbImage> {
    #[cfg(target_os = "linux")]
    {
        x11::capture().ok().map(|(img, _)| img).filter(|img| !relic_ocr::is_blank(img))
    }
    #[cfg(windows)]
    {
        crate::gamecap::capture().ok().map(|(img, _)| img)
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    {
        None
    }
}

/// The first line of `lines` that `test` likes, shortened for the log.
fn first_line(lines: &[String], test: impl Fn(&str) -> bool) -> Option<&str> {
    lines.iter().map(|l| l.trim()).find(|l| test(l)).map(|l| &l[..l.char_indices().nth(160).map_or(l.len(), |(i, _)| i)])
}

async fn watch(app: tauri::AppHandle, generation: u64, ee_log: Option<PathBuf>, shot_dirs: Vec<PathBuf>) {
    let state = app.state::<RelicState>();
    if let Some(path) = ee_log.clone() {
        if let Ok(Some(name)) = tauri::async_runtime::spawn_blocking(move || player_from_log(&path)).await {
            state.inner.lock().unwrap().player_name = Some(name);
        }
    }
    let mut tail = ee_log.map(Tail::new);
    let mut last_shot = newest_screenshot(&shot_dirs).map(|(_, t)| t);
    let mut pick: Option<PickWatch> = None;
    let finish_pick = |pick: &mut Option<PickWatch>| {
        if let Some(p) = pick.take() {
            diag::info("relics", &format!("pick: card {}", p.slot.map_or("not seen".to_string(), |s| (s + 1).to_string())));
        }
    };
    while state.generation.load(Ordering::SeqCst) == generation {
        let lines = tail.as_mut().map(|t| t.read()).unwrap_or_default();
        let mut new_relic = false;
        // While the inventory is being scanned, relics load because the player is paging through
        // Void Relics, not playing a mission: they aren't the mission's, and aren't priced.
        let browsing = crate::inventory::is_scanning(&app);
        for line in lines.iter().filter(|_| !browsing) {
            if let Some(path) = relic_path(line) {
                let mut inner = state.inner.lock().unwrap();
                if !inner.pool_relics.iter().any(|p| p == path) {
                    inner.pool_relics.push(path.to_string());
                    new_relic = true;
                }
            }
        }
        for line in &lines {
            if let Some(name) = logged_in_name(line) {
                state.inner.lock().unwrap().player_name = Some(name.to_string());
            }
        }
        // In the order the game wrote them: a mission-end line starts the wait for its end, and a
        // sign of a next round after it (a relic loading, the relic choice, a reward screen)
        // says the mission goes on.
        for line in &lines {
            let mut inner = state.inner.lock().unwrap();
            if is_mission_end(line) {
                if inner.rounds > 0 && inner.end_pending.as_ref().is_none_or(|p| p.continued_at.is_some()) {
                    diag::info("relics", &format!("mission over? waiting {} s for a next round: {}", END_GRACE_MS / 1000, diag::scrub(first_line(std::slice::from_ref(line), |_| true).unwrap_or(""))));
                    inner.end_pending = Some(PendingEnd { at: now_ms(), line: diag::scrub(line.trim()), continued_at: None });
                } else if inner.rounds == 0 {
                    inner.pool_relics.clear();
                }
                continue;
            }
            let goes_on = (!browsing && relic_path(line).is_some()) || (is_trigger(line) && !is_closed(line));
            if let Some(p) = inner.end_pending.as_mut().filter(|p| goes_on && p.continued_at.is_none()) {
                p.continued_at = Some(now_ms());
                diag::info("relics", &format!("the mission goes on: {}", diag::scrub(first_line(std::slice::from_ref(line), |_| true).unwrap_or(""))));
            }
        }
        if new_relic {
            let app2 = app.clone();
            tauri::async_runtime::spawn(async move { announce_pool(&app2).await });
        }
        if lines.iter().any(|l| is_closed(l)) {
            overlay_hide(&app);
            finish_pick(&mut pick);
        }
        if first_line(&lines, is_mission_end).is_some() {
            overlay_hide(&app);
            finish_pick(&mut pick);
        }
        // A mission-end line nothing followed up: the mission is over.
        let due = state.inner.lock().unwrap().end_pending.as_ref().and_then(|p| {
            let now = now_ms();
            let over = match p.continued_at {
                None => now.saturating_sub(p.at) >= END_GRACE_MS,
                Some(c) => now.saturating_sub(c) >= ROUND_GAP_MS,
            };
            over.then(|| (p.at, p.line.clone()))
        });
        if let Some((at, line)) = due {
            end_mission(&app, at, &line);
        }
        let trigger_line = first_line(&lines, |l| is_trigger(l) && !is_closed(l));
        let since = now_ms().saturating_sub(state.inner.lock().unwrap().last_scan_ms);
        if let Some(line) = trigger_line.filter(|_| since >= SAME_SCREEN_MS) {
            diag::info("relics", &format!("reward screen? EE.log: {}", diag::scrub(line)));
            finish_pick(&mut pick);
            tokio::time::sleep(SETTLE).await;
            let mut result = scan(&app, "EE.log", None).await;
            // Cards still sliding in, or a frame of the old screen: look again, up to five
            // times, until every card is read, and keep the look that read the most. The newer
            // screen of endless missions can take a few seconds to show its names.
            for _ in 0..5 {
                if all_read(&result) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(800)).await;
                let again = scan(&app, "EE.log", None).await;
                if named(&again) > named(&result) || (result.error.is_some() && again.error.is_none()) {
                    result = again;
                }
            }
            // Only a screen with a reward on it counts: a trigger line can come with some other
            // screen (the relic choice between rounds of an endless mission), and the real
            // reward screen may follow within seconds.
            if found_any(&result) {
                state.inner.lock().unwrap().last_scan_ms = now_ms();
                if let Some(strip) = result.window_strip.clone() {
                    let names = result.rewards.iter().filter_map(|r| r.name.clone()).collect();
                    pick = Some(PickWatch { at: result.at, strip, until: now_ms() + PICK_WATCH_MS, slot: result.picked, by_name: false, last_look: now_ms(), names, misses: 0 });
                }
            }
            if found_any(&result) || result.error.is_some() || !result.rewards.is_empty() {
                publish(&app, &result);
            }
        }
        // While the screen is open, watch for the frame round the card the player picks.
        if let Some(p) = pick.as_mut() {
            let now = now_ms();
            if now >= p.until {
                finish_pick(&mut pick);
            } else if now.saturating_sub(p.last_look) >= PICK_LOOK_MS {
                p.last_look = now;
                let strip = p.strip.clone();
                let name = player_name(&app);
                let ocr = reader(&app).ok();
                let names = p.names.clone();
                // The name under a card is read first; the frame counts only while no name was seen.
                let seen = tauri::async_runtime::spawn_blocking(move || {
                    window_picture().map(|img| {
                        let by_name = name.as_deref().zip(ocr.as_ref()).and_then(|(n, r)| r.picked_by_name(&img, &strip, n));
                        let open = ocr.as_ref().and_then(|r| r.still_shows(&img, &names).ok());
                        (by_name, relic_ocr::picked_card(&img, &strip), open)
                    })
                })
                .await
                .ok()
                .flatten();
                match seen {
                    // The window is gone, or its copy is black (the screen was read from a
                    // screenshot tool): nothing more to see; EE.log or the timer hides the strip.
                    None => finish_pick(&mut pick),
                    // The reward names are gone from two looks in a row (one could be a frame
                    // of the screen fading): the screen closed, before EE.log says so.
                    Some((_, _, Some(false))) if p.misses >= 1 => {
                        diag::info("relics", "reward screen gone from the picture: strip hidden");
                        overlay_hide(&app);
                        finish_pick(&mut pick);
                    }
                    Some((_, _, Some(false))) => p.misses += 1,
                    Some((by_name, frame, _)) => {
                        p.misses = 0;
                        let slot = match (by_name, frame) {
                            (Some(s), _) => {
                                p.by_name = true;
                                Some(s)
                            }
                            (None, Some(s)) if !p.by_name => Some(s),
                            _ => None,
                        };
                        if let Some(slot) = slot.filter(|s| p.slot != Some(*s)) {
                            p.slot = Some(slot);
                            let _ = app.emit("relic-pick", RelicPick { at: p.at, slot });
                        }
                    }
                }
            }
        }
        if let Some((path, time)) = newest_screenshot(&shot_dirs) {
            if last_shot.is_none_or(|t| time > t) {
                last_shot = Some(time);
                // Steam writes the file in a moment; let it finish.
                tokio::time::sleep(Duration::from_millis(500)).await;
                let result = scan(&app, "Steam screenshot", Some(path)).await;
                // A screenshot of anything but the reward screen is not news.
                if found_any(&result) {
                    state.inner.lock().unwrap().last_scan_ms = now_ms();
                    publish(&app, &result);
                }
            }
        }
        // Looking for the pick wants a shorter pause than following the log.
        tokio::time::sleep(if pick.is_some() { Duration::from_millis(250) } else { POLL }).await;
    }
}

/// Ends the mission now (the app missed the game's end-of-mission line): forgets its relics.
#[tauri::command]
pub fn relic_mission_reset(state: tauri::State<'_, RelicState>) {
    let mut inner = state.inner.lock().unwrap();
    inner.pool_relics.clear();
    inner.rounds = 0;
    inner.end_pending = None;
}

fn status(state: &RelicState) -> RelicStatus {
    let inner = state.inner.lock().unwrap();
    RelicStatus {
        watching: inner.watching,
        ee_log: inner.ee_log.as_ref().map(|p| diag::scrub(&p.display().to_string())),
        screenshot_dirs: inner.shot_dirs.iter().map(|p| diag::scrub(&p.display().to_string())).collect(),
        last: inner.last.clone(),
        overlay_note: overlay_note(),
    }
}

/// Starts or stops watching for the reward screen. `ee_log` overrides where EE.log is looked for.
#[tauri::command]
pub async fn relic_watch(app: tauri::AppHandle, state: tauri::State<'_, RelicState>, enabled: bool, ee_log: Option<String>) -> Result<RelicStatus, String> {
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    if !enabled {
        let mut inner = state.inner.lock().unwrap();
        inner.watching = false;
        drop(inner);
        return Ok(status(&state));
    }
    let custom = ee_log.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).map(|s| {
        match (s.strip_prefix("~/"), home()) {
            (Some(rest), Some(h)) => h.join(rest),
            _ => PathBuf::from(s),
        }
    });
    let log = match custom {
        Some(p) if p.is_file() => Some(p),
        Some(p) => return Err(format!("there is no file at {}", diag::scrub(&p.display().to_string()))),
        None => find_ee_log(),
    };
    let dirs = screenshot_dirs();
    {
        let mut inner = state.inner.lock().unwrap();
        inner.watching = true;
        inner.ee_log = log.clone();
        inner.shot_dirs = dirs.clone();
    }
    diag::info(
        "relics",
        &format!(
            "watching for reward screens: EE.log {}, {} Steam screenshot folder(s)",
            log.as_ref().map_or("not found".to_string(), |p| diag::scrub(&p.display().to_string())),
            dirs.len()
        ),
    );
    // Load the OCR models now, so the first reward screen isn't kept waiting.
    let warm = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = candidates(&warm).await;
        let _ = tauri::async_runtime::spawn_blocking(move || reader(&warm)).await;
    });
    tauri::async_runtime::spawn(watch(app, generation, log, dirs));
    Ok(status(&state))
}

#[tauri::command]
pub fn relic_status(state: tauri::State<'_, RelicState>) -> RelicStatus {
    status(&state)
}

/// Reads the screen now, after `delay_ms` (time to switch back to the game).
#[tauri::command]
pub async fn relic_scan_now(app: tauri::AppHandle, delay_ms: Option<u64>) -> Result<ScanResult, String> {
    tokio::time::sleep(Duration::from_millis(delay_ms.unwrap_or(0).min(10_000))).await;
    let result = scan(&app, "Scan now", None).await;
    publish(&app, &result);
    Ok(result)
}

/// Reads the newest Steam screenshot of Warframe.
#[tauri::command]
pub async fn relic_scan_screenshot(app: tauri::AppHandle) -> Result<ScanResult, String> {
    let (path, _) = newest_screenshot(&screenshot_dirs()).ok_or("there are no Steam screenshots of Warframe yet (press F12 in the game)")?;
    let result = scan(&app, "Steam screenshot", Some(path)).await;
    publish(&app, &result);
    Ok(result)
}

// ---------------------------------------------------------------- the in-game overlay

const OVERLAY: &str = "reward-overlay";
const OVERLAY_TITLE: &str = "Plat Index relic prices";
/// The reward screen lasts about 15 seconds; the strip goes even if EE.log never says it closed.
const OVERLAY_MAX: Duration = Duration::from_secs(40);

#[derive(Default)]
pub struct OverlayState {
    /// What the strip shows now, as the main window priced it; the page asks for it when it loads.
    payload: Mutex<Option<serde_json::Value>>,
    /// Bumped on every show, so an old timer doesn't hide a newer strip.
    shown: AtomicU64,
}

/// Whether the strip can be drawn over a game: needs X11 (XWayland on a Wayland desktop),
/// where it can be an override-redirect window that the compositor stacks above everything.
pub fn overlay_note() -> Option<String> {
    if cfg!(target_os = "linux") {
        let x11 = std::env::var("GDK_BACKEND").is_ok_and(|b| b == "x11") || std::env::var_os("WAYLAND_DISPLAY").is_none();
        (!x11).then(|| "The in-game overlay needs XWayland: turn on Run through XWayland in Settings, Rendering, and restart.".to_string())
    } else {
        None
    }
}

fn overlay_window(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        return Ok(w);
    }
    let window = tauri::WebviewWindowBuilder::new(app, OVERLAY, tauri::WebviewUrl::App("index.html?overlay=1".into()))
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
        .inner_size(800.0, 120.0)
        .build()
        .map_err(|e| format!("could not open the overlay: {e}"))?;
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::{GtkWindowExt, WidgetExt};
        if let Ok(gtk_window) = window.gtk_window() {
            // Never takes focus from the game, and is left out of the window manager's hands
            // (override-redirect), so it is stacked above a full-screen game and placed exactly
            // where it is put. This has to happen before the window is first shown.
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

/// Shows the price strip at `strip` (desktop pixels) with what the main window priced.
#[tauri::command]
pub async fn relic_overlay_show(app: tauri::AppHandle, strip: Strip, payload: serde_json::Value) -> Result<(), String> {
    let state = app.state::<OverlayState>();
    *state.payload.lock().unwrap() = Some(payload.clone());
    let generation = state.shown.fetch_add(1, Ordering::SeqCst) + 1;
    let app2 = app.clone();
    // Windows are made on the main thread.
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let result = overlay_window(&app2).and_then(|w| {
            // GTK may keep the window taller than asked (WebKit's minimum); the page draws the
            // slips at the strip's own height and leaves the rest clear and click-through.
            w.set_size(tauri::PhysicalSize::new(strip.width, strip.height)).map_err(|e| e.to_string())?;
            w.set_position(tauri::PhysicalPosition::new(strip.x, strip.y)).map_err(|e| e.to_string())?;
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
    if overlay_note().is_none() {
        // Give GTK a moment to map the window, then size it exactly.
        tokio::time::sleep(Duration::from_millis(60)).await;
        if let Err(e) = tauri::async_runtime::spawn_blocking(move || x11::place_own_window(OVERLAY_TITLE, strip.x, strip.y, strip.width, strip.height))
            .await
            .map_err(|e| e.to_string())
            .and_then(|r| r)
        {
            diag::warn("relics", &format!("could not size the overlay: {e}"));
        }
    }
    let _ = app.emit_to(OVERLAY, "relic-overlay", payload);
    let timer = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(OVERLAY_MAX).await;
        if timer.state::<OverlayState>().shown.load(Ordering::SeqCst) == generation {
            overlay_hide(&timer);
        }
    });
    Ok(())
}

/// What the strip shows; the overlay page asks when it loads.
#[tauri::command]
pub fn relic_overlay_data(state: tauri::State<'_, OverlayState>) -> Option<serde_json::Value> {
    state.payload.lock().unwrap().clone()
}

fn overlay_hide(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        let _ = w.hide();
    }
}

#[tauri::command]
pub fn relic_overlay_hide(app: tauri::AppHandle) {
    overlay_hide(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_library_folders() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"/home/me/.local/share/Steam\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\"/run/media/me/Games/SteamLibrary\"\n\t\t\"label\"\t\t\"\"\n\t}\n}";
        assert_eq!(library_paths(vdf), vec![PathBuf::from("/home/me/.local/share/Steam"), PathBuf::from("/run/media/me/Games/SteamLibrary")]);
    }

    #[test]
    fn reads_the_relic_list_and_the_missions_relics() {
        let body = serde_json::json!([
            { "uniqueName": "/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDBronze", "name": "Lith D7 Intact",
              "rewards": [{ "item": { "name": "Styanax Prime Blueprint" } }, { "item": { "name": "Forma Blueprint" } }] },
            { "uniqueName": "/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDPlatinum", "name": "Lith D7 Radiant",
              "rewards": [{ "item": { "name": "Styanax Prime Blueprint" } }] },
            { "uniqueName": "/Lotus/Other/Thing", "name": "Not a relic", "rewards": [{ "item": { "name": "X" } }] }
        ]);
        let cat = parse_catalog(&body).unwrap();
        assert_eq!(cat.len(), 2);
        assert_eq!(cat["/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDPlatinum"].name, "Lith D7");
        let line = "12.3 Sys [Info]: Resource load completed (/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDBronze)";
        assert_eq!(relic_path(line), Some("/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDBronze"));
        assert_eq!(relic_path("Loading /Lotus/Types/Game/Projections/"), None);
        let all = vec![
            Candidate::new("Styanax Prime Blueprint", Some("styanax_prime_blueprint".into()), Some(45)),
            Candidate::new("Forma Blueprint", None, None),
            Candidate::new("Braton Prime Stock", Some("braton_prime_stock".into()), Some(15)),
        ];
        let pool = pool_candidates(&["/Lotus/Types/Game/Projections/T1VoidProjectionStyanaxPrimeDBronze".into()], Some(&cat), &all);
        assert_eq!(pool.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Styanax Prime Blueprint", "Forma Blueprint"]);
        assert!(pool_candidates(&[], Some(&cat), &all).is_empty());
    }

    #[test]
    fn knows_the_reward_screen_lines() {
        assert!(is_trigger("1234.567 Script [Info]: ProjectionRewardChoice.lua: Got rewards"));
        assert!(is_trigger("98.1 Sys [Info]: Created /Lotus/Interface/ProjectionRewardChoice.swf"));
        assert!(!is_trigger("98.1 Sys [Info]: Created /Lotus/Interface/HUD.swf"));
        assert!(is_closed("301.2 Script [Info]: ProjectionRewardChoice.lua: Relic reward screen shut down"));
        assert!(is_mission_end("2201.0 Net [Info]: MatchingService::EndSession"));
        assert_eq!(logged_in_name("12.3 Sys [Info]: Logged in TennoPlayer (5a1b2c3d4e5f)"), Some("TennoPlayer"));
        assert_eq!(logged_in_name("12.3 Sys [Info]: Logged in TennoPlayer"), Some("TennoPlayer"));
        assert_eq!(logged_in_name("12.3 Sys [Info]: Not logged in yet"), None);
        assert!(!is_mission_end("2201.0 Net [Info]: MatchingService::StartSession"));
        let lines = vec!["a".to_string(), "  98.1 Sys [Info]: Created /Lotus/Interface/ProjectionRewardChoice.swf".to_string()];
        assert_eq!(first_line(&lines, is_trigger), Some("98.1 Sys [Info]: Created /Lotus/Interface/ProjectionRewardChoice.swf"));
    }

    #[test]
    fn follows_a_growing_log() {
        use std::io::Write;
        let dir = std::env::temp_dir().join(format!("hk-tail-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("EE.log");
        std::fs::write(&path, "old line\n").unwrap();
        let mut tail = Tail::new(path.clone());
        assert!(tail.read().is_empty());
        let mut f = std::fs::OpenOptions::new().append(true).open(&path).unwrap();
        write!(f, "one\r\ntw").unwrap();
        assert_eq!(tail.read(), vec!["one"]);
        writeln!(f, "o").unwrap();
        assert_eq!(tail.read(), vec!["two"]);
        // The game restarts: a new, shorter log.
        std::fs::write(&path, "new\n").unwrap();
        assert_eq!(tail.read(), vec!["new"]);
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// Copies a window named "Warframe" from a real X server and reads it, when RELIC_X11_TEST is set
/// (with the models in RELIC_MODELS and the names in RELIC_NAMES): checks the whole capture path.
#[cfg(all(test, target_os = "linux"))]
#[test]
fn captures_the_game_window() {
    let (Ok(_), Ok(models), Ok(names)) = (std::env::var("RELIC_X11_TEST"), std::env::var("RELIC_MODELS"), std::env::var("RELIC_NAMES")) else { return };
    let (img, how, origin) = capture(&std::env::temp_dir()).unwrap();
    println!("window at {origin:?}");
    println!("captured {}x{} by {how}", img.width(), img.height());
    let models = Path::new(&models);
    let reader = Reader::load(&models.join("text-detection.onnx"), &models.join("text-recognition.onnx")).unwrap();
    let cands: Vec<Candidate> = std::fs::read_to_string(names).unwrap().lines().map(|n| Candidate::new(n, None, None)).collect();
    let (rewards, strip) = reader.rewards(&img, &[], &cands).unwrap();
    println!("strip {strip:?}");
    for r in rewards {
        println!("   {:?} -> {:?}", r.text, r.name);
    }
}
