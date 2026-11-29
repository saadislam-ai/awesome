//! Cloud AI, for publishers who choose it.
//!
//! API keys are kept in the operating system's keychain (Windows Credential
//! Manager, the macOS Keychain) and never handed to the interface: the
//! interface says which provider to call and what to send, and this module
//! adds the key and makes the request. Nothing here runs unless the publisher
//! has switched to cloud mode and saved a key.

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;

const SERVICE: &str = "ManuscriptForge";
/// The API version this app's requests are written for.
const ANTHROPIC_VERSION: &str = "2026-10-21";
/// Lets the API hand a declined request to another model instead of failing it.
const ANTHROPIC_BETA: &str = "server-side-fallback-2026-07-01";

#[derive(Default)]
pub struct Cloud {
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Stands in for the keychain in automated tests (MF_TEST_KEYRING=memory).
    memory: Mutex<HashMap<String, String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudRequest {
    pub request_id: String,
    /// "anthropic" or "openai" (any server that speaks the OpenAI chat format).
    pub kind: String,
    /// For "openai": the base address of the server. Ignored for "anthropic".
    #[serde(default)]
    pub base_url: String,
    /// The keychain entry that holds the key for this provider.
    pub account: String,
    /// The request body, as JSON text.
    pub body: String,
}

fn in_memory() -> bool {
    std::env::var("MF_TEST_KEYRING").map(|v| v == "memory").unwrap_or(false)
}

fn valid_account(account: &str) -> Result<(), String> {
    if account.is_empty() || account.len() > 80 || !account.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') {
        return Err("Internal error: invalid key name.".to_string());
    }
    Ok(())
}

/// Where a request for a provider goes. Only https is accepted, except for
/// a server on this computer.
pub fn endpoint(kind: &str, base_url: &str) -> Result<String, String> {
    match kind {
        "anthropic" => Ok("https://api.anthropic.com/v1/messages".to_string()),
        "openai" => {
            let base = base_url.trim().trim_end_matches('/');
            let local = base.starts_with("http://127.0.0.1") || base.starts_with("http://localhost") || base.starts_with("http://[::1]");
            if !(base.starts_with("https://") || local) {
                return Err("The server address must start with https://. Plain http is only accepted for a server on this computer.".to_string());
            }
            let base = base.strip_suffix("/chat/completions").unwrap_or(base);
            Ok(if base.ends_with("/v1") { format!("{base}/chat/completions") } else { format!("{base}/v1/chat/completions") })
        }
        _ => Err("Unknown cloud provider.".to_string()),
    }
}

impl Cloud {
    pub fn set_key(&self, account: &str, key: &str) -> Result<(), String> {
        valid_account(account)?;
        let key = key.trim();
        if key.is_empty() {
            return Err("The key is empty.".to_string());
        }
        if in_memory() {
            self.memory.lock().map_err(|_| "Internal error".to_string())?.insert(account.to_string(), key.to_string());
            return Ok(());
        }
        keyring::Entry::new(SERVICE, account)
            .and_then(|entry| entry.set_password(key))
            .map_err(|e| format!("The key could not be saved in this computer's keychain: {e}"))
    }

    pub fn has_key(&self, account: &str) -> bool {
        self.key(account).is_ok()
    }

