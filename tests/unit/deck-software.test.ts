import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Software } from "../../app/components/deck/software";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";

const featured = { zh: "虛構音盒", en: "Fictional Music Box" };
const other = { zh: "虛構節拍器", en: "Fictional Metronome" };
const award = { zh: "虛構獎項", en: "Fictional Prize" };
const description = { zh: "測試簡介", en: "Sample description" };

function render(lang: DeckData["lang"], withImages: boolean) {
  const data: DeckData = {
    lang,
    analysis: {},
    services: [],
    terms: null,
    privacy: null,
    fx: null,
    email: "hi@kamelkyp.com",
    site: SiteSchema.parse({
      schema_version: 1,
      home: {},
      software: {
        projects: [featured, other].map((title, i) => ({
          id: "sample-" + i,
          title,
          description,
          role: description,
          screenIds: withImages ? (i ? ["left", "right"] : ["cover"]) : [],
          actions: [
            {
              label: { zh: "試用", en: "Try" },
              url: "https://example.invalid/sample",
            },
          ],
        })),
        recognitions: [
          { id: "sample-award", kind: "award", date: "2025", title: award },
        ],
      },
    }),
  };
  return renderToStaticMarkup(
    createElement(Software, { data, order: ["hero", "works", "honors"] }),
  );
}

for (const lang of ["zh", "en"] as const) {
  describe("software projects and honors • " + lang, () => {
    it("shows text and actions once without empty picture panels", () => {
      const html = render(lang, false);
      expect(html).not.toContain('class="pic"');
      expect(html).not.toContain('class="nopic"');
      for (const title of [featured, other]) {
        expect(html.split(title[lang])).toHaveLength(2);
      }
      expect(html).toContain(description[lang]);
      expect(html).toContain('href="https://example.invalid/sample"');
    });

    it("retains the featured image and paired phone screenshots", () => {
      const html = render(lang, true);
      expect(html).toContain('class="pic"><img');
      expect(html).toContain('class="phones"');
      for (const id of ["cover", "left", "right"]) {
        expect(html).toContain(`src="/api/deck/picture/${id}"`);
      }
    });

    it("renders award text without an empty thumbnail", () => {
      const html = render(lang, false);
      expect(html).toContain(award[lang]);
      expect(html).not.toContain('class="ht"');
    });
  });
}
