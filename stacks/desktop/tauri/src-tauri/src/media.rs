//! The camera and microphone go to the meeting's own address only, and only while a meeting is open.
//!
//! The front end names the meeting's host when the meeting opens (`meeting_media`, e.g. "meethour.io") and clears it
//! when the meeting closes. On macOS the window's WKWebView asks its UI delegate before any page uses the camera or
//! microphone (webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:, macOS 12+); the
//! app answers that question itself: Grant for a frame on https://<meeting host> while the meeting is open, Deny for
//! everything else. macOS asks the person once (NSCameraUsageDescription / NSMicrophoneUsageDescription in
//! Info.plist); WebKit asks macOS first, so until the person allows the app, no page gets the camera at all.
//! On other systems the window's permission handler allows them while a meeting is open.
use std::sync::Mutex;

static MEETING_HOST: Mutex<Option<String>> = Mutex::new(None);

pub fn set_meeting_host(host: Option<String>) {
    *MEETING_HOST.lock().unwrap_or_else(|e| e.into_inner()) = host.map(|h| h.to_ascii_lowercase());
}

pub fn meeting_open() -> bool {
    MEETING_HOST.lock().unwrap_or_else(|e| e.into_inner()).is_some()
}

/// Is a frame at `protocol://host:port` the open meeting? (port 0 = the scheme's default)
pub fn allows(protocol: &str, host: &str, port: i64) -> bool {
    let guard = MEETING_HOST.lock().unwrap_or_else(|e| e.into_inner());
    matches!(guard.as_deref(), Some(meeting) if protocol.eq_ignore_ascii_case("https") && host.eq_ignore_ascii_case(meeting) && (port == 0 || port == 443))
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::ffi::{class_getInstanceMethod, class_replaceMethod, method_getTypeEncoding, object_getClass};
    use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
    use objc2::sel;
    use objc2_web_kit::{WKFrameInfo, WKWebView};

    // WKPermissionDecision (Prompt = 0 is never used: the app decides).
    const GRANT: isize = 1;
    const DENY: isize = 2;

    unsafe extern "C-unwind" fn decide(
        _this: *mut AnyObject,
        _cmd: Sel,
        _webview: *mut AnyObject,
        _origin: *mut AnyObject,
        frame: *mut WKFrameInfo,
        _kind: isize,
        handler: *mut block2::Block<dyn Fn(isize)>,
    ) {
        let decision = match frame.as_ref() {
            Some(frame) => {
                let origin = frame.securityOrigin();
                let (protocol, host, port) = (origin.protocol().to_string(), origin.host().to_string(), origin.port() as i64);
                let ok = super::allows(&protocol, &host, port);
                if cfg!(debug_assertions) {
                    eprintln!("media: {protocol}://{host}:{port} asks for the camera / microphone: {}", if ok { "granted" } else { "denied" });
                }
                if ok { GRANT } else { DENY }
            }
            None => DENY,
        };
        if let Some(handler) = handler.as_ref() {
            handler.call((decision,));
        }
    }

    /// Answer the window's camera / microphone question with `decide` (replaces the delegate's own answer).
    pub fn install(webview: *mut std::ffi::c_void) {
        unsafe {
            let Some(webview) = (webview as *mut WKWebView).as_ref() else { return };
            let Some(delegate) = webview.UIDelegate() else { return };
            let class = object_getClass((&*delegate as *const _) as *const AnyObject) as *mut AnyClass;
            let selector = sel!(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:);
            let method = class_getInstanceMethod(class, selector);
            if method.is_null() {
                // macOS before 12: WebKit asks the person itself.
                return;
            }
            let imp: Imp = std::mem::transmute(
                decide as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut AnyObject, *mut WKFrameInfo, isize, *mut block2::Block<dyn Fn(isize)>),
            );
            class_replaceMethod(class, selector, imp, method_getTypeEncoding(method));
            if cfg!(debug_assertions) {
                eprintln!("media: the camera and microphone answer is the app's (meeting address only)");
            }
        }
    }
}

#[cfg(target_os = "macos")]
pub use mac::install;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_open_meeting_gets_the_camera() {
        set_meeting_host(None);
        assert!(!meeting_open());
        assert!(!allows("https", "meethour.io", 0));
        set_meeting_host(Some("MeetHour.io".into()));
        assert!(meeting_open());
        assert!(allows("https", "meethour.io", 0));
        assert!(allows("https", "meethour.io", 443));
        assert!(!allows("http", "meethour.io", 0));
        assert!(!allows("https", "meethour.io", 8443));
        assert!(!allows("https", "evil.test", 0));
        assert!(!allows("https", "meethour.io.evil.test", 0));
        assert!(!allows("tauri", "localhost", 0));
        set_meeting_host(None);
        assert!(!allows("https", "meethour.io", 0));
    }
}
