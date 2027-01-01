//! Linux only: the environment WebKitGTK and GStreamer start with, a guard that brings the page
//! back when WebKit's page process dies or hangs, and a chime that does not go through WebKit.
//!
//! Why this exists:
//! - The AppImage ships GStreamer 1.24 libraries without the plugins that WebKit needs to play
//!   audio. Playing the chime then logs "GStreamer element appsink not found", WebKit's page process
//!   calls g_signal_connect_data on a NULL element and crashes, and the window is left grey.
//! - Nothing brought the page back after such a crash, so the window stayed grey until killed.

use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use crate::diag;

pub const IDENT: &str = "app.worldscope.desktop";
/// Lists the variables this app set itself, so a restart can clear them and apply new choices.
const SET_VARS: &str = "PLATINDEX_SET_VARS";

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn xdg(var: &str, fallback: &str) -> PathBuf {
    std::env::var_os(var)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| home().map(|h| h.join(fallback)))
        .unwrap_or_else(std::env::temp_dir)
}

pub fn config_dir() -> PathBuf {
    xdg("XDG_CONFIG_HOME", ".config").join(IDENT)
}

pub fn cache_dir() -> PathBuf {
    xdg("XDG_CACHE_HOME", ".cache").join(IDENT)
}

// ------------------------------------------------------------------------------------ rendering

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum RenderMode {
    /// What has worked best so far: WebKit's DMA-BUF renderer off, and on NVIDIA under Wayland the
    /// driver's explicit sync off too. Hardware compositing stays on.
    Auto,
    /// WebKit's defaults, nothing switched off.
    Hardware,
    /// DMA-BUF renderer off and NVIDIA explicit sync off, on any driver.
    Nvidia,
    /// No GPU compositing at all. Uses the CPU to draw; lowest GPU power.
    Software,
}

impl RenderMode {
    pub fn id(self) -> &'static str {
        match self {
            RenderMode::Auto => "auto",
            RenderMode::Hardware => "hardware",
            RenderMode::Nvidia => "nvidia",
            RenderMode::Software => "software",
        }
    }
    pub fn parse(s: &str) -> Option<RenderMode> {
        Some(match s.trim() {
            "auto" => RenderMode::Auto,
            "hardware" => RenderMode::Hardware,
            "nvidia" => RenderMode::Nvidia,
            "software" => RenderMode::Software,
            _ => return None,
        })
    }
}

#[derive(Clone, Copy, Debug)]
pub struct RenderPrefs {
    pub mode: RenderMode,
    /// Run through XWayland (GDK_BACKEND=x11) on a Wayland desktop.
    pub xwayland: bool,
}

fn prefs_file() -> PathBuf {
    config_dir().join("render-mode")
}

/// The marker 0.8.x wrote for "GPU rendering on".
fn legacy_gpu_marker() -> PathBuf {
    config_dir().join("render-gpu")
}

/// GPU rendering is off unless the player turns it on: on the target NVIDIA desktop, WebKit's
/// GPU compositing held the card at full clocks (145-161 W against 47-50 W with it off).
pub const DEFAULT_MODE: RenderMode = RenderMode::Software;

pub fn read_prefs() -> RenderPrefs {
    let mut prefs = RenderPrefs { mode: DEFAULT_MODE, xwayland: false };
    match std::fs::read_to_string(prefs_file()) {
        Ok(text) => {
            for line in text.lines() {
                if let Some(v) = line.strip_prefix("mode=") {
                    prefs.mode = RenderMode::parse(v).unwrap_or(DEFAULT_MODE);
                } else if let Some(v) = line.strip_prefix("xwayland=") {
                    prefs.xwayland = v.trim() == "1";
                }
            }
        }
        Err(_) if legacy_gpu_marker().exists() => prefs.mode = RenderMode::Hardware,
        Err(_) => {}
    }
    prefs
}

pub fn write_prefs(prefs: RenderPrefs) -> Result<(), String> {
    std::fs::create_dir_all(config_dir()).map_err(|e| e.to_string())?;
    let text = format!("mode={}\nxwayland={}\n", prefs.mode.id(), u8::from(prefs.xwayland));
    std::fs::write(prefs_file(), text).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(legacy_gpu_marker());
    Ok(())
}

