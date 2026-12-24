// @ts-expect-error Node types are not installed; Vitest runs in Node.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(file: string): string {
  return readFileSync(
    new URL(`../../app/components/editor/${file}`, import.meta.url),
    "utf8",
  );
}

const css = source("editor.css").replace(/\/\*[\s\S]*?\*\//g, "");
const shell = source("shell.tsx");

function declarations(selector: string, stylesheet = css) {
  return [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, group]) => group.split(",").some((s) => s.trim() === selector))
    .map(([, , body]) => body)
    .join("\n");
}

describe("editor controls and song notices", () => {
  it("keeps mobile choices touch sized and centers only segment buttons", () => {
    const mobile = css.split("@media (max-width: 899px) {")[1];
    const rules = mobile.split("@media")[0];
    const choice = declarations(".k-choice label > span", rules);
    expect(choice).toMatch(/min-width:\s*44px;/);
    expect(choice).toMatch(/min-height:\s*44px;/);
    expect(choice).not.toMatch(/justify-content:\s*center;/);
    expect(declarations(".k-seg button", rules)).toMatch(
      /justify-content:\s*center;/,
    );
  }, 2000);

  it("scopes note padding to the editor", () => {
    expect(declarations(".k-editor .k-note")).toMatch(/padding:\s*[1-9]/);
  }, 2000);

  it("places the undo notice after the song drawer body", () => {
    expect(shell).toMatch(
      /const inSongPanel\s*=\s*name === "tracks"\s*\|\|\s*name === "track";/,
    );
    const notice = shell.split("const notice = (")[1].split("</div>")[0];
    expect(notice).toContain('className="k-toast"');
    expect(notice).toContain("note.undo &&");
    expect(notice).toContain("const run = note.undo;");
    expect(notice).toMatch(
      /onClick=[\s\S]*?run\?\.\(\);[\s\S]*?>\s*復原\s*<\/button>/,
    );
    const drawer = shell.split('className="k-drawer"')[1].split("</aside>");
    expect(drawer[0]).toMatch(
      /\{body\[panel\.name\]\(\)\}\s*\{inSongPanel && notice\}/,
    );
    expect(drawer[1]).toContain("{!inSongPanel && notice}");
  }, 2000);

  it("keeps drawer notices in flow and scrolls long text", () => {
    expect(declarations(".k-drawer > .k-toast")).toMatch(/position:\s*static;/);
    const message = declarations(".k-drawer > .k-toast p");
    expect(message).toMatch(/max-height:\s*(?!none;)[^;\s][^;]*;/);
    expect(message).toMatch(/overflow-y:\s*auto;/);
  }, 2000);
});
