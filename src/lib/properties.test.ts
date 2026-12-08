// Property tests for the UI's pure logic: one per bug fixed so far, plus
// the invariants in docs/INVARIANTS.md. Cases come from a seeded PRNG; a
// failure names the seed (replay with PROP_SEED=<n>, more cases with PROP_CASES).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CONTROL_CHAR, cleanText, charCount, KAOMOJI, kaomojiAt, WS_CHAR } from "./appearance.ts";
import {
  CLAWD_BOX_H,
  clawdCellPx,
  clip,
  clipSize,
  fitRange,
  idleAreaW,
  idleSet,
  planStroll,
  seeded,
  WALK,
  WORK_STATES,
  workClip,
} from "./clawd.ts";
import { CLAWD_CLIPS } from "./clawdCatalog.ts";
import { computeHitRect, REVEAL_STRIP, type Rect } from "./hitRect.ts";

type Rand = () => number;

function check(name: string, n: number, prop: (r: Rand, seed: number) => void) {
  const fixed = process.env.PROP_SEED;
  const seeds = fixed ? [Number(fixed)] : Array.from({ length: Number(process.env.PROP_CASES ?? n) }, (_, i) => i);
  for (const seed of seeds) {
    try {
      prop(seeded(seed * 7919 + 1), seed);
    } catch (e) {
      throw new Error(`property ${name} failed for PROP_SEED=${seed}: ${(e as Error).message}`);
    }
  }
}

const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const NASTY = [
  ..."aZ0 _-/.…你搬✨🔥ω･",
  "🧑‍💻",
  "́",
  ..."\t\n\r\u000b\u000c\u0085        　﻿᠎​",
  ..."\u0000\u0007\u001f\u007f\u009f�",
  "\u{10ffff}",
];
function nastyString(r: Rand, maxLen: number): string {
  let s = "";
  for (let i = int(r, 0, maxLen); i > 0; i--) {
    if (r() < 0.1) {
      let cp = int(r, 0, 0x10ffff);
      if (cp >= 0xd800 && cp <= 0xdfff) cp = 0x41;
      s += String.fromCodePoint(cp);
    } else s += pick(r, NASTY);
  }
  return s;
}

// ---- text ---------------------------------------------------------------------

const shared = JSON.parse(readFileSync(new URL("./whitespace.json", import.meta.url), "utf8")) as {
  whiteSpace: number[];
  controlRanges: [number, number][];
};

test("whitespace/control classes equal the shared table for every code point (exhaustive)", () => {
  const ws = new Set(shared.whiteSpace);
  const isCtrl = (cp: number) => shared.controlRanges.some(([a, b]) => cp >= a && cp <= b);
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue; // not scalar values; Rust has no such char
    const ch = String.fromCodePoint(cp);
    if (WS_CHAR.test(ch) !== ws.has(cp)) assert.fail(`whitespace mismatch at U+${cp.toString(16)}`);
    if (CONTROL_CHAR.test(ch) !== isCtrl(cp)) assert.fail(`control mismatch at U+${cp.toString(16)}`);
  }
});

test("cleanText agrees with Rust's clean_text on the shared corpus", () => {
  const corpus = JSON.parse(readFileSync(new URL("./clean_text_cases.json", import.meta.url), "utf8")) as {
    cases: { input: string; max: number; expected: string }[];
  };
  assert.ok(corpus.cases.length >= 100);
  for (const c of corpus.cases) assert.equal(cleanText(c.input, c.max), c.expected, JSON.stringify(c.input));
});

// Bugs: emoji split by a UTF-16 cap; a trailing space surviving the cut; JS
// \s treating U+FEFF as whitespace while Rust didn't.
test("cleanText: capped, clean, idempotent; typing then blurring equals cleaning once", () => {
  check("cleanText", 3000, (r) => {
    const v = nastyString(r, 80);
    const max = int(r, 0, 44);
    const out = cleanText(v, max);
    const cps = Array.from(out);
    assert.ok(cps.length <= max, `${JSON.stringify(out)} > ${max}`);
    assert.ok(!cps.some((c) => CONTROL_CHAR.test(c)), "control char");
    assert.ok(!cps.some((c) => c !== " " && WS_CHAR.test(c)), "odd whitespace");
    assert.ok(!out.startsWith(" ") && !out.endsWith(" ") && !out.includes("  "), JSON.stringify(out));
    assert.equal(cleanText(out, max), out, "idempotent");
    const typing = cleanText(v, max, false);
    assert.ok(charCount(typing) <= max);
    assert.equal(cleanText(typing, max), out, "draft then final == final");
    assert.ok(!/[\ud800-\udbff]$/.test(out), "lone high surrogate at the end");
  });
});

// Counterexample found by this suite: kaomojiAt(NaN, ...) and negative clocks
// indexed outside the array and rendered "undefined".
test("kaomojiAt is total: always one of the presets", () => {
  const weird = [NaN, Infinity, -Infinity, -1, -1e300, 1e300, 0.5, -0.5, 2 ** 53, -(2 ** 53)];
  check("kaomojiAt", 3000, (r) => {
    const index = r() < 0.3 ? pick(r, weird) : int(r, -1e6, 1e6);
    const now = r() < 0.3 ? pick(r, weird) : int(r, -1e13, 1e13);
    assert.ok(KAOMOJI.includes(kaomojiAt(index, r() < 0.5, now) as (typeof KAOMOJI)[number]), `${index}, ${now}`);
  });
});

// ---- hit region (auto-hide jitter) ------------------------------------------------

const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;