    pub fn delete_key(&self, account: &str) -> Result<(), String> {
        valid_account(account)?;
        if in_memory() {
            self.memory.lock().map_err(|_| "Internal error".to_string())?.remove(account);
            return Ok(());
        }
        match keyring::Entry::new(SERVICE, account).and_then(|entry| entry.delete_credential()) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("The key could not be removed from this computer's keychain: {e}")),
        }
    }

    fn key(&self, account: &str) -> Result<String, String> {
        valid_account(account)?;
        if in_memory() {
            return self.memory.lock().map_err(|_| "Internal error".to_string())?.get(account).cloned().ok_or_else(|| "cloud-no-key".to_string());
        }
        keyring::Entry::new(SERVICE, account).and_then(|entry| entry.get_password()).map_err(|_| "cloud-no-key".to_string())
    }

    /// Sends a request to the chosen provider and passes the streamed reply
    /// on, line by line. Errors come back as short codes the interface turns
    /// into plain messages: "cloud-no-key", "cloud-status:<code>:<detail>",
    /// "cloud-unreachable", "cancelled".
    pub fn chat(&self, request: &CloudRequest, mut on_data: impl FnMut(&str)) -> Result<(), String> {
        let url = endpoint(&request.kind, &request.base_url)?;
        let key = self.key(&request.account)?;
        let cancel = Arc::new(AtomicBool::new(false));
        if let Ok(mut cancels) = self.cancels.lock() {
            cancels.insert(request.request_id.clone(), cancel.clone());
        }
        let result = (|| {
            let mut builder = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(20)).timeout_read(Duration::from_secs(900));
            // A server on this computer is reached directly. Anything else goes through the system's proxy, if it has one.
            if !url.starts_with("http://") {
                builder = builder.try_proxy_from_env(true);
            }
            let mut call = builder.build().post(&url).set("Content-Type", "application/json");
            call = if request.kind == "anthropic" {
                call.set("x-api-key", &key).set("anthropic-version", ANTHROPIC_VERSION).set("anthropic-beta", ANTHROPIC_BETA)
            } else {
                call.set("Authorization", &format!("Bearer {key}"))
            };
            let response = match call.send_string(&request.body) {
                Ok(r) => r,
                Err(ureq::Error::Status(code, r)) => {
                    let detail = r.into_string().unwrap_or_default();
                    return Err(format!("cloud-status:{code}:{}", detail.chars().take(600).collect::<String>()));
                }
                Err(ureq::Error::Transport(_)) => return Err("cloud-unreachable".to_string()),
            };
            let mut reader = BufReader::new(response.into_reader());
            let mut line = String::new();
            loop {
                if cancel.load(Ordering::SeqCst) {
                    return Err("cancelled".to_string());
                }
                line.clear();
                match reader.read_line(&mut line) {
                    Ok(0) => return Ok(()),
                    Ok(_) => on_data(&line),
                    Err(_) if cancel.load(Ordering::SeqCst) => return Err("cancelled".to_string()),
                    Err(_) => return Err("cloud-unreachable".to_string()),
                }
            }
        })();
        if let Ok(mut cancels) = self.cancels.lock() {
            cancels.remove(&request.request_id);
        }
        result
    }

    pub fn cancel(&self, request_id: &str) {
        if let Ok(cancels) = self.cancels.lock() {
            if let Some(flag) = cancels.get(request_id) {
                flag.store(true, Ordering::SeqCst);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn only_secure_addresses_are_accepted() {
        assert_eq!(endpoint("anthropic", "http://evil.example").unwrap(), "https://api.anthropic.com/v1/messages");
        assert_eq!(endpoint("openai", "https://api.example.com/v1/").unwrap(), "https://api.example.com/v1/chat/completions");
        assert_eq!(endpoint("openai", "https://api.example.com").unwrap(), "https://api.example.com/v1/chat/completions");
        assert_eq!(endpoint("openai", "http://127.0.0.1:8080").unwrap(), "http://127.0.0.1:8080/v1/chat/completions");
        assert!(endpoint("openai", "http://api.example.com").is_err());
        assert!(endpoint("other", "https://api.example.com").is_err());
    }

    /// A one-request server that records what it was sent and answers with a stream.
    fn serve(status: &'static str, reply: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = Vec::new();
            let mut buffer = [0u8; 4096];
            loop {
                let n = stream.read(&mut buffer).unwrap();
                seen.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&seen).to_string();
                if let Some(at) = text.find("\r\n\r\n") {
                    let length = text.to_lowercase().split("content-length: ").nth(1).and_then(|s| s.split("\r\n").next().map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                    if seen.len() >= at + 4 + length {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
            String::from_utf8_lossy(&seen).to_string()
        });
        (address, handle)
    }

    #[test]
    fn the_key_is_added_here_and_the_reply_is_streamed_back() {
        std::env::set_var("MF_TEST_KEYRING", "memory");
        let cloud = Cloud::default();
        assert!(!cloud.has_key("test-openai"));
        let request = |base: &str| CloudRequest { request_id: "r1".into(), kind: "openai".into(), base_url: base.into(), account: "test-openai".into(), body: "{\"stream\":true}".into() };
        // Without a saved key nothing is sent at all.
        assert_eq!(cloud.chat(&request("http://127.0.0.1:9"), |_| {}).unwrap_err(), "cloud-no-key");

        cloud.set_key("test-openai", "  sk-secret-123  ").unwrap();
        assert!(cloud.has_key("test-openai"));
        let (address, server) = serve("200 OK", "data: {\"a\":1}\n\ndata: [DONE]\n\n");
        let mut lines = Vec::new();
        cloud.chat(&request(&address), |line| lines.push(line.trim().to_string())).unwrap();
        assert_eq!(lines.iter().filter(|l| !l.is_empty()).cloned().collect::<Vec<_>>(), vec!["data: {\"a\":1}", "data: [DONE]"]);
        let seen = server.join().unwrap();
        assert!(seen.starts_with("POST /v1/chat/completions"));
        assert!(seen.to_lowercase().contains("authorization: bearer sk-secret-123"));
        assert!(seen.ends_with("{\"stream\":true}"));

        // A refusal by the server is reported with its status, so the interface can explain it.
        let (address, server) = serve("401 Unauthorized", "{\"error\":{\"message\":\"bad key\"}}");
        let error = cloud.chat(&request(&address), |_| {}).unwrap_err();
        assert!(error.starts_with("cloud-status:401:"), "{error}");
        assert!(error.contains("bad key"));
        server.join().unwrap();

        assert_eq!(cloud.chat(&request("http://127.0.0.1:9"), |_| {}).unwrap_err(), "cloud-unreachable");
        cloud.delete_key("test-openai").unwrap();
        assert!(!cloud.has_key("test-openai"));
        assert!(cloud.set_key("../bad name", "x").is_err());
    }
}
