//! Property tests: one per bug fixed so far, plus the implicit invariants
//! listed in docs/INVARIANTS.md. Every case is generated from a seed; a
//! failure prints `PROP_SEED=<n>` to replay it (`PROP_CASES` runs more).

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};

use crate::aggregator::merge;
use crate::model::{truncate_chars, AgentKind, AgentSession, AgentStatus};
use crate::prop::{check, Rng};
use crate::settings::{
    clean_text, settings_path, ClawdWork, Settings, SettingsPatch, ACTIVE_INDICATORS, ACTIVE_TEXT_MAX,
    CLAWD_SET_MAX, IDLE_STYLES, IDLE_TEXT_MAX,
};
use crate::sources::DONE_TTL_MS;
use crate::timeutil::{normalize_epoch, parse_ts};
use crate::webhook::{WebhookStore, MAX_ID_CHARS, MAX_SESSIONS};
use crate::window::HitRect;

// ---------------------------------------------------------------- text ----

/// The whitespace / control sets shared with the UI (appearance.ts).
fn shared_sets() -> (HashSet<u32>, Vec<(u32, u32)>) {
    let v: Value = serde_json::from_str(include_str!("../../src/lib/whitespace.json")).unwrap();
    let ws = v["whiteSpace"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as u32).collect();
    let ctrl = v["controlRanges"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r[0].as_u64().unwrap() as u32, r[1].as_u64().unwrap() as u32))
        .collect();
    (ws, ctrl)
}

/// Proof by exhaustion: Rust's definitions equal the shared table for all
/// 1,112,064 Unicode scalar values, so Rust and TS clean text identically.
#[test]
fn whitespace_and_control_sets_match_the_shared_table_exhaustively() {
    let (ws, ctrl) = shared_sets();
    for c in (0..=0x10FFFFu32).filter_map(char::from_u32) {
        let u = c as u32;
        assert_eq!(c.is_whitespace(), ws.contains(&u), "is_whitespace U+{u:04X}");
        let in_ctrl = ctrl.iter().any(|&(a, b)| (a..=b).contains(&u));
        assert_eq!(c.is_control(), in_ctrl, "is_control U+{u:04X}");
    }
}

/// Bugs: emoji split in half by a byte cap; control chars breaking the
/// capsule; a cut leaving a trailing space so save -> load changed the text.
#[test]
fn clean_text_is_capped_clean_and_idempotent() {
    check("clean_text", 3000, |r| {
        let v = r.nasty_string(80);
        let max = r.below(45);
        let out = clean_text(&v, max);
        assert!(out.chars().count() <= max, "{out:?} longer than {max}");
        assert!(!out.chars().any(char::is_control), "control in {out:?}");
        assert!(!out.starts_with(char::is_whitespace) && !out.ends_with(char::is_whitespace), "{out:?}");
        assert!(!out.contains("  "), "double space in {out:?}");
        assert!(out.chars().all(|c| c == ' ' || !c.is_whitespace()), "odd whitespace in {out:?}");
        assert_eq!(clean_text(&out, max), out, "not idempotent for {v:?}");
        // Nothing but whitespace/controls is lost: the words are a prefix of the input's words.
        let words = |s: &str| -> String {
            s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
        };
        assert!(words(&v).starts_with(&out), "{out:?} is not a prefix of {:?}", words(&v));
    });
}

/// Rust and TS agree on a fixed corpus (appearance.test.ts runs the same file).
#[test]
fn clean_text_matches_the_shared_corpus() {
    let v: Value = serde_json::from_str(include_str!("../../src/lib/clean_text_cases.json")).unwrap();
    for c in v["cases"].as_array().unwrap() {
        let input = c["input"].as_str().unwrap();
        let max = c["max"].as_u64().unwrap() as usize;
        assert_eq!(clean_text(input, max), c["expected"].as_str().unwrap(), "{input:?} / {max}");
    }
}

