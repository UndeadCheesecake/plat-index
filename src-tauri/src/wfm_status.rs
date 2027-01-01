//! The player's status on warframe.market: Online in game, Online or Invisible.
//!
//! warframe.market sets it over its WebSocket (`wss://ws.warframe.market/socket`, sub-protocol
//! `wfm`): sign in with the session's token (`@wfm|cmd/auth/signIn`), then `@wfm|cmd/status/set`.
//! The status holds while a socket of the player's stays open; when the last one closes the site
//! shows them offline. So once the player picks Online or Online in game, the app keeps one socket
//! open (it only answers the server's pings and listens for status changes made elsewhere, such as
//! on the website) and opens it again after a drop, waiting longer each time. Nothing is set on its
//! own: the status changes only when the player picks one.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use tauri::{Emitter, Manager};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, Message};

use crate::diag;
use crate::selling::{self, SellState};

const WS_URL: &str = "wss://ws.warframe.market/socket";
const WS_PROTOCOL: &str = "wfm";
const USER_AGENT: &str = concat!("PlatIndex/", env!("CARGO_PKG_VERSION"), " (desktop Warframe companion; trade status)");
pub const STATUS_EVENT: &str = "wfm-status";
/// The statuses a player can pick.
pub const STATUSES: [&str; 3] = ["ingame", "online", "invisible"];

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WfmStatus {
    /// What warframe.market last said the status is.
    status: Option<String>,
    /// What the player picked in the app.
    wanted: Option<String>,
    /// The app's socket is open and signed in.
    connected: bool,
    /// Why the status could not be set, when it couldn't.
    error: Option<String>,
}

#[derive(Default)]
pub struct StatusState {
    now: Mutex<WfmStatus>,
    /// Sends a status to the open socket.
    tx: Mutex<Option<mpsc::UnboundedSender<String>>>,
    /// Bumped to stop the running socket.
    generation: AtomicU64,
}

fn update(app: &tauri::AppHandle, change: impl FnOnce(&mut WfmStatus)) {
    let state = app.state::<StatusState>();
    let snapshot = {
        let mut now = state.now.lock().unwrap();
        change(&mut now);
        now.clone()
    };
    let _ = app.emit(STATUS_EVENT, snapshot);
}

fn message(route: &str, payload: serde_json::Value) -> String {
    serde_json::json!({ "route": route, "payload": payload, "id": format!("pi{}", crate::now_ms()) }).to_string()
}

pub fn set_message(status: &str) -> String {
    message("@wfm|cmd/status/set", serde_json::json!({ "status": status }))
}

/// What a message from the server says: the sign-in went through or failed, or the status is now X.
#[derive(Debug, PartialEq)]
pub enum Heard {
    SignedIn,
    SignInFailed(String),
    Status(String),
    Revoked,
    Other,
}

pub fn hear(text: &str) -> Heard {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else { return Heard::Other };
    let route = v.get("route").and_then(|r| r.as_str()).unwrap_or_default();
    let payload = v.get("payload");
    let status = payload.and_then(|p| p.get("status")).and_then(|s| s.as_str());
    if route.starts_with("@wfm|cmd/auth/signIn:ok") {
        return Heard::SignedIn;
    }
    if route.starts_with("@wfm|cmd/auth/signIn:error") {
        let why = payload.and_then(|p| p.get("reason").or_else(|| p.get("error")).or(Some(p))).map(|p| p.to_string()).unwrap_or_default();
        return Heard::SignInFailed(why);
    }
    if route.contains("revoked") || route.contains("session/revoke") {
        return Heard::Revoked;
    }
    if route.contains("status") {
        if let Some(s) = status.filter(|s| STATUSES.contains(s) || *s == "offline") {
            return Heard::Status(s.to_string());
        }
    }
    Heard::Other
}

/// Closes the socket (signing out, or Invisible picked and set).
pub fn stop(app: &tauri::AppHandle) {
    let state = app.state::<StatusState>();
    state.generation.fetch_add(1, Ordering::SeqCst);
    *state.tx.lock().unwrap() = None;
    update(app, |s| *s = WfmStatus::default());
}

