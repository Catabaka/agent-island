# Invariants

The implicit rules Agent Island relies on, and how each one is established.

| Status | Meaning |
| --- | --- |
| **Proved** | Holds by construction or by exhaustive enumeration of a finite domain. |
| **Checked** | Property-tested on thousands of random cases. A failure prints `PROP_SEED=<n>` so the case can be replayed. Not a proof. |
| **Fixed** | A counterexample was found, fixed, and is now **Checked**. |
| **Manual** | Win32/WebView behaviour with no automated test. Verified on a real machine. |

No formal verifier runs on this codebase (Kani, Prusti and Creusot don't support this Windows/Tauri target), so "proof" here means exhaustion or an argument over the code. Everything else is a seeded randomized search for counterexamples.

Running them:

```sh
npm test                       # src/**/*.test.ts, including src/lib/properties.test.ts
cd src-tauri && cargo test     # including src/properties.rs
PROP_CASES=100000 cargo test properties   # longer search
PROP_SEED=42 cargo test merge_invariants  # replay one case
```

Each property was mutation-checked: the original bug was put back and the property failed (10/10 Rust, 7/7 TS).

## Read-only data sources

| # | Invariant | Status |
| --- | --- | --- |
| R1 | Collectors never write to agent folders. No `File::create`, `OpenOptions`, `fs::write`, `create_dir` or SQL write exists outside `#[cfg(test)]` in `src-tauri/src/sources/`. | Proved (by inspection, grep-able) |
| R2 | Opening an agent's SQLite DB creates no `-wal`/`-shm`/journal file, for any file name (spaces, `#`, `%`, `[`, CJK, emoji) and any journal mode. The DB still reads correctly, and every write is rejected. | Checked (`sqlite_open_never_creates_sidecars`) |
| R3 | Settings are written only to the app's own config dir. | Proved (`Settings::save` is the only writer) |

## Text shown in the capsule

| # | Invariant | Status |
| --- | --- | --- |
| T1 | Rust `char::is_whitespace`/`is_control` and the UI's `WS_CHAR`/`CONTROL_CHAR` define the same sets. | Proved: both suites enumerate all 1,112,064 scalar values against `src/lib/whitespace.json`. **Fixed**: JS `\s` also matched U+FEFF, so the UI and backend cleaned text differently. |
| T2 | `clean_text`/`cleanText` output is at most `max` code points, has no control characters, no leading, trailing or double spaces, never splits an emoji, and is idempotent. | Checked. **Fixed**: a cut could leave a trailing space (`clean_text("ab cd", 3) == "ab "`), so save → load changed the text. |
| T3 | The UI and backend agree on the text pipeline. | Checked: both run `src/lib/clean_text_cases.json` (400 cases). |
| T4 | Typing then blurring a field stores the same text as cleaning it once: `cleanText(cleanText(v, m, false), m) == cleanText(v, m)`. | Checked |
| T5 | `truncate_chars(s, max)` has at most `max` characters and no control characters. | **Fixed**: `max = 0` returned `"…"`, and control characters (e.g. U+007F in a webhook title) passed through. |
| T6 | `kaomojiAt` always returns a preset, for any index (NaN, ±∞, negative, huge) and any clock. | **Fixed**: NaN or negative inputs returned `undefined`. |

## Settings

| # | Invariant | Status |
| --- | --- | --- |
| S1 | After any sequence of patches, settings are normalized: known styles and indicators, unique valid clip ids (at most 32), clean text, a supported language. | Checked |
| S2 | An empty patch is the identity, and `load(save(s)) == s`. | Checked (was broken by T2) |
| S3 | A wrongly typed field resets only that field. | **Fixed**: one bad value made `load` return all defaults, and the next save erased the user's settings. |
| S4 | The legacy `idleMode` key loads exactly like `idleStyle`. | Checked |
| S5 | Constants duplicated in the UI (`IDLE_TEXT_MAX`, `ACTIVE_TEXT_MAX`, style lists) equal the backend's. Every catalog clip id passes `is_clip_id`, and the idle set fits `CLAWD_SET_MAX`. | Checked (`ui_constants_match_backend`) |

## Agents and timestamps

| # | Invariant | Status |
| --- | --- | --- |
| A1 | `parse_ts` is total and never panics. | **Fixed**: `"-9223372036854775808"` overflowed `i64::abs` (a panic in debug builds, garbage in release). |
| A2 | Any instant, written with 0–9 fraction digits, `T` or a space, and `Z`, an offset or no zone, parses back to that instant with the fraction truncated to milliseconds. | Checked |
| A3 | `merge` output has unique ids. Active agents come first (oldest start first), then finished ones (newest first). Nothing finished stays past the TTL. An agent that was active and vanished shows as Done at `now`. Every polled active agent is shown. Re-merging its own output is stable, so nothing flickers. | Checked |
| A4 | A long turn's start is found however much output follows the prompt (up to 8 MB), and is carried over between polls. It is never inherited from a finished earlier turn. | Checked. **Fixed**: a finished previous parse could donate its start to a new turn. |
| A5 | Webhook: any JSON never crashes the server. The store holds at most 64 sessions, evicting finished then stalest. Ids are at most 128 characters; title ≤ 48, action ≤ 80, model ≤ 64, cwd ≤ 1024. A session is active iff it has no `finished_at`. | **Fixed**: the store was unbounded, fields were uncapped, and a `Notification` after `Stop` produced a "Waiting" session with a stale `finished_at` (frozen timer). |
| A6 | Bookkeeping hooks (`SessionStart`, `SubagentStop`, `PreCompact`, `SessionEnd`) never create an agent. | **Fixed**: they created a phantom "running" agent for 30 minutes. |
| A7 | Requests with an `Origin` header and bodies over 256 KB are rejected. | Checked (`http_roundtrip`) |

## Window, hover and Clawd

| # | Invariant | Status |
| --- | --- | --- |
| W1 | The hit region starts at y = 0 and covers the capsule. With auto-hide it always covers the reveal strip, so a cursor on the strip is never lost during any hidden → expanded morph, springy overshoot included. This is the jitter bug. | Checked |
| W2 | Hit-test hysteresis only grows the region (inside at pad p ⇒ inside at any pad ≥ p). | Checked |
| W3 | The window never takes focus unless a text field asked for it (`WS_EX_NOACTIVATE` enforced by the subclass). | Manual |
| W4 | Hover open/close latency (~37 ms / ~90 ms). | Manual (`latency.ps1`) |
| C1 | At any display scale every art pixel covers a whole number (≥ 1) of physical pixels. | Checked |
| C2 | The idle set is never empty, holds only idle clips, and has no duplicates. A work clip always belongs to its state. | Checked. **Fixed**: duplicate ids made the "never the same clip twice" rule unsatisfiable. |
| C3 | Stroll: the pick comes from the set and is never the previous clip when there is a choice. Clawd and the walker fit in the area, hold time is 2.5–9 s, and in-place clips fit. | Checked |
| U1 | A half-typed IME composition is never saved, and Escape restores the value from before editing. | Manual (React component state). Fixed earlier; no automated test. |

## Performance notes (measured, not invariants)

Measured on the release build, 20 s windows, % of one core:

| State | Before | After |
| --- | --- | --- |
| Idle, static text | 1.2 | 0.9 |
| Idle, dots (8 fps) | 2.6 | 2.6–4.2 (noise) |
| Idle, Clawd stroll | 4.9 | 5.0 |
| Working, waveform (20 fps) | 10.9 | 9.1 |
| Working, Clawd | 5.1 | 5.4 |

- A poll tick takes 5.6 ms (p50) every 1.5 s, about 0.4 % of a core.
- Snapshots and tray tooltips are now sent only when something visible changed.
- The 1 Hz clock is off when nothing on screen reads it.
- The waveform writes its bars directly instead of re-rendering through React.
- Most of the cost is WebView2's GPU process presenting frames: about 0.2–0.5 % of a core per animation frame per second.
- Window size doesn't matter (960×120 vs 960×1080 cost the same). Neither do compositor layers (`will-change`: no gain, reverted).
- The remaining lever is fewer frames, e.g. a lower waveform fps.
