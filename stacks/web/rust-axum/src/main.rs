//! The Meet Hour starter kit's web app and kit API in Rust: Axum on tokio, minijinja templates, a JSON file store, one
//! static binary.
//!
//! ```text
//! cargo run             http://localhost:8080 (PORT changes the port), host dashboard /host (code "demo")
//! cargo test
//! ```
//!
//! The kit's settings come from the environment. Without Docker they are also read from this folder's `.env` and from
//! the kit folder's `.env` one level up (next to `docker-compose.yml`), the way docker compose reads them; values
//! already set win. The pages are in `pages.rs`, the kit API and the webhook receivers in `api.rs` and `service.rs`,
//! the Meet Hour client in `meethour.rs`, Stripe Checkout in `stripe.rs`.

mod api;
mod conference;
mod config;
mod envfile;
mod error;
mod http;
mod kit;
mod meethour;
mod pages;
mod service;
mod store;
mod stripe;
mod theme;
mod times;

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use crate::kit::{Kit, Options};

#[tokio::main]
async fn main() {
    let port = std::env::var("PORT").ok().filter(|p| !p.is_empty()).unwrap_or_else(|| "8080".into());
    // The Docker HEALTHCHECK: the distroless image has no shell, curl or wget, so the binary asks itself.
    if std::env::args().any(|a| a == "--healthcheck") {
        std::process::exit(check_health(&port));
    }

    let root = std::env::var("KIT_ROOT")
        .ok()
        .filter(|r| !r.is_empty())
        .map_or_else(|| std::env::current_dir().expect("a working folder"), PathBuf::from);
    let mut env: HashMap<String, String> = std::env::vars().collect();
    envfile::load_env_files(&root, &mut env);

    let kit = match Kit::new(Options {
        root,
        env,
        transport: None,
        store_path: None,
        self_url: Some(format!("http://127.0.0.1:{port}")),
    }) {
        Ok(kit) => Arc::new(kit),
        Err(e) => {
            eprintln!("{e:?}");
            std::process::exit(1);
        }
    };
    let listener = match tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await {
        Ok(listener) => listener,
        Err(e) => {
            eprintln!("Cannot listen on port {port}: {e}");
            std::process::exit(1);
        }
    };
    println!("Meet Hour starter kit on http://localhost:{port} ({} mode)", kit.mode());
    let app = api::router(kit).into_make_service_with_connect_info::<SocketAddr>();
    // docker compose stop sends SIGTERM: finish the requests in flight, then stop.
    if let Err(e) = axum::serve(listener, app).with_graceful_shutdown(shutdown()).await {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

async fn shutdown() {
    let interrupt = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signals");
        tokio::select! {
            _ = interrupt => {}
            _ = term.recv() => {}
        }
    }
    #[cfg(not(unix))]
    let _ = interrupt.await;
}

/// Asks this machine's `/api/kit/health`: 0 when it answers 200.
fn check_health(port: &str) -> i32 {
    let ask = || -> std::io::Result<bool> {
        let address: SocketAddr = format!("127.0.0.1:{port}").parse().map_err(std::io::Error::other)?;
        let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(2))?;
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;
        stream.write_all(format!("GET /api/kit/health HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\n\r\n").as_bytes())?;
        let mut answer = String::new();
        stream.read_to_string(&mut answer)?;
        Ok(answer.starts_with("HTTP/1.1 200") || answer.starts_with("HTTP/1.0 200"))
    };
    match ask() {
        Ok(true) => 0,
        Ok(false) => {
            eprintln!("health: not 200");
            1
        }
        Err(e) => {
            eprintln!("health: {e}");
            1
        }
    }
}