/// One socket's life: connect, sign in, set the wanted status, then listen. Returns whether to
/// try again (the connection dropped) or give up (the sign-in was refused, or the app stopped it).
async fn session(app: &tauri::AppHandle, generation: u64, token: &str, rx: &mut mpsc::UnboundedReceiver<String>) -> Result<(), (bool, String)> {
    let state = app.state::<StatusState>();
    let mut request = WS_URL.into_client_request().map_err(|e| (false, e.to_string()))?;
    request.headers_mut().insert("Sec-WebSocket-Protocol", WS_PROTOCOL.parse().expect("static header"));
    request.headers_mut().insert("User-Agent", USER_AGENT.parse().expect("static header"));
    let (mut ws, _) = tokio::time::timeout(Duration::from_secs(15), tokio_tungstenite::connect_async(request))
        .await
        .map_err(|_| (true, "warframe.market took too long to answer".to_string()))?
        .map_err(|e| (true, format!("could not reach warframe.market: {e}")))?;
    ws.send(Message::Text(message("@wfm|cmd/auth/signIn", serde_json::json!({ "token": token })).into()))
        .await
        .map_err(|e| (true, e.to_string()))?;
    let mut signed_in = false;
    loop {
        if state.generation.load(Ordering::SeqCst) != generation {
            let _ = ws.close(None).await;
            return Ok(());
        }
        tokio::select! {
            incoming = ws.next() => {
                let Some(incoming) = incoming else { return Err((true, "warframe.market closed the connection".into())) };
                let msg = incoming.map_err(|e| (true, e.to_string()))?;
                let Message::Text(text) = msg else { continue };
                match hear(&text) {
                    Heard::SignedIn => {
                        signed_in = true;
                        let wanted = state.now.lock().unwrap().wanted.clone();
                        if let Some(w) = wanted {
                            ws.send(Message::Text(set_message(&w).into())).await.map_err(|e| (true, e.to_string()))?;
                        }
                        update(app, |s| {
                            s.connected = true;
                            s.error = None;
                        });
                    }
                    Heard::SignInFailed(why) => {
                        diag::warn("wfm status", &format!("sign-in refused: {}", diag::scrub(&why)));
                        return Err((false, "warframe.market didn't accept the sign-in for the status. Sign out and in again.".into()));
                    }
                    Heard::Revoked => return Err((false, "warframe.market ended the session. Sign in again.".into())),
                    Heard::Status(s) => update(app, |now| now.status = Some(s)),
                    Heard::Other => {}
                }
            }
            out = rx.recv() => {
                let Some(status) = out else { return Ok(()) };
                if signed_in {
                    ws.send(Message::Text(set_message(&status).into())).await.map_err(|e| (true, e.to_string()))?;
                }
            }
        }
    }
}

async fn run(app: tauri::AppHandle, generation: u64, token: String, mut rx: mpsc::UnboundedReceiver<String>) {
    let state = app.state::<StatusState>();
    let mut wait = Duration::from_secs(15);
    while state.generation.load(Ordering::SeqCst) == generation {
        match session(&app, generation, &token, &mut rx).await {
            Ok(()) => break,
            Err((again, why)) => {
                diag::info("wfm status", &format!("socket closed: {}", diag::scrub(&why)));
                update(&app, |s| {
                    s.connected = false;
                    s.error = Some(why);
                });
                // Invisible needs no open socket.
                let wanted = state.now.lock().unwrap().wanted.clone();
                if !again || wanted.as_deref() == Some("invisible") {
                    break;
                }
            }
        }
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(300));
    }
    if state.generation.load(Ordering::SeqCst) == generation {
        *state.tx.lock().unwrap() = None;
        update(&app, |s| s.connected = false);
    }
}

#[tauri::command]
pub fn wfm_status_get(state: tauri::State<'_, StatusState>) -> WfmStatus {
    state.now.lock().unwrap().clone()
}

/// Sets the player's warframe.market status: "ingame", "online" or "invisible".
#[tauri::command]
pub async fn wfm_status_set(window: tauri::Window, app: tauri::AppHandle, sell: tauri::State<'_, SellState>, state: tauri::State<'_, StatusState>, status: String) -> Result<WfmStatus, String> {
    selling::main_only(&window)?;
    if !STATUSES.contains(&status.as_str()) {
        return Err(format!("unknown status {status:?}"));
    }
    let token = selling::session_token(&sell).await.ok_or("Sign in to warframe.market first.")?;
    update(&app, |s| {
        s.wanted = Some(status.clone());
        s.error = None;
    });
    diag::info("wfm status", &format!("set to {status}"));
    let sent = state.tx.lock().unwrap().as_ref().is_some_and(|tx| tx.send(status.clone()).is_ok());
    if !sent {
        let (tx, rx) = mpsc::unbounded_channel();
        *state.tx.lock().unwrap() = Some(tx);
        let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
        tauri::async_runtime::spawn(run(app.clone(), generation, token, rx));
    }
    Ok(state.now.lock().unwrap().clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_servers_messages() {
        assert_eq!(hear(r#"{"route":"@wfm|cmd/auth/signIn:ok","payload":{},"refId":"pi1"}"#), Heard::SignedIn);
        assert!(matches!(hear(r#"{"route":"@wfm|cmd/auth/signIn:error","payload":{"reason":"bad token"}}"#), Heard::SignInFailed(_)));
        assert_eq!(hear(r#"{"route":"@wfm|event/status/set","payload":{"status":"ingame","statusUntil":null}}"#), Heard::Status("ingame".into()));
        assert_eq!(hear(r#"{"route":"@wfm|cmd/status/set:ok","payload":{"status":"invisible"}}"#), Heard::Status("invisible".into()));
        assert_eq!(hear(r#"{"route":"@wfm|event/reports/online","payload":{"connections":10,"authorized":4}}"#), Heard::Other);
        assert_eq!(hear("not json"), Heard::Other);
        let m: serde_json::Value = serde_json::from_str(&set_message("online")).unwrap();
        assert_eq!(m["route"], "@wfm|cmd/status/set");
        assert_eq!(m["payload"]["status"], "online");
    }
}
