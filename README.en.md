# Agent Island

[简体中文](README.md) · **English**

A Dynamic-Island style capsule for **Windows** that sits at the top of your screen and shows every AI coding agent working on your machine, live and in parallel:
**Claude Code · Codex · T3 Code · Antigravity · DeepSeek Harness · ZCode**.

- **Collapsed:**
  - idle: a tiny capsule;
  - one agent: brand icon, task name, live waveform and timer;
  - two or more agents: stacked icons and "N Agents".
- **Expanded** (hover, or click to pin), with spring morphing between states: one card per running or just-finished agent, showing its current action ("Bash · Run the test suite"), elapsed time, folder and model.
- **Zero setup and strictly read-only:** it reads the agents' own logs and databases, needs no plugins, and never touches their config.
- **Never in your way:**
  - no focus stealing and no Alt-Tab entry;
  - transparent pixels are click-through, so only the capsule reacts to the mouse.
- **Appearance** (the ✦ button in the expanded island; saved to `settings.json` immediately):
  - idle capsule: breathing dots, Clawd, who strolls around inside the capsule and stops for idle moves (dozing, coffee, tea, yawning, headphones, bubbles…; pick the set, turn wandering off, add a caption), a kaomoji (10 built-in, pick one or rotate every 8 s; the capsule hugs its width), your own short line, or auto-hide;
  - working indicator: the waveform, Clawd with your own working set: one move per state (working, thinking, waiting, done, error), each picked from 4–6 options, your own short status text or emoji (e.g. `⚡ 搬砖中`), or a tiny code-drawn SVG mascot.
  The 34 Clawd clips are stored pixel-exact at native resolution (about 112 KB in total, built by `scripts/build-clawd.py`) and rendered at whole screen pixels with `image-rendering: pixelated`; everything else is text or SVG.
- **Tray menu:** show/hide, 6-agent demo, auto-hide when idle, language, recenter, quit.
- **Multilingual:** English and Simplified Chinese. It follows the system language by default; switch with the `EN`/`中` button in the expanded island or from the tray (**Language → Follow system / English / 简体中文**).
- **Optional local webhook** (`127.0.0.1:47890`) for instant Claude Code hook events. See [docs/hooks.md](docs/hooks.md).

Built with Tauri v2 (Rust), React, TypeScript, Tailwind CSS and Framer Motion. The release binary is about 5 MB.

## Download

