import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const editor = new URL("../app/components/editor/", import.meta.url);
const shell = readFileSync(new URL("shell.tsx", editor), "utf8");
const css = readFileSync(new URL("editor.css", editor), "utf8");

test("發布入口接收分區狀態並保留總覽", { timeout: 2000 }, () => {
  const bar = shell.match(/<header className="k-bar">[\s\S]*?<\/header>/)?.[0];
  assert.match(bar, /<ReviewButton\b/);
  assert.match(shell, /from ["']\.\/business-status["']/);
  const review = shell.match(/function ReviewButton\b[\s\S]*?^}/m)?.[0];
  assert.match(review, /usePendingBusiness\(\)/);
  assert.match(review, /pending\.length/);
  assert.match(review, /待發布/);
  assert.match(review, /都發布了/);
  assert.match(review, /onClick=\{[^}]*review/i);
});

test("面板內有獨立復原鍵，沿用復原操作與可用狀態", { timeout: 2000 }, () => {
  const head = shell.match(
    /<header className="k-head">[\s\S]*?<\/header>/,
  )?.[0];
  const undo = head
    ?.match(/<button\b[\s\S]*?<\/button>/g)
    ?.find((button) => button.includes("k-panel-undo"));
  assert.match(undo, /onClick=\{undo\}/);
  assert.match(undo, /disabled=\{!state\.undo\}/);
  assert.match(undo, /復原/);
});

test("底部操作保留文字，手機不套用中寬螢幕的隱藏規則", {
  timeout: 2000,
}, () => {
  const actions = shell.match(/className="k-acts"[\s\S]*?<\/header>/)?.[0];
  assert.match(actions, />\s*我要…\s*</);
  assert.match(actions, />\s*看網站\s*</);
  for (const block of css.split("@media").slice(1)) {
    if (/\.k-acts \.dark span\s*\{[^}]*clip-path/.test(block)) {
      assert.match(block.split("{")[0], /min-width:\s*900px/);
    }
  }
});

test("頁面、語言與面板分段鍵至少高 44px", { timeout: 2000 }, () => {
  for (const selector of [".k-seg button", ".k-choice label > span"]) {
    const heights = css
      .split(selector)
      .slice(1)
      .map(
        (part) =>
          part.match(/^(?:,[^{]*)?\s*\{[^}]*?min-height:\s*(\d+)px/)?.[1],
      )
      .filter(Boolean);
    assert.ok(Number(heights.at(-1)) >= 44, selector);
  }
});

test("選單打開時隱藏提示，避免蓋住操作項目", { timeout: 2000 }, () => {
  assert.match(
    css,
    /:has\([^)]*\[role=["']?menu["']?\][^)]*\)\s+\.k-toast\s*\{[^}]*(visibility:\s*hidden|display:\s*none)/,
  );
});

test("價格與天數共用標題並保留各自分區", { timeout: 2000 }, () => {
  assert.match(shell, /prices:\s*\[\s*["']價格與天數["']/);
  assert.match(shell, /days:\s*\[\s*["']價格與天數["']/);
  assert.match(
    shell,
    /prices:\s*\(\)\s*=>\s*<BusinessPanel\s+section="prices"/,
  );
  assert.match(shell, /days:\s*\(\)\s*=>\s*<BusinessPanel\s+section="days"/);
});