/// Constants duplicated in the UI (appearance.ts, clawdCatalog.ts) agree
/// with the backend's.
#[test]
fn ui_constants_match_backend() {
    let ts = include_str!("../../src/lib/appearance.ts");
    assert!(ts.contains(&format!("export const IDLE_TEXT_MAX = {IDLE_TEXT_MAX};")));
    assert!(ts.contains(&format!("export const ACTIVE_TEXT_MAX = {ACTIVE_TEXT_MAX};")));
    let list = |xs: &[&str]| xs.iter().map(|x| format!("\"{x}\"")).collect::<Vec<_>>().join(", ");
    assert!(ts.contains(&format!("= [{}];", list(&IDLE_STYLES))), "IDLE_STYLES differ");
    assert!(ts.contains(&format!("= [{}];", list(&ACTIVE_INDICATORS))), "ACTIVE_INDICATORS differ");
    let catalog = include_str!("../../src/lib/clawdCatalog.ts");
    let ids: Vec<&str> = catalog.split("id: \"").skip(1).map(|s| s.split('"').next().unwrap()).collect();
    assert!(ids.len() >= 30, "catalog parse found {} ids", ids.len());
    for id in &ids {
        assert!(crate::settings::is_clip_id(id), "catalog id {id:?} would be dropped by the backend");
    }
    let idle = catalog.matches("group: \"idle\"").count();
    assert!(idle <= CLAWD_SET_MAX, "idle set cap {CLAWD_SET_MAX} < {idle} idle clips");
}

/// Counterexample found by this suite: `truncate_chars(s, 0)` returned "…".
#[test]
fn truncate_chars_never_exceeds_max() {
    check("truncate_chars", 3000, |r| {
        let v = r.nasty_string(120);
        let max = r.below(90);
        let out = truncate_chars(&v, max);
        let n = out.chars().count();
        assert!(n <= max, "{out:?} ({n}) > {max}");
        assert!(!out.chars().any(char::is_control), "control in {out:?}");
        let no_ctrl: String = v.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
        let collapsed = no_ctrl.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.chars().count() <= max {
            assert_eq!(out, collapsed);
        } else if max > 0 {
            assert!(out.ends_with('…') && n == max);
            let kept: String = collapsed.chars().take(max - 1).collect();
            assert!(out.starts_with(&kept));
        }
    });
}

// ------------------------------------------------------------ settings ----

fn assert_normalized(s: &Settings) {
    assert!(IDLE_STYLES.contains(&s.idle_style.as_str()), "idle_style {:?}", s.idle_style);
    assert!(ACTIVE_INDICATORS.contains(&s.active_indicator.as_str()), "indicator {:?}", s.active_indicator);
    assert!(s.clawd_idle_set.len() <= CLAWD_SET_MAX);
    let uniq: HashSet<_> = s.clawd_idle_set.iter().collect();
    assert_eq!(uniq.len(), s.clawd_idle_set.len(), "duplicate idle clip");
    assert!(s.clawd_idle_set.iter().all(|i| crate::settings::is_clip_id(i)));
    for w in [&s.clawd_work.running, &s.clawd_work.thinking, &s.clawd_work.waiting, &s.clawd_work.done, &s.clawd_work.error] {
        assert!(w.is_empty() || crate::settings::is_clip_id(w), "work id {w:?}");
    }
    assert_eq!(clean_text(&s.idle_text, IDLE_TEXT_MAX), s.idle_text);
    assert_eq!(clean_text(&s.active_text, ACTIVE_TEXT_MAX), s.active_text);
    assert!(s.kaomoji_index <= 999);
    assert!(s.language == "auto" || s.language == "en" || s.language == "zh-CN");
}

fn some<T>(r: &mut Rng, f: impl FnOnce(&mut Rng) -> T) -> Option<T> {
    if r.below(3) == 0 {
        Some(f(r))
    } else {
        None
    }
}

fn clip_like(r: &mut Rng) -> String {
    match r.below(4) {
        0 => String::new(),
        1 => r.nasty_string(10),
        2 => r.pick(&["doze", "tea", "laptop", "dizzy", "walk"]).to_string(),
        _ => r.ascii_ident(40),
    }
}

