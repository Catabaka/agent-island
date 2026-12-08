// Six simulated agents for Demo mode. Pure function of time, so it
// animates naturally: actions rotate, Antigravity finishes and restarts,
// T3 periodically waits for approval.

import type { AgentSession, Snapshot } from "../types";
import type { Messages } from "../i18n/en";

const T0 = Date.now();

const scripts: Record<string, string[]> = {
  claude: [
    "Read · auth/session.ts",
    "Grep · refreshToken",
    "Edit · auth/session.ts",
    "Bash · npm test -- auth",
    "Thinking",
    "Edit · auth/middleware.ts",
  ],
  codex: [
    "exec_command · cargo build --release",
    "Thinking",
    "apply_patch · src/parser.rs",
    "exec_command · cargo test parser",
    "Writing",
  ],
  t3: ["Command · pnpm lint --fix", "Edit · README.md", "Thinking", "Command · git diff --stat"],
  antigravity: ["running · step 4", "running · step 9", "running · step 15", "running · step 22"],
  deepseek: ["pwsh · ffmpeg -i scene.mp4", "read · SKILL.md", "Thinking", "subagent · Write HUD module"],
  zcode: ["Bash · ./huffman.exe bench", "Edit · huffman.c", "Writing", "Thinking"],
};

function pick(list: string[], now: number, periodMs: number, offset = 0) {
  return list[Math.floor((now - T0 + offset) / periodMs) % list.length];
}

export function demoSnapshot(t: Messages, now = Date.now()): Snapshot {
  const agents: AgentSession[] = [];
  const base = (over: Partial<AgentSession> & Pick<AgentSession, "id" | "kind">): AgentSession => ({
    title: "",
    action: "",
    status: "running",
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
    cwd: null,
    model: null,
    source: "demo",
    ...over,
  });

  agents.push(
    base({
      id: "claude:demo",
      kind: "claude",
      title: t.demoTitles.claude,
      action: pick(scripts.claude, now, 3200),
      startedAt: T0 - 4 * 60_000 - 12_000,
      cwd: "D:/work/web-app",
      model: "claude-opus-5-5",
    }),
  );

  agents.push(
    base({
      id: "codex:demo",
      kind: "codex",
      title: t.demoTitles.codex,
      action: pick(scripts.codex, now, 4100, 900),
      startedAt: T0 - 95_000,
      cwd: "D:/work/compiler",
      model: "gpt-6.1",
    }),
  );

  // T3: waits for approval for 6s out of every 26s.
  const t3Phase = (now - T0) % 26_000;
  agents.push(
    base({
      id: "t3:demo",
      kind: "t3",
      title: t.demoTitles.t3,
      status: t3Phase > 20_000 ? "waiting" : "running",
      action: t3Phase > 20_000 ? "Waiting for approval" : pick(scripts.t3, now, 3600, 400),
      startedAt: T0 - 31_000,
      cwd: "D:/work/docs",
      model: "claude-sonnet-5-5",
    }),
  );

  // Antigravity: runs 38s, shows "done" for 14s, restarts.
  const cycle = 52_000;
  const k = Math.floor((now - T0) / cycle);
  const phase = (now - T0) % cycle;
  const runStart = T0 + k * cycle - 18_000 * (k === 0 ? 1 : 0);
  const done = phase > 38_000;
  agents.push(
    base({
      id: "antigravity:demo",
      kind: "antigravity",
      title: t.demoTitles.antigravity,
      status: done ? "done" : "running",
      action: done ? "Done" : pick(scripts.antigravity, now, 9000),
      startedAt: runStart,
      finishedAt: done ? T0 + k * cycle + 38_000 : null,
      cwd: "D:/work/mobile",
      model: "gemini-3-pro",
    }),
  );

  agents.push(
    base({
      id: "deepseek:demo",
      kind: "deepseek",
      title: t.demoTitles.deepseek,
      action: pick(scripts.deepseek, now, 3500, 600),
      startedAt: T0 - 64_000,
      cwd: "D:/deepseek",
      model: "deepseek-flash",
    }),
  );

  agents.push(
    base({
      id: "zcode:demo",
      kind: "zcode",
      title: t.demoTitles.zcode,
      action: pick(scripts.zcode, now, 3800, 1200),
      startedAt: T0 - 48_000,
      cwd: "D:/work/zcode",
      model: "GLM-5.3",
    }),
  );

  return {
    agents,
    demo: true,
    generatedAt: now,
    sources: (["claude", "codex", "t3", "antigravity", "deepseek", "zcode"] as const).map((kind) => ({
      kind,
      ok: true,
      detail: "demo",
    })),
  };
}