// Bug: hovering the reveal strip expanded the island, the region shrank to the
// still-small capsule and the island collapsed again, forever. For any morph
// from the hidden sliver to any expanded size (overshooting springs included),
// a cursor anywhere on the strip stays inside every intermediate region.
test("hit region never loses a cursor on the reveal strip during any morph", () => {
  check("hitRect_morph", 2000, (r) => {
    const winW = 640;
    const [w0, h0] = [int(r, 60, 200), int(r, 2, 8)];
    const [w1, h1] = [int(r, 120, 600), int(r, 30, 600)];
    const cursor = { x: winW / 2 + (r() - 0.5) * REVEAL_STRIP.w, y: r() * REVEAL_STRIP.h };
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const k = 1 - Math.exp(-6 * t) * Math.cos(8 * r() * t); // springy, may overshoot
      const w = Math.max(1, w0 + (w1 - w0) * k);
      const h = Math.max(1, h0 + (h1 - h0) * k);
      const shell = { x: (winW - w) / 2, y: int(r, 0, 8), width: w, height: h };
      const region = computeHitRect(shell, true);
      assert.ok(inside(region, cursor.x, cursor.y), `lost cursor at t=${t}`);
    }
  });
});

test("hit region: starts at y=0, always covers the capsule, strip only with auto-hide", () => {
  check("hitRect", 3000, (r) => {
    const shell = { x: int(r, -20, 500), y: int(r, 0, 20), width: int(r, 0, 640), height: int(r, 0, 700) };
    const autoHide = r() < 0.5;
    const h = computeHitRect(shell, autoHide);
    assert.equal(h.y, 0);
    assert.ok(h.x <= shell.x && h.x + h.width >= shell.x + shell.width && h.height >= shell.y + shell.height);
    if (autoHide) {
      const cx = shell.x + shell.width / 2;
      assert.ok(h.x <= cx - REVEAL_STRIP.w / 2 && h.x + h.width >= cx + REVEAL_STRIP.w / 2 && h.height >= REVEAL_STRIP.h);
    } else {
      assert.deepEqual(h, { x: shell.x, y: 0, width: shell.width, height: shell.y + shell.height });
    }
  });
});

// ---- Clawd ------------------------------------------------------------------------

// Bug: Clawd looked blurry/uneven at fractional scales. At any display scale
// every art pixel covers a whole number (>= 1) of physical pixels.
test("pixel snapping holds for every display scale", () => {
  check("clawdCellPx", 5000, (r) => {
    const dpr = r() < 0.05 ? pick(r, [0, -1, NaN, Infinity]) : 0.25 + r() * 7.75;
    const c = clawdCellPx(dpr);
    const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
    const phys = c * d;
    assert.ok(phys >= 1 - 1e-9 && Math.abs(phys - Math.round(phys)) < 1e-6, `dpr ${dpr}: ${phys}`);
    for (const k of CLAWD_CLIPS) assert.ok(clipSize(k, c).boxH <= CLAWD_BOX_H + 1e-9);
  });
});

const IDS = [...CLAWD_CLIPS.map((c) => c.id), "", "nope", "Tea", "../x", "walk"];

test("idle and work sets: never empty, right group, no duplicates", () => {
  check("clawd_sets", 3000, (r) => {
    const ids = Array.from({ length: int(r, 0, 12) }, () => pick(r, IDS));
    const set = idleSet(r() < 0.1 ? undefined : ids);
    assert.ok(set.length > 0 && set.every((c) => c.group === "idle"));
    assert.equal(new Set(set.map((c) => c.id)).size, set.length, "duplicate clip");
    const state = pick(r, WORK_STATES);
    const work = Object.fromEntries(WORK_STATES.map((s) => [s, pick(r, IDS)]));
    assert.equal(workClip(state, r() < 0.1 ? undefined : work).group, state);
  });
});

// Stroll invariants for any idle set, display scale, seed and history: the
// pick is from the set, never the previous clip when there is a choice,
// Clawd and the walker fit in the area, and the timing is sane.
test("stroll planner invariants under random sets, scales and histories", () => {
  check("planStroll", 400, (r, seed) => {
    const cell = clawdCellPx(pick(r, [1, 1.25, 1.5, 1.75, 2, 2.25, 3]));
    const set = idleSet(Array.from({ length: int(r, 0, 8) }, () => pick(r, IDS)));
    const wander = r() < 0.8;
    const areaW = idleAreaW(set, cell, wander);
    const rand = seeded(seed + 1000);
    let x = areaW / 2;
    let last: string | null = null;
    for (let i = 0; i < 60; i++) {
      const s = planStroll(rand, set, x, last, cell, areaW, wander);
      assert.ok(set.includes(s.clip), "pick outside the set");
      if (set.length > 1) assert.notEqual(s.clip.id, last, "same clip twice");
      assert.ok(s.holdMs >= 2500 && s.holdMs <= 9000 && s.walkMs >= 0);
      if (wander) {
        const [a0, a1] = fitRange(s.clip, cell, areaW);
        const [w0, w1] = fitRange(WALK, cell, areaW);
        assert.ok(s.x >= Math.max(a0, w0) - 0.5 && s.x <= Math.min(a1, w1) + 0.5, `${s.clip.id} at ${s.x}`);
      } else {
        assert.equal(s.walkMs, 0);
        assert.ok(s.clip.w * cell <= areaW + 1e-9, "in-place clip wider than the area");
      }
      x = s.x;
      last = s.clip.id;
    }
  });
  assert.ok(clip("walk"));
});
