// English UI strings. Every other language must provide the same shape
// (enforced by the `Messages` type).

const en = {
  langName: "English",
  langShort: "EN",
  switchLanguage: "Language: English (click to switch)",

  status: { running: "Running", waiting: "Waiting", done: "Done", error: "Stopped" },
  waiting: "Waiting",
  agentsCount: (n: number) => `${n} Agents`,
  waitingCount: (n: number) => `${n} waiting`,

  headingNone: "No agents running",
  headingAllDone: "All done",
  headingRunning: (n: number) => (n === 1 ? "1 agent running" : `${n} agents running`),

  demo: "Demo",
  demoTitle: "Preview with six simulated agents",
  autoHide: "Auto-hide",
  autoHideTitle: "Slide away when nothing is running",
  pin: "Pin open",
  unpin: "Unpin (collapse when the mouse leaves)",

  appearance: "Appearance",
  appearanceTitle: "Customize the idle capsule and the working indicator",
  appearanceDone: "Done",
  idleSection: "When idle",
  activeSection: "While working",
  idleStyles: { dots: "Dots", clawd: "Clawd", kaomoji: "Kaomoji", text: "Text", autoHide: "Auto-hide" },
  indicators: { waveform: "Waveform", clawd: "Clawd", text: "Text", mascot: "Mascot" },
  clawdWander: "Wander",
  clawdWanderTitle: "Clawd walks around the capsule between idle moves",
  clawdIdleSet: "Idle moves · tap to add or remove",
  clawdWorkSet: "One move per state",
  workStates: { running: "Working", thinking: "Thinking", waiting: "Waiting", done: "Done", error: "Error" },
  clawdCurrent: (name: string) => `Now: ${name}`,
  clawdCaptionPlaceholder: "Optional caption, e.g. brb",
  clawdCredit: "Clawd pixel art by 风花叶 (khiqwq/clawd-400) · CC BY 4.0",
  kaomojiRotate: "Rotate",
  kaomojiRotateTitle: "Show a different one every 8 seconds",
  idleTextPlaceholder: "A short line: a motto, a reminder…",
  activeTextPlaceholder: "e.g. Cooking… or ⚡",
  idleTextDefault: "All quiet",
  activeTextDefault: "Cooking…",
  autoHideHint: "Shrinks to a thin strip at the top edge when nothing is running.",
  mascotStates: { typing: "Coding", thinking: "Thinking", waiting: "Needs you", done: "Done", error: "Stopped" },
  preview: "Preview",

  emptyBody: "Claude Code, Codex, T3 Code, Antigravity, DeepSeek Harness and ZCode show up here automatically.",
  emptyCta: "Try the 6-agent demo",

  footerDemo: "demo data",
  footerHookOn: (port: number | string) => `hook :${port}`,
  footerHookOff: "hook off",
  sourceActive: (n: number) => `${n} active`,

  justNow: "just now",
  secondsAgo: (n: number) => `${n}s ago`,
  minutesAgo: (n: number) => `${n}m ago`,

  /**
   * Translations for action text produced by the collectors. Keys are the
   * exact English tokens the backend emits, either as the whole action or as
   * the part before " · ". Anything not listed (tool names, commands, file
   * names, free text from webhooks) is shown unchanged.
   */
  actions: {} as Record<string, string>,
  step: (n: number) => `step ${n}`,

  demoTitles: {
    claude: "Fix token refresh race",
    codex: "Port parser to nom 8",
    t3: "Release notes v0.4",
    antigravity: "Generate onboarding screens",
    deepseek: "Render motion video",
    zcode: "Benchmark Huffman codec",
  },
};

export type Messages = typeof en;
export default en;
