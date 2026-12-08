// Mirrors src-tauri/src/model.rs and settings.rs.

export type AgentKind = "claude" | "codex" | "t3" | "antigravity" | "deepseek" | "zcode";
export type AgentStatus = "running" | "waiting" | "done" | "error";

export interface AgentSession {
  id: string;
  kind: AgentKind;
  title: string;
  action: string;
  status: AgentStatus;
  startedAt: number;
  updatedAt: number;
  finishedAt: number | null;
  cwd: string | null;
  model: string | null;
  source: string;
}

export interface SourceHealth {
  kind: AgentKind;
  ok: boolean;
  detail: string;
}

export interface Snapshot {
  agents: AgentSession[];
  demo: boolean;
  generatedAt: number;
  sources: SourceHealth[];
}

export interface ClawdWork {
  running: string;
  thinking: string;
  waiting: string;
  done: string;
  error: string;
}

export interface Settings {
  demo: boolean;
  autoHide: boolean;
  dedupeT3Claude: boolean;
  webhookPort: number;
  pollIntervalMs: number;
  /** "auto" | "en" | "zh-CN" */
  language: string;
  /** OS display language detected by the backend (e.g. "zh-CN"). */
  systemLanguage?: string;
  /** "dots" | "clawd" | "kaomoji" | "text" (see lib/appearance.ts). Was `idleMode` in v0.1. */
  idleStyle: string;
  /** Clawd's idle routine: idle clip ids (src/lib/clawdCatalog.ts); empty = all. */
  clawdIdleSet: string[];
  /** Clawd walks around inside the idle capsule. */
  clawdWander: boolean;
  /** Clawd's working set: clip id per state; empty string = default. */
  clawdWork: ClawdWork;
  kaomojiIndex: number;
  kaomojiRotate: boolean;
  /** Empty = localized default. */
  idleText: string;
  /** "waveform" | "clawd" | "text" | "mascot" */
  activeIndicator: string;
  /** Empty = localized default. */
  activeText: string;
}

export type SettingsPatch = Partial<
  Pick<
    Settings,
    | "demo"
    | "autoHide"
    | "dedupeT3Claude"
    | "language"
    | "idleStyle"
    | "clawdIdleSet"
    | "clawdWander"
    | "clawdWork"
    | "kaomojiIndex"
    | "kaomojiRotate"
    | "idleText"
    | "activeIndicator"
    | "activeText"
  >
>;

export const isActive = (a: AgentSession) => a.status === "running" || a.status === "waiting";
