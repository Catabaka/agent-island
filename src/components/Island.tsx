import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isTauri, setHitRegion, updateSettings } from "../lib/ipc";
import { computeHitRect } from "../lib/hitRect";
import { formatDuration } from "../lib/format";
import { isActive, type AgentSession, type Settings, type Snapshot } from "../types";
import { AgentCard, elapsed, STATUS_COLOR } from "./AgentCard";
import { BRAND, BrandIcon, StackedIcons } from "./BrandIcon";
import { AppearancePanel } from "./AppearancePanel";
import { CLAWD_CAPTION_GAP, IDLE_KAOMOJI_CLASS, IDLE_TEXT_CLASS, IdleContent, idleLabel, Indicator } from "./Indicators";
import { ClawdView, useClawdCellPx } from "./Clawd";
import { Mascot } from "./Mascot";
import { previewParams } from "../hooks/useIsland";
import { asIdleStyle, asIndicator, idleHeight, idleWidth, mascotState } from "../lib/appearance";
import { idleAreaW, idleSet, workClip } from "../lib/clawd";
import { nextLang, translateSourceDetail, useI18n } from "../i18n";

type Mode = "hidden" | "idle" | "single" | "done" | "multi" | "expanded";

// Springs tuned for "follows the finger": short visual duration, slight
// overshoot when opening, almost none when closing.
const SPRING_OPEN = { type: "spring", visualDuration: 0.3, bounce: 0.2 } as const;
const SPRING_CLOSE = { type: "spring", visualDuration: 0.22, bounce: 0.08 } as const;
/** Grace period before collapsing, so brushing past the edge doesn't flicker. */
const CLOSE_DELAY_MS = 60;
const COLLAPSED: Record<Exclude<Mode, "expanded">, { w: number; h: number }> = {
  hidden: { w: 120, h: 6 },
  idle: { w: 132, h: 34 },
  single: { w: 384, h: 40 },
  done: { w: 340, h: 40 },
  multi: { w: 330, h: 40 },
};
const EXPANDED_W = 470;

interface Props {
  view: Snapshot | null;
  settings: Settings | null;
  nativeHover: boolean;
  now: number;
  webhook: string;
}

