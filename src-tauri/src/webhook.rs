//! Local HTTP webhook (`127.0.0.1:47890` by default).
//!
//! * `POST /api/event` — push an agent event. Accepts either the generic shape
//!   `{ "agent": "claude", "sessionId": "...", "event": "start|tool|waiting|done|error", ... }`
//!   or a raw Claude Code hook payload (`hook_event_name`, `session_id`, `tool_name`, ...).
//! * `GET /api/health` — liveness probe.
//! * `GET /api/snapshot` — the current merged snapshot as JSON.
//!
//! Only loopback is bound, and requests carrying an `Origin` header (i.e. from
//! a web page) are rejected so websites cannot inject fake agents.

use std::collections::HashMap;
use std::io::Read;
use std::sync::{Arc, Mutex};

use serde_json::Value;

use crate::model::{truncate_chars, AgentKind, AgentSession, AgentStatus, Snapshot};
use crate::sources::{describe_tool, DONE_TTL_MS, STALE_TOOL_MS};
use crate::timeutil::now_ms;

const MAX_BODY: usize = 256 * 1024;
/// At most this many pushed sessions are kept; the least recently updated
/// one makes room for a new one. Keeps memory and the UI bounded no matter
/// how many distinct session ids a client sends.
pub const MAX_SESSIONS: usize = 64;
/// Longest accepted session id, and caps for the free-text fields.
pub const MAX_ID_CHARS: usize = 128;
const MAX_CWD_CHARS: usize = 1024;
const MAX_MODEL_CHARS: usize = 64;
const MAX_ACTION_CHARS: usize = 80;

#[derive(Clone, Default)]
pub struct WebhookStore {
    inner: Arc<Mutex<HashMap<String, AgentSession>>>,
}

impl WebhookStore {
    /// Applies one event; returns the resulting session id.
    pub fn apply(&self, v: &Value, now: i64) -> Result<String, String> {
        let ev = parse_event(v)?;
        let mut map = self.inner.lock().unwrap();
        let id = format!("{}:{}", ev.kind.as_str(), ev.session_id);
        // Bookkeeping events (SessionStart, SubagentStop, ...) for a session
        // we don't track must not conjure up a "running" agent.
        if matches!(ev.status, EventStatus::Ignore | EventStatus::End) && !map.contains_key(&id) {
            return Ok(id);
        }
        if !map.contains_key(&id) && map.len() >= MAX_SESSIONS {
            // Evict finished sessions first, then the stalest.
            let victim = map
                .iter()
                .min_by_key(|(_, s)| (s.status.is_active(), s.updated_at))
                .map(|(k, _)| k.clone());
            if let Some(k) = victim {
                map.remove(&k);
            }
        }
        let entry = map.entry(id.clone()).or_insert_with(|| {
            let mut s = AgentSession::new(ev.kind, &ev.session_id, "webhook");
            s.started_at = now;
            s
        });
        entry.updated_at = now;
        if let Some(t) = ev.title.filter(|t| !t.is_empty()) {
            entry.title = truncate_chars(&t, 48);
        }
        if ev.cwd.is_some() {
            entry.cwd = ev.cwd;
        }
        if ev.model.is_some() {
            entry.model = ev.model;
        }
        match ev.status {
            EventStatus::Start => {
                entry.status = AgentStatus::Running;
                entry.started_at = now;
                entry.finished_at = None;
                entry.action = ev.action.unwrap_or_else(|| "Thinking".into());
            }
            EventStatus::Progress => {
                if !entry.status.is_active() {
                    entry.started_at = now;
                    entry.finished_at = None;
                }
                entry.status = AgentStatus::Running;
                if let Some(a) = ev.action {
                    entry.action = a;
                }
            }
            // A finished turn isn't waiting (Claude's idle "waiting for your
            // input" notification arrives after Stop); a new prompt restarts it.
            EventStatus::Waiting if entry.finished_at.is_none() => {
                entry.status = AgentStatus::Waiting;
                entry.action = ev.action.unwrap_or_else(|| "Waiting for you".into());
            }
            EventStatus::Waiting => {}
            EventStatus::Done | EventStatus::Error => {
                entry.status = if ev.status == EventStatus::Done {
                    AgentStatus::Done
                } else {
                    AgentStatus::Error
                };
                entry.finished_at = Some(now);
                entry.action = ev.action.unwrap_or_else(|| {
                    if ev.status == EventStatus::Done { "Done" } else { "Error" }.into()
                });
            }
            EventStatus::End => {
                map.remove(&id);
            }
            EventStatus::Ignore => {}
        }
        Ok(id)
    }

    /// Live entries; expired ones are pruned.
    pub fn snapshot(&self, now: i64) -> Vec<AgentSession> {
        let mut map = self.inner.lock().unwrap();
        map.retain(|_, s| match s.finished_at {
            Some(f) => now - f <= DONE_TTL_MS,
            None => now - s.updated_at <= STALE_TOOL_MS,
        });
        map.values().cloned().collect()
    }
}