Grab the latest build from [Releases](https://github.com/Catabaka/agent-island/releases/latest): the `x64-setup.exe` installer (recommended), a `portable.exe` that runs without installing, or an `.msi`. Requires 64-bit Windows 10/11 with WebView2 (built into Windows 11). The binaries are not code-signed yet, so SmartScreen may ask you to confirm on first launch (**More info → Run anyway**).

## Data sources (read-only)

| Agent | Source |
|---|---|
| Claude Code | tail of the newest `~/.claude/projects/*/*.jsonl` (+ optional hooks) |
| Codex | tail of the newest `~/.codex/sessions/**/rollout-*.jsonl`, names from `session_index.jsonl` |
| T3 Code | `~/.t3/userdata/statev2.sqlite`: runs ⋈ threads ⋈ `provider_session_runtime`, plus the latest turn item |
| Antigravity | `~/.gemini/antigravity{,-cli}/conversation_summaries.db` (`status != IDLE OR not_fully_idle != 0`) |
| DeepSeek Harness | `~/.dsh/sessions/*/*/session.v4.jsonl.zstd` (incremental zstd frames) + `storages/session_projcache/sessions/*.json` |
| ZCode | `~/.zcode/cli/db/db.sqlite` (`session` / `message` / `part`) + `~/.zcode/v2/tasks-index.sqlite` (`tasks`) |

SQLite databases are opened with `SQLITE_OPEN_READ_ONLY` and `PRAGMA query_only`. When a database has no WAL sidecar files, it is opened with `immutable=1`, so not even `-wal`/`-shm` files get created. See [docs/DESIGN.md](docs/DESIGN.md) for the state machines.

## Develop

Requirements: Rust (MSVC toolchain), Node 20+, WebView2 (preinstalled on Windows 11).

```bash
npm install                 # if your npm mirror is stale: npm install --registry=https://registry.npmmirror.com
npm run tauri dev           # run the app with hot reload
npm run build               # type-check + build the frontend
npm test                    # 29 frontend tests, incl. property tests (src/lib/properties.test.ts)
cd src-tauri && cargo test  # 65 Rust tests, incl. property tests (src/properties.rs)
cargo run --example probe   # print what the collectors see on this machine (add -- --all / --files)
cargo run --release --example bench  # time one poll tick
npm run tauri build         # release build + NSIS/MSI installers
```

`npm run dev` alone opens a browser preview with demo data. These query parameters help when taking screenshots:

- `?n=0..6` limits the number of demo agents;
- `?pin=1` opens the island expanded;
- `?autohide=1` turns on auto-hide;
- `?lang=en|zh-CN` picks the UI language.

## Layout

```
src/                     React UI
  components/Island.tsx  mode selection, spring morph, hit-rect reporting
  components/AgentCard.tsx, BrandIcon.tsx, Waveform.tsx
  components/AppearancePanel.tsx, Indicators.tsx, Clawd.tsx (+ stroll), Mascot.tsx   appearance
  lib/clawd.ts, clawdCatalog.ts   Clawd sets, stroll planner (+ tests), generated clip catalog
  assets/clawd/          Clawd pixel GIFs (CC BY 4.0, see ATTRIBUTION.md)
  hooks/useIsland.ts     snapshot + settings + native hover (+ demo)
  hooks/useTicker.ts     shared low-fps clock for ambient animation
  i18n/                  en.ts, zh-CN.ts dictionaries · core.ts helpers (+ tests)
  lib/appearance.ts      presets + pure helpers (+ tests) · hitRect.ts (+ tests)
  lib/ipc.ts, demo.ts
src-tauri/src/
  sources/               claude · codex · t3 · antigravity · deepseek · zcode · sqlite (read-only) · files (tail)
  aggregator.rs          merge, de-dupe, "done" retention, ordering
  webhook.rs             local HTTP push endpoint
  window.rs              Win32 styles (subclassed), top-center, click-through hit-test
  i18n.rs                tray strings + OS language detection
  tray.rs, settings.rs, model.rs, timeutil.rs
docs/                    DESIGN.md, hooks.md, INVARIANTS.md
scripts/claude-hook.mjs  optional Claude Code hook forwarder
```

## Tests and invariants

Every bug fixed so far has a property test, and the implicit invariants (read-only access, text cleaning, settings round-trips, merge ordering, webhook bounds, hover hit region, Clawd pixel snapping, ...) are listed in [docs/INVARIANTS.md](docs/INVARIANTS.md), each marked as proved, property-checked or manual. Failing properties print a seed: replay with `PROP_SEED=<n>`, search longer with `PROP_CASES=<n>`.

## Adding a language

1. Add `src/i18n/<code>.ts` exporting a `Messages` object. The type forces every key, and `npm test` checks key parity.
2. Register the dictionary in `DICTS` and `LANGS` in `src/i18n/core.ts`.
3. Add a `Lang` variant in `src-tauri/src/i18n.rs`. The exhaustive `match` there makes every missing tray string a compile error.

## License

The code is MIT. The Clawd animations in `src/assets/clawd/` are CC BY 4.0 (see Credits).

> All product names, logos, and brands are property of their respective owners.

## Credits

Clawd pixel animations by khiqwq/clawd-400 (CC BY 4.0).

The animations are by 风花叶 and come from <https://github.com/khiqwq/clawd-400>, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They were cropped and scaled down, and the walk cycle is two frames of one animation with a prop removed; see [src/assets/clawd/ATTRIBUTION.md](src/assets/clawd/ATTRIBUTION.md).
