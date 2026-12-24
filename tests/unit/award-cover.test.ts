import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Software } from "../../app/components/deck/software";
import { awardCover } from "../../app/lib/deck/award";
import type { DeckData } from "../../app/lib/deck/public.server";
import { type Site, SiteSchema } from "../../app/lib/deck/schema";
import {
  applyUnits,
  changes,
  emptySite,
  visible,
} from "../../app/lib/deck/site";

type Recognition = Site["software"]["recognitions"][number];

const UNIT = "recognitions:sample-award";

function entry(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    kind: "award",
    date: "2025",
    title: { zh: "虛構獎 " + id, en: "Fictional Prize " + id },
    ...extra,
  };
}
function siteWith(...recognitions: unknown[]): Site {
  return SiteSchema.parse({
    schema_version: 1,
    home: {},
    software: { recognitions },
  });
}
function parses(coverId: unknown) {
  return SiteSchema.safeParse({
    schema_version: 1,
    home: {},
    software: { recognitions: [entry("sample-award", { coverId })] },
  }).success;
}

describe("recognition coverId schema", () => {
  it("accepts old data without adding the key", () => {
    const [row] = siteWith(entry("sample-award")).software.recognitions;
    expect("coverId" in row).toBe(false);
  });

  it("keeps a valid picture id", () => {
    for (const coverId of ["sample_cover-1", "a".repeat(96)]) {
      const site = siteWith(entry("sample-award", { coverId }));
      expect(site.software.recognitions[0]).toHaveProperty("coverId", coverId);
    }
  });

  it("rejects bad ids", () => {
    for (const coverId of ["../x", "", null, "a".repeat(97)]) {
      expect(parses(coverId)).toBe(false);
    }
  });
});

describe("awardCover", () => {
  const site = siteWith(
    entry("sample-award", { coverId: "cover-a" }),
    entry("sample-bare"),
    entry("sample-talk", { kind: "publication", coverId: "cover-talk" }),
    entry("sample-press", { kind: "press", coverId: "cover-press" }),
    entry("sample-hidden", { coverId: "cover-hidden", listed: false }),
  );

  it("is true only for the cover of an award", () => {
    expect(awardCover(site, "cover-a")).toBe(true);
    for (const id of ["cover-talk", "cover-press", "sample-award", "missing"]) {
      expect(awardCover(site, id)).toBe(false);
    }
  });

  it("is false for an unlisted award once filtered by visible", () => {
    expect(awardCover(visible(site), "cover-a")).toBe(true);
    expect(awardCover(visible(site), "cover-hidden")).toBe(false);
  });
});

function render(lang: DeckData["lang"], site: Site) {
  const data: DeckData = {
    lang,
    analysis: {},
    services: [],
    terms: null,
    privacy: null,
    fx: null,
    email: "hi@kamelkyp.com",
    site,
  };
  return renderToStaticMarkup(
    createElement(Software, { data, order: ["honors"] }),
  );
}
/** The markup of the one list item that carries this title. */
function item(html: string, title: string) {
  const found = html
    .split("<li")
    .slice(1)
    .map((part) => part.split("</li>")[0])
    .filter((part) => part.includes(title));
  expect(found).toHaveLength(1);
  return found[0];
}

for (const lang of ["zh", "en"] as const) {
  describe("award pictures • " + lang, () => {
    const name = (id: string) =>
      (lang === "zh" ? "虛構獎 " : "Fictional Prize ") + id;
    const placeholder = '<i class="ht"></i>';

    it("shows the picture and keeps other awards aligned", () => {
      const html = render(
        lang,
        siteWith(
          entry("sample-award", { coverId: "cover-a" }),
          entry("sample-same-year"),
          entry("sample-old", { date: "2023" }),
          entry("sample-talk", { kind: "publication", coverId: "cover-talk" }),
          entry("sample-press", { kind: "press", coverId: "cover-press" }),
        ),
      );
      const covered = item(html, name("sample-award"));
      const img = covered.match(/<img[^>]*>/)?.[0] ?? "";
      expect(img).toContain('class="ht"');
      expect(img).toContain('src="/api/deck/picture/cover-a"');
      expect(img).toContain(`alt="${name("sample-award")}"`);
      expect(covered).not.toContain(placeholder);
      expect(html).toMatch(/<ul[^>]*class="[^"]*\bhg award pictured\b[^"]*"/);

      for (const id of ["sample-same-year", "sample-old"]) {
        const bare = item(html, name(id));
        expect(bare).toContain(placeholder);
        expect(bare).not.toContain("<img");
      }
      for (const id of ["sample-talk", "sample-press"]) {
        const other = item(html, name(id));
        expect(other).not.toContain("<img");
        expect(other).not.toContain('class="ht"');
      }
      expect(html).not.toContain("cover-talk");
      expect(html).not.toContain("cover-press");
    });

    it("adds nothing when no award has a picture", () => {
      const html = render(
        lang,
        siteWith(
          entry("sample-award"),
          entry("sample-talk", { kind: "publication", coverId: "cover-talk" }),
          entry("sample-press", { kind: "press", coverId: "cover-press" }),
        ),
      );
      expect(html).toContain(name("sample-award"));
      expect(html).not.toContain('class="ht"');
      expect(html).not.toContain("pictured");
      expect(html).not.toContain("<img");
    });
  });
}

describe("publishing an award picture", () => {
  const withCover = (coverId?: string) => {
    const site = emptySite();
    site.software.recognitions = siteWith(
      entry("sample-award", coverId ? { coverId } : {}),
    ).software.recognitions;
    return site;
  };
  const cover = (site: Site) =>
    (site.software.recognitions[0] as Recognition).coverId;

  it("leaves live alone until the changed picture is published", () => {
    const live = withCover("cover-old");
    const draft = structuredClone(live);
    draft.software.recognitions[0].coverId = "cover-new";

    expect(changes(live, draft).map((c) => c.id)).toContain(UNIT);
    expect(cover(live)).toBe("cover-old");
    expect(awardCover(live, "cover-new")).toBe(false);

    const next = applyUnits(live, draft, [UNIT]);
    expect(cover(next)).toBe("cover-new");
    expect(cover(live)).toBe("cover-old");
  });

  it("publishes removing the picture", () => {
    const live = withCover("cover-old");
    const draft = withCover();

    expect(changes(live, draft).map((c) => c.id)).toContain(UNIT);
    const next = applyUnits(live, draft, [UNIT]);
    expect("coverId" in next.software.recognitions[0]).toBe(false);
    expect(awardCover(next, "cover-old")).toBe(false);
  });

  it("survives a JSON round trip", () => {
    const saved = JSON.parse(JSON.stringify(withCover("cover-a")));
    expect(cover(SiteSchema.parse(saved))).toBe("cover-a");
  });
});
