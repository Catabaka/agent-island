# Agent Island: design

## Goals

- One always-on-top capsule at the top of the screen showing every AI coding agent running on this machine.
- **No configuration and strictly read-only.** Agent Island never writes to any agent's files, databases or settings.
- Never in the way: no focus stealing, no Alt-Tab entry, and every transparent pixel passes clicks through.

## Architecture

```
┌──────────────────────────── Rust (src-tauri) ─────────────────────────────┐
│                                                                           │
│  sources/claude.rs   ~/.claude/projects/*/*.jsonl          (tail, cached) │
│  sources/codex.rs    ~/.codex/sessions/**/rollout-*.jsonl  (tail, cached) │
│  sources/t3.rs       ~/.t3/userdata/statev2.sqlite         (read-only)    │
│  sources/antigravity ~/.gemini/antigravity{,-cli}/conversation_summaries  │
│  sources/deepseek.rs ~/.dsh/sessions/*/*/session.v4.jsonl.zstd + projcache│
│  sources/zcode.rs    ~/.zcode/{cli/db/db,v2/tasks-index}.sqlite (read-only)│
│  webhook.rs          127.0.0.1:47890  POST /api/event      (optional push)│
│          │                                                                │
│          ▼  every 1.5 s (poller thread)                                   │
│  aggregator.rs  merge → de-dupe → overlay pushes → keep "done" 90 s → sort│
│          │                                                                │
│          ├── emit "island://snapshot" ──────────────┐                     │
│  window.rs  hit-test thread (125 Hz near / 50 Hz far): cursor ∈ rect?     │
│          └── set_ignore_cursor_events + emit "island://hover"             │
│  tray.rs    show/hide · demo · auto-hide · T3 de-dupe · recenter · quit   │
└───────────────────────────────────────────────────────┼───────────────────┘
                                                        ▼
┌──────────────────────── React (src) ──────────────────────────────────────┐
│ useIsland(): snapshot + settings + hover (+ demo generator)               │
│ <Island>: picks a mode, then spring-animates width/height/radius          │
│   hidden · idle · single · done · multi · expanded(cards)                 │
│ rAF loop reports the capsule's bounding rect → set_hit_region             │
└───────────────────────────────────────────────────────────────────────────┘
```

## Window

| Requirement | How |
|---|---|
| Frameless, transparent, no OS shadow | `decorations:false`, `transparent:true`, `shadow:false`, and `html/body` background is transparent |
| Top center | `window::position_top_center` (primary monitor, physical px); tray item "Move to top center" |
| Always on top, no taskbar | `alwaysOnTop`, `skipTaskbar` + `SetWindowPos(HWND_TOPMOST)` |
| No focus stealing, not in Alt-Tab | `WS_EX_NOACTIVATE \| WS_EX_TOOLWINDOW` (`WS_EX_APPWINDOW` cleared). tao recomputes `GWL_EXSTYLE` on every state change, such as `set_ignore_cursor_events` or `show`, which would wipe these bits. To keep them, the window is **subclassed**: `WM_STYLECHANGING` forces the bits, `WM_WINDOWPOSCHANGING` adds `SWP_NOACTIVATE`, and `WM_MOUSEACTIVATE` returns `MA_NOACTIVATE`. |
| Click-through except the capsule | The frontend reports the capsule's rect (CSS px) on every animation frame where it changes. A Rust thread polls `GetCursorPos` every 8 ms while the cursor is within 140 px of the capsule and every 20 ms otherwise, converts the cursor to webview CSS px, and toggles `set_ignore_cursor_events`. While the window ignores the mouse, the webview never sees `mouseleave`, so Rust also emits `island://hover`, and that event drives hover expand/collapse. |

The window has a fixed 640×720 logical size, which gives the tallest appearance panel room without scrolling. Only the capsule paints pixels, so the unused area costs nothing and passes clicks through.

## Island modes