#[derive(Debug, PartialEq, Clone, Copy)]
enum EventStatus {
    Start,
    Progress,
    Waiting,
    Done,
    Error,
    End,
    Ignore,
}

struct Event {
    kind: AgentKind,
    session_id: String,
    status: EventStatus,
    title: Option<String>,
    action: Option<String>,
    cwd: Option<String>,
    model: Option<String>,
}

fn s(v: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|k| v.get(*k).and_then(Value::as_str))
        .map(str::to_string)
        .filter(|x| !x.trim().is_empty())
}

fn parse_event(v: &Value) -> Result<Event, String> {
    let session_id = s(v, &["sessionId", "session_id", "id"]).ok_or("missing sessionId")?;
    if session_id.chars().count() > MAX_ID_CHARS {
        return Err("sessionId too long".into());
    }
    let hook = s(v, &["hook_event_name", "hookEventName"]);
    let kind = match s(v, &["agent", "kind", "source"]) {
        Some(a) => AgentKind::parse_loose(&a).ok_or_else(|| format!("unknown agent {a}"))?,
        None if hook.is_some() || v.get("transcript_path").is_some() => AgentKind::Claude,
        None => return Err("missing agent".into()),
    };
    let tool_action = || {
        s(v, &["tool_name", "toolName", "tool"])
            .map(|t| describe_tool(&t, v.get("tool_input").or(v.get("toolInput")).unwrap_or(&Value::Null)))
    };
    let explicit_action = s(v, &["action", "message"]).map(|a| truncate_chars(&a, 80));
    let prompt = s(v, &["prompt"]);

    let event = hook.or_else(|| s(v, &["event", "status", "type"])).unwrap_or_default();
    let (status, action) = match event.as_str() {
        "UserPromptSubmit" => (EventStatus::Start, None),
        "PreToolUse" => (EventStatus::Progress, tool_action()),
        "PostToolUse" | "PostToolUseFailure" => (EventStatus::Progress, Some("Thinking".to_string())),
        "Notification" | "PermissionRequest" => (EventStatus::Waiting, explicit_action.clone()),
        "Stop" => (EventStatus::Done, None),
        "SessionEnd" => (EventStatus::End, None),
        "SessionStart" | "SubagentStop" | "PreCompact" => (EventStatus::Ignore, None),
        e => match e.to_ascii_lowercase().as_str() {
            "start" | "started" | "prompt" => (EventStatus::Start, explicit_action.clone()),
            "running" | "progress" | "tool" | "update" => {
                (EventStatus::Progress, explicit_action.clone().or_else(tool_action))
            }
            "waiting" | "permission" | "input" => (EventStatus::Waiting, explicit_action.clone()),
            "done" | "complete" | "completed" | "stop" | "finished" | "success" => {
                (EventStatus::Done, explicit_action.clone())
            }
            "error" | "failed" | "aborted" | "cancelled" => (EventStatus::Error, explicit_action.clone()),
            "end" | "exit" | "closed" => (EventStatus::End, None),
            other => return Err(format!("unknown event {other:?}")),
        },
    };
    let cap = |x: String, n: usize| x.chars().take(n).collect::<String>();
    Ok(Event {
        kind,
        session_id,
        status,
        title: s(v, &["title", "task"]).or(prompt),
        action: action.map(|a| truncate_chars(&a, MAX_ACTION_CHARS)),
        cwd: s(v, &["cwd"]).map(|c| cap(c, MAX_CWD_CHARS)),
        model: s(v, &["model"]).map(|m| truncate_chars(&m, MAX_MODEL_CHARS)),
    })
}

