// Pure i18n helpers (no React), unit-tested with `npm test`.
import en, { type Messages } from "./en.ts";
import zhCN from "./zh-CN.ts";

const DICTS: Record<Lang, Messages> = { en, "zh-CN": zhCN };

export type Lang = "en" | "zh-CN";

export const LANGS: Lang[] = ["en", "zh-CN"];
/** Maps a BCP-47-ish tag to a supported language (all Chinese -> zh-CN). */
export function matchLang(tag: string | null | undefined): Lang | null {
  const t = (tag ?? "").toLowerCase().replace(/_/g, "-");
  if (t.startsWith("zh")) return "zh-CN";
  if (t.startsWith("en")) return "en";
  return null;
}

/** Preference + detected system language -> language actually used. */
export function resolveLang(pref: string | undefined, systemLanguage?: string): Lang {
  if (pref && pref !== "auto") {
    const explicit = matchLang(pref);
    if (explicit) return explicit;
  }
  const nav = typeof navigator !== "undefined" ? navigator.language : undefined;
  return matchLang(systemLanguage) ?? matchLang(nav) ?? "en";
}

export function nextLang(current: Lang): Lang {
  return LANGS[(LANGS.indexOf(current) + 1) % LANGS.length];
}

export function messages(lang: Lang): Messages {
  return DICTS[lang];
}

/**
 * Localises an action string from the collectors, e.g.
 * "Command · cargo test" -> "命令 · cargo test", "running · step 12" -> "运行中 · 第 12 步".
 * Only known tokens are translated; tool names and commands stay as-is.
 */
export function translateAction(action: string, m: Messages): string {
  if (!action) return action;
  const whole = m.actions[action];
  if (whole) return whole;
  const parts = action.split(" · ");
  return parts
    .map((p, i) => {
      const step = /^step (\d+)$/.exec(p);
      if (step) return m.step(Number(step[1]));
      return i === 0 ? (m.actions[p] ?? p) : p;
    })
    .join(" · ");
}

/** Translates source-health details like "3 active"; errors stay verbatim. */
export function translateSourceDetail(detail: string, m: Messages): string {
  const active = /^(\d+) active$/.exec(detail);
  return active ? m.sourceActive(Number(active[1])) : detail;
}

export function formatAgo(ms: number, m: Messages): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return m.justNow;
  if (s < 60) return m.secondsAgo(s);
  return m.minutesAgo(Math.floor(s / 60));
}
