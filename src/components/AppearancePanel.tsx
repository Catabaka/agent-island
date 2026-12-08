import { useEffect, useRef, useState, type ReactNode } from "react";
import { setKeyboardFocus, updateSettings } from "../lib/ipc";
import {
  ACTIVE_TEXT_MAX,
  asIdleStyle,
  asIndicator,
  charCount,
  cleanText,
  IDLE_TEXT_MAX,
  KAOMOJI,
  type MascotState,
} from "../lib/appearance";
import type { Settings } from "../types";
import { useI18n } from "../i18n";
import { BRAND } from "./BrandIcon";
import { IdleContent, Indicator } from "./Indicators";
import { ClawdStroll, ClawdView } from "./Clawd";
import { clipsIn, idleSet, workClip, WORK_STATES, type WorkState } from "../lib/clawd";
import type { ClawdClip } from "../lib/clawdCatalog";
import { Mascot } from "./Mascot";

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/**
 * Compact appearance sheet shown inside the expanded island. Every change is
 * sent to Rust right away, which persists settings.json and broadcasts the
 * new settings back (so the tray and the capsule update live).
 */
export function AppearancePanel({
  settings,
  now,
  onEditing,
  onClose,
}: {
  settings: Settings | null;
  now: number;
  onEditing: (editing: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const idleStyle = asIdleStyle(settings?.idleStyle);
  const indicator = asIndicator(settings?.activeIndicator);
  const idleChoice = settings?.autoHide ? "autoHide" : idleStyle;
  const { lang } = useI18n();
  const [workTab, setWorkTab] = useState<WorkState>("running");
  const idleIds = idleSet(settings?.clawdIdleSet).map((c) => c.id);
  const allIdle = clipsIn("idle");
  const toggleIdle = (id: string) => {
    const next = idleIds.includes(id) ? idleIds.filter((x) => x !== id) : [...idleIds, id];
    if (next.length === 0) return; // keep at least one move
    // "All" is stored as [] so clips added in later versions join automatically.
    void updateSettings({ clawdIdleSet: next.length === allIdle.length ? [] : allIdle.map((c) => c.id).filter((x) => next.includes(x)) });
  };
  const work = settings?.clawdWork ?? { running: "", thinking: "", waiting: "", done: "", error: "" };
  const current = workClip(workTab, work);
  const usesClawd = idleChoice === "clawd" || indicator === "clawd";

  return (
    <div className="island-scroll flex max-h-[540px] flex-col gap-3 overflow-y-auto rounded-[18px] bg-white/[0.04] p-3" onClick={stop}>
      <Section label={t.idleSection}>
        <Segmented
          value={idleChoice}
          options={(["dots", "clawd", "kaomoji", "text", "autoHide"] as const).map((v) => ({
            value: v,
            label: t.idleStyles[v],
          }))}
          onChange={(v) =>
            void updateSettings(v === "autoHide" ? { autoHide: true } : { idleStyle: v, autoHide: false })
          }
        />
        {idleChoice === "clawd" && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Preview tall>
                <ClawdStroll key={String(settings?.clawdWander ?? true)} ids={settings?.clawdIdleSet} wander={settings?.clawdWander ?? true} />
              </Preview>
              <Chip
                on={settings?.clawdWander ?? true}
                title={t.clawdWanderTitle}
                onClick={() => void updateSettings({ clawdWander: !(settings?.clawdWander ?? true) })}
              >
                {t.clawdWander}
              </Chip>
            </div>
            <Hint>{t.clawdIdleSet}</Hint>
            <div className="grid grid-cols-4 gap-1.5">
              {allIdle.map((c) => (
                <ClipTile key={c.id} clip={c} lang={lang} on={idleIds.includes(c.id)} onClick={() => toggleIdle(c.id)} />
              ))}
            </div>
            <TextField
              value={settings?.idleText ?? ""}
              max={IDLE_TEXT_MAX}
              placeholder={t.clawdCaptionPlaceholder}
              onEditing={onEditing}
              onCommit={(v) => void updateSettings({ idleText: v })}
            />
          </div>
        )}
        {idleChoice === "kaomoji" && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-5 gap-1.5">
              {KAOMOJI.map((k, i) => {
                const on = !settings?.kaomojiRotate && (settings?.kaomojiIndex ?? 0) % KAOMOJI.length === i;
                return (
                  <button
                    key={k}
                    type="button"
                    title={k}
                    onClick={() => void updateSettings({ kaomojiIndex: i, kaomojiRotate: false })}
                    className={`truncate rounded-[10px] px-1 py-[5px] text-[11px] transition-colors ${
                      on ? "bg-white text-black" : "bg-white/[0.06] text-white/80 hover:bg-white/[0.12]"
                    }`}
                  >
                    {k}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2">
              <Preview>
                <IdleContent settings={settings} now={now} />
              </Preview>
              <Chip
                on={!!settings?.kaomojiRotate}
                title={t.kaomojiRotateTitle}
                onClick={() => void updateSettings({ kaomojiRotate: !settings?.kaomojiRotate })}
              >
                ↻ {t.kaomojiRotate}
              </Chip>
            </div>
          </div>
        )}
        {idleChoice === "text" && (
          <TextField
            value={settings?.idleText ?? ""}
            max={IDLE_TEXT_MAX}
            placeholder={t.idleTextPlaceholder}
            onEditing={onEditing}
            onCommit={(v) => void updateSettings({ idleText: v })}
          />
        )}
        {idleChoice === "dots" && (
          <Preview>
            <IdleContent settings={settings} now={now} />
          </Preview>
        )}
        {idleChoice === "autoHide" && <p className="px-0.5 text-[11px] leading-snug text-white/45">{t.autoHideHint}</p>}
      </Section>

      <Section label={t.activeSection}>
        <Segmented
          value={indicator}
          options={(["waveform", "clawd", "text", "mascot"] as const).map((v) => ({ value: v, label: t.indicators[v] }))}
          onChange={(v) => void updateSettings({ activeIndicator: v })}
        />
        {indicator === "text" && (
          <TextField
            value={settings?.activeText ?? ""}
            max={ACTIVE_TEXT_MAX}
            placeholder={t.activeTextPlaceholder}
            onEditing={onEditing}
            onCommit={(v) => void updateSettings({ activeText: v })}
          />
        )}
        {indicator === "clawd" ? (
          <div className="flex flex-col gap-2">
            <Segmented
              value={workTab}
              small
              options={WORK_STATES.map((v) => ({ value: v, label: t.workStates[v] }))}
              onChange={setWorkTab}
            />
            <div className="grid grid-cols-6 gap-1.5">
              {clipsIn(workTab).map((c) => (
                <ClipTile
                  key={c.id}
                  clip={c}
                  lang={lang}
                  on={c.id === current.id}
                  onClick={() => c.id !== current.id && void updateSettings({ clawdWork: { ...work, [workTab]: c.id } })}
                />
              ))}
            </div>
            <Hint>
              {t.clawdWorkSet} · {t.clawdCurrent(current.name[lang])}
            </Hint>
          </div>
        ) : indicator === "mascot" ? (
          <div className="grid grid-cols-5 gap-1.5">
            {(["typing", "thinking", "waiting", "done", "error"] as MascotState[]).map((s) => (
              <div key={s} className="flex flex-col items-center gap-1 rounded-[10px] bg-white/[0.04] pb-1 pt-2">
                <Mascot state={s} color={BRAND.claude.color} />
                <span className="text-[10px] text-white/50">{t.mascotStates[s]}</span>
              </div>
            ))}
          </div>
        ) : (
          <Preview>
            <span className="text-[11px] font-medium text-white/60">{BRAND.claude.name}</span>
            <Indicator settings={settings} state="typing" color={BRAND.claude.color} />
          </Preview>
        )}
      </Section>

      <div className="flex items-center justify-end gap-2">
        {usesClawd && (
          // Plain text: the webview has no browser to open links in.
          <span
            className="mr-auto truncate text-[9.5px] text-white/30"
            title="github.com/khiqwq/clawd-400 · creativecommons.org/licenses/by/4.0"
          >
            {t.clawdCredit}
          </span>
        )}
        <Chip on title={t.appearanceDone} onClick={onClose}>
          {t.appearanceDone}
        </Chip>
      </div>
    </div>
  );
}

/** A selectable clip; its name is the tooltip (labels would not fit). */
function ClipTile({ clip, lang, on, onClick }: { clip: ClawdClip; lang: "en" | "zh-CN"; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      title={clip.name[lang]}
      aria-label={clip.name[lang]}
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-[40px] items-end justify-center overflow-hidden rounded-[10px] pb-0.5 transition-colors ${
        on ? "bg-white/[0.16] ring-1 ring-white/60" : "bg-white/[0.04] opacity-60 hover:bg-white/[0.1] hover:opacity-100"
      }`}
    >
      <ClawdView clip={clip} boxH={36} />
    </button>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="truncate px-0.5 text-[10.5px] leading-snug text-white/45">{children}</p>;
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="px-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-white/40">{label}</div>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  small = false,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  small?: boolean;
}) {
  return (
    <div className="flex rounded-full bg-white/[0.07] p-[3px]" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => o.value !== value && onChange(o.value)}
          className={`flex-1 truncate rounded-full px-2 ${small ? "py-[2px] text-[10.5px]" : "py-[4px] text-[11px]"} font-semibold transition-colors ${
            o.value === value ? "bg-white text-black" : "text-white/60 hover:text-white/90"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Chip({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`shrink-0 rounded-full px-2.5 py-[3px] text-[10.5px] font-semibold transition-colors ${
        on ? "bg-white text-black" : "bg-white/10 text-white/60 hover:bg-white/15 hover:text-white/85"
      }`}
    >
      {children}
    </button>
  );
}

/** A mini black capsule showing what the collapsed island will look like. */
function Preview({ children, tall = false }: { children: ReactNode; tall?: boolean }) {
  return (
    <div className={`flex ${tall ? "h-[40px]" : "h-[30px]"} min-w-0 items-center gap-2.5 self-start rounded-full bg-black px-3.5 ring-1 ring-white/10`}>
      {children}
    </div>
  );
}

/**
 * Single-line text input. Saves (debounced) while typing and on Enter/blur;
 * Escape reverts. Asks Rust for keyboard focus while focused.
 */
function TextField({
  value,
  max,
  placeholder,
  onCommit,
  onEditing,
}: {
  value: string;
  max: number;
  placeholder: string;
  onCommit: (v: string) => void;
  onEditing: (editing: boolean) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  // Pinyin & co: the field holds uncommitted IME text ("x'y'z") until the
  // composition ends; never save that.
  const [composing, setComposing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  /** Value when editing started; Escape restores it. */
  const initial = useRef(value);
  const latest = useRef({ draft, value, onCommit, onEditing, focused });
  latest.current = { draft, value, onCommit, onEditing, focused };

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  useEffect(() => {
    if (!focused || composing) return;
    const id = window.setTimeout(() => {
      const v = cleanText(draft, max);
      if (v !== value) onCommit(v);
    }, 400);
    return () => window.clearTimeout(id);
  }, [draft, focused, composing, max, value, onCommit]);

  // Unmounting while focused (the island collapsed) still saves and releases focus.
  useEffect(
    () => () => {
      const l = latest.current;
      if (!l.focused) return;
      const v = cleanText(l.draft, max);
      if (v !== l.value) l.onCommit(v);
      setKeyboardFocus(false);
      l.onEditing(false);
    },
    [max],
  );

  return (
    <div className="flex items-center gap-2 rounded-[12px] bg-white/[0.07] px-3 py-[7px] ring-1 ring-transparent focus-within:ring-white/25">
      <input
        ref={ref}
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        onClick={stop}
        onChange={(e) => setDraft(cleanText(e.target.value, max, false))}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onFocus={() => {
          initial.current = value;
          setFocused(true);
          setKeyboardFocus(true);
          onEditing(true);
        }}
        onBlur={() => {
          const v = cleanText(latest.current.draft, max);
          if (v !== value) onCommit(v);
          setFocused(false);
          setComposing(false);
          setKeyboardFocus(false);
          onEditing(false);
        }}
        onKeyDown={(e) => {
          // Enter/Escape inside an IME composition (Pinyin etc.) belong to the IME.
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") ref.current?.blur();
          if (e.key === "Escape") {
            setDraft(initial.current);
            latest.current.draft = initial.current;
            ref.current?.blur();
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-[12.5px] text-white outline-none placeholder:text-white/30"
      />
      <span className="shrink-0 tabular-nums text-[10px] text-white/30">
        {charCount(draft)}/{max}
      </span>
    </div>
  );
}