| Mode | When | Content |
|---|---|---|
| `hidden` | auto-hide on, nothing active or recently finished, not hovered | 120×6 sliver; a 260×14 strip at the top edge reveals it on hover |
| `idle` | nothing active | breathing brand dots, a kaomoji or the user's line (see Appearance) |
| `single` | 1 active | brand icon · task title · indicator (waveform, text or mascot) · timer |
| `done` | 0 active, something finished in the last 90 s | icon · title · ✓ (or ✕) · final duration |
| `multi` | ≥2 active | stacked icons · "N Agents" · "k waiting" · waveform · timer since the earliest start |
| `expanded` | hover (immediate) or click (pins it) | header with Demo / Auto-hide / Pin, one card per agent, source health footer |

### Appearance

Settings: `idleStyle` (`dots`/`clawd`/`kaomoji`/`text`; called `idleMode` in v0.1, still accepted through a serde alias and re-saved under the new name), `clawdIdleSet` (idle clip ids, `[]` = all), `clawdWander`, `clawdWork` (`{running, thinking, waiting, done, error}` clip ids, `""` = default), `kaomojiIndex`, `kaomojiRotate`, `idleText` (≤ 40 chars), `activeIndicator` (`waveform`/`clawd`/`text`/`mascot`) and `activeText` (≤ 20 chars). Auto-hide stays its own flag and wins over `idleStyle`; the panel shows it as the fourth idle choice. Rust normalizes everything (`Settings::normalize_appearance`): unknown modes fall back to the defaults, and text loses control characters, has its whitespace collapsed and is capped by characters, so a hand-edited file can't break the layout. Empty text means "use the localized default" (`All quiet` / `一切安好`, `Cooking…` / `⚡ 搬砖中`).