/// Starts the server on a background thread. Returns an error if the port is taken.
pub fn spawn_server(
    port: u16,
    store: WebhookStore,
    snapshot: Arc<Mutex<Option<Snapshot>>>,
) -> Result<(), String> {
    let server = tiny_http::Server::http(("127.0.0.1", port)).map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("webhook".into())
        .spawn(move || {
            for mut req in server.incoming_requests() {
                let (code, body) = handle(&mut req, &store, &snapshot);
                let header =
                    tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..])
                        .unwrap();
                let _ = req.respond(
                    tiny_http::Response::from_string(body)
                        .with_status_code(code)
                        .with_header(header),
                );
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn handle(
    req: &mut tiny_http::Request,
    store: &WebhookStore,
    snapshot: &Arc<Mutex<Option<Snapshot>>>,
) -> (u16, String) {
    if req.headers().iter().any(|h| h.field.equiv("Origin")) {
        return (403, r#"{"error":"browser requests are not accepted"}"#.into());
    }
    let url = req.url().split('?').next().unwrap_or("").to_string();
    match (req.method(), url.as_str()) {
        (tiny_http::Method::Get, "/api/health") => (200, r#"{"ok":true}"#.into()),
        (tiny_http::Method::Get, "/api/snapshot") => {
            let snap = snapshot.lock().unwrap().clone();
            (200, serde_json::to_string(&snap).unwrap_or_else(|_| "null".into()))
        }
        (tiny_http::Method::Post, "/api/event") => {
            let mut buf = Vec::new();
            if req.as_reader().take(MAX_BODY as u64 + 1).read_to_end(&mut buf).is_err() {
                return (400, r#"{"error":"read failed"}"#.into());
            }
            if buf.len() > MAX_BODY {
                return (413, r#"{"error":"body too large"}"#.into());
            }
            let v: Value = match serde_json::from_slice(&buf) {
                Ok(v) => v,
                Err(e) => return (400, serde_json::json!({ "error": e.to_string() }).to_string()),
            };
            match store.apply(&v, now_ms()) {
                Ok(id) => (200, serde_json::json!({ "ok": true, "id": id }).to_string()),
                Err(e) => (422, serde_json::json!({ "error": e }).to_string()),
            }
        }
        _ => (404, r#"{"error":"not found"}"#.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn claude_hook_lifecycle() {
        let st = WebhookStore::default();
        let t0 = 1_000_000;
        st.apply(&json!({"hook_event_name":"UserPromptSubmit","session_id":"abc","prompt":"add tests","cwd":"D:/x"}), t0).unwrap();
        let s = &st.snapshot(t0)[0];
        assert_eq!(s.id, "claude:abc");
        assert_eq!(s.title, "add tests");
        assert_eq!(s.status, AgentStatus::Running);
        assert_eq!(s.started_at, t0);

        st.apply(&json!({"hook_event_name":"PreToolUse","session_id":"abc","tool_name":"Bash","tool_input":{"command":"cargo test"}}), t0 + 10).unwrap();
        assert_eq!(st.snapshot(t0 + 10)[0].action, "Bash · cargo test");

        st.apply(&json!({"hook_event_name":"Notification","session_id":"abc","message":"Claude needs permission"}), t0 + 20).unwrap();
        assert_eq!(st.snapshot(t0 + 20)[0].status, AgentStatus::Waiting);

        st.apply(&json!({"hook_event_name":"Stop","session_id":"abc"}), t0 + 30).unwrap();
        let s = &st.snapshot(t0 + 30)[0];
        assert_eq!(s.status, AgentStatus::Done);
        assert_eq!(s.finished_at, Some(t0 + 30));
        assert_eq!(s.started_at, t0);
        assert!(st.snapshot(t0 + 30 + DONE_TTL_MS + 1).is_empty());
    }

    #[test]
    fn generic_events_and_errors() {
        let st = WebhookStore::default();
        st.apply(&json!({"agent":"codex","sessionId":"s1","event":"start","title":"Refactor"}), 0).unwrap();
        st.apply(&json!({"agent":"codex","sessionId":"s1","event":"tool","action":"Running tests"}), 5).unwrap();
        let s = &st.snapshot(5)[0];
        assert_eq!((s.kind, s.title.as_str(), s.action.as_str()), (AgentKind::Codex, "Refactor", "Running tests"));
        st.apply(&json!({"agent":"codex","sessionId":"s1","event":"end"}), 6).unwrap();
        assert!(st.snapshot(6).is_empty());

        assert!(st.apply(&json!({"event":"start","sessionId":"x"}), 0).is_err());
        assert!(st.apply(&json!({"agent":"cursor","sessionId":"x","event":"start"}), 0).is_err());
        assert!(st.apply(&json!({"agent":"claude","event":"start"}), 0).is_err());
        assert!(st.apply(&json!({"agent":"claude","sessionId":"x","event":"dance"}), 0).is_err());
    }

    #[test]
    fn stale_active_entries_expire() {
        let st = WebhookStore::default();
        st.apply(&json!({"agent":"t3","sessionId":"s","event":"running"}), 0).unwrap();
        assert_eq!(st.snapshot(STALE_TOOL_MS).len(), 1);
        assert!(st.snapshot(STALE_TOOL_MS + 1).is_empty());
    }

    #[test]
    fn http_roundtrip() {
        let store = WebhookStore::default();
        let snap = Arc::new(Mutex::new(None));
        // Port 0 is not supported by our signature; pick a high random-ish port.
        let port = 47_000 + (std::process::id() % 800) as u16;
        spawn_server(port, store.clone(), snap).unwrap();
        let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        use std::io::Write;
        let body = r#"{"agent":"claude","sessionId":"h1","event":"start","title":"via http"}"#;
        write!(
            stream,
            "POST /api/event HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
        let mut resp = String::new();
        stream.read_to_string(&mut resp).unwrap();
        assert!(resp.starts_with("HTTP/1.1 200"), "{resp}");
        assert_eq!(store.snapshot(now_ms())[0].title, "via http");

        // Browser-originated requests are refused.
        let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "POST /api/event HTTP/1.1\r\nHost: localhost\r\nOrigin: https://evil.example\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        )
        .unwrap();
        let mut resp = String::new();
        stream.read_to_string(&mut resp).unwrap();
        assert!(resp.starts_with("HTTP/1.1 403"), "{resp}");
    }
}
