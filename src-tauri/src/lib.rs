//! Plat Index backend: fetches the parsed Warframe world state and keeps the last good copy on
//! disk, so the window still has something to show when the API or the network is down.

pub mod diag;
pub mod gamecap;
pub mod inventory;
pub mod inventory_ocr;
pub mod market;
pub mod ocr;
pub mod relic_ocr;
pub mod wfm_status;
pub mod relics;
pub mod selling;
pub mod syndicates;
pub mod unread;
pub mod foundry;
pub mod updater;
#[cfg(target_os = "linux")]
pub mod linux;

use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::Manager;

/// The WFCD world state API, the backup for the game's own feed (`fetch_de_worldstate`). It serves
/// DE's raw `worldState.php` already parsed, with names translated and cycle timers computed.
const WORLDSTATE_URL: &str = "https://api.warframestat.us/pc/?language=en";
const CACHE_FILE: &str = "worldstate.json";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorldStateResponse {
    /// The parsed world state, passed through to the UI untouched.
    data: serde_json::Value,
    /// Milliseconds since the epoch when `data` was downloaded.
    fetched_at: u64,
    /// True when the download failed and `data` is the last good copy from disk.
    from_cache: bool,
    /// Why the download failed, when it did.
    error: Option<String>,
}

#[derive(serde::Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheEntry {
    fetched_at: u64,
    data: serde_json::Value,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn cache_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_cache_dir().ok().map(|dir| dir.join(CACHE_FILE))
}

async fn download(client: &reqwest::Client) -> Result<serde_json::Value, String> {
    let response = client
        .get(WORLDSTATE_URL)
        .send()
        .await
        .map_err(|e| format!("could not reach the world state API: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("the world state API answered {status}"));
    }
    let data: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("the world state API sent something that is not JSON: {e}"))?;
    if !data.is_object() {
        return Err("the world state API sent an unexpected shape".into());
    }
    Ok(data)
}