/// The NVIDIA proprietary driver's version, when it is loaded.
pub fn nvidia_driver() -> Option<String> {
    let text = std::fs::read_to_string("/proc/driver/nvidia/version").ok()?;
    let line = text.lines().next()?;
    // "NVRM version: NVIDIA UNIX x86_64 Kernel Module  620.73.04  ..."
    line.split_whitespace().find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()) && w.contains('.')).map(String::from).or(Some("unknown".into()))
}

pub fn is_wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some() || std::env::var("XDG_SESSION_TYPE").is_ok_and(|s| s == "wayland")
}

/// What `prepare_environment` decided, for the diagnostic report.
#[derive(Debug, Default)]
pub struct EnvReport {
    pub mode: String,
    pub xwayland: bool,
    /// Variables this app set.
    pub applied: Vec<(String, String)>,
    /// Variables the user had set already and that were left alone.
    pub kept: Vec<(String, String)>,
    pub appimage: bool,
    pub gst_plugin_dir: Option<PathBuf>,
    pub gst_scanner: Option<PathBuf>,
    pub gst_missing: Vec<&'static str>,
}

static ENV_REPORT: OnceLock<EnvReport> = OnceLock::new();

pub fn env_report() -> &'static EnvReport {
    ENV_REPORT.get_or_init(EnvReport::default)
}

