//! Diagnostics: a small rotating log file and an exportable report, so a failure on a user's
//! machine can be looked at without a terminal attached.
//!
//! The log lives in the app's log folder (`~/.local/share/app.worldscope.desktop/logs/` on Linux,
//! `%LOCALAPPDATA%\app.worldscope.desktop\logs\` on Windows). It is capped at `MAX_BYTES` and keeps
//! `KEEP` older files, so it never grows past about 2 MB. Lines never carry tokens, credentials or
//! personal data: the app has none to log, and the home folder is written as `~`.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const IDENT: &str = "app.worldscope.desktop";
const FILE: &str = "plat-index.log";
const MAX_BYTES: u64 = 512 * 1024;
const KEEP: usize = 3;

struct Sink {
    file: Option<File>,
    written: u64,
}

static SINK: Mutex<Option<Sink>> = Mutex::new(None);
static START: Mutex<Option<std::time::Instant>> = Mutex::new(None);

/// The folder the log is written to.
pub fn log_dir() -> PathBuf {
    #[cfg(windows)]
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    #[cfg(not(windows))]
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")));
    base.unwrap_or_else(std::env::temp_dir).join(IDENT).join("logs")
}

fn log_path(n: usize) -> PathBuf {
    if n == 0 {
        log_dir().join(FILE)
    } else {
        log_dir().join(format!("{FILE}.{n}"))
    }
}

fn open() -> Sink {
    let _ = std::fs::create_dir_all(log_dir());
    let path = log_path(0);
    let file = OpenOptions::new().create(true).append(true).open(&path).ok();
    let written = file.as_ref().and_then(|f| f.metadata().ok()).map(|m| m.len()).unwrap_or(0);
    Sink { file, written }
}

fn rotate(sink: &mut Sink) {
    sink.file = None;
    for n in (0..KEEP).rev() {
        let _ = std::fs::rename(log_path(n), log_path(n + 1));
    }
    *sink = open();
}

/// Replaces the home folder with `~`, so paths in the log do not carry the user's name. Windows
/// names it in USERPROFILE and leaves HOME unset; both are looked at.
pub fn scrub(text: &str) -> String {
    let mut out = text.to_string();
    for var in ["HOME", "USERPROFILE"] {
        if let Ok(home) = std::env::var(var) {
            out = hide_home(&out, &home, cfg!(windows));
        }
    }
    out
}

/// `text` with every `home` in it written as `~`. A longer name that only starts the same
/// (`/home/ann` in `/home/anna`) is left alone. A Windows path is also found in another letter
/// case, with forward slashes, and with its backslashes doubled, as `{:?}` prints them.
fn hide_home(text: &str, home: &str, windows: bool) -> String {
    let home = home.trim_end_matches(['/', '\\']);
    if home.len() < 2 {
        return text.to_string();
    }
    let mut spellings = vec![home.to_string()];
    if windows {
        spellings.push(home.replace('\\', "\\\\"));
        spellings.push(home.replace('\\', "/"));
    }
    let mut out = text.to_string();
    for spelling in spellings {
        // ASCII lower case keeps every byte's place, so positions fit the original text.
        let fold = |s: &str| if windows { s.to_ascii_lowercase() } else { s.to_string() };
        let (hay, needle) = (fold(&out), fold(&spelling));
        let mut next = String::with_capacity(out.len());
        let mut from = 0;
        for (at, _) in hay.match_indices(&needle) {
            let end = at + needle.len();
            if hay[end..].chars().next().is_some_and(|c| c.is_alphanumeric() || matches!(c, '_' | '-')) {
                continue;
            }
            next.push_str(&out[from..at]);
            next.push('~');
            from = end;
        }
        next.push_str(&out[from..]);
        out = next;
    }
    out
}

fn stamp() -> String {
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0) as u64;
    let secs = ms / 1000;
    let (h, m, s) = ((secs / 3600) % 24, (secs / 60) % 60, secs % 60);
    // Civil date from days since 1970 (Howard Hinnant's algorithm), to avoid a date crate.
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(mo <= 2);
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}.{:03}Z", ms % 1000)
}

/// Writes one line to the log (and to stderr, for anyone running from a terminal).
pub fn log(level: &str, area: &str, message: &str) {
    let mut message = scrub(message).replace(['\n', '\r'], " ");
    if message.len() > 2000 {
        let mut cut = 2000;
        while !message.is_char_boundary(cut) {
            cut -= 1;
        }
        message.truncate(cut);
        message.push('…');
    }
    let line = format!("{} {level:<5} [{area}] {message}\n", stamp());
    eprint!("{line}");
    let Ok(mut guard) = SINK.lock() else { return };
    let sink = guard.get_or_insert_with(open);
    if sink.written + line.len() as u64 > MAX_BYTES {
        rotate(sink);
    }
    if let Some(file) = sink.file.as_mut() {
        if file.write_all(line.as_bytes()).is_ok() {
            sink.written += line.len() as u64;
        }
    }
}

pub fn info(area: &str, message: &str) {
    log("INFO", area, message);
}
pub fn warn(area: &str, message: &str) {
    log("WARN", area, message);
}
pub fn error(area: &str, message: &str) {
    log("ERROR", area, message);
}

