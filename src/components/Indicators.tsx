import { AnimatePresence, motion } from "framer-motion";
import { useTicker } from "../hooks/useTicker";
import { asIdleStyle, asIndicator, kaomojiAt, type MascotState } from "../lib/appearance";
import { workClip, workStateOf } from "../lib/clawd";
import type { Settings } from "../types";
import { useI18n } from "../i18n";
import { BRAND } from "./BrandIcon";
import { STATUS_COLOR } from "./AgentCard";
import { ClawdStroll, ClawdView } from "./Clawd";
import { Mascot } from "./Mascot";
import { Waveform } from "./Waveform";

/**
 * The idle capsule's text: the kaomoji, the user's line, or Clawd's optional
 * caption. Null when there is no text (dots, or Clawd without a caption).
 * Also used to size the capsule.
 */
export function idleLabel(settings: Settings | null, now: number, fallbackText: string): string | null {
  const mode = asIdleStyle(settings?.idleStyle);
  if (mode === "kaomoji") return kaomojiAt(settings?.kaomojiIndex ?? 0, !!settings?.kaomojiRotate, now);
  if (mode === "text") return settings?.idleText || fallbackText;
  if (mode === "clawd") return settings?.idleText || null;
  return null;
}

/** Gap between Clawd and its caption (CSS px). */
export const CLAWD_CAPTION_GAP = 8;

export const IDLE_KAOMOJI_CLASS = "whitespace-pre text-[14px] leading-none text-white/90";
export const IDLE_TEXT_CLASS = "whitespace-pre text-[12.5px] font-medium leading-none text-white/85";

/** What the idle capsule shows: breathing dots, Clawd, a kaomoji or the user's line. */
export function IdleContent({ settings, now }: { settings: Settings | null; now: number }) {
  const { t } = useI18n();
  const mode = asIdleStyle(settings?.idleStyle);
  const label = idleLabel(settings, now, t.idleTextDefault);
  if (mode === "clawd") {
    const wander = settings?.clawdWander ?? true;
    return (
      <div className="flex items-center" style={{ gap: CLAWD_CAPTION_GAP }}>
        {/* Remount when wandering is toggled: the routine restarts in the new layout. */}
        <ClawdStroll key={String(wander)} ids={settings?.clawdIdleSet} wander={wander} />
        {label && <span className={IDLE_TEXT_CLASS}>{label}</span>}
      </div>
    );
  }
  if (label === null) return <Dots />;
  const cls = mode === "kaomoji" ? IDLE_KAOMOJI_CLASS : IDLE_TEXT_CLASS;
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span
        key={label}
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -5 }}
        transition={{ duration: 0.22, ease: [0.2, 0.9, 0.3, 1] }}
        className={cls}
      >
        {label}
      </motion.span>
    </AnimatePresence>
  );
}

function Dots() {
  const kinds = ["claude", "codex", "t3", "antigravity", "deepseek", "zcode"] as const;
  const t = useTicker(8);
  return (
    <div className="flex items-center justify-center gap-[7px]">
      {kinds.map((k, i) => (
        <span
          key={k}
          className="block h-[6px] w-[6px] rounded-full"
          style={{
            background: BRAND[k].color,
            opacity: 0.25 + 0.45 * (0.5 + 0.5 * Math.sin((t - i * 0.35) * ((2 * Math.PI) / 2.8))),
          }}
        />
      ))}
    </div>
  );
}

/**
 * Right-hand indicator of a working capsule: the waveform, the user's status
 * text, Clawd or the mascot. With the waveform or text a waiting agent shows
 * the amber "Waiting" label; Clawd (hourglass) and the mascot ("?") have
 * their own waiting pose.
 */
export function Indicator({
  settings,
  state,
  color,
}: {
  settings: Settings | null;
  state: MascotState;
  color: string;
}) {
  const { t, lang } = useI18n();
  const kind = asIndicator(settings?.activeIndicator);
  if (kind === "mascot") return <Mascot state={state} color={color} />;
  if (kind === "clawd") {
    const c = workClip(workStateOf(state), settings?.clawdWork);
    return <ClawdView clip={c} label={c.name[lang]} />;
  }
  if (state === "waiting") {
    return (
      <span className="shrink-0 text-[11px] font-semibold" style={{ color: STATUS_COLOR.waiting }}>
        {t.waiting}
      </span>
    );
  }
  if (kind === "text") {
    const text = settings?.activeText || t.activeTextDefault;
    return (
      <span className="max-w-[132px] shrink-0 truncate whitespace-pre text-[12px] font-semibold text-white/85" title={text}>
        {text}
      </span>
    );
  }
  return <Waveform color={color} />;
}
