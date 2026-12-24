import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Software } from "../../app/components/deck/software";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";

const title = { zh: "虛構獎項", en: "Fictional Prize" };
const description = {
  zh: "虛構說明第一行\n虛構說明第二行",
  en: "Fictional first line\nFictional second line",
};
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
  // The award name as the whole text of a link to the source (an arrow may follow).
  const linkedTitle = new RegExp(
    `<a [^>]*href="${url}"[^>]*>${title[lang]}(?:(?:\\s|<!-- -->)*↗)?</a>`,
  );
  const plainTitle = `<b class="txt">${title[lang]}</b>`;
  const sub = `<p class="sub">${description[lang]}</p>`;

  describe("award honors • " + lang, () => {
    it("shows the description directly under a linked name", () => {
      const html = render(lang, { description, url });
      expect(html).not.toContain("<details");
      expect(html).not.toContain("<summary");
      expect(html).toMatch(linkedTitle);
      expect(html).toContain(sub);
      expect(html.split(`href="${url}"`)).toHaveLength(2);
    });

    it("shows the description directly under a plain name without url", () => {
      const html = render(lang, { description });
      expect(html).not.toContain("<details");
      expect(html).not.toContain("<summary");
      expect(html).not.toContain("<a ");
      expect(html).toContain(plainTitle);
      expect(html).toContain(sub);
    });

    for (const [name, extra] of [
      ["missing", {}],
      ["empty", { description: { zh: "", en: "" } }],
    ] as const) {
      it(`omits the paragraph when the description is ${name}`, () => {
        const linked = render(lang, { ...extra, url });
        expect(linked).toMatch(linkedTitle);
        expect(linked).not.toContain('class="sub"');
        expect(linked).not.toContain("<details");

        const plain = render(lang, extra);
        expect(plain).toContain(plainTitle);
        expect(plain).not.toContain('class="sub"');
        expect(plain).not.toContain("<details");
      });
    }

    it("keeps the small picture", () => {
      const html = render(lang, { description, coverId: "sample-cover" });
      expect(html).toMatch(
        /<img class="ht" src="\/api\/deck\/picture\/sample-cover"/,
      );
      expect(html).toContain(sub);
    });

    for (const kind of ["publication", "press"] as const) {
      it(`still folds the ${kind} description`, () => {
        const html = render(lang, { kind, description, url });
        expect(html).toContain(
          `<details><summary>${title[lang]}</summary><p>${description[lang]}`,
        );
        expect(html).toContain(`href="${url}"`);
        expect(html).not.toContain('class="sub"');
      });
    }
  });
}

describe("existing recognition data", () => {
  it("keeps description and coverId unchanged without adding keys", () => {
    const input = sample({ url, description, coverId: "sample-cover" });
    expect(parse(input).software.recognitions[0]).toStrictEqual(input);
  });
});
