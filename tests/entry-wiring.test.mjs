import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function source(path) {
  return readFileSync(new URL("../app/" + path, import.meta.url), "utf8");
}

// Source contracts only. Do not load the app, panel implementation or services.
const sections = ["prices", "days", "footer", "email"];
const routes = source("routes.ts");
const shell = source("components/editor/shell.tsx");
const menu = source("components/editor/page-panels.tsx");

test("Studio has a default edit destination and preserves deep links", () => {
  const studio = routes.slice(routes.search(/route\(\s*["']studio["']/));
  const index = studio.match(
    /index\(\s*["'](routes\/studio\/[\w/-]+\.tsx?)["']/,
  );
  assert.ok(index, "Studio index route");
  const entry = source(index[1]);
  assert.match(entry, /\bwithOwner\b/);
  assert.match(
    entry,
    /(?:redirect\w*\s*\(|<Navigate\b|navigate\s*\()[^;]{0,150}["'`](?:\/studio\/|\.\/)?edit\b/,
  );
  for (const path of [
    "edit",
    "overview",
    "recognition/:id",
    "commissions",
    "services/terms",
    "media",
  ]) {
    assert.match(studio, new RegExp("route\\(\\s*[\"']" + path + "[\"']"));
  }
});

test("drawer names include the four business sections and existing award routes", () => {
  const context = source("components/editor/context.tsx");
  const list = context.match(/\bPANELS\s*[^=]*=\s*\[([^\]]*)\]/)?.[1];
  assert.ok(list, "PANELS");
  const names = Array.from(
    list.matchAll(/["']([^"']+)["']/g),
    (match) => match[1],
  );
  for (const name of [...sections, "recognition", "recognitions", "more"]) {
    assert.equal(names.filter((value) => value === name).length, 1, name);
  }
});

test("More opens business sections in the editor and keeps case access", () => {
  const actions = shell.slice(
    shell.indexOf("<Menu"),
    shell.indexOf("/>", shell.indexOf("<Menu")),
  );
  for (const name of sections) {
    assert.match(
      actions,
      new RegExp('go\\(\\s*\\{\\s*name:\\s*"' + name + '"'),
    );
  }
  assert.match(menu, /target="_blank"/);
  assert.match(shell, /store\.recover\(\)/);
  assert.match(menu + shell, /\/studio\/overview\b/);
  assert.match(menu + shell, /\/studio\/commissions\b/);
});

test("the drawer renders BusinessPanel with a section for every business name", () => {
  assert.match(
    shell,
    /import\s*\{[^}]*\bBusinessPanel\b[^}]*\}\s*from\s*["'][^"']*business-panel["']/,
  );
  const rendered = [
    ...shell.matchAll(
      /<BusinessPanel\b[^>]*\bsection\s*=\s*(?:\{\s*)?([\w.]+|["'][^"']+["'])/g,
    ),
  ];
  assert.ok(rendered.length, "BusinessPanel section prop");
  for (const name of sections) {
    assert.match(shell, new RegExp("\\b" + name + "\\b"));
    assert.ok(
      rendered.some(
        ([, value]) => !/^["']/.test(value) || value.slice(1, -1) === name,
      ),
      name,
    );
  }
});

test("page editing exposes price, process and footer targets without the old More fallback", () => {
  const services = source("components/deck/services.tsx");
  const footer = source("components/deck/shell.tsx");
  const frame = source("components/editor/frame-layer.tsx");
  assert.match(frame, /\.days\b/);
  assert.match(frame, /["'](?:link:)?days["']/);
  for (const [code, name] of [
    [services, "prices"],
    [footer, "footer"],
  ]) {
    assert.match(
      code,
      new RegExp("\\bmark\\s*\\(\\s*[\"'](?:[\\w-]+:)*" + name + "[\"']"),
    );
  }
  assert.doesNotMatch(
    shell,
    /(?:===\s*["']prices["']|startsWith\(["']link:["']\))\s*\)\s*go\(\s*\{\s*name:\s*["']more["']/,
  );
});

test("overview shortcut stays in the old Studio without redirecting back", async () => {
  const { activeNavItem, GO_TO_SHORTCUTS } = await import(
    "../app/components/studio/shell/nav.ts"
  );
  assert.equal(GO_TO_SHORTCUTS.get("h"), "/studio/overview");
  assert.equal(activeNavItem("/studio/overview/")?.label, "總覽");
  assert.equal(activeNavItem("/studio/services/pricing")?.label, "價格");
  assert.equal(activeNavItem("/studio/edit"), null);
});