async fn read_cache(path: &PathBuf) -> Option<CacheEntry> {
    let bytes = tokio::fs::read(path).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

async fn write_cache(path: &PathBuf, entry: &CacheEntry) {
    if let Some(dir) = path.parent() {
        let _ = tokio::fs::create_dir_all(dir).await;
    }
    if let Ok(bytes) = serde_json::to_vec(entry) {
        // Write then rename, so a crash mid-write never leaves a torn cache behind.
        let tmp = path.with_extension("json.tmp");
        if tokio::fs::write(&tmp, bytes).await.is_ok() {
            let _ = tokio::fs::rename(&tmp, path).await;
        }
    }
}

#[tauri::command]
async fn fetch_worldstate(
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
) -> Result<WorldStateResponse, String> {
    let cache = cache_path(&app);
    let downloaded = download(&client).await;
    diag::track("world state API", downloaded.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    match downloaded {
        Ok(data) => {
            let entry = CacheEntry { fetched_at: now_ms(), data };
            if let Some(path) = &cache {
                write_cache(path, &entry).await;
            }
            Ok(WorldStateResponse {
                data: entry.data,
                fetched_at: entry.fetched_at,
                from_cache: false,
                error: None,
            })
        }
        Err(error) => match &cache {
            Some(path) => match read_cache(path).await {
                Some(entry) => Ok(WorldStateResponse {
                    data: entry.data,
                    fetched_at: entry.fetched_at,
                    from_cache: true,
                    error: Some(error),
                }),
                None => Err(error),
            },
            None => Err(error),
        },
    }
}

/// Digital Extremes' own world state, the source every tracker reads in the end. `src/deWorldstate.ts`
/// reads it; the parsed API above can lag more than an hour behind it.
const DE_WORLDSTATE_URL: &str = "https://api.warframe.com/cdn/worldState.php";
const DE_CACHE_FILE: &str = "game-worldstate.json";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GameDownload {
    /// The feed as the game sent it.
    text: String,
    fetched_at: u64,
    /// True when the download failed and `text` is the last good copy from disk.
    from_cache: bool,
    error: Option<String>,
}

#[tauri::command]
async fn fetch_de_worldstate(
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
) -> Result<GameDownload, String> {
    let cache = app.path().app_cache_dir().ok().map(|dir| dir.join(DE_CACHE_FILE));
    let result = fetch_de_inner(&client).await;
    diag::track("game world state", result.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    match result {
        Ok(text) => {
            let entry = CacheEntry { fetched_at: now_ms(), data: serde_json::Value::String(text) };
            if let Some(path) = &cache {
                write_cache(path, &entry).await;
            }
            let CacheEntry { fetched_at, data } = entry;
            let serde_json::Value::String(text) = data else { unreachable!() };
            Ok(GameDownload { text, fetched_at, from_cache: false, error: None })
        }
        Err(error) => {
            let saved = match &cache {
                Some(path) => read_cache(path).await,
                None => None,
            };
            match saved {
                Some(CacheEntry { fetched_at, data: serde_json::Value::String(text) }) => {
                    Ok(GameDownload { text, fetched_at, from_cache: true, error: Some(error) })
                }
                _ => Err(error),
            }
        }
    }
}

async fn fetch_de_inner(client: &reqwest::Client) -> Result<String, String> {
    let response = client
        .get(DE_WORLDSTATE_URL)
        .send()
        .await
        .map_err(|e| format!("could not reach the game's world state: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("the game's world state answered {}", response.status()));
    }
    let text = response.text().await.map_err(|e| e.to_string())?;
    // A maintenance page answers 200 too. It must not replace the good copy on disk.
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(data) if data.get("ActiveMissions").is_some() => Ok(text),
        _ => Err("the game's world state sent something else than the world state".into()),
    }
}

/// Zariman, Albrecht's Laboratories and Höllvania bounties: the public worldstate API leaves
/// these boards empty, so they come from browse.wf's bounty oracle (MIT-licensed site).
const BOUNTY_CYCLE_URL: &str = "https://oracle.browse.wf/bounty-cycle";

/// Fetches the current bounty cycle as raw JSON text; the page parses it.
#[tauri::command]
async fn fetch_bounty_cycle(client: tauri::State<'_, reqwest::Client>) -> Result<String, String> {
    let result = fetch_bounty_inner(&client).await;
    diag::track("bounty oracle", result.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    result
}

async fn fetch_bounty_inner(client: &reqwest::Client) -> Result<String, String> {
    let response = client
        .get(BOUNTY_CYCLE_URL)
        .send()
        .await
        .map_err(|e| format!("could not reach the bounty oracle: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("the bounty oracle answered {}", response.status()));
    }
    response.text().await.map_err(|e| e.to_string())
}

/// When run as an AppImage, adds a launcher entry and the app icon to the user's application menu
/// (~/.local/share), the way AppImage integration tools do. Without it the desktop has no icon to
/// show for the window in the dock or taskbar. The entry points at wherever the AppImage is now, and
/// is rewritten only when that changes.
///
/// The entry keeps the app id as its file name (`app.worldscope.desktop.desktop`), because that is
/// what the desktop matches the window to. The icon has a name of its own, `plat-index`: versions up
/// to 0.9.9 installed it as `app.worldscope.desktop`, and a desktop that cached that name kept
/// showing the old Kuva picture. Those old files are removed.
#[cfg(target_os = "linux")]
fn install_linux_launcher() {
    const ID: &str = "app.worldscope.desktop";
    const ICON: &str = "plat-index";
    let Some(appimage) = std::env::var_os("APPIMAGE") else { return };
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local/share")));
    let Some(data) = data else { return };
    let hicolor = data.join("icons/hicolor");
    let icons: [(&str, &[u8]); 4] = [
        ("32x32", include_bytes!("../icons/32x32.png")),
        ("128x128", include_bytes!("../icons/128x128.png")),
        ("256x256", include_bytes!("../icons/128x128@2x.png")),
        ("512x512", include_bytes!("../icons/icon.png")),
    ];
    let mut changed = false;
    for (size, bytes) in icons {
        let dir = hicolor.join(size).join("apps");
        let file = dir.join(format!("{ICON}.png"));
        if std::fs::read(&file).ok().as_deref() != Some(bytes) {
            let _ = std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&file, bytes));
            changed = true;
        }
    }
    for size in ["32x32", "128x128", "256x256", "512x512"] {
        if std::fs::remove_file(hicolor.join(size).join("apps").join(format!("{ID}.png"))).is_ok() {
            changed = true;
        }
    }
    if changed {
        // GTK looks for new icons when the theme folder's time changes, not a size folder's.
        let _ = std::fs::File::open(&hicolor).and_then(|f| f.set_modified(std::time::SystemTime::now()));
    }
    let exec = appimage.to_string_lossy().replace('"', "\\\"");
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=Plat Index\nComment=Warframe prices, relics and world tracker\nExec=\"{exec}\"\nIcon={ICON}\nTerminal=false\nCategories=Game;Utility;\nStartupWMClass={ID}\n"
    );
    let apps = data.join("applications");
    let file = apps.join(format!("{ID}.desktop"));
    if std::fs::read_to_string(&file).ok().as_deref() != Some(entry.as_str()) {
        let _ = std::fs::create_dir_all(&apps).and_then(|_| std::fs::write(&file, entry));
    }
}

/// The hourly Arbitration schedule published by browse.wf: one `unix_seconds,NodeId` per line.
/// The world state doesn't carry Arbitration, and the WFCD API's source for it is often down.
const ARBYS_URL: &str = "https://browse.wf/arbys.txt";
const ARBYS_CACHE: &str = "arbys.txt";
const ARBYS_MAX_AGE: Duration = Duration::from_secs(12 * 3600);

#[tauri::command]
async fn fetch_arbitration_schedule(
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
) -> Result<String, String> {
    let path = app.path().app_cache_dir().ok().map(|dir| dir.join(ARBYS_CACHE));
    if let Some(path) = &path {
        if let Ok(meta) = tokio::fs::metadata(path).await {
            let fresh = meta
                .modified()
                .ok()
                .and_then(|m| m.elapsed().ok())
                .is_some_and(|age| age < ARBYS_MAX_AGE);
            if fresh {
                if let Ok(text) = tokio::fs::read_to_string(path).await {
                    return Ok(text);
                }
            }
        }
    }
    let downloaded = async {
        let response = client
            .get(ARBYS_URL)
            .send()
            .await
            .map_err(|e| format!("could not reach the Arbitration schedule: {e}"))?;
        if !response.status().is_success() {
            return Err(format!("the Arbitration schedule answered {}", response.status()));
        }
        response.text().await.map_err(|e| e.to_string())
    }
    .await;
    match downloaded {
        Ok(text) => {
            if let Some(path) = &path {
                if let Some(dir) = path.parent() {
                    let _ = tokio::fs::create_dir_all(dir).await;
                }
                let _ = tokio::fs::write(path, &text).await;
            }
            Ok(text)
        }
        // Stale is better than nothing: the schedule runs months ahead.
        Err(error) => match &path {
            Some(path) => tokio::fs::read_to_string(path).await.map_err(|_| error),
            None => Err(error),
        },
    }
}

/// Natahgasa's page on the Warframe wiki, where players write down her weekly stock: no public feed
/// has it. The wiki's robots.txt allows the page itself (not its raw text or the API).
const NATAHGASA_URL: &str = "https://wiki.warframe.com/w/Natahgasa";
const NATAHGASA_CACHE: &str = "natahgasa.html";
/// The wiki is never asked more often than this, whatever the page wants.
const NATAHGASA_MIN_AGE: Duration = Duration::from_secs(2 * 3600);
/// After a failed download, wait at least this long before the next.
const NATAHGASA_RETRY: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
struct NatahgasaState(tokio::sync::Mutex<Option<std::time::Instant>>);

/// Her wiki page, from the cache when the copy is younger than `max_age_hours` (2 at the least).
#[tauri::command]
async fn fetch_natahgasa(
    app: tauri::AppHandle,
    client: tauri::State<'_, reqwest::Client>,
    state: tauri::State<'_, NatahgasaState>,
    max_age_hours: u32,
) -> Result<String, String> {
    // Held throughout, so two calls at once make one download.
    let mut failed_at = state.0.lock().await;
    let max_age = NATAHGASA_MIN_AGE.max(Duration::from_secs(u64::from(max_age_hours) * 3600));
    let path = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(NATAHGASA_CACHE);
    let cached = tokio::fs::read_to_string(&path).await.ok();
    if let Some(text) = &cached {
        let age = tokio::fs::metadata(&path).await.ok().and_then(|m| m.modified().ok()).and_then(|m| m.elapsed().ok());
        if age.is_some_and(|age| age < max_age) {
            return Ok(text.clone());
        }
    }
    if failed_at.is_some_and(|at| at.elapsed() < NATAHGASA_RETRY) {
        return cached.ok_or_else(|| "the Warframe wiki could not be reached a moment ago".into());
    }
    let result = download_natahgasa(&client).await;
    diag::track("Natahgasa's wiki page", result.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    match result {
        Ok(text) => {
            *failed_at = None;
            if let Some(dir) = path.parent() {
                let _ = tokio::fs::create_dir_all(dir).await;
            }
            if tokio::fs::write(&path, &text).await.is_err() {
                // Without a cache file nothing else would hold the next download back.
                *failed_at = Some(std::time::Instant::now());
            }
            Ok(text)
        }
        Err(error) => {
            *failed_at = Some(std::time::Instant::now());
            cached.ok_or(error)
        }
    }
}

async fn download_natahgasa(client: &reqwest::Client) -> Result<String, String> {
    let response = client
        .get(NATAHGASA_URL)
        .send()
        .await
        .map_err(|e| format!("could not reach the Warframe wiki: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("the Warframe wiki answered {}", response.status()));
    }
    response.text().await.map_err(|e| e.to_string())
}

/// Opens a web page in the user's browser. Only http(s) links are accepted.
///
/// Inside an AppImage the app runs with the AppImage's own library paths (LD_LIBRARY_PATH, GTK and
/// GIO module paths and so on). A browser started from here inherits them and can fail without a
/// word, which is why links did nothing on Linux. So on Linux the browser is started through
/// xdg-open with those variables removed; elsewhere the opener plugin does the job.
#[tauri::command]
fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only web links can be opened".into());
    }
    #[cfg(target_os = "linux")]
    {
        match linux::open_url(&url) {
            Ok(()) => return Ok(()),
            Err(e) => {
                // No xdg-open: fall back to the plugin.
                use tauri_plugin_opener::OpenerExt;
                return app.opener().open_url(url, None::<&str>).map_err(|e2| format!("{e}; {e2}"));
            }
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
    }
}

/// Windows shows a toast only for an AppUserModelID it knows. The installer's Start menu shortcut
/// registers ours, but the portable build has no shortcut, and Windows quietly drops the toasts.
/// Registering the ID under HKCU (no admin needed) makes notifications work in both builds.
#[cfg(windows)]
fn register_windows_toasts(app: &tauri::AppHandle) {
    use tauri::Manager;
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let id = app.config().identifier.clone();
    let icon = app.path().app_data_dir().ok().and_then(|dir| {
        std::fs::create_dir_all(&dir).ok()?;
        let path = dir.join("notification-icon.png");
        std::fs::write(&path, include_bytes!("../icons/128x128.png")).ok()?;
        Some(path)
    });
    let Ok((key, _)) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(format!("Software\\Classes\\AppUserModelId\\{id}")) else {
        return;
    };
    let _ = key.set_value("DisplayName", &"Plat Index");
    if let Some(icon) = icon {
        let _ = key.set_value("IconUri", &icon.display().to_string());
    }
}

/// Sends a test notification and reports what went wrong, if anything. On Windows this talks to
/// the toast system directly, because the notification plugin does not pass errors back.
#[tauri::command]
fn test_notification(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        register_windows_toasts(&app);
        tauri_winrt_notification::Toast::new(&app.config().identifier)
            .title("Plat Index")
            .text1("Notifications are working.")
            .show()
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_notification::NotificationExt;
        app.notification()
            .builder()
            .title("Plat Index")
            .body("Notifications are working.")
            .show()
            .map_err(|e| e.to_string())
    }
}

/// Plays the alert chime. On Linux the desktop's own sound player plays it, because WebKit's media
/// stack crashed the page in 0.8.6 AppImages; the answer "webview" asks
/// the page to play it itself, which is only given where that is safe.
#[tauri::command]
fn play_chime() -> Result<&'static str, String> {
    #[cfg(target_os = "linux")]
    {
        if linux::play_chime_native()? {
            return Ok("native");
        }
        if linux::webview_media_ok() {
            return Ok("webview");
        }
        diag::warn("media", "no sound player (pw-play, paplay, aplay, canberra-gtk-play) found for the chime");
        Err("no sound player found: install pipewire-utils or pulseaudio-utils".into())
    }
    #[cfg(not(target_os = "linux"))]
    Ok("webview")
}

/// Lines the page adds to the log: JavaScript errors, unhandled promise rejections and visibility
/// changes. Capped, so a page stuck in an error loop cannot fill the disk.
#[tauri::command]
fn log_event(level: String, area: String, message: String) {
    use std::sync::atomic::{AtomicU64, Ordering};
    static WINDOW: AtomicU64 = AtomicU64::new(0);
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let minute = now_ms() / 60_000;
    if WINDOW.swap(minute, Ordering::Relaxed) != minute {
        COUNT.store(0, Ordering::Relaxed);
    }
    let n = COUNT.fetch_add(1, Ordering::Relaxed);
    if n == 30 {
        diag::warn("page", "more than 30 page messages this minute; holding the rest");
    }
    if n >= 30 {
        return;
    }
    let area: String = area.chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect();
    let area = format!("page.{area}");
    match level.as_str() {
        "error" => diag::error(&area, &message),
        "warn" => diag::warn(&area, &message),
        _ => diag::info(&area, &message),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RenderInfo {
    /// False outside Linux: there is nothing to choose.
    supported: bool,
    /// The saved choice, used from the next start.
    mode: String,
    xwayland: bool,
    /// The choice this run started with.
    active_mode: String,
    active_xwayland: bool,
    nvidia: Option<String>,
    wayland: bool,
}

#[tauri::command]
fn get_render_settings() -> RenderInfo {
    #[cfg(target_os = "linux")]
    {
        let saved = linux::read_prefs();
        let active = linux::env_report();
        RenderInfo {
            supported: true,
            mode: saved.mode.id().into(),
            xwayland: saved.xwayland,
            active_mode: active.mode.clone(),
            active_xwayland: active.xwayland,
            nvidia: linux::nvidia_driver(),
            wayland: linux::is_wayland() || std::env::var("GDK_BACKEND").is_ok_and(|b| b == "x11") && std::env::var_os("WAYLAND_DISPLAY").is_some(),
        }
    }
    #[cfg(not(target_os = "linux"))]
    RenderInfo { supported: false, mode: "auto".into(), xwayland: false, active_mode: "auto".into(), active_xwayland: false, nvidia: None, wayland: false }
}

/// Saves the rendering choice. It is read before the webview starts, so it applies after a restart.
#[tauri::command]
fn set_render_settings(mode: String, xwayland: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let mode = linux::RenderMode::parse(&mode).ok_or("unknown rendering mode")?;
        linux::write_prefs(linux::RenderPrefs { mode, xwayland })?;
        diag::info("settings", &format!("rendering set to {} (XWayland {xwayland}) for the next start", mode.id()));
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (mode, xwayland);
        Err("rendering modes are a Linux setting".into())
    }
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) -> Result<(), String> {
    diag::info("lifecycle", "restart asked for from Settings");
    #[cfg(target_os = "linux")]
    {
        linux::relaunch()?;
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    app.restart()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppHealth {
    page_crashes: u32,
    page_hangs: u32,
    media_ok: bool,
}

/// How the page has fared this session; the page shows a note after it was brought back.
#[tauri::command]
fn app_health() -> AppHealth {
    #[cfg(target_os = "linux")]
    {
        use std::sync::atomic::Ordering;
        AppHealth {
            page_crashes: linux::PAGE_CRASHES.load(Ordering::Relaxed),
            page_hangs: linux::PAGE_HANGS.load(Ordering::Relaxed),
            media_ok: linux::webview_media_ok(),
        }
    }
    #[cfg(not(target_os = "linux"))]
    AppHealth { page_crashes: 0, page_hangs: 0, media_ok: true }
}

fn diagnostic_text() -> String {
    let mut out = String::new();
    let mut line = |k: &str, v: String| out.push_str(&format!("{k:<22} {v}\n"));
    line("App", format!("Plat Index v{}", env!("CARGO_PKG_VERSION")));
    line("Platform", format!("{} {}", std::env::consts::OS, std::env::consts::ARCH));
    line("Uptime", format!("{} min", diag::uptime_secs() / 60));
    #[cfg(target_os = "linux")]
    {
        use std::sync::atomic::Ordering;
        let os = std::fs::read_to_string("/etc/os-release")
            .ok()
            .and_then(|t| t.lines().find_map(|l| l.strip_prefix("PRETTY_NAME=").map(|v| v.trim_matches('"').to_string())))
            .unwrap_or_else(|| "unknown".into());
        line("OS", os);
        line("Kernel", std::fs::read_to_string("/proc/sys/kernel/osrelease").unwrap_or_default().trim().to_string());
        line("Session", linux::session_label());
        line("NVIDIA driver", linux::nvidia_driver().unwrap_or_else(|| "not loaded".into()));
        line("WebKitGTK", linux::webkit_version());
        line("GStreamer", linux::gstreamer_version());
        let r = linux::env_report();
        line("Rendering", format!("{}{}", r.mode, if r.xwayland { " + XWayland" } else { "" }));
        let saved = linux::read_prefs();
        line("Rendering next start", format!("{}{}", saved.mode.id(), if saved.xwayland { " + XWayland" } else { "" }));
        line("AppImage", r.appimage.to_string());
        if r.appimage {
            line("GStreamer plugins", r.gst_plugin_dir.as_ref().map(|p| diag::scrub(&p.display().to_string())).unwrap_or_else(|| "none bundled".into()));
            line("Plugin scanner", r.gst_scanner.as_ref().map(|p| diag::scrub(&p.display().to_string())).unwrap_or_else(|| "none bundled".into()));
            line("Missing elements", if r.gst_missing.is_empty() { "none".into() } else { r.gst_missing.join(", ") });
        }
        let applied: Vec<String> = r.applied.iter().map(|(k, v)| format!("{k}={}", diag::scrub(v))).collect();
        line("Set by the app", if applied.is_empty() { "nothing".into() } else { applied.join(" ") });
        let kept: Vec<String> = r.kept.iter().map(|(k, v)| format!("{k}={v}")).collect();
        line("Set by the user", if kept.is_empty() { "nothing".into() } else { kept.join(" ") });
        line("Page crashes", linux::PAGE_CRASHES.load(Ordering::Relaxed).to_string());
        line("Page hangs", linux::PAGE_HANGS.load(Ordering::Relaxed).to_string());
        let mem = diag::memory_kb();
        let total: u64 = mem.iter().map(|(_, kb)| kb).sum();
        let parts: Vec<String> = mem.iter().map(|(n, kb)| format!("{n} {} MB", kb / 1024)).collect();
        line("Memory (RSS)", format!("{} MB total: {}", total / 1024, parts.join(", ")));
    }
    out.push_str("\nRecent log\n----------\n");
    for l in diag::tail(400) {
        out.push_str(&l);
        out.push('\n');
    }
    out
}

/// The diagnostic report as text, for copying.
#[tauri::command]
fn diagnostic_report() -> String {
    diagnostic_text()
}

/// Saves the diagnostic report as a text file in Downloads (or the home folder) and returns where.
#[tauri::command]
fn export_diagnostics() -> Result<String, String> {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    let dir = home
        .as_ref()
        .map(|h| h.join("Downloads"))
        .filter(|d| d.is_dir())
        .or(home)
        .unwrap_or_else(std::env::temp_dir);
    let path = dir.join(format!("PlatIndex-diagnostics-{}.txt", now_ms() / 1000));
    std::fs::write(&path, diagnostic_text()).map_err(|e| e.to_string())?;
    diag::info("diagnostics", &format!("report saved to {}", path.display()));
    Ok(diag::scrub(&path.display().to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    diag::install_panic_hook();
    #[cfg(target_os = "linux")]
    linux::log_startup();
    #[cfg(not(target_os = "linux"))]
    diag::info("startup", &format!("Plat Index v{} on {}", env!("CARGO_PKG_VERSION"), std::env::consts::OS));

    let client = reqwest::Client::builder()
        .user_agent(concat!("PlatIndex/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .build()
        .expect("HTTP client");

    let app = tauri::Builder::default()
        // A second launch shows the window that's already running instead of starting another
        // copy (two copies poll every feed twice, and a stuck one can keep the new one from opening).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(client)
        .manage(NatahgasaState::default())
        .manage(market::MarketState::default())
        .manage(selling::SellState::default())
        .manage(wfm_status::StatusState::default())
        .manage(relics::RelicState::default())
        .manage(relics::OverlayState::default())
        .manage(inventory::InventoryState::default())
        .manage(inventory::InventoryOverlayState::default())
        .manage(syndicates::SyndicateState::default())
        .manage(foundry::FoundryState::default())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            install_linux_launcher();
            #[cfg(windows)]
            register_windows_toasts(app.handle());
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                let software = linux::env_report().mode == "software";
                let _ = window.with_webview(move |webview| linux::guard_webview(&webview.inner(), software));
            }
            #[cfg(not(target_os = "linux"))]
            let _ = app;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Focused(focused) => diag::info("window", &format!("{} {}", window.label(), if *focused { "focused" } else { "lost focus" })),
            tauri::WindowEvent::CloseRequested { .. } => diag::info("window", &format!("{} close requested", window.label())),
            tauri::WindowEvent::Destroyed => {
                diag::info("window", &format!("{} closed", window.label()));
                // The in-game label windows are hidden, not closed, and the app only ends by itself
                // with its last window: without this it ran on unseen after X, still watching the
                // game, and opening it again showed nothing.
                if window.label() == "main" {
                    window.app_handle().exit(0);
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            fetch_worldstate,
            fetch_arbitration_schedule,
            fetch_bounty_cycle,
            fetch_de_worldstate,
            fetch_natahgasa,
            market::market_items,
            market::market_prices,
            market::market_cached,
            market::prime_prices,
            selling::sell_status,
            selling::sell_sign_in,
            selling::sell_sign_in_token,
            selling::sell_sign_out,
            selling::sell_my_orders,
            selling::sell_create,
            selling::sell_update,
            selling::sell_delete,
            selling::sell_close,
            selling::sell_earnings,
            selling::sell_earnings_reset,
            selling::sell_visibility_all,
            selling::sell_item,
            selling::sell_book,
            relics::relic_watch,
            relics::relic_status,
            relics::relic_scan_now,
            relics::relic_scan_screenshot,
            relics::relic_overlay_show,
            relics::relic_overlay_data,
            relics::relic_overlay_hide,
            relics::relic_mission_reset,
            relics::relic_drop_tables,
            wfm_status::wfm_status_get,
            wfm_status::wfm_status_set,
            inventory::inventory_watch,
            inventory::inventory_status,
            inventory::inventory_scan_mode,
            inventory::inventory_scan_now,
            inventory::inventory_scan_screenshot,
            inventory::inventory_items,
            inventory::inventory_set,
            inventory::inventory_import,
            inventory::inventory_clear,
            syndicates::syndicate_standings,
            foundry::foundry_watch,
            foundry::foundry_items,
            inventory::inventory_overlay_show,
            inventory::inventory_overlay_data,
            inventory::inventory_overlay_hide,
            open_link,
            test_notification,
            play_chime,
            log_event,
            get_render_settings,
            set_render_settings,
            unread::unread_tiles,
            unread::set_unread_tiles,
            unread::delete_unread_tiles,
            unread::open_unread_tiles,
            restart_app,
            updater::update_check,
            updater::update_install,
            app_health,
            diagnostic_report,
            export_diagnostics
        ])
        .build(tauri::generate_context!())
        .expect("error while building Plat Index");
    app.run(|_, event| {
        if let tauri::RunEvent::Exit = event {
            diag::info("lifecycle", &format!("shutting down after {} min", diag::uptime_secs() / 60));
        }
    });
}
