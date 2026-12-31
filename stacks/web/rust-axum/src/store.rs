//! The kit's data: one JSON file, `data/kit-store.json` (`KIT_STORE_PATH` moves it; `/app/data` is a volume in Docker).
//! No database server and no ORM: the data lives in memory behind one lock and every change is written to the file
//! (a temporary file, then renamed, so a crash never leaves half a file). Checks before a write (a free slot, seats
//! left) run inside the same `write`, so two requests cannot both take the last place. Swap it for your database.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{Error, Result};

/// One meeting: a booked slot, a class, a webinar, a queue call.
#[derive(Clone, Serialize, Deserialize)]
pub struct SessionRow {
    pub id: String,
    pub title: String,
    /// slot | group | webinar | queue
    pub kind: String,
    /// ISO-8601 UTC
    pub starts_at: String,
    pub duration_min: i64,
    pub capacity: i64,
    /// scheduled | live | ended
    pub status: String,
    pub created_at: String,
    /// The Meet Hour meeting (never sent to browsers); empty until it exists.
    #[serde(default)]
    pub meeting_id: String,
    #[serde(default)]
    pub passcode: String,
    #[serde(default)]
    pub demo_expires_at: String,
}

/// One guest's place in a session.
#[derive(Clone, Serialize, Deserialize)]
pub struct BookingRow {
    pub id: String,
    pub session_id: String,
    pub name: String,
    pub email: String,
    pub notes: String,
    /// booked | waiting | admitted | joined | left | cancelled
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    /// SHA-256 of the guest's private token (the token itself is never kept).
    pub token_hash: String,
    /// none | unpaid | paid
    pub payment_status: String,
    /// Minor units (cents).
    pub amount: Option<i64>,
    pub currency: Option<String>,
    /// Stripe Checkout Session (never sent to browsers or apps).
    #[serde(default)]
    pub checkout_id: String,
    pub paid_at: Option<String>,
}

/// One purchase of a product.
#[derive(Clone, Serialize, Deserialize)]
pub struct OrderRow {
    pub id: String,
    pub product_id: String,
    pub product_name: String,
    pub quantity: i64,
    /// Minor units (cents).
    pub amount: i64,
    pub currency: String,
    pub buyer_name: String,
    pub buyer_email: String,
    /// unpaid | paid
    pub status: String,
    pub created_at: String,
    pub paid_at: Option<String>,
    /// SHA-256 of the buyer's order token.
    pub token_hash: String,
    #[serde(default)]
    pub checkout_id: String,
}

/// A webhook from Meet Hour, after its signature was checked.
#[derive(Clone, Serialize, Deserialize)]
pub struct EventRow {
    pub event_id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub meeting_id: String,
    pub received_at: String,
    pub verified: bool,
    pub data: Option<Value>,
}

#[derive(Default, Serialize, Deserialize)]
pub struct Data {
    #[serde(default)]
    pub sessions: Vec<SessionRow>,
    #[serde(default)]
    pub bookings: Vec<BookingRow>,
    #[serde(default)]
    pub orders: Vec<OrderRow>,
    /// Oldest first; only the latest 200 are kept.
    #[serde(default)]
    pub events: Vec<EventRow>,
    /// The seeding stamp and the host's Meeting settings.
    #[serde(default)]
    pub settings: Map<String, Value>,
}

impl Data {
    pub fn session(&self, id: &str) -> Option<&SessionRow> {
        self.sessions.iter().find(|s| s.id == id)
    }

    pub fn session_mut(&mut self, id: &str) -> Option<&mut SessionRow> {
        self.sessions.iter_mut().find(|s| s.id == id)
    }

    pub fn booking(&self, id: &str) -> Option<&BookingRow> {
        self.bookings.iter().find(|b| b.id == id)
    }

    pub fn booking_mut(&mut self, id: &str) -> Option<&mut BookingRow> {
        self.bookings.iter_mut().find(|b| b.id == id)
    }

    pub fn order(&self, id: &str) -> Option<&OrderRow> {
        self.orders.iter().find(|o| o.id == id)
    }

    pub fn order_mut(&mut self, id: &str) -> Option<&mut OrderRow> {
        self.orders.iter_mut().find(|o| o.id == id)
    }

    /// Bookings of a session that hold a place (not cancelled).
    pub fn active_count(&self, session_id: &str) -> i64 {
        self.bookings.iter().filter(|b| b.session_id == session_id && b.status != "cancelled").count() as i64
    }
}

pub struct Store {
    path: Option<PathBuf>,
    data: Mutex<Data>,
}

impl Store {
    /// Opens the file (and its folder) or starts empty. `None`: in memory only.
    pub fn open(path: Option<PathBuf>) -> Result<Store> {
        let mut data = Data::default();
        if let Some(path) = &path {
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir)?;
            }
            match std::fs::read(path) {
                Ok(raw) => {
                    data =
                        serde_json::from_slice(&raw).map_err(|e| Error::Internal(format!("{}: {e}", path.display())))?
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.into()),
            }
        }
        Ok(Store { path, data: Mutex::new(data) })
    }

    pub fn read<T>(&self, f: impl FnOnce(&Data) -> T) -> T {
        f(&self.data.lock().unwrap_or_else(|e| e.into_inner()))
    }

    /// Changes the data and writes the file; nothing is written when `f` answers an error.
    pub fn write<T>(&self, f: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
        let mut data = self.data.lock().unwrap_or_else(|e| e.into_inner());
        let out = f(&mut data)?;
        if let Some(path) = &self.path {
            save(path, &data)?;
        }
        Ok(out)
    }
}

fn save(path: &Path, data: &Data) -> Result<()> {
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec(data)?)?;
    std::fs::rename(tmp, path)?;
    Ok(())
}
