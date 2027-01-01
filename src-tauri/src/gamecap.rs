//! Finds the game's window and copies parts of its picture, for the Inventory tab's watcher and
//! for Scan now. Linux: through X11 (Warframe runs under XWayland with Proton). Windows: with the
//! xcap crate (the window's own picture, or the monitor's when that comes back black, as some
//! DirectX windows do).
//!
//! Only pictures are copied: nothing is sent to the game.

use image::RgbImage;

/// The game's window: an id to copy it by, its size, and its top-left corner on the desktop.
#[derive(Clone, Copy, Debug)]
pub struct Game {
    pub id: u64,
    pub width: u32,
    pub height: u32,
    pub origin: (i32, i32),
}

#[cfg(target_os = "linux")]
pub fn find_game() -> Result<Game, String> {
    let (win, w, h, origin) = crate::relics::x11::find_game()?;
    Ok(Game { id: u64::from(win), width: u32::from(w), height: u32::from(h), origin })
}

#[cfg(target_os = "linux")]
pub fn grab(g: &Game, x: u32, y: u32, w: u32, h: u32) -> Result<RgbImage, String> {
    let (w, h) = (w.min(g.width.saturating_sub(x)), h.min(g.height.saturating_sub(y)));
    crate::relics::x11::grab(g.id as u32, x as u16, y as u16, w as u16, h as u16)
}

#[cfg(windows)]
fn is_game(w: &xcap::Window) -> bool {
    let app = w.app_name().unwrap_or_default().to_lowercase();
    let title = w.title().unwrap_or_default();
    (app.starts_with("warframe") || title.trim() == "Warframe") && !w.is_minimized().unwrap_or(true)
}

#[cfg(windows)]
pub fn find_game() -> Result<Game, String> {
    let windows = xcap::Window::all().map_err(|e| format!("could not list windows: {e}"))?;
    let w = windows
        .iter()
        .filter(|w| is_game(w))
        .max_by_key(|w| u64::from(w.width().unwrap_or(0)) * u64::from(w.height().unwrap_or(0)))
        .ok_or("the Warframe window was not found")?;
    let (width, height) = (w.width().map_err(|e| e.to_string())?, w.height().map_err(|e| e.to_string())?);
    if width < 640 || height < 360 {
        return Err("the Warframe window is too small".into());
    }
    Ok(Game { id: u64::from(w.id().map_err(|e| e.to_string())?), width, height, origin: (w.x().unwrap_or(0), w.y().unwrap_or(0)) })
}

#[cfg(windows)]
pub fn grab(g: &Game, x: u32, y: u32, w: u32, h: u32) -> Result<RgbImage, String> {
    let windows = xcap::Window::all().map_err(|e| format!("could not list windows: {e}"))?;
    let win = windows.into_iter().find(|w| w.id().ok().map(u64::from) == Some(g.id)).ok_or("the Warframe window was closed")?;
    let mut full = image::DynamicImage::ImageRgba8(win.capture_image().map_err(|e| format!("could not copy the Warframe window: {e}"))?).into_rgb8();
    if crate::relic_ocr::is_blank(&full) {
        // Some DirectX windows copy as black: take the monitor's picture where the window is.
        let monitor = win.current_monitor().map_err(|e| e.to_string())?;
        let shot = image::DynamicImage::ImageRgba8(monitor.capture_image().map_err(|e| format!("could not copy the screen: {e}"))?).into_rgb8();
        let (mx, my) = (monitor.x().unwrap_or(0), monitor.y().unwrap_or(0));
        let (cx, cy) = ((g.origin.0 - mx).max(0) as u32, (g.origin.1 - my).max(0) as u32);
        let cw = g.width.min(shot.width().saturating_sub(cx));
        let ch = g.height.min(shot.height().saturating_sub(cy));
        full = image::imageops::crop_imm(&shot, cx, cy, cw, ch).to_image();
    }
    let (w, h) = (w.min(full.width().saturating_sub(x)), h.min(full.height().saturating_sub(y)));
    if w == 0 || h == 0 {
        return Err("the part asked for is outside the window".into());
    }
    Ok(image::imageops::crop_imm(&full, x, y, w, h).to_image())
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn find_game() -> Result<Game, String> {
    Err("copying the game window isn't supported on this system".into())
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn grab(_: &Game, _: u32, _: u32, _: u32, _: u32) -> Result<RgbImage, String> {
    Err("copying the game window isn't supported on this system".into())
}

/// The whole window and where it is.
pub fn capture() -> Result<(RgbImage, Game), String> {
    let g = find_game()?;
    Ok((grab(&g, 0, 0, g.width, g.height)?, g))
}
