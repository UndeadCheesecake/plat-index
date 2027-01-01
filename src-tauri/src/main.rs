// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Rendering mode, GStreamer plugin paths and GTK modules: WebKitGTK and GStreamer read these
    // once, when they start, so they are set before anything else (see src/linux.rs).
    #[cfg(target_os = "linux")]
    plat_index_lib::linux::prepare_environment();
    // One name for the window on Linux (its X11 class, matching the Wayland app id, which is the app
    // identifier), so the desktop matches the window to the launcher entry the app installs and shows
    // the app icon in the dock and taskbar. The identifier keeps its old name on purpose: it names the
    // folders the settings, scans and saved prices live in, so changing it would strand them.
    #[cfg(target_os = "linux")]
    webkit2gtk::glib::set_prgname(Some("app.worldscope.desktop"));
    plat_index_lib::run()
}
