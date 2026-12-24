// @ts-expect-error Node types are not installed; Vitest runs in Node.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(file: string): string {
  return readFileSync(
    new URL(`../../app/styles/studio/${file}`, import.meta.url),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Splits a stylesheet into the bodies of one media query and the rest. */
function split(css: string, query: RegExp) {
  const blocks: string[] = [];
  let top = "";
  let last = 0;
  for (const match of css.matchAll(/@media([^{]*)\{/g)) {
    const open = match.index + match[0].length;
    let end = open;
    for (let depth = 1; end < css.length && depth > 0; end++) {
      if (css[end] === "{") depth++;
      if (css[end] === "}") depth--;
    }
    top += css.slice(last, match.index);
    last = end;
    if (query.test(match[1])) blocks.push(css.slice(open, end - 1));
  }
  return { blocks, top: top + css.slice(last) };
}

/** One entry per selector of every rule. */
function rules(css: string) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, group, body]) =>
    group.split(",").map((selector) => ({ selector: selector.trim(), body })),
  );
}

/** The class the selector styles is the one in its last compound. */
function targets(selector: string, name: string) {
  const bare = selector.replace(/:(not|has)\([^)]*\)/g, "");
  const subject =
    bare
      .trim()
      .split(/[\s>+~]+/)
      .at(-1) ?? "";
  return new RegExp(`\\.${name}(?![\\w-])`).test(subject);
}

function declarations(list: ReturnType<typeof rules>, name: string) {
  return list
    .filter(({ selector }) => targets(selector, name))
    .map(({ body }) => body)
    .join("\n");
}

const base = source("base.css");
const phone = /\(\s*max-width:\s*767px\s*\)/;
const block = split(base, phone)
  .blocks.filter((body) => /\.studio-row(?![\w-])/.test(body))
  .join("\n");
const mobile = rules(block);
const excludesProjects = /:not\(\s*\.projects-list\s+\*\s*\)/;

/** Rules for one element, ignoring the spacer-only handle rule. */
function layout(name: string) {
  return mobile.filter(
    ({ selector }) =>
      targets(selector, name) && !selector.includes("p3-handle-spacer"),
  );
}

describe("studio list rows on phones", () => {
  it("lets the row wrap", () => {
    expect(declarations(layout("studio-row"), "studio-row")).toMatch(
      /flex-wrap:\s*wrap\s*;/,
    );
  }, 2000);

  it("gives the handle its own line", () => {
    expect(
      declarations(layout("studio-row__handle"), "studio-row__handle"),
    ).toMatch(/flex-basis:\s*100%\s*;/);
  }, 2000);

  it("hides only the handle that holds a spacer", () => {
    const hidden = mobile.filter(({ body }) => /display:\s*none\b/.test(body));
    expect(hidden.length).toBeGreaterThan(0);
    for (const { selector } of hidden) {
      expect(targets(selector, "studio-row__handle")).toBe(true);
      expect(selector).toMatch(/:has\([^)]*\.p3-handle-spacer/);
    }
  }, 2000);

  it("spans the title and badges across the link", () => {
    for (const name of ["studio-row__title", "studio-row__badges"]) {
      expect(declarations(layout(name), name)).toMatch(
        /grid-column:\s*1\s*\/\s*-1\s*;/,
      );
    }
    expect(
      declarations(layout("studio-row__title"), "studio-row__title"),
    ).toMatch(/overflow-wrap:\s*anywhere\s*;/);
  }, 2000);

  it("leaves project rows to projects.css", () => {
    for (const name of [
      "studio-row",
      "studio-row__handle",
      "studio-row__title",
      "studio-row__badges",
    ]) {
      const found = layout(name);
      expect(found.length).toBeGreaterThan(0);
      for (const { selector } of found) {
        expect(selector).toMatch(excludesProjects);
      }
    }

    const projects = rules(
      split(
        source("projects.css"),
        /\(\s*max-width:\s*1023px\s*\)/,
      ).blocks.join("\n"),
    ).filter(({ selector }) => selector.includes(".projects-list"));
    expect(declarations(projects, "studio-row__link")).toMatch(
      /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s*;/,
    );
    for (const name of ["studio-row__title", "studio-row__badges"]) {
      expect(declarations(projects, name)).toMatch(
        /grid-column:\s*1\s*\/\s*-1\s*;/,
      );
    }
  }, 2000);

  it("keeps the visual order the same as the DOM", () => {
    expect(block).not.toBe("");
    expect(block).not.toMatch(/(^|[;{\s])order\s*:/);
    expect(block).not.toMatch(/(row|column)-reverse|wrap-reverse/);
    expect(block).not.toMatch(/flex-direction\s*:/);
  }, 2000);

  it("leaves the desktop row alone", () => {
    const top = rules(split(base, /./).top);
    expect(declarations(top, "studio-row")).toMatch(/display:\s*flex\s*;/);
    expect(declarations(top, "studio-row")).not.toMatch(/flex-wrap/);

    const desktop = rules(
      split(base, /\(\s*min-width:\s*1024px\s*\)/).blocks.join("\n"),
    );
    expect(declarations(desktop, "studio-row__link")).toMatch(
      /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(8rem,\s*14rem\)\s+6rem\s*;/,
    );
  }, 2000);
});