fn random_patch(r: &mut Rng) -> SettingsPatch {
    SettingsPatch {
        demo: some(r, Rng::bool),
        auto_hide: some(r, Rng::bool),
        dedupe_t3_claude: some(r, Rng::bool),
        language: some(r, |r| r.pick(&["auto", "en", "zh", "zh-CN", "zh-Hant", "fr", "", "EN-us"]).to_string()),
        idle_style: some(r, |r| r.pick(&["dots", "clawd", "kaomoji", "text", "gif", "", "Clawd"]).to_string()),
        clawd_idle_set: some(r, |r| (0..r.below(40)).map(|_| clip_like(r)).collect()),
        clawd_wander: some(r, Rng::bool),
        clawd_work: some(r, |r| ClawdWork {
            running: clip_like(r),
            thinking: clip_like(r),
            waiting: clip_like(r),
            done: clip_like(r),
            error: clip_like(r),
        }),
        kaomoji_index: some(r, |r| r.range(0, u32::MAX as i64) as u32),
        kaomoji_rotate: some(r, Rng::bool),
        idle_text: some(r, |r| r.nasty_string(70)),
        active_indicator: some(r, |r| r.pick(&["waveform", "clawd", "text", "mascot", "gif", ""]).to_string()),
        active_text: some(r, |r| r.nasty_string(40)),
    }
}

/// Bugs: hand-edited / older settings breaking the layout; the `idleMode`
/// rename; text that changed on the next load. Any sequence of patches keeps
/// the settings normalized, and save -> load is the identity.
#[test]
fn settings_stay_normalized_and_roundtrip() {
    let dir = tempfile::tempdir().unwrap();
    let p = settings_path(dir.path().to_path_buf());
    check("settings_roundtrip", 400, |r| {
        let mut s = Settings::default();
        for _ in 0..r.below(6) {
            s.apply(&random_patch(r));
            assert_normalized(&s);
        }
        let before = s.clone();
        s.apply(&SettingsPatch::default());
        assert_eq!(s, before, "an empty patch must change nothing");
        s.save(&p).unwrap();
        assert_eq!(Settings::load(&p), s, "save -> load changed the settings");
    });
}

/// Counterexample found by this suite: one field with the wrong type made
/// `load` fall back to *all* defaults (and the next save erased the rest).
#[test]
fn a_bad_field_only_resets_that_field() {
    let dir = tempfile::tempdir().unwrap();
    let p = settings_path(dir.path().to_path_buf());
    let q = dir.path().join("expected.json");
    check("settings_lenient", 300, |r| {
        let mut s = Settings::default();
        s.apply(&random_patch(r));
        s.save(&p).unwrap();
        let Value::Object(mut obj) = serde_json::from_str::<Value>(&std::fs::read_to_string(&p).unwrap()).unwrap() else {
            panic!("not an object")
        };
        let keys: Vec<String> = obj.keys().cloned().collect();
        let key = r.pick(&keys).clone();
        let wrong = match &obj[&key] {
            Value::String(_) => json!(5),
            Value::Bool(_) | Value::Number(_) => json!("x"),
            Value::Array(_) => json!({"a": 1}),
            _ => json!([true]),
        };
        let default = serde_json::to_value(Settings::default()).unwrap()[&key].clone();
        let mut expected = obj.clone();
        expected.insert(key.clone(), default);
        std::fs::write(&q, Value::Object(expected).to_string()).unwrap();
        obj.insert(key.clone(), wrong);
        std::fs::write(&p, Value::Object(obj).to_string()).unwrap();
        assert_eq!(Settings::load(&p), Settings::load(&q), "corrupting {key} lost other fields");
    });
}

/// Bug: `idleMode` -> `idleStyle` rename. The legacy key loads exactly like
/// the new one, whatever its value and whatever else is in the file.
#[test]
fn legacy_idle_mode_key_is_equivalent() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("a.json");
    let b = dir.path().join("b.json");
    check("idle_mode_alias", 300, |r| {
        let style = r.pick(&["dots", "clawd", "kaomoji", "text", "nope", ""]).to_string();
        let mut s = Settings::default();
        s.apply(&random_patch(r));
        let mut obj = serde_json::to_value(&s).unwrap();
        obj.as_object_mut().unwrap().remove("idleStyle");
        let mut legacy = obj.clone();
        legacy["idleMode"] = json!(style);
        obj["idleStyle"] = json!(style);
        std::fs::write(&a, legacy.to_string()).unwrap();
        std::fs::write(&b, obj.to_string()).unwrap();
        assert_eq!(Settings::load(&a), Settings::load(&b));
    });
}

// ---------------------------------------------------------- timestamps ----