- **Idle width:** an invisible copy of the kaomoji, the text or Clawd's caption is measured. The capsule springs to `clamp(width + 36, 132, 360)`, and to 40 px tall for Clawd (34 px otherwise).
- **Clawd** (pixel GIFs by 风花叶, [khiqwq/clawd-400](https://github.com/khiqwq/clawd-400), CC BY 4.0; credit in both READMEs (README.md, README.en.md), `src/assets/clawd/ATTRIBUTION.md` and the panel footer).
  - **Sets:**
    - **Idle:** 8 ambient moves; the user picks any subset.
    - **Working:** 4–6 choices per state (working, thinking, waiting, done, error); the user picks one per state.
    - **Walk:** one walk cycle.
    - Ids live in the generated `src/lib/clawdCatalog.ts`. Rust only shape-checks them (`[a-z0-9_]{1,32}`), and the UI falls back to the defaults for ids it doesn't know.
  - **Stroll** (`lib/clawd.ts::planStroll` picks the next move; `components/Clawd.tsx::ClawdStroll` plays it):
    1. Pick a random idle move from the set, never the same one twice in a row.
    2. Pick a spot at least 40 px away where both the walker and that move fit inside the 264 px area. Clips are positioned by Clawd's body centre (`ax` in the catalog), so Clawd doesn't jump when switching between walking and a move.
    3. Walk there. The walker faces the direction of travel (the walk clip is mirrored with `scaleX(-1)` when going left).
    4. Play the move for whole loops (about 4.5–9 s), then repeat.
  - **Walking speed:** walking advances exactly like the source art, 2 art pixels per 110 ms frame. Every position stays on the pixel grid and the feet don't slide. It costs about 9 small re-renders a second: idle strolling measured 5.4 % of one core versus 3.8 % for the dots.
  - **Wandering off:** the moves play in place one after another, and the capsule shrinks to the widest move.
  - **Assets:**
    - 34 clips, about 112 KB, built by `scripts/build-clawd.py`.
    - The originals are 480×480 with 12 px art pixels. Each is stored at native resolution, 1 file px per art pixel, cropped to its union bounding box, with one shared palette.
    - The walk cycle is frames 3–4 of "Out the door", with the door masked out and the body re-centred.
    - Every frame is verified pixel-exact against the source.
  - **Crisp rendering:** `clawdCellPx(dpr)` picks the CSS size of one art pixel so that it covers a whole number of physical pixels: 2 px at 150 %, 1 px at 100 %, 3 px at 250 %. Combined with `image-rendering: pixelated`, there are no blurry or uneven pixels at any display scale.
  - **Fitting the capsule:** every clip uses the same scale, so Clawd is the same size in each. Clips taller than 36 px are cropped from the top, so floating Zzz and symbols lose their top while Clawd stays anchored at the bottom.
- **CPU**, release build, 10 s average across the app and its WebView2 processes, in % of one core. The measurements come from separate runs, so they vary by a point or two.
  - One running agent: waveform 7.0–8.8, Clawd 5.9, mascot 3.8, text 2.2.
  - Idle: dots 3.4–3.8, Clawd strolling 5.4.
  - Animated GIFs are decoded by the compositor, so they cost no more than the 20 fps waveform.

**Typing into a no-activate window.** The island has `WS_EX_NOACTIVATE`, so a text field would never receive keystrokes. While a field has focus, the UI calls `set_keyboard_focus(true)`:

1. The subclass stops forcing `WS_EX_NOACTIVATE` and `MA_NOACTIVATE`.
2. The style bit is cleared and the window takes the foreground. This is allowed because the user just clicked it.

On blur (Enter, Escape, clicking elsewhere, or the panel unmounting), `set_keyboard_focus(false)` restores the style and hands the foreground back to the window that had it. While editing, the island stays expanded even if the mouse leaves. Enter and Escape inside an IME composition belong to the IME, and the debounced save skips uncommitted composition text.

Collapse happens 60 ms after the mouse leaves, unless the island is pinned. Combined with 4 px of hit-rect hysteresis, this grace period stops flicker when the cursor brushes the edge.

### Hit region invariants

`src/lib/hitRect.ts::computeHitRect` turns the capsule's bounding rect into the region reported to Rust. It keeps two invariants, both covered by `npm test`:

1. **The region always starts at y = 0.** The capsule sits 6 px below the top edge. A cursor pushed against the top of the screen would otherwise fall outside the expanded capsule.
2. **With auto-hide on, the region always contains the 260×14 reveal strip, in every mode.** Before this rule existed, hovering the strip expanded the island. On the first animation frames the capsule was still tiny, so the region shrank away from the cursor and the island collapsed. The strip then caught the cursor again, and the loop repeated, which showed up as continuous jitter. Measured on a release build with the cursor at y = 1 px, the island flipped between expanded and collapsed 3 times in 2.5 s before the fix. After the fix it expands exactly once, at the centre and at both ends of the strip.

### Hover responsiveness

The opening spring is `visualDuration 0.3 s, bounce 0.2` and the closing spring is `0.22 s, bounce 0.08`. Content cross-fades use only opacity and scale, because a blur filter dropped frames in the transparent window.

The latency below was measured on a release build by moving the cursor programmatically and sampling the capsule's width from the screen at about 150 Hz:

| | before | after |
|---|---|---|
| enter → starts morphing | ~155 ms | ~37 ms |
| enter → settled | ~310 ms | ~210 ms |
| leave → starts morphing | ~420 ms | ~90 ms |
| leave → settled | ~580 ms | ~260 ms |

The enter figures are an upper bound. The test cursor jumps straight onto the capsule from far away, while a real cursor passes through the 8 ms polling zone first.

## Status model

`running` · `waiting` (blocked on the user) · `done` · `error` (interrupted, failed or cancelled).

Finished agents stay visible for `DONE_TTL_MS = 90 s`. The aggregator remembers the previous tick. Any session that was active and then disappears from its source (Antigravity and T3 rows simply stop matching the query) turns into `done` with `finishedAt = now`.

## Sources

All SQLite access goes through `sources/sqlite.rs::open_read_only`. SQLite creates `-wal`/`-shm` sidecar files even for read-only connections when the directory is writable, so the database is opened one of two ways:

- If the sidecars exist, the owning app has the database open. We use `SQLITE_OPEN_READ_ONLY` and reuse the existing sidecars, which lets us see uncheckpointed writes.
- If they don't exist, we use `file:…?mode=ro&immutable=1`, which creates nothing.

`PRAGMA query_only = ON` is set in both cases. A missing database is reported as an unhealthy source and is never created. JSONL files are opened read-only, and only their last 512 KB is read; the window grows to at most 4 MB if no conversational record fits. Parsed results are cached by `(mtime, size)`, so files that haven't changed cost one `stat` per tick.

### Claude Code: `~/.claude/projects/*/*.jsonl`

- Candidates are files modified in the last 30 min (24 newest).
- Title, in order of preference: `agent-name` → `custom-title` → `last-prompt` → first prompt → cwd folder.
- The state machine runs over `user` / `assistant` / `system` records. Sidechain and `isMeta` records are skipped.
  - A user prompt starts a turn: `running`, "Thinking", and `startedAt` is set.
  - An assistant `tool_use` sets `running` with the action "Bash · Run the test suite" and marks a tool as pending.
  - A `tool_result` sets "Thinking".
  - Assistant text with `stop_reason=end_turn`, or a `system` `stop_hook_summary` / `turn_duration` record, sets `done`.
  - `[Request interrupted…]` sets `error`.
- Staleness: a running session with no writes for 10 min (30 min while a tool is pending) is dropped.
- De-dupe: sessions with `entrypoint == "t3-code"` are skipped by default because T3 already reports them. This can be toggled from the tray.

### Codex: `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`

- `event_msg.task_started` → running. `task_complete` → done. `turn_aborted` → error. `*approval_request` → waiting.
- `response_item.function_call` / `custom_tool_call` give the current action, for example "exec_command · cargo build".
- Title comes from `~/.codex/session_index.jsonl` (`thread_name`) and falls back to the last user prompt, then the cwd folder.

### T3 Code: `~/.t3/userdata/statev2.sqlite`

```sql
runs r JOIN threads t LEFT JOIN provider_session_runtime s
WHERE t.deleted_at IS NULL
  AND (r.status IN ('queued','preparing','starting','running','waiting')
       OR r.completed_at >= now - 90s)
```

- The current action is the newest `orchestration_v2_projection_turn_items` row for the run, for example "Command · cargo test".
- There is one card per thread; the newest run wins.

### Antigravity: `~/.gemini/antigravity{,-cli}/conversation_summaries.db`

```sql
WHERE (status != 'CASCADE_RUN_STATUS_IDLE' OR not_fully_idle != 0) AND killed = 0
```

- Two filters are added in Rust:
  - Legacy rows with an empty status and `not_fully_idle = 0` are ignored. There were 48 such rows on the development machine, and none were live.
  - Rows untouched for more than 6 h are ignored, as leftovers from a crash.
- The action is the run status plus the step count; `startedAt` is `last_user_input_time`.

### DeepSeek Harness: `~/.dsh/sessions/*/*/session.v4.jsonl.zstd` + `storages/session_projcache/sessions/<id>.json`

- Concatenated Zstandard frames are decoded incrementally via `ruzstd` (caching the byte offset and state by `(mtime, size)`).
- `turn/start` → running ("Thinking"); `llm/retry` → "Retrying"; `tool/call` → tool summary (with `ask_user_question` mapped to `waiting`); `approval/asked` → `waiting` ("Waiting for approval"); `turn/end` → `done` (`completed` / `max-tokens`) or `error` (`interrupted` / `aborted` / `error`).
- `session_projcache/sessions/<id>.json` supplies cached titles, models, active user questions, and un-flushed active sessions.

### ZCode: `~/.zcode/cli/db/db.sqlite` + `~/.zcode/v2/tasks-index.sqlite`

- Queries active or recently updated `session` / `message` / `part` rows in `cli/db/db.sqlite` (latest running tool, `Waiting for input` on question tools, `Error` / `Interrupted` on `data.error`, `Done` on `time.completed`), and merges desktop `tasks` rows from `v2/tasks-index.sqlite` (preferring the richer CLI action while active).

### Webhook: `POST http://127.0.0.1:47890/api/event`

- Accepts raw Claude Code hook payloads (`hook_event_name`, `session_id`, …) or a generic `{agent, sessionId, event, title, action}` shape. See [hooks.md](hooks.md).
- Pushes override polled data for the same id when they are newer, which gives instant reactions and precise "waiting for permission" states.
- The server binds loopback only, rejects any request with an `Origin` header (no browser CSRF), and caps bodies at 256 KB.

## Tests

`cargo test` runs 42 unit tests:

- Claude and Codex state machines on fixture lines
- Antigravity and T3 queries against temporary SQLite databases with the real schemas
- read-only enforcement: no sidecar creation, and uncheckpointed WAL rows are visible
- a turn whose prompt falls outside the 512 KB tail window
- webhook lifecycle, plus an HTTP round trip and the Origin rejection
- aggregator merge, ordering and done retention
- timestamp formats, tail reading, settings persistence, appearance normalization and the v0.1 `idleMode` migration, hit-rect math
- i18n: tag parsing, preference resolution, tooltip plurals

`npm test` runs 20 frontend tests: the i18n helpers, the hit-region invariants and the appearance helpers (mode fallback, kaomoji rotation, text cleaning that matches Rust, mascot poses, idle width), the Clawd catalog and sets (fallbacks, defaults), pixel snapping at every common display scale, and the stroll planner over 500 seeded steps (always fits, never repeats a move, walks at foot speed).

`cargo run --example probe` prints what the collectors see on the current machine.

## Internationalisation

- **Languages:** English (`en`) and Simplified Chinese (`zh-CN`). Every Chinese locale maps to `zh-CN` until a Traditional Chinese dictionary exists.
- **Preference:** `settings.language` is one of `auto`, `en` or `zh-CN`, and defaults to `auto`. The backend detects the OS display language (`GetUserDefaultUILanguage` → `LCIDToLocaleName`) and hands it to the UI as `systemLanguage`, a field that is never persisted. As a result, the tray and the webview always agree on what `auto` means.
- **Native strings (tray menu, tooltip):** these live in `src-tauri/src/i18n.rs`. `TrayHandles::sync` relabels every menu item in place when the language changes. The Language submenu shows each language under its native name and keeps the word "Language" in English, so you can always find your way back.
- **UI strings:** these live in `src/i18n/{en,zh-CN}.ts`, typed by `Messages`, and are provided through React context.
- **Action text** comes from the collectors as stable English tokens, such as `Thinking`, `Command · cargo test` and `running · step 12`.
  - The UI translates the whole string when it is a known token. Otherwise it translates only the label before ` · ` and `step N`.
  - Tool names, commands, paths and free text from webhooks are left unchanged.
  - A test lists every token the backend emits and fails if a translation is missing.

## Performance

An always-on overlay must not keep the GPU busy. In this design:

- Ambient animations (waveform at 20 fps, idle dots at 8 fps) run on one shared low-fps clock (`useTicker`) instead of per-frame animations.
- The hit-rect is only sampled with `requestAnimationFrame` for 1.2 s after a size change.
- Expanded-only effects (the progress sweep) are CSS animations.

Measured on the development machine with a release build and one agent running (collapsed, waveform on): about 10% of one core across all WebView2 processes, about 0.3% of total CPU on 32 cores. The Rust process uses under 1% CPU and 34 MB. Before the low-fps clock, the same scene used about 40% of one core in dev mode.

On the first parse of a log, if the 512 KB tail window doesn't reach back to the turn's prompt, the window grows up to 8 MB. Later parses carry the cached turn start forward instead of re-reading.