/// Sets everything WebKitGTK, GTK and GStreamer read at start-up. Must run before any thread starts
/// and before the webview is created, so it is the first thing `main` does.
pub fn prepare_environment() {
    // After an in-app restart: forget what the last run set, so new choices apply. Versions up to
    // 0.9.9 kept the list under the app's old name.
    for list_var in [SET_VARS, "HAILKUVA_SET_VARS"] {
        if let Some(list) = std::env::var_os(list_var) {
            for key in list.to_string_lossy().split(',').filter(|k| !k.is_empty()) {
                std::env::remove_var(key);
            }
            std::env::remove_var(list_var);
        }
    }
    let prefs = read_prefs();
    let mut report = EnvReport { mode: prefs.mode.id().into(), xwayland: prefs.xwayland, ..Default::default() };

    // A default: left alone when the user set the variable themselves.
    let default = |report: &mut EnvReport, key: &str, value: &str| match std::env::var(key) {
        Ok(existing) => report.kept.push((key.into(), existing)),
        Err(_) => {
            std::env::set_var(key, value);
            report.applied.push((key.into(), value.into()));
        }
    };

    let nvidia = nvidia_driver().is_some();
    let wayland = is_wayland();
    match prefs.mode {
        RenderMode::Hardware => {}
        RenderMode::Auto => {
            // WebKit's DMA-BUF renderer paints parts of the page blank on some drivers (0.7.x reports).
            default(&mut report, "WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            if nvidia && wayland {
                // Tauri's Linux guide: fixes the Wayland "Error 71" crash on NVIDIA at no cost.
                default(&mut report, "__NV_DISABLE_EXPLICIT_SYNC", "1");
            }
        }
        RenderMode::Nvidia => {
            default(&mut report, "WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            default(&mut report, "__NV_DISABLE_EXPLICIT_SYNC", "1");
        }
        RenderMode::Software => {
            default(&mut report, "WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            default(&mut report, "WEBKIT_DISABLE_COMPOSITING_MODE", "1");
            default(&mut report, "WEBKIT_SKIA_ENABLE_CPU_RENDERING", "1");
        }
    }
    if prefs.xwayland && wayland {
        default(&mut report, "GDK_BACKEND", "x11");
    }

    // Some desktops list a GTK module (colorreload-gtk-module) that isn't inside the AppImage, and
    // GTK prints a harmless "Failed to load module" line for it. Leave it out of the list.
    if let Some(modules) = std::env::var_os("GTK_MODULES") {
        let kept: Vec<String> = modules
            .to_string_lossy()
            .split(':')
            .filter(|m| !m.is_empty() && *m != "colorreload-gtk-module")
            .map(String::from)
            .collect();
        if kept.is_empty() {
            std::env::remove_var("GTK_MODULES");
        } else {
            std::env::set_var("GTK_MODULES", kept.join(":"));
        }
    }

    if let Some(appdir) = std::env::var_os("APPDIR").map(PathBuf::from) {
        report.appimage = true;
        prepare_gstreamer(&appdir, &mut report);
    }

    let keys: Vec<&str> = report.applied.iter().map(|(k, _)| k.as_str()).collect();
    std::env::set_var(SET_VARS, keys.join(","));
    let _ = ENV_REPORT.set(report);
}

/// Plugins WebKit needs to play a sound: appsink and autoaudiosink are what the 0.8.6 log missed.
const NEEDED_PLUGINS: [(&str, &str); 6] = [
    ("libgstapp.so", "appsink"),
    ("libgstautodetect.so", "autoaudiosink"),
    ("libgstcoreelements.so", "queue"),
    ("libgstplayback.so", "playbin"),
    ("libgstwavparse.so", "wavparse"),
    ("libgstaudioconvert.so", "audioconvert"),
];

fn first_existing(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.exists()).cloned()
}

/// Points the AppImage's own GStreamer (1.24) at its own plugins, its own plugin scanner and a
/// registry file of its own. The host's plugins (1.28 on Bazzite) are never loaded into it: a
/// registry or plugin built for another GStreamer is what breaks media in mixed setups.
fn prepare_gstreamer(appdir: &Path, report: &mut EnvReport) {
    if std::env::var_os("PLATINDEX_KEEP_GST_ENV").is_some() || std::env::var_os("HAILKUVA_KEEP_GST_ENV").is_some() {
        return;
    }
    let lib = appdir.join("usr/lib");
    let plugin_dir = first_existing(&[lib.join("gstreamer-1.0"), lib.join("x86_64-linux-gnu/gstreamer-1.0")]);
    let scanner = first_existing(&[
        lib.join("gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
        lib.join("x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
        appdir.join("usr/libexec/gstreamer-1.0/gst-plugin-scanner"),
    ]);
    let set = |report: &mut EnvReport, key: &str, value: &str| {
        std::env::set_var(key, value);
        report.applied.push((key.into(), value.into()));
    };
    // Set even when there is no bundled plugin folder: an empty path keeps GStreamer from searching
    // its built-in system folder, which on some hosts holds plugins for another GStreamer version.
    let dir = plugin_dir.as_ref().map(|d| d.to_string_lossy().to_string()).unwrap_or_default();
    set(report, "GST_PLUGIN_SYSTEM_PATH_1_0", &dir);
    set(report, "GST_PLUGIN_SYSTEM_PATH", &dir);
    for key in ["GST_PLUGIN_PATH", "GST_PLUGIN_PATH_1_0"] {
        if std::env::var_os(key).is_some() {
            std::env::remove_var(key);
            report.applied.push((key.into(), "(removed)".into()));
        }
    }
    if let Some(scanner) = &scanner {
        let s = scanner.to_string_lossy().to_string();
        set(report, "GST_PLUGIN_SCANNER_1_0", &s);
        set(report, "GST_PLUGIN_SCANNER", &s);
    }
    let registry = cache_dir().join("gstreamer-1.0").join(format!("registry-{}.bin", env!("CARGO_PKG_VERSION")));
    if let Some(parent) = registry.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    set(report, "GST_REGISTRY_1_0", &registry.to_string_lossy());
    report.gst_missing = NEEDED_PLUGINS
        .iter()
        .filter(|(file, _)| !plugin_dir.as_ref().is_some_and(|d| d.join(file).exists()))
        .map(|(_, element)| *element)
        .collect();
    report.gst_plugin_dir = plugin_dir;
    report.gst_scanner = scanner;
}

/// Whether WebKit can play audio without crashing: outside an AppImage the system's own GStreamer is
/// used and is assumed whole; inside one, the bundled plugins must all be there.
pub fn webview_media_ok() -> bool {
    let r = env_report();
    !r.appimage || r.gst_missing.is_empty()
}

pub fn log_startup() {
    let r = env_report();
    let webkit = webkit_version();
    diag::info(
        "startup",
        &format!(
            "Plat Index v{} · WebKitGTK {webkit} · session {} · render mode {}{} · NVIDIA driver {} · AppImage {}",
            env!("CARGO_PKG_VERSION"),
            session_label(),
            r.mode,
            if r.xwayland { " + XWayland" } else { "" },
            nvidia_driver().unwrap_or_else(|| "none".into()),
            r.appimage,
        ),
    );
    if !r.applied.is_empty() {
        let list: Vec<String> = r.applied.iter().map(|(k, v)| format!("{k}={v}")).collect();
        diag::info("startup", &format!("set: {}", list.join(" ")));
    }
    if !r.kept.is_empty() {
        let list: Vec<String> = r.kept.iter().map(|(k, v)| format!("{k}={v}")).collect();
        diag::info("startup", &format!("left as the user set them: {}", list.join(" ")));
    }
    if r.appimage && !r.gst_missing.is_empty() {
        diag::warn("media", &format!("bundled GStreamer lacks {}; the chime plays through the desktop's sound player instead", r.gst_missing.join(", ")));
    }
}

pub fn session_label() -> String {
    let kind = std::env::var("XDG_SESSION_TYPE").unwrap_or_else(|_| if is_wayland() { "wayland".into() } else { "x11".into() });
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_else(|_| "unknown desktop".into());
    let backend = std::env::var("GDK_BACKEND").map(|b| format!(", GDK_BACKEND={b}")).unwrap_or_default();
    format!("{kind} ({desktop}{backend})")
}

pub fn webkit_version() -> String {
    use webkit2gtk::ffi;
    unsafe { format!("{}.{}.{}", ffi::webkit_get_major_version(), ffi::webkit_get_minor_version(), ffi::webkit_get_micro_version()) }
}

/// The GStreamer library version loaded into this process (WebKit links it), looked up at run time
/// so the build needs no GStreamer development files.
pub fn gstreamer_version() -> String {
    unsafe {
        let sym = libc::dlsym(libc::RTLD_DEFAULT, c"gst_version_string".as_ptr());
        if sym.is_null() {
            return "not loaded".into();
        }
        let f: extern "C" fn() -> *mut libc::c_char = std::mem::transmute(sym);
        let p = f();
        if p.is_null() {
            return "unknown".into();
        }
        let s = std::ffi::CStr::from_ptr(p).to_string_lossy().to_string();
        webkit2gtk::glib::ffi::g_free(p.cast());
        s
    }
}

// ------------------------------------------------------------------------- host programs

/// A command for a program on the host, without the AppImage's own library and module paths. A
/// program started with them (LD_LIBRARY_PATH, GTK and GStreamer paths and so on) can fail without
/// a word, which is why links did nothing on Linux in 0.7.
pub fn host_command(program: impl AsRef<std::ffi::OsStr>) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    if let Some(appdir) = std::env::var_os("APPDIR") {
        let appdir = appdir.to_string_lossy().to_string();
        for key in [
            "LD_LIBRARY_PATH", "LD_PRELOAD", "GTK_PATH", "GTK_EXE_PREFIX", "GTK_DATA_PREFIX", "GTK_IM_MODULE_FILE", "GTK_THEME",
            "GDK_PIXBUF_MODULE_FILE", "GDK_PIXBUF_MODULEDIR", "GIO_MODULE_DIR", "GIO_EXTRA_MODULES", "GSETTINGS_SCHEMA_DIR", "GI_TYPELIB_PATH",
            "GST_PLUGIN_PATH", "GST_PLUGIN_PATH_1_0", "GST_PLUGIN_SYSTEM_PATH", "GST_PLUGIN_SYSTEM_PATH_1_0", "GST_PLUGIN_SCANNER",
            "GST_PLUGIN_SCANNER_1_0", "GST_REGISTRY", "GST_REGISTRY_1_0", "GST_REGISTRY_REUSE_PLUGIN_SCANNER",
            "PYTHONHOME", "PYTHONPATH", "PERLLIB", "QT_PLUGIN_PATH", "WEBKIT_EXEC_PATH", "APPDIR", "APPIMAGE", "ARGV0", "OWD",
        ] {
            cmd.env_remove(key);
        }
        // Drop the AppImage's own folders from search paths, keep the system ones.
        for key in ["PATH", "XDG_DATA_DIRS", "XDG_CONFIG_DIRS"] {
            if let Some(value) = std::env::var_os(key) {
                let kept: Vec<String> = value
                    .to_string_lossy()
                    .split(':')
                    .filter(|p| !p.is_empty() && !p.starts_with(&appdir))
                    .map(String::from)
                    .collect();
                cmd.env(key, kept.join(":"));
            }
        }
    }
    // Rendering choices made for this app's webview are not the host program's business.
    if let Some(list) = std::env::var_os(SET_VARS) {
        for key in list.to_string_lossy().split(',').filter(|k| !k.is_empty()) {
            cmd.env_remove(key);
        }
        cmd.env_remove(SET_VARS);
    }
    cmd.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    cmd
}

/// Finds a program on the host's PATH (the AppImage's own folders left out).
fn find_on_host(program: &str) -> Option<PathBuf> {
    let appdir = std::env::var("APPDIR").ok();
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .filter(|dir| appdir.as_deref().is_none_or(|a| !dir.starts_with(a)))
        .map(|dir| dir.join(program))
        .find(|p| p.is_file())
}

/// Starts a host program and reaps it in the background, so it never lingers as a zombie.
fn spawn_detached(mut cmd: std::process::Command) -> std::io::Result<()> {
    let mut child = cmd.spawn()?;
    std::thread::Builder::new().name("reaper".into()).spawn(move || {
        let _ = child.wait();
    })?;
    Ok(())
}

pub fn open_url(url: &str) -> std::io::Result<()> {
    let mut cmd = host_command("xdg-open");
    cmd.arg(url);
    spawn_detached(cmd)
}

// ---------------------------------------------------------------------------- chime

const CHIME: &[u8] = include_bytes!("../../public/chime.wav");

/// Plays the alert chime with the desktop's own sound player (PipeWire, PulseAudio or ALSA), never
/// through WebKit, so a broken media stack cannot take the page down. Returns false when no player
/// was found.
pub fn play_chime_native() -> Result<bool, String> {
    let file = cache_dir().join("chime.wav");
    if std::fs::read(&file).ok().as_deref() != Some(CHIME) {
        std::fs::create_dir_all(cache_dir()).map_err(|e| e.to_string())?;
        std::fs::write(&file, CHIME).map_err(|e| e.to_string())?;
    }
    let players: [(&str, &[&str]); 4] = [("pw-play", &[]), ("paplay", &[]), ("aplay", &["-q"]), ("canberra-gtk-play", &["-f"])];
    for (name, args) in players {
        let Some(path) = find_on_host(name) else { continue };
        let mut cmd = host_command(path);
        cmd.args(args).arg(&file);
        match spawn_detached(cmd) {
            Ok(()) => return Ok(true),
            Err(e) => diag::warn("media", &format!("{name} would not start: {e}")),
        }
    }
    Ok(false)
}

// ------------------------------------------------------------------------- webview guard

/// Page crashes this session (the page reloads after each one).
pub static PAGE_CRASHES: AtomicU32 = AtomicU32::new(0);
/// Times the page hung and was restarted this session.
pub static PAGE_HANGS: AtomicU32 = AtomicU32::new(0);

/// How long the page may stop answering before its process is restarted.
const HANG_LIMIT: Duration = Duration::from_secs(45);

/// Watches WebKit's page process. When it crashes (or is killed for memory), the page is loaded
/// again; when it stops answering for `HANG_LIMIT`, it is restarted. Checks, settings and every
/// other stored value live in WebKit's storage on disk, so a reload loses nothing but scroll
/// position. Must run on the GTK main thread (Tauri's `with_webview` does).
pub fn guard_webview(view: &webkit2gtk::WebView, software: bool) {
    use webkit2gtk::glib;
    use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebProcessTerminationReason, WebViewExt};

    if let Some(settings) = view.settings() {
        // WebKitGTK's own smooth scrolling eases in slowly and feels laggy; the page does its own
        // quick wheel glide instead (src/wheelScroll.ts), so switch WebKit's off.
        settings.set_enable_smooth_scrolling(false);
        if software {
            settings.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Never);
        }
    }

    let recent: Rc<RefCell<Vec<Instant>>> = Rc::new(RefCell::new(Vec::new()));
    let last_uri: Rc<RefCell<Option<String>>> = Rc::new(RefCell::new(None));
    {
        let last_uri = last_uri.clone();
        view.connect_load_changed(move |v, _| {
            if let Some(uri) = v.uri().filter(|u| !u.is_empty()) {
                *last_uri.borrow_mut() = Some(uri.to_string());
            }
        });
    }
    view.connect_web_process_terminated(move |v, reason| {
        let why = match reason {
            WebProcessTerminationReason::Crashed => "crashed",
            WebProcessTerminationReason::ExceededMemoryLimit => "went over WebKit's memory limit",
            WebProcessTerminationReason::TerminatedByApi => "was restarted because it stopped answering",
            _ => "ended",
        };
        // A restart after a hang is counted in PAGE_HANGS already.
        let n = if reason == WebProcessTerminationReason::TerminatedByApi {
            PAGE_HANGS.load(Ordering::Relaxed)
        } else {
            PAGE_CRASHES.fetch_add(1, Ordering::Relaxed) + 1
        };
        let now = Instant::now();
        let mut times = recent.borrow_mut();
        times.retain(|t| now.duration_since(*t) < Duration::from_secs(120));
        times.push(now);
        // Bring it back at once, unless it keeps dying: then wait, so a crash loop cannot pin a CPU core.
        let delay = if times.len() <= 3 { Duration::from_millis(300) } else { Duration::from_secs(30) };
        diag::error("webview", &format!("page process {why} (#{n} this session); reloading in {} ms", delay.as_millis()));
        let v = v.clone();
        let uri = last_uri.borrow().clone();
        glib::timeout_add_local_once(delay, move || match v.uri().filter(|u| !u.is_empty()).map(|u| u.to_string()).or(uri) {
            Some(uri) => v.load_uri(&uri),
            None => v.reload(),
        });
    });

    view.connect_is_web_process_responsive_notify(|v| {
        if v.is_web_process_responsive() {
            diag::info("webview", "page answers again");
        } else {
            diag::warn("webview", "page stopped answering");
        }
    });
    // WebKit only notices a hung page when it is waiting on it (input, a load), so an idle hung page
    // would never be caught. Ask the page a trivial question every 10 s instead, in a script world of
    // its own so the page's scripts never see it, and restart the page when no answer comes.
    let asked_at: Rc<Cell<Option<Instant>>> = Rc::new(Cell::new(None));
    let generation: Rc<Cell<u64>> = Rc::new(Cell::new(0));
    let v = view.clone();
    glib::timeout_add_seconds_local(10, move || {
        match asked_at.get() {
            Some(at) if at.elapsed() >= HANG_LIMIT => {
                PAGE_HANGS.fetch_add(1, Ordering::Relaxed);
                diag::error("webview", &format!("page has not answered for {} s; restarting it", at.elapsed().as_secs()));
                asked_at.set(None);
                generation.set(generation.get() + 1);
                // Ends with web-process-terminated (TerminatedByApi), which reloads the page.
                v.terminate_web_process();
            }
            Some(_) => {}
            None => {
                asked_at.set(Some(Instant::now()));
                let (asked, gen, sent) = (asked_at.clone(), generation.clone(), generation.get());
                v.evaluate_javascript("0", Some("plat-index-watchdog"), None, None::<&webkit2gtk::gio::Cancellable>, move |_| {
                    if gen.get() == sent {
                        if let Some(at) = asked.get() {
                            if at.elapsed() > Duration::from_secs(15) {
                                diag::warn("webview", &format!("page took {} s to answer", at.elapsed().as_secs()));
                            }
                        }
                        asked.set(None);
                    }
                });
            }
        }
        glib::ControlFlow::Continue
    });

    start_ui_heartbeat();
}