/// Every agent log timestamp goes through `parse_ts`: it must never panic.
/// Counterexample found by this suite: `"-9223372036854775808"` overflowed
/// `i64::abs` (panic in debug builds, garbage in release).
#[test]
fn parse_ts_is_total() {
    let extremes = ["-9223372036854775808", "9223372036854775807", "-1", "0", "99999999999", "100000000000"];
    for e in extremes {
        let _ = parse_ts(e);
    }
    check("parse_ts_total", 5000, |r| {
        let s = match r.below(3) {
            0 => r.nasty_string(40),
            1 => r.range(i64::MIN, i64::MAX).to_string(),
            _ => {
                let mut t = "2026-12-07T06:42:23.6752771+00:00".to_string().into_bytes();
                for _ in 0..r.below(4) {
                    let i = r.below(t.len());
                    t[i] = *r.pick(b"0123456789-+:.TZ x");
                }
                String::from_utf8(t).unwrap()
            }
        };
        let _ = parse_ts(&s);
    });
}

/// Bug: Go/SQLite 7-digit fractions with a space separator didn't parse.
/// Round trip: any instant, written with 0-9 fraction digits, `T` or space,
/// `Z`, a numeric offset or none, parses to that instant (fraction truncated).
#[test]
fn parse_ts_roundtrips_every_layout() {
    use chrono::DateTime;
    check("parse_ts_roundtrip", 3000, |r| {
        let secs = r.range(2 * 86_400, 253_402_000_000);
        let nanos = r.range(0, 999_999_999);
        let digits = r.below(10);
        let off_min = if r.bool() { 0 } else { r.range(-14 * 60, 14 * 60) };
        let local = DateTime::from_timestamp(secs + off_min * 60, 0).unwrap().naive_utc();
        let frac = format!("{nanos:09}");
        let mut s = local.format("%Y-%m-%d").to_string();
        s.push(if r.bool() { 'T' } else { ' ' });
        s.push_str(&local.format("%H:%M:%S").to_string());
        if digits > 0 {
            s.push('.');
            s.push_str(&frac[..digits]);
        }
        match (off_min, r.below(3)) {
            (0, 0) => s.push('Z'),
            (0, 1) => {} // naive: assumed UTC
            (m, _) => s.push_str(&format!("{}{:02}:{:02}", if m < 0 { '-' } else { '+' }, m.abs() / 60, m.abs() % 60)),
        }
        let kept_ms = if digits == 0 { 0 } else { frac[..digits.min(3)].parse::<i64>().unwrap() * 10i64.pow(3 - digits.min(3) as u32) };
        assert_eq!(parse_ts(&s), Some(secs * 1000 + kept_ms), "{s}");
    });
}

#[test]
fn epoch_heuristic_seconds_vs_millis() {
    check("normalize_epoch", 3000, |r| {
        let n = r.range(-99_999_999_999, 99_999_999_999);
        assert_eq!(normalize_epoch(n), n * 1000);
        let m = r.range(100_000_000_000, i64::MAX);
        assert_eq!(normalize_epoch(m), m);
        assert_eq!(normalize_epoch(-m), -m);
    });
}

// ------------------------------------------------------------- webhook ----

fn nasty_value(r: &mut Rng) -> Value {
    match r.below(8) {
        0 => Value::Null,
        1 => json!(r.range(i64::MIN, i64::MAX)),
        2 => json!(r.bool()),
        3 => json!([r.nasty_string(5)]),
        4 => json!({ "command": r.nasty_string(300), "description": r.nasty_string(40), "file_path": r.nasty_string(50) }),
        5 => json!(r.nasty_string(2000)),
        _ => json!(r.nasty_string(30)),
    }
}

fn random_event(r: &mut Rng, ids: &[String]) -> Value {
    const EVENTS: &[&str] = &[
        "start", "tool", "running", "waiting", "done", "error", "end", "update", "Stop", "dance", "",
    ];
    const HOOKS: &[&str] = &[
        "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "PermissionRequest", "Stop",
        "SessionEnd", "SessionStart", "SubagentStop", "Bogus",
    ];
    let mut o = serde_json::Map::new();
    if r.below(10) > 0 {
        let id = if r.below(4) == 0 { Value::String(r.ascii_ident(40)) } else { json!(r.pick(ids)) };
        o.insert(r.pick(&["sessionId", "session_id", "id"]).to_string(), id);
    }
    if r.bool() {
        o.insert("agent".into(), json!(r.pick(&["claude", "codex", "t3", "gemini", "deepseek", "dsh", "zcode", "zocode", "Claude-Code", "cursor"])));
        o.insert("event".into(), json!(r.pick(EVENTS)));
    } else {
        o.insert("hook_event_name".into(), json!(r.pick(HOOKS)));
    }
    for k in ["title", "task", "prompt", "action", "message", "cwd", "model", "tool_name", "tool_input"] {
        if r.below(3) == 0 {
            o.insert(k.into(), nasty_value(r));
        }
    }
    Value::Object(o)
}

