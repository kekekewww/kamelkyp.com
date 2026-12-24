import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Music } from "../../app/components/deck/music";
import { SiteSchema } from "../../app/lib/deck/schema";
import { installAudio } from "./deck-audio-fake";

// Restore a song as the player is made, so one row renders as current, paused.
vi.mock("../../app/components/deck/music-player", async (original) => {
  const real =
    await original<typeof import("../../app/components/deck/music-player")>();
  class Paused extends real.MusicPlayer {
    constructor(...args: ConstructorParameters<typeof real.MusicPlayer>) {
      super(...args);
      this.restore({ id: "a", side: "after", seconds: 5, file: "after" });
    }
  }
  return { ...real, MusicPlayer: Paused };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the state icon of a song row", () => {
  it("shows a play triangle and no pause icon on a paused row", () => {
    installAudio();
    const site = SiteSchema.parse({
      schema_version: 1,
      software: {},
      home: {
        tracks: [
          {
            id: "a",
            title: { zh: "歌", en: "Song" },
            afterId: "after",
            beforeId: "before",
          },
        ],
      },
    });
    const html = renderToStaticMarkup(
      <Music site={site} analysis={{}} lang="zh" order={["works"]} />,
    );
    expect(html).toMatch(/class="spine"[^>]*aria-current="true"/);
    expect(html).toContain('class="n-play"');
    expect(html).not.toContain("n-pause");
  });

  const css = readFileSync(
    new URL("../../app/components/deck/home.css", import.meta.url),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(
    ([, selectors, body]) =>
      selectors.split(",").map((selector) => ({
        selector: selector.trim(),
        body,
      })),
  );
  const hidden = /display:\s*none|visibility:\s*hidden|opacity:\s*0\s*(;|$)/;

  it("hides the triangle only while playing", () => {
    const hiding = rules.filter(
      (rule) => rule.selector.endsWith(".n-play") && hidden.test(rule.body),
    );
    expect(hiding.map((rule) => rule.selector)).toEqual([".spine.on .n-play"]);
  });

  it("shows the triangle fully on the paused current row", () => {
    const current = rules.filter(
      (rule) => rule.selector === ".spine[aria-current] .n-play",
    );
    expect(current).toHaveLength(1);
    expect(current[0].body).toMatch(/opacity:\s*1\s*;/);
    expect(css).not.toContain("n-pause");
  });
});