static UI_BEAT_MS: AtomicU64 = AtomicU64::new(0);

fn mono_ms() -> u64 {
    static T0: OnceLock<Instant> = OnceLock::new();
    T0.get_or_init(Instant::now).elapsed().as_millis() as u64
}

/// Logs when the GTK main thread stops turning (a blocked UI thread is what makes the desktop grey
/// out a window and offer to force-quit it). Diagnostics only: nothing is killed.
fn start_ui_heartbeat() {
    use webkit2gtk::glib;
    UI_BEAT_MS.store(mono_ms(), Ordering::Relaxed);
    glib::timeout_add_seconds_local(2, || {
        UI_BEAT_MS.store(mono_ms(), Ordering::Relaxed);
        glib::ControlFlow::Continue
    });
    let _ = std::thread::Builder::new().name("ui-watch".into()).spawn(|| {
        let mut stuck_since: Option<u64> = None;
        loop {
            std::thread::sleep(Duration::from_secs(5));
            let gap = mono_ms().saturating_sub(UI_BEAT_MS.load(Ordering::Relaxed));
            match (gap > 15_000, stuck_since) {
                (true, None) => {
                    diag::warn("ui", &format!("main thread has not run for {} s (or the computer was asleep)", gap / 1000));
                    stuck_since = Some(mono_ms() - gap);
                }
                (false, Some(start)) => {
                    diag::info("ui", &format!("main thread running again after {} s", mono_ms().saturating_sub(start) / 1000));
                    stuck_since = None;
                }
                _ => {}
            }
        }
    });
}

