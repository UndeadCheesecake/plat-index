//! Updates from GitHub. The app reads a small list of the newest version (`latest.json`, attached to
//! each GitHub release), tells the page when it is newer than this one, and downloads and installs it
//! only when the user clicks. Every download must be signed with the release key: the public half is in
//! tauri.conf.json (`plugins.updater`), and the updater refuses anything else, including an older
//! signed version passed off as a newer one (`requireSignedVersion`). See docs/releasing.md.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::Emitter;
use tauri_plugin_updater::{Error, UpdaterExt};

use crate::diag;

const PROGRESS_EVENT: &str = "update-progress";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// Whether this copy can update itself; `reason` says why not.
    supported: bool,
    reason: Option<&'static str>,
    /// The newer version, when there is one.
    version: Option<String>,
    notes: Option<String>,
}

#[derive(Clone, Serialize)]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// True while an update is downloading or installing, so a second click does nothing.
static INSTALLING: AtomicBool = AtomicBool::new(false);

/// Why this copy can't update itself, if it can't.
fn blocked(app: &tauri::AppHandle) -> Option<&'static str> {
    let config = app.config().plugins.0.get("updater");
    let has_key = config.and_then(|c| c.get("pubkey")).and_then(|k| k.as_str()).is_some_and(|k| !k.is_empty());
    let has_address = config.and_then(|c| c.get("endpoints")).and_then(|e| e.as_array()).is_some_and(|e| !e.is_empty());
    let is_appimage = !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some();
    reason(has_key && has_address, is_appimage)
}

fn reason(set_up: bool, is_appimage: bool) -> Option<&'static str> {
    if !set_up {
        Some("This build has no update address.")
    } else if !is_appimage {
        Some("Only the AppImage updates itself.")
    } else {
        None
    }
}

/// Asks whether there is a newer version. Downloads nothing but the list.
#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<UpdateInfo, String> {
    if let Some(reason) = blocked(&app) {
        return Ok(UpdateInfo { supported: false, reason: Some(reason), version: None, notes: None });
    }
    let result = check(&app).await;
    diag::track("updates", result.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    let found = result?;
    Ok(UpdateInfo {
        supported: true,
        reason: None,
        version: found.as_ref().map(|u| u.version.clone()),
        notes: found.and_then(|u| u.body),
    })
}

async fn check(app: &tauri::AppHandle) -> Result<Option<tauri_plugin_updater::Update>, String> {
    app.updater_builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| format!("could not check for updates: {e}"))
}

/// Downloads the newest version, checks its signature, installs it and starts it. Progress goes to
/// the page as `update-progress`. On success the app closes, so this only ever returns an error.
#[tauri::command]
pub async fn update_install(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(reason) = blocked(&app) {
        return Err(reason.into());
    }
    if INSTALLING.swap(true, Ordering::SeqCst) {
        return Err("the update is already being installed".into());
    }
    let result = install(&app).await;
    INSTALLING.store(false, Ordering::SeqCst);
    if let Err(e) = &result {
        diag::error("updates", e);
    }
    result
}

async fn install(app: &tauri::AppHandle) -> Result<(), String> {
    let mut update = check(app).await?.ok_or("there is no newer version")?;
    // The check's 30 seconds are too short for a download of this size on a slow line.
    update.timeout = Some(Duration::from_secs(30 * 60));
    diag::info("updates", &format!("downloading {}", update.version));
    let mut downloaded = 0u64;
    let mut sent = 0u64;
    let bytes = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                // Once per half megabyte is plenty for a progress bar.
                if downloaded - sent >= 512 * 1024 || Some(downloaded) == total {
                    sent = downloaded;
                    let _ = app.emit(PROGRESS_EVENT, Progress { downloaded, total });
                }
            },
            || (),
        )
        .await
        .map_err(|e| {
            // Written out in full in the log; the page gets a sentence that says what to do.
            diag::error("updates", &e.to_string());
            match e {
                Error::Minisign(_) | Error::SignatureUtf8(_) | Error::Base64(_) => {
                    "The download isn't signed with Plat Index's key, so it was not installed.".to_string()
                }
                Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
                    "The download is not the version it says it is, so it was not installed.".to_string()
                }
                _ => "The download failed. Check your connection and try again.".to_string(),
            }
        })?;
    diag::info("updates", &format!("installing {}", update.version));
    // On Windows the installer closes the app and opens the new version, so this doesn't return there.
    tauri::async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("the update could not be installed: {e}"))?;
    #[cfg(target_os = "linux")]
    {
        crate::linux::relaunch().map_err(|e| format!("the update is installed; close and open the app to use it ({e})"))?;
        app.exit(0);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::reason;

    #[test]
    fn only_a_set_up_appimage_or_windows_copy_updates() {
        assert_eq!(reason(true, true), None);
        assert!(reason(false, true).is_some());
        assert!(reason(true, false).is_some());
    }
}
