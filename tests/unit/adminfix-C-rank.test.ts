import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Software } from "../../app/components/deck/software";
import { describe as describeChange } from "../../app/components/editor/describe";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import { applyUnits, changes } from "../../app/lib/deck/site";

const title = { zh: "虛構獎項", en: "Fictional Prize" };
const rank = { zh: "虛構首獎", en: "Fictional Winner" };
const description = { zh: "虛構作品說明", en: "Fictional work note" };
const url = "https://example.invalid/prize";

function parse(recognition: object) {
  return SiteSchema.parse({
    schema_version: 1,
    home: {},
    software: { recognitions: [recognition] },
  });
}

const sample = (extra: object = {}) => ({
  id: "sample-award",
  listed: true,
  kind: "award",
  date: "2025",
  title,
  ...extra,
});

function render(lang: DeckData["lang"], extra: object = {}) {
  const data: DeckData = {
    lang,
    analysis: {},
    services: [],
    terms: null,
    privacy: null,
    fx: null,
    email: "hi@example.invalid",
    site: parse(sample(extra)),
  };
  return renderToStaticMarkup(
    createElement(Software, { data, order: ["honors"] }),
  );
}

for (const lang of ["zh", "en"] as const) {
  const strong = `<strong class="rk">${rank[lang]}</strong>`;
  const linkedTitle = new RegExp(
    `<a [^>]*href="${url}"[^>]*>${title[lang]}(?:(?:\\s|<!-- -->)*↗)?</a>`,
  );
  const plainTitle = `<b class="txt">${title[lang]}</b>`;
  const sub = `<p class="sub">${description[lang]}</p>`;

  describe("award rank • " + lang, () => {
    it("shows the rank before a linked name", () => {
      const html = render(lang, { rank, description, url });
      expect(html).not.toContain("<details");
      expect(html).toContain(strong);
      expect(html).toMatch(linkedTitle);
      expect(html).toContain(sub);
      expect(html.indexOf(strong)).toBeLessThan(html.search(linkedTitle));
    });

    it("shows the rank before a plain name", () => {
      const html = render(lang, { rank, description });
      expect(html).not.toContain("<details");
      expect(html).not.toContain("<a ");
      expect(html).toContain(strong);
      expect(html).toContain(plainTitle);
      expect(html).toContain(sub);
      expect(html.indexOf(strong)).toBeLessThan(html.indexOf(plainTitle));
    });

    it("omits the rank when it is missing or empty", () => {
      for (const extra of [{}, { url }, { description }]) {
        const missing = render(lang, extra);
        const empty = render(lang, { ...extra, rank: { zh: "", en: "" } });
        expect(missing).not.toContain('class="rk"');
        expect(empty).toBe(missing);
      }
    });

    for (const kind of ["publication", "press"] as const) {
      it(`never shows a rank for ${kind}`, () => {
        const html = render(lang, { kind, rank, description, url });
        expect(html).not.toContain('class="rk"');
        expect(html).not.toContain(rank[lang]);
      });
    }
  });
}

describe("award rank fallback", () => {
  it("uses the Chinese rank when the English one is empty", () => {
    const html = render("en", { rank: { ...rank, en: "" } });
    expect(html).toContain(`<strong class="rk">${rank.zh}</strong>`);
  });
});

describe("recognition rank data", () => {
  it("keeps data without a rank unchanged", () => {
    const input = sample({ url, description, coverId: "sample-cover" });
    const row = parse(input).software.recognitions[0];
    expect(row).toStrictEqual(input);
    expect(row).not.toHaveProperty("rank");
  });

  it("keeps a valid rank", () => {
    const input = sample({ rank, description, coverId: "sample-cover" });
    expect(parse(input).software.recognitions[0]).toStrictEqual(input);
  });

  it.each([
    ["a string", "Fictional Winner"],
    ["missing en", { zh: rank.zh }],
    ["an extra key", { ...rank, ja: "架空" }],
  ])("rejects a rank that is %s", (_, value) => {
    expect(() => parse(sample({ rank: value }))).toThrow();
  });

  it("publishes a change to the rank alone", () => {
    const live = parse(sample({ rank }));
    const draft = parse(
      sample({ rank: { zh: "虛構佳作", en: "Fictional Mention" } }),
    );
    const id = "recognitions:sample-award";
    expect(changes(live, draft)).toStrictEqual([
      { id, page: "software", kind: "changed" },
    ]);
    const next = applyUnits(live, draft, [id]);
    expect(next.software.recognitions).toStrictEqual(
      draft.software.recognitions,
    );
    expect(changes(next, draft)).toStrictEqual([]);
  });
});

it("labels both new rank values in the publishing comparison", () => {
  const live = parse(sample({ description }));
  const draft = parse(sample({ description, rank }));
  const [change] = changes(live, draft);
  expect(describeChange(change, live, draft).lines).toEqual([
    ["名次", "沒有", rank.zh],
    ["名次（英文）", "沒有", rank.en],
  ]);
});
