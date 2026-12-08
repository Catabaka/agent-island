import assert from "node:assert/strict";
import { test } from "node:test";
import { computeHitRect, REVEAL_STRIP } from "./hitRect.ts";

const contains = (r: { x: number; y: number; width: number; height: number }, px: number, py: number) =>
  px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height;

test("region always reaches the top edge (cursor slammed to y=0)", () => {
  // Expanded capsule: 470 wide, 6 px below the top.
  const r = computeHitRect({ x: 85, y: 6, width: 470, height: 250 }, false);
  assert.equal(r.y, 0);
  assert.ok(contains(r, 320, 0));
  assert.ok(contains(r, 320, 255));
  assert.ok(!contains(r, 320, 260));
});

test("auto-hide: the reveal strip is never lost while the capsule animates", () => {
  const cursor = { x: 320 - REVEAL_STRIP.w / 2 + 3, y: 1 }; // left end of the strip, top edge
  // Every intermediate size of the hidden -> expanded morph must keep the cursor inside.
  for (let t = 0; t <= 1; t += 0.05) {
    const w = 120 + (470 - 120) * t;
    const h = 6 + (250 - 6) * t;
    const r = computeHitRect({ x: 320 - w / 2, y: 4 + 2 * t, width: w, height: h }, true);
    assert.ok(contains(r, cursor.x, cursor.y), `lost the cursor at t=${t.toFixed(2)}`);
  }
});

test("auto-hide off: no extra strip, only the capsule column", () => {
  const r = computeHitRect({ x: 256, y: 6, width: 128, height: 34 }, false);
  assert.deepEqual(r, { x: 256, y: 0, width: 128, height: 40 });
});
