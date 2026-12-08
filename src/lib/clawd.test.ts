import assert from "node:assert/strict";
import { test } from "node:test";
import { CLAWD_CLIPS } from "./clawdCatalog.ts";
import {
  CLAWD_BOX_H,
  clawdCellPx,
  clip,
  clipSize,
  clipsIn,
  DEFAULT_WORK,
  fitRange,
  holdMs,
  idleSet,
  planStroll,
  seeded,
  WALK,
  walkSpeed,
  WORK_STATES,
  workClip,
  workStateOf,
} from "./clawd.ts";

test("catalog: unique ids, every state has choices, defaults are valid", () => {
  assert.equal(new Set(CLAWD_CLIPS.map((c) => c.id)).size, CLAWD_CLIPS.length);
  assert.ok(clipsIn("idle").length >= 6);
  for (const s of WORK_STATES) {
    assert.ok(clipsIn(s).length >= 4, `${s} has choices`);
    assert.equal(clip(DEFAULT_WORK[s])?.group, s);
  }
  for (const c of CLAWD_CLIPS) {
    assert.ok(c.w <= 40 && c.h <= 40 && c.ax > 0 && c.ax < c.w && c.ms > 0, c.id);
    assert.ok(c.name.en && c.name["zh-CN"], c.id);
  }
  assert.equal(WALK.group, "walk");
});

test("idle set and working set fall back sensibly", () => {
  assert.deepEqual(idleSet(["tea", "laptop", "nope", "doze"]).map((c) => c.id), ["tea", "doze"]);
  assert.equal(idleSet([]).length, clipsIn("idle").length);
  assert.equal(idleSet(["laptop"]).length, clipsIn("idle").length, "a work clip is not an idle clip");
  assert.equal(workClip("running", { running: "keyboard_smash" }).id, "keyboard_smash");
  assert.equal(workClip("running", { running: "dizzy" }).id, "laptop", "clip from another state is rejected");
  assert.equal(workClip("error", undefined).id, "dizzy");
  assert.equal(workStateOf("typing"), "running");
  assert.equal(workStateOf("thinking"), "thinking");
});

test("pixel snapping: whole physical pixels per art pixel at every display scale", () => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    const c = clawdCellPx(dpr);
    const phys = c * dpr;
    assert.ok(Math.abs(phys - Math.round(phys)) < 1e-9 && phys >= 1, `dpr ${dpr}`);
    for (const k of CLAWD_CLIPS) assert.ok(clipSize(k, c).boxH <= CLAWD_BOX_H);
  }
  assert.equal(clawdCellPx(1.5) * 1.5, 2);
  assert.equal(clawdCellPx(NaN), 1);
});

test("stroll: every step fits, moves away, never repeats a clip, walks at foot speed", () => {
  const c = clawdCellPx(1.5);
  const areaW = 264;
  const rand = seeded(42);
  const set = idleSet([]);
  let x = areaW / 2;
  let last: string | null = null;
  for (let i = 0; i < 500; i++) {
    const s = planStroll(rand, set, x, last, c, areaW, true);
    const [a0, a1] = fitRange(s.clip, c, areaW);
    const [w0, w1] = fitRange(WALK, c, areaW);
    assert.ok(s.x >= Math.max(a0, w0) - 0.5 && s.x <= Math.min(a1, w1) + 0.5, `${s.clip.id} at ${s.x}`);
    assert.notEqual(s.clip.id, last);
    if (Math.abs(s.x - x) > 0) {
      assert.ok(Math.abs(Math.abs(s.x - x) / (s.walkMs / 1000) - walkSpeed(c)) < 2, "speed matches the walk cycle");
    }
    assert.ok(s.holdMs >= 2500 && s.holdMs <= 9000);
    x = s.x;
    last = s.clip.id;
  }
});

test("stroll: mostly travels at least 40 px; in place when not wandering", () => {
  const c = clawdCellPx(1.5);
  const rand = seeded(7);
  let x = 132;
  let far = 0;
  for (let i = 0; i < 200; i++) {
    const s = planStroll(rand, idleSet([]), x, null, c, 264, true);
    if (Math.abs(s.x - x) >= 39.5) far++;
    x = s.x;
  }
  assert.ok(far >= 190, `${far}/200 steps travel >= 40 px`);
  const s = planStroll(seeded(1), idleSet(["tea"]), 50, "tea", c, 100, false);
  assert.deepEqual([s.clip.id, s.x, s.walkMs], ["tea", 50, 0], "single clip repeats; centred; no walking");
  assert.equal(holdMs(clip("spinner")!), Math.ceil(4500 / 720) * 720);
});
