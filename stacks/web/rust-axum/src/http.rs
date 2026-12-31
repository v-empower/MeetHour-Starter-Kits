//! Outgoing HTTPS (Meet Hour, the demo token service, Stripe, the kit's own webhook receiver). Everything goes through
//! [`Transport`], so the tests answer for the network and nothing leaves the machine.

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

pub struct HttpRequest {
    pub method: &'static str,
    pub url: String,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

pub struct HttpResponse {
    pub status: u16,
    pub body: Vec<u8>,
}

pub type Pending<'a> = Pin<Box<dyn Future<Output = Result<HttpResponse, String>> + Send + 'a>>;

/// Sends a request and answers the status and body; `Err` when the other side could not be reached.
pub trait Transport: Send + Sync {
    fn send(&self, request: HttpRequest) -> Pending<'_>;
}

/// The real network: reqwest with rustls, 20 seconds per call.
pub struct Web {
    client: reqwest::Client,
}

impl Web {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .expect("the HTTP client starts");
        Web { client }
    }
}

impl Transport for Web {
    fn send(&self, request: HttpRequest) -> Pending<'_> {
        Box::pin(async move {
            let method = reqwest::Method::from_bytes(request.method.as_bytes()).map_err(|e| e.to_string())?;
            let mut builder = self.client.request(method, &request.url);
            for (name, value) in request.headers {
                builder = builder.header(name, value);
            }
            if !request.body.is_empty() {
                builder = builder.body(request.body);
            }
            let response = builder.send().await.map_err(|e| e.to_string())?;
            let status = response.status().as_u16();
            let body = response.bytes().await.map_err(|e| e.to_string())?;
            // Answers from Meet Hour and Stripe are small: anything over 4 MB is cut.
            Ok(HttpResponse { status, body: body[..body.len().min(4 << 20)].to_vec() })
        })
    }
}
