// Appearance presets and pure helpers (unit-tested in appearance.test.ts).
// Text and code-drawn SVG; Clawd's logic is in clawd.ts.

export type IdleStyle = "dots" | "clawd" | "kaomoji" | "text";
export type ActiveIndicator = "waveform" | "clawd" | "text" | "mascot";
/** What the mascot is doing; derived from the agent's status and action. */
export type MascotState = "typing" | "thinking" | "waiting" | "done" | "error";

export const IDLE_STYLES: readonly IdleStyle[] = ["dots", "clawd", "kaomoji", "text"];
export const ACTIVE_INDICATORS: readonly ActiveIndicator[] = ["waveform", "clawd", "text", "mascot"];

/** Mirrors IDLE_TEXT_MAX / ACTIVE_TEXT_MAX in settings.rs (characters, not UTF-16 units). */
export const IDLE_TEXT_MAX = 40;
export const ACTIVE_TEXT_MAX = 20;

export const KAOMOJI = [
  "(｡･ω･｡)",
  "(-.-)zzZ",
  "( •̀ ω •́ )✧",
  "(=^･ω･^=)",
  "ʕ•ᴥ•ʔ",
  "(っ˘ω˘ς )",
  "(￣▽￣)ノ",
  "(๑•̀ㅂ•́)و✧",
  "(｡>﹏<｡)",
  "(✿◠‿◠)",
] as const;

/** Seconds per kaomoji while rotating. */
export const KAOMOJI_ROTATE_S = 8;

export function asIdleStyle(v: string | undefined): IdleStyle {
  return IDLE_STYLES.includes(v as IdleStyle) ? (v as IdleStyle) : "dots";
}

export function asIndicator(v: string | undefined): ActiveIndicator {
  return ACTIVE_INDICATORS.includes(v as ActiveIndicator) ? (v as ActiveIndicator) : "waveform";
}

/** The kaomoji to show: the chosen one, or the one for this time slot when rotating. */
export function kaomojiAt(index: number, rotate: boolean, nowMs: number): string {
  const n = KAOMOJI.length;
  const mod = (a: number) => ((a % n) + n) % n;
  // Total for any input (NaN, ±Infinity, negative clocks): always a preset.
  const base = Number.isFinite(index) ? mod(Math.trunc(index)) : 0;
  const slot = rotate && Number.isFinite(nowMs) ? mod(Math.floor(nowMs / 1000 / KAOMOJI_ROTATE_S)) : 0;
  return KAOMOJI[mod(base + slot)];
}

// Unicode White_Space and the Cc controls, exactly as Rust's
// `char::is_whitespace` / `char::is_control`. (JS `\s` differs: it also
// matches U+FEFF.) Both test suites check every code point against
// whitespace.json.
const WS = "\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
export const WS_CHAR = new RegExp(`^[${WS}]$`, "u");
export const CONTROL_CHAR = /^[\u0000-\u001f\u007f-\u009f]$/u;
const WS_RUN = new RegExp(`[${WS}]+`, "g");
const WS_LEAD = new RegExp(`^[${WS}]+`);
const WS_TRAIL = new RegExp(`[${WS}]+$`);
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * Same rules as `clean_text` in settings.rs: no control characters, collapsed
 * whitespace, capped at `max` characters (code points, so emoji are not split
 * in half). Leading spaces always go; trailing ones only when `final`, so
 * typing a space between words keeps working. A final result never ends in
 * a space, even after the cut, so cleaning twice changes nothing.
 */
export function cleanText(v: string, max: number, final = true): string {
  const s = v.replace(CONTROL, " ").replace(WS_RUN, " ").replace(WS_LEAD, "");
  const capped = Array.from(s).slice(0, Math.max(0, max)).join("");
  return final ? capped.replace(WS_TRAIL, "") : capped;
}

export const charCount = (v: string) => Array.from(v).length;

/** Mascot pose for an agent. Thinking is detected from the collectors' action token. */
export function mascotState(status: string, action = ""): MascotState {
  if (status === "waiting") return "waiting";
  if (status === "done") return "done";
  if (status === "error") return "error";
  return /^(Thinking|Writing)\b/.test(action) ? "thinking" : "typing";
}

/** Width of the idle capsule for a measured content width (CSS px). */
export function idleWidth(mode: IdleStyle, contentW: number): number {
  if (mode === "dots") return 132;
  return Math.round(Math.min(360, Math.max(132, contentW + 36)));
}

/** Idle capsule height: Clawd needs the full 40 px, the other styles stay slim. */
export function idleHeight(mode: IdleStyle): number {
  return mode === "clawd" ? 40 : 34;
}
