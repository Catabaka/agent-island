// Run with `npm test` (Node's built-in runner + TypeScript type stripping).
import assert from "node:assert/strict";
import { test } from "node:test";
import en from "./en.ts";
import zhCN from "./zh-CN.ts";
import { formatAgo, matchLang, nextLang, resolveLang, translateAction, translateSourceDetail } from "./core.ts";

test("matchLang maps tags", () => {
  assert.equal(matchLang("zh-CN"), "zh-CN");
  assert.equal(matchLang("zh_Hans_CN"), "zh-CN");
  assert.equal(matchLang("zh-TW"), "zh-CN");
  assert.equal(matchLang("en-GB"), "en");
  assert.equal(matchLang("ja"), null);
  assert.equal(matchLang(undefined), null);
});

test("resolveLang: explicit beats system, auto follows system", () => {
  assert.equal(resolveLang("en", "zh-CN"), "en");
  assert.equal(resolveLang("zh-CN", "en-US"), "zh-CN");
  assert.equal(resolveLang("auto", "zh-CN"), "zh-CN");
  assert.equal(resolveLang("auto", "en-US"), "en");
  assert.equal(nextLang("en"), "zh-CN");
  assert.equal(nextLang("zh-CN"), "en");
});

test("translateAction keeps tool names and commands, translates labels", () => {
  assert.equal(translateAction("Thinking", zhCN), "思考中");
  assert.equal(translateAction("Command · cargo test", zhCN), "命令 · cargo test");
  assert.equal(translateAction("running · step 12", zhCN), "运行中 · 第 12 步");
  assert.equal(translateAction("finishing · step 3", zhCN), "收尾中 · 第 3 步");
  assert.equal(translateAction("queued · claudeAgent", zhCN), "排队中 · claudeAgent");
  assert.equal(translateAction("Bash · Run the test suite", zhCN), "Bash · Run the test suite");
  assert.equal(translateAction("exec_command · cargo build", zhCN), "exec_command · cargo build");
  // A detail that merely looks like a label is not translated.
  assert.equal(translateAction("Bash · Thinking", zhCN), "Bash · Thinking");
  assert.equal(translateAction("Claude needs your permission", zhCN), "Claude needs your permission");
  // English is the identity.
  assert.equal(translateAction("running · step 12", en), "running · step 12");
  assert.equal(translateAction("", zhCN), "");
});

test("every action token the backend emits has a Chinese translation", () => {
  // Keep in sync with the Rust collectors (sources/*.rs, webhook.rs, aggregator.rs).
  const tokens = [
    "Thinking", "Writing", "Done", "Finished", "Interrupted", "Error", "Running",
    "Retrying", "Cancelled",
    "Waiting for approval", "Waiting for input", "Waiting for you",
    "Command", "Edit", "Tool", "Subagent",
    "queued", "preparing", "starting", "failed", "cancelled", "interrupted",
    "running", "finishing",
  ];
  for (const k of tokens) assert.ok(zhCN.actions[k], `missing zh-CN action: ${k}`);
});

test("formatAgo and source details", () => {
  assert.equal(formatAgo(2_000, zhCN), "刚刚");
  assert.equal(formatAgo(42_000, zhCN), "42 秒前");
  assert.equal(formatAgo(185_000, zhCN), "3 分钟前");
  assert.equal(formatAgo(42_000, en), "42s ago");
  assert.equal(translateSourceDetail("2 active", zhCN), "2 个活跃");
  assert.equal(translateSourceDetail("D:/x not found", zhCN), "D:/x not found");
});

test("dictionaries have identical keys", () => {
  const keys = (o: object) => Object.keys(o).sort();
  assert.deepEqual(keys(zhCN), keys(en));
  assert.deepEqual(keys(zhCN.status), keys(en.status));
  assert.deepEqual(keys(zhCN.demoTitles), keys(en.demoTitles));
});
