import { createElement } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { DeckError } from "../../app/components/deck/error";
import { Legal, Prices, Service } from "../../app/components/deck/services";
import { Video } from "../../app/components/deck/video";
import type { PublishedTerm } from "../../app/lib/content/public-content.server";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";

const routes = [
  ["vocal_mix", "/mixing/vocal", 4000, "4,000", 122],
  ["full_mix", "/mixing/full", 7000, "7,000", 214],
  ["simple_transition", "/song-transition/simple", 1000, "1,000", 31],
  ["edit_transition", "/song-transition/edit", 4000, "4,000", 122],
] as const;

function fixture(lang: DeckData["lang"]): DeckData {
  return {
    lang,
    site: SiteSchema.parse({ schema_version: 1, home: {}, software: {} }),
    analysis: {},
    services: routes.map(([id, path, amount]) => ({
      id,
      slug: path,
      commissionServiceId: id,
      area: null,
      group: null,
      name: id,
      shortDescription: "Test",
      description: [],
      priceMode: "starting_from",
      price: { amount, currency: "TWD" },
      turnaround: "Test turnaround",
      revisions: "",
      deliverables: ["WAV"],
      requirements: [],
      process: [],
      faq: [],
      inquirySubject: "",
      featured: false,
      todoContent: false,
    })),
    email: "hi@kamelkyp.com",
    fx: {
      rateDate: "2026-12-22",
      rateScaled: 3_050_000,
      scale: 100_000_000,
      source: "Frankfurter",
      fetchedAt: "2026-12-22T12:00:00Z",
    },
    terms: null,
    privacy: null,
  };
}

const text = (html: string) => html.replace(/<[^>]+>/g, "");
for (const lang of ["zh", "en"] as const) {
  describe("public deck SSR • " + lang, () => {
    it("renders both error needles at the expected endpoints", () => {
      for (const [status, angle] of [
        [404, -46],
        [500, 44],
      ] as const) {
        const html = render(
          createElement(
            MemoryRouter,
            null,
            createElement(DeckError, { lang, status }),
          ),
        );
        expect(html).toContain(`class="xcode">${status}</span>`);
        expect(
          html.split(`class="needle" transform="rotate(${angle} 80 98)"`),
        ).toHaveLength(3);
      }
    });
    it("shows each service with its own price at home and in detail and routes each booking back to the correct email form", () => {
      const data = fixture(lang);
      const home = render(createElement(Prices, { data }));
      expect(home.match(/class="price"/g)).toHaveLength(routes.length);
      for (const [id, path, , formatted, usd] of routes) {
        const cost =
          lang === "en"
            ? `From NT$${formatted} (about US$${usd})`
            : `NT$${formatted} 起`;
        // The price directly follows the name of its own service.
        const row = home.split(`href="/${lang}${path}"`)[1].split("</a>")[0];
        expect(row).toMatch(/^><b>[^<]+<\/b><span class="price">/);
        expect(text(row)).toContain(cost);
        const detail = render(
          createElement(Service, { data, path, discount: 3000 }),
        );

        expect(text(detail)).toContain(cost);
        expect(detail).toContain(`href="/${lang}?service=${id}#contact"`);
        expect(detail).toContain("Test turnaround");
        expect(detail).toContain("WAV");
        expect(detail).toContain("30%");
        expect(detail).not.toContain("/commission/");
        if (lang === "zh") expect(detail).not.toContain("US$");
      }
    });
    it("keeps booking available without a price or FX and omits unavailable dollar estimates", () => {
      const data = fixture(lang);
      data.fx = null;
      data.services[0].price = null;
      const home = render(createElement(Prices, { data }));
      expect(home).not.toContain("US$");
      expect(text(home).match(/NT\$[\d,]+/g)).toHaveLength(3);
      expect(text(home)).toContain(
        lang === "en" ? "Quoted per project" : "依專案報價",
      );
      for (const [id, path] of routes) {
        const html = render(
          createElement(Service, { data, path, discount: null }),
        );
        expect(html).not.toMatch(/US\$|\(\)|NaN/);
        expect(html).toContain(`href="/${lang}?service=${id}#contact"`);
        if (id === "vocal_mix")
          expect(html).toContain(
            lang === "en" ? "Quoted per project" : "依專案報價",
          );
      }
    });
    it("shows only published document links, keeping the unpublished state on direct visits", () => {
      const data = fixture(lang);
      const doc = (kind: "common" | "privacy"): PublishedTerm => ({
        kind,
        locale: lang,
        documentId: kind,
        serviceId: null,
        effectiveFrom: "2026-08-10T00:00:00Z",
        clauses: [{ key: "test", title: "Test", text: "Fixture " + kind }],
      });
      for (const terms of [false, true]) {
        for (const privacy of [false, true]) {
          data.terms = terms ? [doc("common")] : null;
          data.privacy = privacy ? [doc("privacy")] : null;
          for (const [path, visible, kind] of [
            ["/terms", terms, "common"],
            ["/privacy", privacy, "privacy"],
          ] as const) {
            const html = render(createElement(Legal, { data, path }));
            expect(html.includes(`href="/${lang}/terms"`)).toBe(terms);
            expect(html.includes(`href="/${lang}/privacy"`)).toBe(privacy);
            expect(
              html.includes(lang === "en" ? "Not published yet" : "尚未發布"),
            ).toBe(!visible);
            expect(html.includes("Fixture " + kind)).toBe(visible);
          }
        }
      }
    });
    it("defers third-party frames and file playback until consent, including preloads", () => {
      for (const source of ["youtube", "instagram", "file"] as const) {
        const video = {
          source,
          sourceId: "sample",
          id: "clip",
          listed: true,
          embed: true,
          placement: "home" as const,
          coverId: "cover",
          title: { zh: "測試", en: "Test" },
        };
        const html = render(createElement(Video, { lang, video }));
        expect(html).toContain("<button");
        expect(html).toContain('src="/api/deck/picture/cover"');
        expect(html).not.toMatch(
          /<iframe|<video|<audio|https?:|\/\/www\.|\/api\/deck\/audio/i,
        );
        if (source !== "file") {
          expect(html).toContain(lang === "en" ? "Load from" : "同意連線至");
          const link = render(
            createElement(Video, { lang, video: { ...video, embed: false } }),
          );
          expect(link).toContain("<a ");
          expect(link).not.toMatch(/<iframe|<img|<link|<video|<script/);
        }
      }
    });
  });
}
