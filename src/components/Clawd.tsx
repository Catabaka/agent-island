// Clawd pixel animations by 风花叶 (khiqwq/clawd-400), CC BY 4.0:
// https://github.com/khiqwq/clawd-400 · https://creativecommons.org/licenses/by/4.0/
// Changes: cropped to each animation's bounding box at native resolution
// (1 file px per art pixel); the walk cycle is two frames of "Out the door"
// with the door removed. Built by scripts/build-clawd.py.
import { useEffect, useRef, useState } from "react";
import { clawdCellPx, clipSize, CLAWD_BOX_H, idleAreaW, idleSet, planStroll, WALK } from "../lib/clawd";
import type { ClawdClip } from "../lib/clawdCatalog";

const URLS = import.meta.glob<string>("../assets/clawd/*.gif", { eager: true, query: "?url", import: "default" });
const url = (id: string) => URLS[`../assets/clawd/${id}.gif`];

/** CSS px per art pixel for this screen (whole physical pixels per art pixel). */
export function useClawdCellPx(): number {
  return clawdCellPx(typeof window === "undefined" ? 1 : window.devicePixelRatio);
}

/**
 * One clip, bottom-anchored in a box at most `boxH` tall (taller clips lose
 * their top: floating Zzz, symbols). Each art pixel maps to whole screen
 * pixels and `pixelated` keeps it sharp.
 */
export function ClawdView({
  clip,
  label,
  flip = false,
  boxH = CLAWD_BOX_H,
}: {
  clip: ClawdClip;
  label?: string;
  flip?: boolean;
  boxH?: number;
}) {
  const cell = useClawdCellPx();
  const s = clipSize(clip, cell, boxH);
  return (
    <div className="flex shrink-0 items-end overflow-hidden" style={{ width: s.w, height: s.boxH }} title={label}>
      <img
        src={url(clip.id)}
        width={s.w}
        height={s.h}
        alt={label ?? ""}
        aria-hidden={label ? undefined : true}
        draggable={false}
        className="block max-w-none shrink-0 select-none"
        style={{ width: s.w, height: s.h, imageRendering: "pixelated", transform: flip ? "scaleX(-1)" : undefined }}
      />
    </div>
  );
}

type Phase =
  | { kind: "walk"; clip: ClawdClip; target: number; holdMs: number }
  | { kind: "hold"; clip: ClawdClip; holdMs: number };

/**
 * Idle Clawd. With `wander`, Clawd walks to a random spot inside the capsule,
 * plays one of the idle clips there for a few seconds, then walks on.
 * Walking advances exactly like the source art (2 art px per 110 ms frame),
 * so steps stay on the pixel grid and the feet don't slide.
 * Without `wander`, the idle clips play in place one after another.
 */
export function ClawdStroll({ ids, wander }: { ids: readonly string[] | undefined; wander: boolean }) {
  const cell = useClawdCellPx();
  const set = idleSet(ids);
  const areaW = idleAreaW(set, cell, wander);
  const latest = useRef({ set, areaW, cell, wander });
  latest.current = { set, areaW, cell, wander };

  const [start] = useState(() => planStroll(Math.random, set, areaW / 2, null, cell, areaW, wander));
  const [x, setX] = useState(start.x);
  const xRef = useRef(start.x);
  const [phase, setPhase] = useState<Phase>({ kind: "hold", clip: start.clip, holdMs: start.holdMs });

  useEffect(() => {
    if (phase.kind === "walk") {
      const dir = Math.sign(phase.target - xRef.current);
      const step = 2 * latest.current.cell;
      const id = window.setInterval(() => {
        const nx = xRef.current + dir * step;
        const arrived = dir === 0 || (dir > 0 ? nx >= phase.target : nx <= phase.target);
        xRef.current = arrived ? phase.target : nx;
        setX(xRef.current);
        if (arrived) {
          window.clearInterval(id);
          setPhase({ kind: "hold", clip: phase.clip, holdMs: phase.holdMs });
        }
      }, 110);
      return () => window.clearInterval(id);
    }
    const t = window.setTimeout(() => {
      const l = latest.current;
      const s = planStroll(Math.random, l.set, xRef.current, phase.clip.id, l.cell, l.areaW, l.wander);
      setPhase(
        l.wander && s.x !== xRef.current
          ? { kind: "walk", clip: s.clip, target: s.x, holdMs: s.holdMs }
          : { kind: "hold", clip: s.clip, holdMs: s.holdMs },
      );
    }, phase.holdMs);
    return () => window.clearTimeout(t);
  }, [phase]);

  const walking = phase.kind === "walk";
  const shown = walking ? WALK : phase.clip;
  // Wandering: anchor on Clawd's body centre. In place: centre the clip.
  const left = wander ? x - shown.ax * cell : (areaW - shown.w * cell) / 2;
  const facingLeft = walking && phase.target < x;
  return (
    <div className="relative shrink-0" style={{ width: areaW, height: CLAWD_BOX_H }}>
      <div className="absolute bottom-0" style={{ left: 0, transform: `translateX(${left}px)` }}>
        <ClawdView clip={shown} flip={facingLeft} />
      </div>
    </div>
  );
}