/// Starts a fresh copy of the app (the AppImage itself when run as one) and returns; the caller exits.
pub fn relaunch() -> Result<(), String> {
    let target = std::env::var_os("APPIMAGE").map(PathBuf::from).or_else(|| std::env::current_exe().ok()).ok_or("cannot find the app's own file")?;
    let mut cmd = if std::env::var_os("APPIMAGE").is_some() {
        host_command(&target)
    } else {
        let mut c = std::process::Command::new(&target);
        if let Some(list) = std::env::var_os(SET_VARS) {
            for key in list.to_string_lossy().split(',').filter(|k| !k.is_empty()) {
                c.env_remove(key);
            }
        }
        c.env_remove(SET_VARS);
        c
    };
    // Let the new copy outlive this one.
    cmd.stdin(std::process::Stdio::null());
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    // Tests change process-wide variables; run them one at a time.
    static ENV: Mutex<()> = Mutex::new(());

    fn with_config<T>(f: impl FnOnce(&Path) -> T) -> T {
        let dir = std::env::temp_dir().join(format!("hk-test-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("XDG_CONFIG_HOME", &dir);
        let out = f(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        out
    }

    #[test]
    fn modes_round_trip() {
        for m in [RenderMode::Auto, RenderMode::Hardware, RenderMode::Nvidia, RenderMode::Software] {
            assert_eq!(RenderMode::parse(m.id()), Some(m));
        }
        assert_eq!(RenderMode::parse("bogus"), None);
    }

    #[test]
    fn prefs_are_saved_and_the_old_gpu_marker_still_counts() {
        let _g = ENV.lock().unwrap();
        with_config(|dir| {
            assert_eq!(read_prefs().mode, RenderMode::Software, "GPU rendering is off by default");
            // 0.8.x "GPU rendering" switch.
            std::fs::create_dir_all(dir.join(IDENT)).unwrap();
            std::fs::write(dir.join(IDENT).join("render-gpu"), b"1").unwrap();
            assert_eq!(read_prefs().mode, RenderMode::Hardware);
            write_prefs(RenderPrefs { mode: RenderMode::Software, xwayland: true }).unwrap();
            let p = read_prefs();
            assert_eq!(p.mode, RenderMode::Software);
            assert!(p.xwayland);
            assert!(!dir.join(IDENT).join("render-gpu").exists(), "the old marker is cleaned up");
        });
    }

    #[test]
    fn software_mode_sets_its_variables_and_user_values_win() {
        let _g = ENV.lock().unwrap();
        with_config(|_| {
            for k in ["WEBKIT_DISABLE_DMABUF_RENDERER", "WEBKIT_DISABLE_COMPOSITING_MODE", "WEBKIT_SKIA_ENABLE_CPU_RENDERING", SET_VARS, "APPDIR"] {
                std::env::remove_var(k);
            }
            write_prefs(RenderPrefs { mode: RenderMode::Software, xwayland: false }).unwrap();
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "0");
            prepare_environment();
            assert_eq!(std::env::var("WEBKIT_DISABLE_COMPOSITING_MODE").as_deref(), Ok("1"));
            assert_eq!(std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").as_deref(), Ok("0"), "a value the user set is left alone");
            let set = std::env::var(SET_VARS).unwrap();
            assert!(set.contains("WEBKIT_DISABLE_COMPOSITING_MODE") && !set.contains("WEBKIT_DISABLE_DMABUF_RENDERER"));

            // A restart into Hardware mode clears what the last run set, but not the user's value.
            write_prefs(RenderPrefs { mode: RenderMode::Hardware, xwayland: false }).unwrap();
            // (ENV_REPORT is set once per process; only the variables are checked here.)
            if let Some(list) = std::env::var_os(SET_VARS) {
                for key in list.to_string_lossy().split(',').filter(|k| !k.is_empty()) {
                    std::env::remove_var(key);
                }
            }
            assert!(std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none());
            assert_eq!(std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").as_deref(), Ok("0"));
            std::env::remove_var("WEBKIT_DISABLE_DMABUF_RENDERER");
        });
    }

    #[test]
    fn appimage_gstreamer_never_points_at_host_plugins() {
        let _g = ENV.lock().unwrap();
        let appdir = std::env::temp_dir().join(format!("hk-appdir-{}", std::process::id()));
        let plugins = appdir.join("usr/lib/gstreamer-1.0");
        std::fs::create_dir_all(&plugins).unwrap();
        for (file, _) in NEEDED_PLUGINS.iter().skip(1) {
            std::fs::write(plugins.join(file), b"").unwrap();
        }
        std::env::set_var("GST_PLUGIN_PATH", "/usr/lib64/gstreamer-1.0");
        let mut report = EnvReport::default();
        prepare_gstreamer(&appdir, &mut report);
        assert_eq!(std::env::var("GST_PLUGIN_SYSTEM_PATH_1_0").unwrap(), plugins.to_string_lossy());
        assert!(std::env::var_os("GST_PLUGIN_PATH").is_none(), "host plugin folders are dropped");
        assert!(std::env::var("GST_REGISTRY_1_0").unwrap().contains(env!("CARGO_PKG_VERSION")));
        assert_eq!(report.gst_missing, vec!["appsink"], "a missing appsink is noticed");

        // No bundled plugins at all: an empty path, so GStreamer does not fall back to the host's folder.
        let bare = std::env::temp_dir().join(format!("hk-bare-{}", std::process::id()));
        std::fs::create_dir_all(&bare).unwrap();
        let mut report = EnvReport::default();
        prepare_gstreamer(&bare, &mut report);
        assert_eq!(std::env::var("GST_PLUGIN_SYSTEM_PATH_1_0").unwrap(), "");
        assert_eq!(report.gst_missing.len(), NEEDED_PLUGINS.len());
        for k in ["GST_PLUGIN_SYSTEM_PATH_1_0", "GST_PLUGIN_SYSTEM_PATH", "GST_REGISTRY_1_0", "GST_PLUGIN_SCANNER", "GST_PLUGIN_SCANNER_1_0"] {
            std::env::remove_var(k);
        }
        let _ = std::fs::remove_dir_all(&appdir);
        let _ = std::fs::remove_dir_all(&bare);
    }

    #[test]
    fn host_commands_lose_the_appimage_paths() {
        let _g = ENV.lock().unwrap();
        std::env::set_var("APPDIR", "/tmp/.mount_PlatIndex");
        std::env::set_var("PATH", "/tmp/.mount_PlatIndex/usr/bin:/usr/bin");
        std::env::set_var(SET_VARS, "WEBKIT_DISABLE_COMPOSITING_MODE");
        let cmd = host_command("true");
        let envs: Vec<(String, Option<String>)> = cmd
            .get_envs()
            .map(|(k, v)| (k.to_string_lossy().to_string(), v.map(|v| v.to_string_lossy().to_string())))
            .collect();
        assert!(envs.contains(&("PATH".into(), Some("/usr/bin".into()))));
        assert!(envs.contains(&("LD_LIBRARY_PATH".into(), None)));
        assert!(envs.contains(&("GST_PLUGIN_SYSTEM_PATH_1_0".into(), None)));
        assert!(envs.contains(&("WEBKIT_DISABLE_COMPOSITING_MODE".into(), None)));
        std::env::remove_var("APPDIR");
        std::env::remove_var(SET_VARS);
        std::env::set_var("PATH", "/usr/local/bin:/usr/bin:/bin");
    }
}
