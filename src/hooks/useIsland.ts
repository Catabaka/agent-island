import { useEffect, useState } from "react";
import { demoSnapshot } from "../lib/demo";
import {
  getSettings,
  getSnapshot,
  getWebhookStatus,
  isTauri,
  onHover,
  onSettings,
  onSnapshot,
} from "../lib/ipc";
import type { Settings, Snapshot } from "../types";
import { messages, resolveLang } from "../i18n";

export const previewParams = new URLSearchParams(
  typeof window !== "undefined" ? window.location.search : "",
);

/** Wall clock, refreshed every `intervalMs` while `active` (and once on activation). */
export function useNow(intervalMs = 1000, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, active]);
  return now;
}

/**
 * Whether anything on screen reads the clock: agent timers, the demo, or a
 * rotating kaomoji. An empty idle island then re-renders only on events.
 */
export function needsClock(settings: Settings | null, snapshot: Snapshot | null): boolean {
  if (!settings) return false;
  if (settings.demo || (snapshot?.agents.length ?? 0) > 0) return true;
  return settings.idleStyle === "kaomoji" && settings.kaomojiRotate;
}

/** Live snapshot + settings + native hover state, with demo substitution. */
export function useIsland() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [nativeHover, setNativeHover] = useState(false);
  const [webhook, setWebhook] = useState("");

  useEffect(() => {
    void getSettings().then(setSettings);
    void getSnapshot().then((s) => s && setSnapshot(s));
    void getWebhookStatus().then(setWebhook);
    const subs = [onSnapshot(setSnapshot), onSettings(setSettings), onHover(setNativeHover)];
    return () => subs.forEach((p) => void p.then((off) => off()));
  }, []);

  const now = useNow(1000, needsClock(settings, snapshot));
  const lang = resolveLang(settings?.language, settings?.systemLanguage);
  let view = settings?.demo ? demoSnapshot(messages(lang), now) : snapshot;
  // Browser-preview only: `?n=0..4` limits demo agents (for screenshots).
  if (!isTauri && view && previewParams.has("n")) {
    view = { ...view, agents: view.agents.slice(0, Number(previewParams.get("n"))) };
  }
  return { view, settings, nativeHover, now, webhook, lang };
}
