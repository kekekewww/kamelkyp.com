import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";

const require = createRequire(import.meta.url);
const { buildSync } = require("esbuild");
const { createElement: h } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const bundle = buildSync({
  stdin: {
    contents:
      'export * from "./ui"; export { EditorContext } from "./context";',
    resolveDir: fileURLToPath(
      new URL("../app/components/editor/", import.meta.url),
    ),
  },
  bundle: true,
  platform: "node",
  packages: "external",
  jsx: "automatic",
  write: false,
});
const mod = {};
compileFunction(bundle.outputFiles[0].text, ["module", "require"])(
  mod,
  require,
);
const { playbackUndoNote, EditorContext, ItemFoot, ItemList } = mod.exports;

const on = {
  id: "test-track",
  title: { zh: "測試", en: "Test" },
  listed: true,
  source: "file",
  afterId: "test-audio",
  playable: true,
};
const off = { ...on, playable: false };
const live = (track) => ({ home: { tracks: [track] } });

test("復原關掉播放，已停的歌要再發布才能播", { timeout: 2000 }, () => {
  const note = playbackUndoNote([off], [on], live(off));
  assert.match(note, /發布.*才.*播/);
});

test("復原關掉播放，仍可播時不誤報已停", { timeout: 2000 }, () => {
  const note = playbackUndoNote([off], [on], live(on));
  assert.match(note, /訪客可能仍能播/);
  assert.doesNotMatch(note, /已停|停播了|不能播/);
});

test("復原打開播放，交代停播時間和已載入的例外", { timeout: 2000 }, () => {
  const note = playbackUndoNote([on], [off], live(on));
  assert.match(note, /還沒存好.*可能還能播/);
  assert.match(note, /存好後立即阻擋新的播放請求.*不用發布/);
  assert.match(note, /載入.*可能.*播/);
});

test("只改曲名或排序不顯示播放提示", { timeout: 2000 }, () => {
  const other = { ...off, id: "other-track" };
  const renamed = { ...on, title: { zh: "改名", en: "Renamed" } };
  assert.equal(playbackUndoNote([on, other], [other, renamed], live(on)), "");
  assert.equal(playbackUndoNote([on], [renamed], null), "");
});

test("清單沿用歌曲詳情的標記，面板依線上版本顯示播放狀態", {
  timeout: 2000,
}, () => {
  for (const [draft, released, detail, expected] of [
    [off, off, "已停播", "已停播"],
    [on, off, "發布後才能播", "發布後才能播"],
    [off, on, "", "未存好，可能仍可播"],
    [on, on, "", "訪客看得到"],
    [on, null, "", "只有我看得到"],
  ]) {
    const state = {
      site: live(draft),
      live: released && live(released),
      changes: [],
      incomplete: [],
    };
    const render = (child) =>
      renderToStaticMarkup(h(EditorContext, { value: { state } }, child));
    const row = render(
      h(ItemList, {
        collection: "tracks",
        items: [draft],
        detail: () => detail,
      }),
    );
    const foot = render(h(ItemFoot, { collection: "tracks", id: draft.id }));
    for (const html of [row, foot]) {
      assert.equal(html.split(expected).length, 2, html);
      if (expected !== "訪客看得到") assert.doesNotMatch(html, /訪客看得到/);
    }
  }
});