/// Bugs/invariants: pushed events must never crash the server thread, and
/// no client can grow memory or the capsule without bound.
#[test]
fn webhook_store_is_total_and_bounded() {
    check("webhook", 150, |r| {
        let st = WebhookStore::default();
        let ids: Vec<String> = (0..1 + r.below(8)).map(|i| format!("s{i}")).collect();
        let mut now = 1_000_000_000_000i64;
        for _ in 0..r.below(400) {
            now += r.range(0, 120_000);
            let ev = random_event(r, &ids);
            let res = st.apply(&ev, now);
            if let Ok(id) = &res {
                assert!(id.chars().count() <= MAX_ID_CHARS + "antigravity:".len());
            }
            let snap = st.snapshot(now);
            assert!(snap.len() <= MAX_SESSIONS, "{} sessions", snap.len());
            for s in &snap {
                assert!(s.title.chars().count() <= 48, "title {:?}", s.title);
                assert!(!s.title.chars().chain(s.action.chars()).any(char::is_control), "{s:?}");
                assert!(s.action.chars().count() <= 80, "action {:?}", s.action);
                assert!(s.model.as_ref().is_none_or(|m| m.chars().count() <= 64));
                assert!(s.cwd.as_ref().is_none_or(|c| c.chars().count() <= 1024));
                assert!(s.finished_at.is_none_or(|f| now - f <= DONE_TTL_MS));
                assert_eq!(s.status.is_active(), s.finished_at.is_none(), "{s:?}");
            }
        }
    });
}

/// Bug found by this suite: SessionStart / SubagentStop / PreCompact hooks
/// for an unknown session created a phantom "running" agent for 30 minutes.
#[test]
fn bookkeeping_hooks_never_create_agents() {
    check("webhook_ignore", 500, |r| {
        let st = WebhookStore::default();
        for _ in 0..r.below(20) {
            let hook = r.pick(&["SessionStart", "SubagentStop", "PreCompact", "SessionEnd"]);
            let ev = json!({"hook_event_name": hook, "session_id": r.ascii_ident(6), "cwd": r.nasty_string(10)});
            st.apply(&ev, 1_000).unwrap();
        }
        assert!(st.snapshot(1_000).is_empty());
    });
}

/// Distinct ids beyond the cap evict the stalest; the newest always survives.
#[test]
fn webhook_eviction_keeps_newest() {
    let st = WebhookStore::default();
    for i in 0..(MAX_SESSIONS as i64 * 3) {
        let ev = json!({"agent":"codex","sessionId":format!("x{i}"),"event":"running"});
        st.apply(&ev, 1_000 + i).unwrap();
        let snap = st.snapshot(1_000 + i);
        assert!(snap.len() <= MAX_SESSIONS);
        assert!(snap.iter().any(|s| s.id == format!("codex:x{i}")));
    }
}

// ----------------------------------------------------------- aggregator ---

fn random_session(r: &mut Rng, now: i64, ids: &[&str]) -> AgentSession {
    let kind = *r.pick(&[
        AgentKind::Claude,
        AgentKind::Codex,
        AgentKind::T3,
        AgentKind::Antigravity,
        AgentKind::DeepSeek,
        AgentKind::ZCode,
    ]);
    let mut s = AgentSession::new(kind, ids[r.below(ids.len())], "test");
    s.status = *r.pick(&[AgentStatus::Running, AgentStatus::Waiting, AgentStatus::Done, AgentStatus::Error]);
    s.started_at = now - r.range(0, 3_600_000);
    s.updated_at = s.started_at + r.range(0, 3_600_000);
    if !s.status.is_active() {
        s.finished_at = if r.below(8) == 0 { None } else { Some(now - r.range(-1000, 2 * DONE_TTL_MS)) };
    }
    if r.bool() {
        s.title = r.nasty_string(10);
    }
    s
}

