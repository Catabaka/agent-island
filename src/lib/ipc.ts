// Thin bridge to the Rust side, with a browser fallback so `npm run dev`
// can be previewed in a normal browser (demo data, DOM hover).

import type { Settings, SettingsPatch, Snapshot } from "../types";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface HitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const previewQuery =
  typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
const browserSettings: Settings = {
  demo: previewQuery.get("demo") !== "0",
  autoHide: previewQuery.get("autohide") === "1",
  dedupeT3Claude: true,
  webhookPort: 47890,
  pollIntervalMs: 1500,
  language: previewQuery.get("lang") ?? "auto",
  idleStyle: previewQuery.get("idle") ?? "dots",
  clawdIdleSet: [],
  clawdWander: previewQuery.get("wander") !== "0",
  clawdWork: { running: "", thinking: "", waiting: "", done: "", error: "" },
  kaomojiIndex: 0,
  kaomojiRotate: false,
  idleText: previewQuery.get("idletext") ?? "",
  activeIndicator: previewQuery.get("ind") ?? "waveform",
  activeText: "",
};
const browserSettingsListeners = new Set<(s: Settings) => void>();

async function core() {
  return import("@tauri-apps/api/core");
}
async function events() {
  return import("@tauri-apps/api/event");
}

export async function getSnapshot(): Promise<Snapshot | null> {
  if (!isTauri) return null;
  return (await core()).invoke<Snapshot | null>("get_snapshot");
}

export async function getSettings(): Promise<Settings> {
  if (!isTauri) return { ...browserSettings };
  return (await core()).invoke<Settings>("get_settings");
}

export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  if (!isTauri) {
    Object.assign(browserSettings, patch);
    const s = { ...browserSettings };
    browserSettingsListeners.forEach((cb) => cb(s));
    return s;
  }
  return (await core()).invoke<Settings>("update_settings", { patch });
}

export async function getWebhookStatus(): Promise<string> {
  if (!isTauri) return "browser preview (no webhook)";
  return (await core()).invoke<string>("get_webhook_status");
}

let lastRect = "";
export function setHitRegion(rect: HitRect | null) {
  if (!isTauri) return;
  const key = rect
    ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}`
    : "null";
  if (key === lastRect) return;
  lastRect = key;
  void core().then(({ invoke }) => invoke("set_hit_region", { rect }));
}

/**
 * The island window never takes focus, so a text field could not receive
 * keystrokes. While one is being edited, Rust lets the window activate and
 * afterwards hands the foreground back to the previous window.
 */
export function setKeyboardFocus(enable: boolean) {
  if (!isTauri) return;
  void core().then(({ invoke }) => invoke("set_keyboard_focus", { enable }));
}

type Unlisten = () => void;

async function on<T>(event: string, cb: (payload: T) => void): Promise<Unlisten> {
  if (!isTauri) return () => {};
  return (await events()).listen<T>(event, (e) => cb(e.payload));
}

export const onSnapshot = (cb: (s: Snapshot) => void) => on<Snapshot>("island://snapshot", cb);
export const onHover = (cb: (inside: boolean) => void) => on<boolean>("island://hover", cb);
export function onSettings(cb: (s: Settings) => void): Promise<Unlisten> {
  if (!isTauri) {
    browserSettingsListeners.add(cb);
    return Promise.resolve(() => browserSettingsListeners.delete(cb));
  }
  return on<Settings>("island://settings", cb);
}