export function Island({ view, settings, nativeHover, now, webhook }: Props) {
  const agents = view?.agents ?? [];
  const active = agents.filter(isActive);
  const finished = agents.filter((a) => !isActive(a));

  // Hover: native (Rust hit-test) in Tauri, DOM events in a browser.
  const [domHover, setDomHover] = useState(false);
  const hovered = isTauri ? nativeHover : domHover;
  const [pinned, setPinned] = useState(() => !isTauri && previewParams.get("pin") === "1");
  // `open` lingers for CLOSE_DELAY_MS after the hover ends. Opening is
  // immediate: `hovered` expands in the very same render.
  const [open, setOpen] = useState(false);
  // A text field in the appearance panel has the keyboard: stay open even if
  // the mouse wanders off while typing.
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (hovered) {
      setOpen(true);
      return;
    }
    if (!pinned) {
      const t = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
      return () => window.clearTimeout(t);
    }
  }, [hovered, pinned]);

  let mode: Mode;
  if (hovered || open || pinned || editing) mode = "expanded";
  else if (active.length > 1) mode = "multi";
  else if (active.length === 1) mode = "single";
  else if (finished.length > 0) mode = "done";
  else if (settings?.autoHide && !hovered) mode = "hidden";
  else mode = "idle";

  // Measure the expanded content for a spring-animated height.
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentH, setContentH] = useState(220);
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setContentH(el.offsetHeight));
    ro.observe(el);
    setContentH(el.offsetHeight);
    return () => ro.disconnect();
  }, [mode]);

  // The idle capsule hugs its kaomoji / text: measure an invisible copy.
  const { t } = useI18n();
  const idleStyle = asIdleStyle(settings?.idleStyle);
  const label = idleLabel(settings, now, t.idleTextDefault);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [labelW, setLabelW] = useState(0);
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLabelW(el.offsetWidth));
    ro.observe(el);
    setLabelW(el.offsetWidth);
    return () => ro.disconnect();
  }, [label]);
  // Clawd + optional caption; otherwise just the measured text.
  const cellPx = useClawdCellPx();
  const idleContentW =
    idleStyle === "clawd"
      ? idleAreaW(idleSet(settings?.clawdIdleSet), cellPx, settings?.clawdWander ?? true) +
        (label ? CLAWD_CAPTION_GAP + labelW : 0)
      : labelW;

  const size =
    mode === "expanded"
      ? { w: EXPANDED_W, h: contentH }
      : mode === "idle"
        ? {
            // Clawd may need more room than the text styles (its stroll area).
            w: idleStyle === "clawd" ? Math.min(440, Math.max(132, idleContentW + 36)) : idleWidth(idleStyle, idleContentW),
            h: idleHeight(idleStyle),
          }
        : COLLAPSED[mode];
  const radius = mode === "expanded" ? 30 : size.h / 2;

  // Report the capsule's on-screen rect to the Rust hit-test so only the
  // capsule itself is clickable. Sampled on animation frames, but only for a
  // short window after something changed (the spring settles in < 1 s), so
  // nothing runs per-frame while the island is at rest.
  const shellRef = useRef<HTMLDivElement>(null);
  const autoHide = !!settings?.autoHide;
  useEffect(() => {
    let raf = 0;
    const until = performance.now() + 1200;
    const report = () => {
      const el = shellRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setHitRegion(computeHitRect({ x: r.left, y: r.top, width: r.width, height: r.height }, autoHide));
    };
    const tick = () => {
      report();
      if (performance.now() < until) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("resize", report);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", report);
    };
  }, [mode, size.w, size.h, autoHide]);

  // Any click (outside the header buttons) pins the island open; hover
  // usually expands it first, so pinning must work in the expanded state too.
  // Unpin with the pin button.
  const onCapsuleClick = () => {
    setOpen(true);
    setPinned(true);
  };

  return (
    <div className="flex w-full justify-center pt-[6px]">
      {label !== null && (
        <span
          ref={measureRef}
          aria-hidden
          className={`pointer-events-none invisible absolute left-0 top-0 ${idleStyle === "kaomoji" ? IDLE_KAOMOJI_CLASS : IDLE_TEXT_CLASS}`}
        >
          {label}
        </span>
      )}
      <motion.div
        ref={shellRef}
        onMouseEnter={() => setDomHover(true)}
        onMouseLeave={() => setDomHover(false)}
        onClick={onCapsuleClick}
        initial={false}
        animate={{
          width: size.w,
          height: size.h,
          borderRadius: radius,
          opacity: mode === "hidden" ? 0.55 : 1,
          y: mode === "hidden" ? -2 : 0,
        }}
        transition={mode === "expanded" ? SPRING_OPEN : SPRING_CLOSE}
        className="island-shell relative cursor-default select-none overflow-hidden bg-black text-white"
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div
            key={mode === "expanded" ? "expanded" : mode}
            ref={mode === "expanded" ? contentRef : undefined}
            // Opacity + scale only: both are compositor-friendly. (A blur
            // filter here dropped frames in the transparent WebView2 window.)
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: mode === "expanded" ? 0.2 : 0.16, ease: [0.2, 0.9, 0.3, 1] }}
            className="absolute left-0 top-0"
            style={{ width: size.w, height: mode === "expanded" ? "auto" : size.h, transformOrigin: "50% 0%" }}
          >
            {mode === "idle" && (
              <div className="flex h-full items-center justify-center overflow-hidden">
                <IdleContent settings={settings} now={now} />
              </div>
            )}
            {mode === "single" && <SingleView a={active[0]} now={now} settings={settings} />}
            {mode === "done" && <DoneView a={finished[0]} now={now} settings={settings} />}
            {mode === "multi" && <MultiView agents={active} now={now} settings={settings} />}
            {mode === "expanded" && (
              <ExpandedView
                view={view}
                settings={settings}
                now={now}
                pinned={pinned}
                webhook={webhook}
                onEditing={setEditing}
                onTogglePin={() => {
                  setPinned((p) => !p);
                  if (pinned && !hovered) setOpen(false);
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center gap-2.5 pl-[8px] pr-[14px]">{children}</div>;
}

function SingleView({ a, now, settings }: { a: AgentSession; now: number; settings: Settings | null }) {
  return (
    <Row>
      <BrandIcon kind={a.kind} size={26} />
      <div className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={a.title}>
        {a.title}
      </div>
      <Indicator settings={settings} state={mascotState(a.status, a.action)} color={BRAND[a.kind].color} />
      <span className="w-[44px] text-right tabular-nums text-[12.5px] font-medium text-white/75">
        {elapsed(a, now)}
      </span>
    </Row>
  );
}

function DoneView({ a, now, settings }: { a: AgentSession; now: number; settings: Settings | null }) {
  const err = a.status === "error";
  const color = err ? STATUS_COLOR.error : STATUS_COLOR.done;
  const indicator = asIndicator(settings?.activeIndicator);
  const { t } = useI18n();
  return (
    <Row>
      <BrandIcon kind={a.kind} size={26} />
      <div className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white/90">{a.title}</div>
      {indicator === "clawd" ? (
        <ClawdView clip={workClip(err ? "error" : "done", settings?.clawdWork)} label={t.mascotStates[err ? "error" : "done"]} />
      ) : indicator === "mascot" ? (
        <Mascot state={err ? "error" : "done"} color={BRAND[a.kind].color} />
      ) : (
      <motion.span
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 20 }}
        className="flex h-[18px] w-[18px] items-center justify-center rounded-full"
        style={{ background: color }}
      >
        {err ? (
          <svg width="10" height="10" viewBox="0 0 12 12"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5" stroke="#000" strokeWidth={2} strokeLinecap="round" /></svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 12 12"><path d="M2.5 6.4l2.3 2.2 4.7-5" fill="none" stroke="#000" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></svg>
        )}
      </motion.span>
      )}
      <span className="tabular-nums text-[12.5px] font-medium text-white/60">{elapsed(a, now)}</span>
    </Row>
  );
}

function MultiView({ agents, now, settings }: { agents: AgentSession[]; now: number; settings: Settings | null }) {
  const { t } = useI18n();
  const waiting = agents.filter((a) => a.status === "waiting").length;
  const earliest = Math.min(...agents.map((a) => a.startedAt));
  return (
    <Row>
      <StackedIcons kinds={agents.map((a) => a.kind)} size={26} />
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="text-[13px] font-semibold">{t.agentsCount(agents.length)}</span>
        {waiting > 0 && (
          <span className="truncate text-[11px] font-semibold" style={{ color: STATUS_COLOR.waiting }}>
            {t.waitingCount(waiting)}
          </span>
        )}
      </div>
      <Indicator
        settings={settings}
        state={waiting === agents.length ? "waiting" : agents.some((a) => mascotState(a.status, a.action) === "typing") ? "typing" : "thinking"}
        color="#F2F2F4"
      />
      <span className="w-[44px] text-right tabular-nums text-[12.5px] font-medium text-white/75">
        {formatDuration(now - earliest)}
      </span>
    </Row>
  );
}

function Toggle({ on, label, onClick, title }: { on: boolean; label: string; onClick: () => void; title: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`rounded-full px-2.5 py-[3px] text-[10.5px] font-semibold transition-colors ${
        on ? "bg-white text-black" : "bg-white/10 text-white/60 hover:bg-white/15 hover:text-white/85"
      }`}
    >
      {label}
    </button>
  );
}

