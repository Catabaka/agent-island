# Optional push events (webhook)

Agent Island already detects agents by reading their logs and databases, so this page is optional. Pushing events through the webhook gets you:

- updates within milliseconds instead of on the next 1.5 s poll;
- a reliable **Waiting** state when Claude Code asks for permission (`Notification` hook);
- support for agents that Agent Island doesn't read natively.

Agent Island **never edits your agent configuration**. If you want hooks, add them yourself.

## Endpoint

```
POST http://127.0.0.1:47890/api/event      (loopback only)
GET  http://127.0.0.1:47890/api/health
GET  http://127.0.0.1:47890/api/snapshot   (current merged state, JSON)
```

Requests that carry an `Origin` header are rejected, which means web pages can't post events.

## Claude Code hooks

`scripts/claude-hook.mjs` forwards the hook JSON from stdin to the island. It has an 800 ms timeout, always exits 0 and prints nothing, so it can never block or break Claude. To use it, add this to **your own** `~/.claude/settings.json`, merging it with any hooks you already have (replace `C:/path/to/agent-island` with where you cloned the repo):

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node C:/path/to/agent-island/scripts/claude-hook.mjs" }] }],
    "PreToolUse":       [{ "matcher": "*", "hooks": [{ "type": "command", "command": "node C:/path/to/agent-island/scripts/claude-hook.mjs" }] }],
    "PostToolUse":      [{ "matcher": "*", "hooks": [{ "type": "command", "command": "node C:/path/to/agent-island/scripts/claude-hook.mjs" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "node C:/path/to/agent-island/scripts/claude-hook.mjs" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "node C:/path/to/agent-island/scripts/claude-hook.mjs" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "node C:/path/to/agent-island/scripts/claude-hook.mjs" }] }]
  }
}
```

Hook events are mapped to island states like this:

| Hook | Island |
|---|---|
| `UserPromptSubmit` | running: new turn, timer reset, title taken from the prompt |
| `PreToolUse` | running: "Bash · Run tests" |
| `PostToolUse` | running: "Thinking" |
| `Notification` / `PermissionRequest` | waiting |
| `Stop` | done (stays visible for 90 s) |
| `SessionEnd` | removed |

Hook pushes and JSONL polling share the id `claude:<session_id>`. When both report the same session, the newer one wins, and the title from the JSONL is kept.

## Generic events (any agent)

```bash
curl -X POST http://127.0.0.1:47890/api/event -H "content-type: application/json" \
  -d '{"agent":"codex","sessionId":"build-42","event":"start","title":"Nightly build","action":"cargo build"}'
```

| Field | Meaning |
|---|---|
| `agent` | `claude` · `codex` · `t3` · `antigravity` · `deepseek` · `zcode` (matched loosely, e.g. `claude-code`, `dsh`, `zocode`) |
| `sessionId` | stable id per task |
| `event` | `start` · `progress`/`tool` · `waiting` · `done` · `error` · `end` |
| `title`, `action`, `cwd`, `model` | optional display fields |

A session that receives no events for 30 minutes expires.
