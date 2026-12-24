/*
 * With every search field empty, the twelve public pages must stay exactly as
 * they were before those fields existed. The snapshot next to this file was
 * written by running this test against the code of that starting point, so it
 * may only import modules that existed there. Never update it from new code.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DeckPage } from "../../app/components/deck/page";
import { fallbackSiteContext } from "../../app/lib/cms/public/site.server";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import { meta as layoutMeta } from "../../app/routes/public/layout";
import { meta as fullMeta } from "../../app/routes/public/mixing-full";
import { meta as vocalMeta } from "../../app/routes/public/mixing-vocal";
import { meta as softwareMeta } from "../../app/routes/public/software";
import { meta as editMeta } from "../../app/routes/public/transition-edit";
import { meta as simpleMeta } from "../../app/routes/public/transition-simple";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-05-05T04:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

const ORIGIN = "https://example.test";
const PAGES = [
  ["", null],
  ["/software", null],
  ["/mixing/vocal", "vocal_mix"],
  ["/mixing/full", "full_mix"],
  ["/song-transition/simple", "simple_transition"],
  ["/song-transition/edit", "edit_transition"],
] as const;
const SERVICES = [
  ["vocal_mix", 4000, 5, 7],
  ["full_mix", 7000, 7, 14],
  ["simple_transition", 1000, 2, 3],
  ["edit_transition", 4500, 4, 6],
] as const;
const ROUTE_META = {
  vocal_mix: vocalMeta,
  full_mix: fullMeta,
  simple_transition: simpleMeta,
  edit_transition: editMeta,
};

/** "absent": no new keys. "blank": the editor saved them as empty strings. */
function textOf(kind: "absent" | "blank", keys: string[]) {
  return kind === "absent"
    ? {}
    : Object.fromEntries(keys.map((key) => [key, { zh: "", en: "" }]));
}

function deck(lang: "zh" | "en", kind: "absent" | "blank"): DeckData {
  const homeKeys = [
    "searchDesc",
    ...SERVICES.flatMap(([id]) => [`${id}_lead`, `${id}_intro`]),
  ];
  return {
    lang,
    analysis: {},
    site: SiteSchema.parse({
      schema_version: 1,
      home: {
        text: textOf(kind, homeKeys),
        tracks: [
          {
            id: "one",
            title: { zh: "樣本曲", en: "Specimen song" },
            source: "title",
          },
        ],
      },
      software: {
        text: textOf(kind, ["searchTitle", "searchDesc"]),
        projects: [
          {
            id: "tool",
            title: { zh: "樣本工具", en: "Specimen tool" },
            description: { zh: "做測試用", en: "Made for a test" },
            role: { zh: "開發", en: "Developer" },
          },
        ],
      },
    }),
    services: SERVICES.map(([id, amount, from, to]) => ({
      id,
      slug: id,
      commissionServiceId: id,
      area: null,
      group: null,
      name: id,
      shortDescription: lang === "zh" ? `短述 ${id}` : `Short line ${id}`,
      description: [],
      priceMode: "starting_from",
      price: { amount, currency: "TWD" },
      turnaround:
        lang === "zh"
          ? `${from}–${to} 個工作日`
          : `${from}–${to} business days`,
      revisions: "R2",
      deliverables: ["WAV"],
      requirements: ["Stems"],
      process: [{ title: "A", body: "B" }],
      faq: [{ question: "Q", answer: "A" }],
      inquirySubject: "",
      featured: false,
      todoContent: false,
    })),
    terms: null,
    privacy: null,
    fx: null,
    email: "demo@example.invalid",
  };
}

/** What the public layout hands to every meta function. */
function layoutData(data: DeckData) {
  const site = fallbackSiteContext(null, data.lang);
  site.brand.brandName = "Kamel";
  site.site.siteTitle = data.lang === "en" ? "Kamel | Specimen" : "Kamel｜樣本";
  return {
    locale: data.lang,
    site,
    seo: { origin: ORIGIN, defaultLocale: "zh" as const },
    deck: data,
  };
}

function page(
  lang: "zh" | "en",
  [path, id]: (typeof PAGES)[number],
  kind: "absent" | "blank",
) {
  const data = deck(lang, kind);
  const layout = layoutData(data);
  const location = { pathname: `/${lang}${path}` };
  const matches = [{ id: "routes/public/layout", loaderData: layout }];
  const args = { matches, location };
  const meta = id
    ? ROUTE_META[id]({
        ...args,
        loaderData: {
          service: data.services.find((s) => s.commissionServiceId === id),
        },
      } as never)
    : path
      ? softwareMeta({ ...args, loaderData: { locale: lang } } as never)
      : layoutMeta({ ...args, loaderData: layout } as never);
  const Stub = createRoutesStub([
    { path: "*", Component: () => <DeckPage data={data} social={[]} /> },
  ]);
  const html = renderToStaticMarkup(
    <Stub initialEntries={[location.pathname]} />,
  );
  return {
    meta,
    // One tag per line, so a difference is readable.
    html: html.replaceAll("><", ">\n<"),
  };
}

describe("twelve public pages with every search field empty", () => {
  for (const lang of ["zh", "en"] as const)
    for (const entry of PAGES) {
      const name = `/${lang}${entry[0]}`;
      it(`${name} is unchanged`, () => {
        const shown = page(lang, entry, "absent");
        expect(shown.html).toContain('<main id="main">');
        expect(shown.meta?.length).toBeGreaterThan(5);
        expect(shown).toMatchSnapshot();
        expect(page(lang, entry, "blank")).toEqual(shown);
      });
    }
});