/// Logs Rust panics before the process goes down.
pub fn install_panic_hook() {
    if let Ok(mut s) = START.lock() {
        s.get_or_insert_with(std::time::Instant::now);
    }
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let thread = std::thread::current().name().unwrap_or("unnamed").to_string();
        error("panic", &format!("thread '{thread}': {info}"));
        previous(info);
    }));
}

/// Seconds since the app started.
pub fn uptime_secs() -> u64 {
    START.lock().ok().and_then(|s| *s).map(|t| t.elapsed().as_secs()).unwrap_or(0)
}

/// Remembers the last error per source, so a failing download is logged once when it starts
/// failing and once when it recovers, not once a minute for hours.
static LAST_ERRORS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

pub fn track(source: &str, result: Result<(), &str>) {
    let Ok(mut list) = LAST_ERRORS.lock() else { return };
    let at = list.iter().position(|(s, _)| s == source);
    match (result, at) {
        (Err(e), Some(i)) if list[i].1 != e => {
            warn("fetch", &format!("{source}: {e}"));
            list[i].1 = e.to_string();
        }
        (Err(e), None) => {
            warn("fetch", &format!("{source}: {e}"));
            list.push((source.to_string(), e.to_string()));
        }
        (Ok(()), Some(i)) => {
            info("fetch", &format!("{source}: working again"));
            list.remove(i);
        }
        _ => {}
    }
}

/// The last `max` lines of the current and previous log file.
pub fn tail(max: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for n in (0..=1).rev() {
        if let Ok(text) = std::fs::read_to_string(log_path(n)) {
            lines.extend(text.lines().map(String::from));
        }
    }
    let skip = lines.len().saturating_sub(max);
    lines.split_off(skip)
}

/// Resident memory of this process and of its child processes (WebKit's page, network and GPU
/// processes), in kB, read from /proc. Linux only.
#[cfg(target_os = "linux")]
pub fn memory_kb() -> Vec<(String, u64)> {
    fn rss(pid: &str) -> Option<u64> {
        let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
        status.lines().find_map(|l| l.strip_prefix("VmRSS:")).and_then(|v| v.split_whitespace().next()?.parse().ok())
    }
    let me = std::process::id().to_string();
    let mut out = vec![("Plat Index".to_string(), rss(&me).unwrap_or(0))];
    if let Ok(dir) = std::fs::read_dir("/proc") {
        for entry in dir.flatten() {
            let pid = entry.file_name().to_string_lossy().to_string();
            if !pid.bytes().all(|b| b.is_ascii_digit()) {
                continue;
            }
            let Ok(stat) = std::fs::read_to_string(format!("/proc/{pid}/stat")) else { continue };
            // The command name is in parentheses and may hold spaces; the parent pid follows it.
            let Some(close) = stat.rfind(')') else { continue };
            let name = stat[stat.find('(').map(|i| i + 1).unwrap_or(0)..close].to_string();
            let ppid = stat[close + 1..].split_whitespace().nth(1).unwrap_or("");
            if ppid == me {
                out.push((name, rss(&pid).unwrap_or(0)));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamps_are_iso_dates() {
        let s = stamp();
        assert_eq!(s.len(), 24, "{s}");
        assert!(s.starts_with("20") && s.ends_with('Z') && &s[10..11] == "T", "{s}");
    }

    #[test]
    fn home_folder_is_hidden() {
        let home = std::env::var("HOME").unwrap_or_default();
        if home.len() > 1 {
            assert_eq!(scrub(&format!("{home}/.cache/x")), "~/.cache/x");
        }
    }

    #[test]
    fn windows_home_folder_is_hidden() {
        let home = r"C:\Users\Zoë Doe";
        assert_eq!(hide_home(r"EE.log C:\Users\Zoë Doe\AppData\Local\Warframe\EE.log", home, true), r"EE.log ~\AppData\Local\Warframe\EE.log");
        assert_eq!(hide_home(r"c:\users\Zoë doe\x and C:/Users/Zoë Doe/y", home, true), r"~\x and ~/y");
        assert_eq!(hide_home(&format!("{:?}", r"C:\Users\Zoë Doe\x"), home, true), r#""~\\x""#);
        assert_eq!(hide_home(r"saved in C:\Users\Zoë Doe", home, true), "saved in ~");
    }

    #[test]
    fn only_the_home_folder_itself_is_hidden() {
        assert_eq!(hide_home("/home/ann/x /home/anna/y", "/home/ann", false), "~/x /home/anna/y");
        assert_eq!(hide_home("/home/ann/x", "/home/ann/", false), "~/x");
        assert_eq!(hide_home("/x", "/", false), "/x");
    }

    #[test]
    fn the_log_rotates_and_stays_small() {
        let dir = std::env::temp_dir().join(format!("hk-log-{}", std::process::id()));
        std::env::set_var("XDG_DATA_HOME", &dir);
        let line = "x".repeat(1500);
        for _ in 0..((MAX_BYTES as usize / 1500) * (KEEP + 3)) {
            info("test", &line);
        }
        let total: u64 = (0..=KEEP + 1).filter_map(|n| std::fs::metadata(log_path(n)).ok()).map(|m| m.len()).sum();
        assert!(total <= MAX_BYTES * (KEEP as u64 + 1), "{total}");
        assert!(!log_path(KEEP + 1).exists());
        assert!(!tail(5).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
