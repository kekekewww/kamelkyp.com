import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../app/components/deck/home.css", import.meta.url),
  "utf8",
);

test("320px 英文服務按鍵的選中線位於兩行文字下方", { timeout: 2000 }, () => {
  const narrow = Array.from(
    css.matchAll(/@media\s*\(max-width:\s*374px\)\s*\{([\s\S]*?)^}/gm),
    (match) => match[1],
  ).join("\n");
  const height = narrow.match(
    /html\[lang="en"\] \.xbank \.key\s*\{\s*height:\s*(\d+)px/,
  );
  const padding = narrow.match(
    /html\[lang="en"\] \.xbank \.face\s*\{\s*padding-bottom:\s*(\d+)px/,
  );
  assert.ok(height && padding, "缺少窄螢幕英文服務按鍵的高度或底部留白");

  // 手機按鍵上下內距 3px、8px，文字 16px、行高 1.2，指示線高 4px、距底 5px。
  const faceHeight = Number(height[1]) - 3 - 8;
  const textBottom = (faceHeight - Number(padding[1]) + 2 * 16 * 1.2) / 2;
  const lineTop = faceHeight - 5 - 4;
  assert.ok(lineTop > textBottom, "選中線碰到第二行文字");
});