function ExpandedView({
  view,
  settings,
  now,
  pinned,
  webhook,
  onEditing,
  onTogglePin,
}: {
  view: Snapshot | null;
  settings: Settings | null;
  now: number;
  pinned: boolean;
  webhook: string;
  onEditing: (editing: boolean) => void;
  onTogglePin: () => void;
}) {
  const { t, lang } = useI18n();
  const [styling, setStyling] = useState(false);
  const agents = view?.agents ?? [];
  const active = agents.filter(isActive);
  const heading =
    active.length === 0
      ? agents.length
        ? t.headingAllDone
        : t.headingNone
      : t.headingRunning(active.length);

  return (
    <div className="px-3 pb-3 pt-3">
      <div className="flex items-center gap-2.5 px-1 pb-2.5">
        {active.length > 0 ? (
          <StackedIcons kinds={active.map((a) => a.kind)} size={22} />
        ) : (
          <span className="h-2 w-2 rounded-full bg-white/30" />
        )}
        <div className="min-w-0 flex-1 truncate text-[14px] font-semibold">{heading}</div>
        <Toggle
          on={!!settings?.demo}
          label={t.demo}
          title={t.demoTitle}
          onClick={() => void updateSettings({ demo: !settings?.demo })}
        />
        <Toggle
          on={!!settings?.autoHide}
          label={t.autoHide}
          title={t.autoHideTitle}
          onClick={() => void updateSettings({ autoHide: !settings?.autoHide })}
        />
        <button
          type="button"
          title={t.switchLanguage}
          aria-label={t.switchLanguage}
          onClick={(e) => {
            e.stopPropagation();
            void updateSettings({ language: nextLang(lang) });
          }}
          className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-white/10 px-1.5 text-[10.5px] font-semibold text-white/70 transition-colors hover:bg-white/15 hover:text-white"
        >
          {t.langShort}
        </button>
        <button
          type="button"
          title={t.appearanceTitle}
          aria-label={t.appearance}
          aria-pressed={styling}
          onClick={(e) => {
            e.stopPropagation();
            setStyling((v) => !v);
          }}
          className={`flex h-[22px] w-[22px] items-center justify-center rounded-full transition-colors ${
            styling ? "bg-white text-black" : "bg-white/10 text-white/60 hover:bg-white/15 hover:text-white"
          }`}
        >
          {/* sparkle: "make it yours" */}
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d="M8 1.2l1.45 3.9a2.4 2.4 0 0 0 1.45 1.45L14.8 8l-3.9 1.45a2.4 2.4 0 0 0-1.45 1.45L8 14.8l-1.45-3.9a2.4 2.4 0 0 0-1.45-1.45L1.2 8l3.9-1.45A2.4 2.4 0 0 0 6.55 5.1z" />
          </svg>
        </button>
        <button
          type="button"
          title={pinned ? t.unpin : t.pin}
          aria-label={pinned ? t.unpin : t.pin}
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin();
          }}
          className={`flex h-[22px] w-[22px] items-center justify-center rounded-full transition-colors ${
            pinned ? "bg-white text-black" : "bg-white/10 text-white/60 hover:bg-white/15"
          }`}
        >
          <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d="M9.8 1.5l4.7 4.7-1.6.5-2.4 2.4.3 3.2-1.2 1.2-2.7-2.7-3.6 3.6-.8-.8 3.6-3.6L3.4 7.3l1.2-1.2 3.2.3 2.4-2.4z" />
          </svg>
        </button>
      </div>

      {styling ? (
        <AppearancePanel settings={settings} now={now} onEditing={onEditing} onClose={() => setStyling(false)} />
      ) : (
      <div className="island-scroll flex max-h-[340px] flex-col gap-2 overflow-y-auto">
        <AnimatePresence initial={false}>
          {agents.map((a) => (
            <AgentCard key={a.id} a={a} now={now} />
          ))}
        </AnimatePresence>
        {agents.length === 0 && (
          <div className="rounded-[18px] bg-white/[0.04] px-4 py-5 text-center">
            <div className="text-[12.5px] text-white/70">{t.emptyBody}</div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void updateSettings({ demo: true });
              }}
              className="mt-3 rounded-full bg-white px-3 py-1 text-[11.5px] font-semibold text-black"
            >
              {t.emptyCta}
            </button>
          </div>
        )}
      </div>
      )}

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-1 pt-2.5 text-[10px] text-white/35">
        {(view?.sources ?? []).map((s) => (
          <span key={s.kind} className="flex items-center gap-1 whitespace-nowrap" title={translateSourceDetail(s.detail, t)}>
            <span className="h-[5px] w-[5px] rounded-full" style={{ background: s.ok ? STATUS_COLOR.done : "rgba(255,255,255,0.25)" }} />
            {BRAND[s.kind].name}
          </span>
        ))}
        <span className="ml-auto truncate" title={webhook}>
          {view?.demo
            ? t.footerDemo
            : webhook.startsWith("listening")
              ? t.footerHookOn(settings?.webhookPort ?? "")
              : t.footerHookOff}
        </span>
      </div>
    </div>
  );
}