/// Merge invariants: unique ids; active first (oldest start first), then
/// finished (newest first); nothing finished longer than the TTL; an agent
/// that was active and vanished is shown as Done at `now`; every polled
/// active agent is shown.
#[test]
fn merge_invariants() {
    check("merge", 3000, |r| {
        let now = 1_800_000_000_000i64;
        let ids = ["a", "b", "c", "d", "e", "f"];
        let gen = |r: &mut Rng| (0..r.below(8)).map(|_| random_session(r, now, &ids)).collect::<Vec<_>>();
        let prev: HashMap<String, AgentSession> = gen(r).into_iter().map(|s| (s.id.clone(), s)).collect();
        let polled = gen(r);
        let pushed = gen(r);
        let out = merge(&prev, polled.clone(), pushed.clone(), now);

        let mut seen = HashSet::new();
        assert!(out.iter().all(|s| seen.insert(s.id.clone())), "duplicate id");
        for w in out.windows(2) {
            let (a, b) = (&w[0], &w[1]);
            assert!(a.status.is_active() || !b.status.is_active(), "finished before active");
            if a.status.is_active() && b.status.is_active() {
                assert!((a.started_at, &a.id) <= (b.started_at, &b.id), "active order");
            }
            if !a.status.is_active() && !b.status.is_active() {
                assert!(a.finished_at >= b.finished_at, "finished order");
            }
        }
        for s in &out {
            if !s.status.is_active() {
                assert!(s.finished_at.is_some_and(|f| now - f <= DONE_TTL_MS), "{s:?}");
            }
        }
        let fresh: HashSet<&String> = polled.iter().chain(pushed.iter()).map(|s| &s.id).collect();
        for (id, old) in &prev {
            if old.status.is_active() && !fresh.contains(id) {
                let s = out.iter().find(|s| &s.id == id).expect("vanished agent dropped");
                assert_eq!((s.status, s.finished_at), (AgentStatus::Done, Some(now)));
            }
        }
        for p in polled.iter().filter(|p| p.status.is_active()) {
            let newest = polled.iter().filter(|q| q.id == p.id).map(|q| q.updated_at).max().unwrap();
            let ties = polled.iter().filter(|q| q.id == p.id && q.updated_at == newest).count();
            if p.updated_at == newest && ties == 1 && !pushed.iter().any(|w| w.id == p.id) {
                assert!(out.iter().any(|s| s.id == p.id), "polled active {} missing", p.id);
            }
        }
        // Feeding the result back in with no new data is stable (no flicker).
        let prev2: HashMap<_, _> = out.iter().map(|s| (s.id.clone(), s.clone())).collect();
        let again = merge(&prev2, out.clone(), vec![], now);
        assert_eq!(again, out);
    });
}

// ----------------------------------------------------------- hit test -----

/// Bug: hover jitter. The hit test's hysteresis must only ever grow the
/// region (inside with pad 0 => inside with any larger pad).
#[test]
fn hit_rect_padding_is_monotone() {
    check("hit_rect", 5000, |r| {
        let f = |r: &mut Rng, a: i64, b: i64| r.range(a * 4, b * 4) as f64 / 4.0;
        let rect = HitRect { x: f(r, -50, 600), y: f(r, -10, 100), width: f(r, 0, 640), height: f(r, 0, 720) };
        let (px, py) = (f(r, -100, 800), f(r, -100, 800));
        let (p1, p2) = (f(r, 0, 20), f(r, 0, 20));
        let (lo, hi) = (p1.min(p2), p1.max(p2));
        if rect.contains(px, py, lo) {
            assert!(rect.contains(px, py, hi));
        }
        let inside = px >= rect.x && px <= rect.x + rect.width && py >= rect.y && py <= rect.y + rect.height;
        assert_eq!(rect.contains(px, py, 0.0), inside);
    });
}

// --------------------------------------------------------------- sqlite ---

