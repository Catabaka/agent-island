import { motion } from "framer-motion";
import { folderName, formatDuration } from "../lib/format";
import { formatAgo, translateAction, useI18n } from "../i18n";
import type { AgentSession } from "../types";
import { BRAND, BrandIcon } from "./BrandIcon";
import { Waveform } from "./Waveform";

export const STATUS_COLOR = {
  running: "#3DD68C",
  waiting: "#FFB224",
  done: "#3DD68C",
  error: "#FF6369",
} as const;

export function elapsed(a: AgentSession, now: number) {
  const end = a.finishedAt ?? now;
  return formatDuration(end - a.startedAt);
}

function StatusChip({ a }: { a: AgentSession }) {
  const { t } = useI18n();
  const color = STATUS_COLOR[a.status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] text-[10.5px] font-semibold tracking-wide"
      style={{ color, background: `${color}1A` }}
    >
      {a.status === "done" ? (
        <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden>
          <path d="M2.5 6.5l2.3 2.2 4.7-5" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <span className="relative flex h-[6px] w-[6px]">
          {a.status === "running" && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: color }} />
          )}
          <span className="relative inline-flex h-[6px] w-[6px] rounded-full" style={{ background: color }} />
        </span>
      )}
      {t.status[a.status]}
    </span>
  );
}

export function AgentCard({ a, now }: { a: AgentSession; now: number }) {
  const { t } = useI18n();
  const brand = BRAND[a.kind];
  const active = a.status === "running" || a.status === "waiting";
  const action = translateAction(a.action, t);
  const folder = folderName(a.cwd);
  const meta = [brand.name, folder, a.model].filter(Boolean).join(" · ");

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -6, scale: 0.97 }}
      animate={{ opacity: a.status === "done" || a.status === "error" ? 0.78 : 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
      className="relative overflow-hidden rounded-[18px] bg-white/[0.055] px-3 py-2.5 ring-1 ring-white/[0.04]"
    >
      <div className="flex items-start gap-3">
        <div className="pt-[1px]">
          <BrandIcon kind={a.kind} size={34} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-white/95" title={a.title}>
              {a.title}
            </div>
            <StatusChip a={a} />
          </div>
          <div className="mt-[3px] flex items-center gap-2">
            <div
              className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-white/55"
              title={a.action}
            >
              {action || "…"}
            </div>
            <div className="flex items-center gap-2">
              {active && <Waveform color={a.status === "waiting" ? STATUS_COLOR.waiting : brand.color} active={a.status === "running"} height={11} bars={4} />}
              <span className="tabular-nums text-[12px] font-medium text-white/80">{elapsed(a, now)}</span>
            </div>
          </div>
          <div className="mt-[3px] flex items-center justify-between gap-2 text-[10.5px] text-white/35">
            <span className="truncate" title={a.cwd ?? undefined}>{meta}</span>
            {!active && a.finishedAt && <span className="flex-none">{formatAgo(now - a.finishedAt, t)}</span>}
          </div>
        </div>
      </div>
      {a.status === "running" && (
        <div className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden">
          <div
            className="island-shimmer h-full w-1/3"
            style={{ background: `linear-gradient(90deg, transparent, ${brand.color}, transparent)` }}
          />
        </div>
      )}
    </motion.div>
  );
}
