//! Window tests only (cargo feature `e2e`, debug builds): Playwright has no Tauri driver and macOS has no WebDriver for
//! WKWebView, so the tests (e2e/) drive the real app window through this small control port instead:
//!
//!   POST /eval       body = JavaScript (the body of an async function): runs in the window, answers
//!                    {"ok": true, "value": <its JSON result>} or {"ok": false, "value": "<error>"}
//!   POST /eval?nowait=1   runs it without waiting (for scripts that reload the page)
//!   POST /snapshot   a PNG of the window's web content (WKWebView takeSnapshot), the meeting frame included
//!   GET  /health     200 once the port is up
//!
//! It listens on 127.0.0.1 only, on KIT_E2E_PORT, and only when that variable is set.
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, Runtime};

static NEXT: AtomicU64 = AtomicU64::new(1);
static PENDING: Mutex<Option<HashMap<u64, mpsc::Sender<(bool, String)>>>> = Mutex::new(None);

/// The window's answer to an /eval script.
#[tauri::command]
pub fn e2e_reply(id: u64, ok: bool, value: String) {
    let tx = PENDING.lock().unwrap().as_mut().and_then(|m| m.remove(&id));
    if let Some(tx) = tx {
        let _ = tx.send((ok, value));
    }
}

pub fn start<R: Runtime>(app: &AppHandle<R>) {
    let Some(port) = std::env::var("KIT_E2E_PORT").ok().and_then(|p| p.parse::<u16>().ok()) else { return };
    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("e2e: cannot listen on 127.0.0.1:{port}: {e}");
            return;
        }
    };
    eprintln!("e2e: control port 127.0.0.1:{port}");
    let app = app.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            std::thread::spawn(move || {
                if let Err(e) = handle(&app, stream) {
                    eprintln!("e2e: {e}");
                }
            });
        }
    });
}

fn respond(stream: &mut TcpStream, status: &str, kind: &str, body: &[u8]) -> std::io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\ncontent-type: {kind}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len())?;
    stream.write_all(body)
}

fn handle<R: Runtime>(app: &AppHandle<R>, mut stream: TcpStream) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let mut length = 0usize;
    loop {
        let mut header = String::new();
        if reader.read_line(&mut header)? == 0 || header.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = header.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().unwrap_or(0);
            }
        }
    }
    let mut body = vec![0u8; length];
    reader.read_exact(&mut body)?;
    let Some(window) = app.get_webview_window("main") else {
        return respond(&mut stream, "503 Service Unavailable", "text/plain", b"no window");
    };
    match (method, target.split('?').next().unwrap_or("")) {
        ("GET", "/health") => respond(&mut stream, "200 OK", "text/plain", b"ok"),
        ("POST", "/eval") => {
            let script = String::from_utf8_lossy(&body).into_owned();
            if target.contains("nowait=1") {
                let _ = window.eval(script);
                return respond(&mut stream, "200 OK", "application/json", br#"{"ok":true,"value":"null"}"#);
            }
            let id = NEXT.fetch_add(1, Ordering::SeqCst);
            let (tx, rx) = mpsc::channel();
            PENDING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, tx);
            let wrapped = format!(
                "(async () => {{ const reply = (ok, value) => window.__TAURI_INTERNALS__.invoke('e2e_reply', {{ id: {id}, ok, value }}); \
                 try {{ const v = await (async () => {{ {script}\n }})(); reply(true, JSON.stringify(v === undefined ? null : v)); }} \
                 catch (e) {{ reply(false, String((e && e.stack) || e)); }} }})();"
            );
            if let Err(e) = window.eval(wrapped) {
                return respond(&mut stream, "500 Internal Server Error", "text/plain", e.to_string().as_bytes());
            }
            let (ok, value) = rx.recv_timeout(Duration::from_secs(60)).unwrap_or((false, "timeout: no answer from the window".into()));
            PENDING.lock().unwrap().as_mut().map(|m| m.remove(&id));
            let json = serde_json::json!({ "ok": ok, "value": value }).to_string();
            respond(&mut stream, "200 OK", "application/json", json.as_bytes())
        }
        ("POST", "/snapshot") => match snapshot(&window) {
            Ok(png) => respond(&mut stream, "200 OK", "image/png", &png),
            Err(e) => respond(&mut stream, "500 Internal Server Error", "text/plain", e.as_bytes()),
        },
        _ => respond(&mut stream, "404 Not Found", "text/plain", b"not found"),
    }
}

#[cfg(target_os = "macos")]
fn snapshot<R: Runtime>(window: &tauri::WebviewWindow<R>) -> Result<Vec<u8>, String> {
    let (tx, rx) = mpsc::channel::<Result<Vec<u8>, String>>();
    window
        .with_webview(move |wv| unsafe {
            use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
            use objc2_foundation::{NSDictionary, NSError};
            use objc2_web_kit::WKWebView;
            let Some(view) = (wv.inner() as *mut WKWebView).as_ref() else {
                let _ = tx.send(Err("no webview".into()));
                return;
            };
            let block = block2::RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
                let result = match image.as_ref() {
                    Some(image) => image
                        .TIFFRepresentation()
                        .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
                        .and_then(|rep| rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()))
                        .map(|png| png.to_vec())
                        .ok_or_else(|| "could not encode the snapshot".to_string()),
                    None => Err(error.as_ref().map(|e| e.localizedDescription().to_string()).unwrap_or_else(|| "no snapshot".into())),
                };
                let _ = tx.send(result);
            });
            view.takeSnapshotWithConfiguration_completionHandler(None, &block);
        })
        .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(20)).map_err(|_| "snapshot timed out".to_string())?
}

#[cfg(not(target_os = "macos"))]
fn snapshot<R: Runtime>(_window: &tauri::WebviewWindow<R>) -> Result<Vec<u8>, String> {
    Err("snapshots are taken on macOS".into())
}
