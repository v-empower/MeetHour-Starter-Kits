//! The running kit: its files, settings, store, clock and the clients it talks to. One `Kit` is shared by every
//! request (`Arc<Kit>` is the router's state).
//!
//! - `config.rs`: theme and use case (`KIT_THEME` / `KIT_USE_CASE` over `kit.config.json`), My brand, the
//!   environment, payments and products
//! - `service.rs`: the logic: slots, sessions, bookings, waiting room, join, payments and orders, the silent observer,
//!   the host dashboard, webhooks
//! - `api.rs`: the routes and JSON; `pages.rs`: the pages; `conference.rs`: Conference UI / Config Settings
//! - `store.rs`: the JSON file store; `theme.rs`: theme colours (light and dark)
//! - `meethour.rs`: the Meet Hour client; `stripe.rs`: Stripe Checkout

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

use serde_json::Value;

use crate::error::{Error, Result};
use crate::http::{Transport, Web};
use crate::meethour::{Account, MeetHour};
use crate::store::Store;
use crate::stripe::Stripe;
use crate::times;

/// Where the kit's files are and what it talks to.
pub struct Options {
    /// This folder (`web/` in a kit): `kit/catalog.json`, `kit.config.json`, `static/themes` and `data/` are in it.
    pub root: PathBuf,
    /// The kit's settings (`contract/kit-api.md` › Environment): the process environment and the `.env` files.
    pub env: HashMap<String, String>,
    /// The network; `None`: the real one.
    pub transport: Option<Arc<dyn Transport>>,
    /// The store file; `None`: `KIT_STORE_PATH`, else `<root>/data/kit-store.json`.
    pub store_path: Option<PathBuf>,
    /// This server's own address (the host's webhook test posts the signed sample there); `None`: checked in-process.
    pub self_url: Option<String>,
}

pub struct Kit {
    pub root: PathBuf,
    catalog: Value,
    kit_config: RwLock<Value>,
    env: RwLock<HashMap<String, String>>,
    /// 0: the system clock; anything else: a fixed time (tests travel in time).
    clock: AtomicI64,
    pub http: Arc<dyn Transport>,
    pub meethour: MeetHour,
    pub store: Store,
    pub self_url: Option<String>,
    /// Host sign-in tries per address.
    pub tries: Mutex<HashMap<String, Vec<Instant>>>,
    pub pages: crate::pages::Pages,
}

impl Kit {
    /// Opens the kit: reads the catalog and `kit.config.json`, opens (and makes) the store, loads the templates.
    pub fn new(o: Options) -> Result<Kit> {
        let catalog_path = o.root.join("kit").join("catalog.json");
        let catalog: Value = match std::fs::read(&catalog_path) {
            Ok(raw) => {
                serde_json::from_slice(&raw).map_err(|e| Error::Internal(format!("{}: {e}", catalog_path.display())))?
            }
            Err(_) => {
                return Err(Error::Internal(format!(
                    "the theme catalog is missing ({}). Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack rust-axum",
                    catalog_path.display()
                )));
            }
        };
        let kit_config = std::fs::read(o.root.join("kit.config.json"))
            .ok()
            .and_then(|raw| serde_json::from_slice(&raw).ok())
            .unwrap_or(Value::Null);
        let store_path = o.store_path.or_else(|| {
            let own = o.env.get("KIT_STORE_PATH").map(|p| p.trim()).filter(|p| !p.is_empty());
            Some(own.map_or_else(|| o.root.join("data").join("kit-store.json"), PathBuf::from))
        });
        let http = o.transport.unwrap_or_else(|| Arc::new(Web::new()));
        Ok(Kit {
            catalog,
            kit_config: RwLock::new(kit_config),
            env: RwLock::new(o.env),
            clock: AtomicI64::new(0),
            meethour: MeetHour::new(http.clone()),
            http,
            store: Store::open(store_path)?,
            self_url: o.self_url,
            tries: Mutex::new(HashMap::new()),
            pages: crate::pages::Pages::new(),
            root: o.root,
        })
    }

    /// `kit/catalog.json`: the 22 dashboard themes, the use cases with their texts, the conference options.
    pub fn catalog(&self) -> &Value {
        &self.catalog
    }

    /// `kit.config.json`: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products.
    pub fn kit_config(&self) -> Value {
        self.kit_config.read().unwrap().clone()
    }

    /// Replaces `kit.config.json` (tests; the file itself is read when the kit starts).
    #[cfg(test)]
    pub fn set_kit_config(&self, config: Value) {
        *self.kit_config.write().unwrap() = config;
    }

    /// A setting, trimmed; empty when not set.
    pub fn env(&self, key: &str) -> String {
        self.env.read().unwrap().get(key).map(|v| v.trim().to_string()).unwrap_or_default()
    }

    /// Changes a setting while the kit runs (tests).
    #[cfg(test)]
    pub fn set_env(&self, key: &str, value: &str) {
        self.env.write().unwrap().insert(key.into(), value.into());
    }

    pub fn now_ms(&self) -> i64 {
        match self.clock.load(Ordering::Relaxed) {
            0 => times::system_ms(),
            fixed => fixed,
        }
    }

    /// Stops the clock at a time (tests); 0 goes back to the system clock.
    #[cfg(test)]
    pub fn set_now(&self, ms: i64) {
        self.clock.store(ms, Ordering::Relaxed);
    }

    pub fn account(&self) -> Account {
        Account {
            api_base: self.api_base(),
            client_id: self.env("MEETHOUR_CLIENT_ID"),
            client_secret: self.env("MEETHOUR_CLIENT_SECRET"),
            username: self.env("MEETHOUR_USERNAME"),
            password: self.env("MEETHOUR_PASSWORD"),
        }
    }

    pub fn stripe(&self) -> Stripe {
        Stripe { http: self.http.clone(), secret_key: self.env("STRIPE_SECRET_KEY") }
    }
}
