//! Kit API answers that are not a success: an HTTP status and `{ error: "<code>", message: "<human text>" }`; some
//! codes carry more fields (`too_early`: `startsAt`). `Kit::error_answer` (api.rs) turns them into JSON.

use serde_json::{Map, Value};

#[derive(Debug)]
pub enum Error {
    /// The kit's own refusal: `not_found`, `invalid`, `full`, `payment_required`, ...
    Kit {
        status: u16,
        code: &'static str,
        message: String,
        extra: Map<String, Value>,
    },
    /// A refusal from Meet Hour (or from the demo token service), or Meet Hour not being reachable. `reason` is Meet
    /// Hour's code (a number), `"unreachable"`, or the demo service's reason (`"unknown_meeting"`, ...).
    MeetHour {
        message: String,
        status: u16,
        reason: Value,
    },
    /// Stripe not reachable (503 `payment_unavailable`) or Stripe refusing (502 `payment_failed`).
    Stripe {
        status: u16,
        code: &'static str,
        message: String,
    },
    TooLarge,
    /// A bug or the disk: logged, answered as 500.
    Internal(String),
}

pub type Result<T, E = Error> = std::result::Result<T, E>;

impl Error {
    pub fn kit(status: u16, code: &'static str, message: impl Into<String>) -> Self {
        Error::Kit { status, code, message: message.into(), extra: Map::new() }
    }

    pub fn not_found(message: &str) -> Self {
        Error::kit(404, "not_found", message)
    }

    pub fn invalid(message: &str) -> Self {
        Error::kit(422, "invalid", message)
    }

    /// The same error with one more field in its answer.
    pub fn with(self, key: &str, value: impl Into<Value>) -> Self {
        match self {
            Error::Kit { status, code, message, mut extra } => {
                extra.insert(key.into(), value.into());
                Error::Kit { status, code, message, extra }
            }
            other => other,
        }
    }

    /// Meet Hour's code for "your plan does not include this feature" (answered with HTTP 403).
    pub fn plan_missing(&self) -> bool {
        match self {
            Error::MeetHour { reason, .. } => match reason {
                Value::Number(n) => n.as_i64() == Some(1181),
                Value::String(s) => s.trim() == "1181",
                _ => false,
            },
            _ => false,
        }
    }

    pub fn meethour_reason(&self) -> Option<&Value> {
        match self {
            Error::MeetHour { reason, .. } => Some(reason),
            _ => None,
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Internal(e.to_string())
    }
}

impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Error::Internal(e.to_string())
    }
}