/// Bug: read-only SQLite connections created -wal/-shm files in the agents'
/// folders. For any file name and journal mode, opening a quiescent database
/// creates nothing and still reads the data.
#[test]
fn sqlite_open_never_creates_sidecars() {
    use rusqlite::Connection;
    check("sqlite_sidecars", 12, |r| {
        let dir = tempfile::tempdir().unwrap();
        let name: String = (0..1 + r.below(10)).map(|_| *r.pick(&['a', ' ', '#', '%', '&', '=', '[', '你', '🔥', '.', '-'])).collect();
        let sub = dir.path().join(format!("d {}", r.ascii_ident(4)));
        std::fs::create_dir_all(&sub).unwrap();
        let p = sub.join(format!("{name}x.db"));
        let rows = r.below(50) as i64;
        {
            let c = Connection::open(&p).unwrap();
            c.pragma_update(None, "journal_mode", *r.pick(&["wal", "delete", "truncate"])).unwrap();
            c.execute_batch("create table t(x)").unwrap();
            for i in 0..rows {
                c.execute("insert into t values (?1)", [i]).unwrap();
            }
        }
        let before: HashSet<_> = std::fs::read_dir(&sub).unwrap().map(|e| e.unwrap().file_name()).collect();
        {
            let c = crate::sources::sqlite::open_read_only(&p).unwrap();
            let n: i64 = c.query_row("select count(*) from t", [], |row| row.get(0)).unwrap();
            assert_eq!(n, rows);
            assert!(c.execute("insert into t values (1)", []).is_err(), "write accepted");
        }
        let after: HashSet<_> = std::fs::read_dir(&sub).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(before, after, "files created next to {name:?}");
    });
}

// --------------------------------------------------------------- claude ---

/// Bug: a long turn's elapsed time reset when its prompt scrolled out of the
/// 512 KB tail window. For any amount of output after the prompt (within the
/// search limit) the turn start is found, and with a previous parse it is
/// carried over without re-reading megabytes.
#[test]
fn claude_turn_start_survives_any_padding() {
    use crate::sources::claude::ClaudeSource;
    use crate::sources::files::FileStamp;
    use std::io::Write;
    check("claude_turn_start", 6, |r| {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.jsonl");
        let mut f = std::io::BufWriter::new(std::fs::File::create(&path).unwrap());
        for _ in 0..r.below(20) {
            writeln!(f, r#"{{"type":"user","timestamp":"2026-12-07T09:00:00.000Z","message":{{"content":"older turn"}}}}"#).unwrap();
            writeln!(f, r#"{{"type":"system","subtype":"stop_hook_summary","timestamp":"2026-12-07T09:00:01.000Z"}}"#).unwrap();
        }
        writeln!(f, r#"{{"type":"user","timestamp":"2026-12-07T10:00:00.000Z","message":{{"content":"long task"}}}}"#).unwrap();
        let filler = "y".repeat(100 + r.below(6000));
        let target = r.range(0, 3 * 1024 * 1024) as usize;
        let mut written = 0;
        let mut i = 0;
        while written < target {
            let line = format!(
                r#"{{"type":"assistant","timestamp":"2026-12-07T10:{:02}:{:02}.000Z","message":{{"stop_reason":"tool_use","content":[{{"type":"tool_use","name":"Bash","input":{{"command":"{filler}"}}}}]}}}}"#,
                1 + (i / 60) % 58,
                i % 60
            );
            written += line.len() + 1;
            writeln!(f, "{line}").unwrap();
            i += 1;
        }
        drop(f);
        let len = std::fs::metadata(&path).unwrap().len();
        let stamp = FileStamp { path: path.clone(), mtime_ms: 0, len };
        let start = parse_ts("2026-12-07T10:00:00.000Z").unwrap();
        let p = ClaudeSource::parse_file(&stamp, None).expect("parsed");
        assert_eq!(p.turn_started, start, "len {len}");
        let mut prev = p.clone();
        prev.turn_started = start - 7;
        let p2 = ClaudeSource::parse_file(&stamp, Some(&prev)).unwrap();
        // Small files are re-read whole (fresh start); big ones carry it over.
        assert!(p2.turn_started == start || p2.turn_started == start - 7);
        // A finished previous parse is a different turn: never inherit its start.
        let mut done = p.clone();
        done.phase = crate::sources::claude::Phase::Done { at: start - 60_000, interrupted: false };
        done.turn_started = start - 120_000;
        assert_eq!(ClaudeSource::parse_file(&stamp, Some(&done)).unwrap().turn_started, start);
    });
}
