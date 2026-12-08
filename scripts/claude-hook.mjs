#!/usr/bin/env node
// Optional Claude Code hook forwarder for Agent Island.
// Reads the hook JSON from stdin and POSTs it to the local island webhook.
// It never blocks Claude: 800 ms timeout, always exits 0, prints nothing.
//
// Usage (add to your own Claude Code settings yourself, see docs/hooks.md):
//   node /path/to/agent-island/scripts/claude-hook.mjs
const port = process.env.AGENT_ISLAND_PORT || 47890;
let body = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (body += c));
process.stdin.on("end", async () => {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 800);
    await fetch(`http://127.0.0.1:${port}/api/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body || "{}",
      signal: ctrl.signal,
    });
    clearTimeout(t);
  } catch {
    /* island not running: ignore */
  }
  process.exit(0);
});
