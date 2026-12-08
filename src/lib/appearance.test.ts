import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTIVE_TEXT_MAX,
  asIdleStyle,
  idleHeight,
  asIndicator,
  charCount,
  cleanText,
  idleWidth,
  KAOMOJI,
  KAOMOJI_ROTATE_S,
  kaomojiAt,
  mascotState,
} from "./appearance.ts";

test("unknown modes fall back to the defaults", () => {
  assert.equal(asIdleStyle("kaomoji"), "kaomoji");
  assert.equal(asIdleStyle("clawd"), "clawd");
  assert.equal(asIdleStyle("gif"), "dots");
  assert.equal(asIdleStyle(undefined), "dots");
  assert.equal(asIndicator("clawd"), "clawd");
  assert.equal(asIndicator("mascot"), "mascot");
  assert.equal(asIndicator(""), "waveform");
});

test("kaomoji: fixed pick wraps, rotation advances every slot", () => {
  assert.equal(kaomojiAt(0, false, 123_456), KAOMOJI[0]);
  assert.equal(kaomojiAt(KAOMOJI.length + 2, false, 0), KAOMOJI[2]);
  assert.equal(kaomojiAt(-1, false, 0), KAOMOJI[KAOMOJI.length - 1]);
  const slot = KAOMOJI_ROTATE_S * 1000;
  assert.equal(kaomojiAt(1, true, 0), KAOMOJI[1]);
  assert.equal(kaomojiAt(1, true, slot - 1), KAOMOJI[1]);
  assert.equal(kaomojiAt(1, true, slot), KAOMOJI[2]);
  assert.equal(kaomojiAt(1, true, slot * KAOMOJI.length), KAOMOJI[1]);
});

test("cleanText matches the Rust rules and never splits an emoji", () => {
  assert.equal(cleanText("  Stay\n  hungry \t✨ ", 40), "Stay hungry ✨");
  assert.equal(cleanText("a\u0007b", 40), "a b");
  assert.equal(cleanText("Cooking ", 40, false), "Cooking ", "a trailing space survives while typing");
  const capped = cleanText("🔥".repeat(30), ACTIVE_TEXT_MAX); // astral: 2 UTF-16 units each
  assert.equal(charCount(capped), ACTIVE_TEXT_MAX);
  assert.equal(capped, "🔥".repeat(ACTIVE_TEXT_MAX));
  assert.equal(charCount("🧑‍💻ok"), 5, "counts code points like Rust's chars()");
});

test("mascot follows status and action", () => {
  assert.equal(mascotState("running", "Bash · cargo test"), "typing");
  assert.equal(mascotState("running", "Thinking"), "thinking");
  assert.equal(mascotState("waiting", "Thinking"), "waiting");
  assert.equal(mascotState("done"), "done");
  assert.equal(mascotState("error"), "error");
});

test("idle capsule width adapts to content within bounds", () => {
  assert.equal(idleWidth("dots", 500), 132);
  assert.equal(idleWidth("kaomoji", 60), 132);
  assert.equal(idleWidth("kaomoji", 100), 136);
  assert.equal(idleWidth("text", 1000), 360);
});

test("idle height: Clawd needs the full 40 px", () => {
  assert.equal(idleHeight("clawd"), 40);
  assert.equal(idleHeight("dots"), 34);
});
