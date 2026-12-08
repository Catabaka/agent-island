// Clawd behaviour, pure and unit-tested (clawd.test.ts). Rendering lives in
// components/Clawd.tsx.
//
// Idle: Clawd walks to a random spot inside the capsule, plays one of the idle
// clips there for a few seconds, then walks on (or, with wandering off, plays
// the idle clips in place one after another).
// Working: one clip per agent state, each chosen by the user.

import { CLAWD_CLIPS, type ClawdClip, type ClawdGroup } from "./clawdCatalog.ts";
import type { MascotState } from "./appearance.ts";

export type WorkState = "running" | "thinking" | "waiting" | "done" | "error";
export const WORK_STATES: readonly WorkState[] = ["running", "thinking", "waiting", "done", "error"];

export type ClawdWorkSet = Record<WorkState, string>;

export const DEFAULT_WORK: ClawdWorkSet = {
  running: "laptop",
  thinking: "desk_think",
  waiting: "hourglass",
  done: "happy_skip",
  error: "dizzy",
};

const BY_ID = new Map(CLAWD_CLIPS.map((c) => [c.id, c]));

export function clip(id: string): ClawdClip | undefined {
  return BY_ID.get(id);
}

export function clipsIn(group: ClawdGroup): ClawdClip[] {
  return CLAWD_CLIPS.filter((c) => c.group === group);
}

export const WALK = BY_ID.get("walk")!;

/**
 * The user's idle set, keeping only known idle clips (each once, in order);
 * empty or invalid -> all idle clips. Never empty, so planStroll always has a pick.
 */
export function idleSet(ids: readonly string[] | undefined): ClawdClip[] {
  const picked = [...new Set(ids ?? [])].map((id) => BY_ID.get(id)).filter((c): c is ClawdClip => c?.group === "idle");
  return picked.length ? picked : clipsIn("idle");
}

/** The clip for an agent state, honouring the user's choice when it is valid for that state. */
export function workClip(state: WorkState, work: Partial<ClawdWorkSet> | undefined): ClawdClip {
  const c = BY_ID.get(work?.[state] ?? "");
  return c && c.group === state ? c : BY_ID.get(DEFAULT_WORK[state])!;
}

export function workStateOf(m: MascotState): WorkState {
  return m === "typing" ? "running" : m;
}

// ---- sizes ------------------------------------------------------------------

/** Target size of one art pixel in CSS px (before snapping to the screen grid). */
export const CLAWD_TARGET_CELL_PX = 1.34;
/** Visible clip height (CSS px); taller clips lose their top (floating Zzz, symbols). */
export const CLAWD_BOX_H = 36;

/**
 * CSS px per art pixel such that every art pixel covers a whole number of
 * physical pixels: crisp at any display scale (150 % -> 2 px per art pixel).
 */
export function clawdCellPx(dpr: number): number {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return Math.max(1, Math.floor(CLAWD_TARGET_CELL_PX * d + 1e-6)) / d;
}

export function clipSize(c: ClawdClip, cellPx: number, boxH = CLAWD_BOX_H) {
  return { w: c.w * cellPx, h: c.h * cellPx, boxH: Math.min(c.h * cellPx, boxH) };
}

// ---- strolling ----------------------------------------------------------------

/** Walking speed: the walk clip steps 2 art px per 110 ms frame, so feet don't slide. */
export function walkSpeed(cellPx: number): number {
  return (2 / 0.11) * cellPx; // CSS px per second
}

/** Body-centre x range where a clip fits entirely inside an area `areaW` wide. */
export function fitRange(c: ClawdClip, cellPx: number, areaW: number): [number, number] {
  return [c.ax * cellPx, areaW - (c.w - c.ax) * cellPx];
}

/** How long an idle clip plays: whole loops, about 4.5–9 s. */
export function holdMs(c: ClawdClip): number {
  const loops = Math.max(1, Math.ceil(4500 / c.ms));
  return Math.min(Math.max(loops * c.ms, 2500), 9000);
}

export interface StrollStep {
  clip: ClawdClip;
  /** Body centre where the clip plays (CSS px from the area's left edge). */
  x: number;
  /** Walking time to get there; 0 when not wandering. */
  walkMs: number;
  holdMs: number;
}

/**
 * Picks the next idle clip (never the same one twice in a row when there is a
 * choice) and a spot for it at least `minDist` away where both the walker
 * and the clip fit.
 */
export function planStroll(
  rand: () => number,
  set: readonly ClawdClip[],
  fromX: number,
  lastId: string | null,
  cellPx: number,
  areaW: number,
  wander: boolean,
  minDist = 40,
): StrollStep {
  const pool = set.length > 1 ? set.filter((c) => c.id !== lastId) : set;
  const c = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  if (!wander) return { clip: c, x: areaW / 2, walkMs: 0, holdMs: holdMs(c) };

  const [a0, a1] = fitRange(c, cellPx, areaW);
  const [w0, w1] = fitRange(WALK, cellPx, areaW);
  const lo = Math.max(a0, w0);
  const hi = Math.max(lo, Math.min(a1, w1));
  // Prefer spots at least minDist away; fall back to anywhere that fits.
  const far = [
    [lo, Math.min(hi, fromX - minDist)],
    [Math.max(lo, fromX + minDist), hi],
  ].filter(([s, e]) => e >= s);
  let x: number;
  if (far.length) {
    const total = far.reduce((n, [s, e]) => n + (e - s), 0);
    let r = rand() * total;
    const seg = far.find(([s, e]) => (r -= e - s) <= 0) ?? far[far.length - 1];
    x = Math.min(seg[1], Math.max(seg[0], seg[1] + r));
  } else {
    x = lo + rand() * (hi - lo);
  }
  x = Math.round(x);
  return { clip: c, x, walkMs: Math.round((Math.abs(x - fromX) / walkSpeed(cellPx)) * 1000), holdMs: holdMs(c) };
}

/** Small deterministic PRNG (mulberry32) for tests and reproducible runs. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Width of the idle capsule's Clawd area. */
export function idleAreaW(set: readonly ClawdClip[], cellPx: number, wander: boolean): number {
  if (wander) return 264;
  return Math.ceil(Math.max(...set.map((c) => c.w)) * cellPx);
}
