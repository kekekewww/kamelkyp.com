import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { DeckPage } from "../../app/components/deck/page";
import { fallbackSiteContext } from "../../app/lib/cms/public/site.server";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import type { Locale } from "../../app/lib/i18n/locale";
import type { ServiceId } from "../../app/lib/services/service-id";
import { meta as layoutMeta } from "../../app/routes/public/layout";
import { meta as fullMeta } from "../../app/routes/public/mixing-full";
import { meta as vocalMeta } from "../../app/routes/public/mixing-vocal";
import { meta as softwareMeta } from "../../app/routes/public/software";
import { meta as editMeta } from "../../app/routes/public/transition-edit";
import { meta as simpleMeta } from "../../app/routes/public/transition-simple";

const IDS: ServiceId[] = [
  "vocal_mix",
  "full_mix",
  "simple_transition",
  "edit_transition",
];
type Options = {
  home?: Record<string, { zh: string; en: string } | undefined>;
  software?: Record<string, { zh: string; en: string }>;
  prices?: Partial<Record<ServiceId, number | null>>;
  days?: Partial<Record<ServiceId, string>>;
  without?: ServiceId[];
};
const BASE: Record<ServiceId, [amount: number, from: number, to: number]> = {
  vocal_mix: [4000, 5, 7],
  full_mix: [7000, 7, 14],
  simple_transition: [1000, 2, 3],
  edit_transition: [4500, 4, 6],
};

/** Published data of one language, with made-up text. */
function deck(lang: "zh" | "en", options: Options = {}): DeckData {
  const text = Object.fromEntries(
    Object.entries(options.home ?? {}).filter(([, value]) => value),
  );
  return {
    lang,
    analysis: {},
    site: SiteSchema.parse({
      schema_version: 1,
      home: { text },
      software: { text: options.software ?? {} },
    }),
    services: IDS.filter((id) => !options.without?.includes(id)).map((id) => {
      const [base, from, to] = BASE[id];
      const given = options.prices?.[id];
      const amount = given === undefined ? base : given;
      return {
        id,
        slug: id,
        commissionServiceId: id,
        area: null,
        group: null,
        name: id,
        shortDescription: lang === "zh" ? `短述 ${id}` : `Short line ${id}`,
        description: [],
        priceMode: "starting_from",
        price: amount === null ? null : { amount, currency: "TWD" },
        turnaround:
          options.days?.[id] ??
          (lang === "zh"
            ? `${from}–${to} 個工作日`
            : `${from}–${to} business days`),
        revisions: "",
        deliverables: ["WAV"],
        requirements: [],
        process: [],
        faq: [],
        inquirySubject: "",
        featured: false,
        todoContent: false,
      };
    }),
    terms: null,
    privacy: null,
    fx: null,
    email: "demo@example.invalid",
  };
}

const ORIGIN = "https://example.test";
const PATHS = {
  vocal_mix: "/mixing/vocal",
  full_mix: "/mixing/full",
  simple_transition: "/song-transition/simple",
  edit_transition: "/song-transition/edit",
} as const;
const METAS = {
  vocal_mix: vocalMeta,
  full_mix: fullMeta,
  simple_transition: simpleMeta,
  edit_transition: editMeta,
};
type Id = keyof typeof PATHS;
type Tag = Record<string, unknown>;

function layout(data: DeckData, seo = true) {
  return {
    locale: data.lang,
    site: fallbackSiteContext(null, data.lang),
    seo: seo ? { origin: ORIGIN, defaultLocale: "zh" as const } : null,
    deck: data,
  };
}
function args(data: DeckData, pathname: string, seo = true) {
  return {
    matches: [{ id: "routes/public/layout", loaderData: layout(data, seo) }],
    location: { pathname },
  };
}
function serviceTags(
  data: DeckData,
  id: Id,
  { pathname = `/${data.lang}${PATHS[id]}`, seo = true } = {},
) {
  return METAS[id]({
    ...args(data, pathname, seo),
    loaderData: {
      service: data.services.find((s) => s.commissionServiceId === id),
    },
  } as never) as Tag[];
}
const softwareTags = (data: DeckData) =>
  softwareMeta({
    ...args(data, `/${data.lang}/software`),
    loaderData: { locale: data.lang },
  } as never) as Tag[];
const homeTags = (data: DeckData, pathname = `/${data.lang}`) =>
  layoutMeta({
    ...args(data, pathname),
    loaderData: layout(data),
  } as never) as Tag[];

const title = (tags: Tag[]) => tags.find((t) => "title" in t)?.title;
const description = (tags: Tag[]) =>
  tags.find((t) => t.name === "description")?.content;
const ogDescription = (tags: Tag[]) =>
  tags.find((t) => t.property === "og:description")?.content;
const structured = (tags: Tag[]) =>
  tags.flatMap((t) =>
    "script:ld+json" in t ? [t["script:ld+json"] as Tag] : [],
  );
const serviceData = (tags: Tag[]) =>
  structured(tags).filter((d) => d["@type"] === "Service");

function html(data: DeckData, path: string) {
  const Stub = createRoutesStub([
    { path: "*", Component: () => <DeckPage data={data} social={[]} /> },
  ]);
  return renderToStaticMarkup(
    <Stub initialEntries={[`/${data.lang}${path}`]} />,
  );
}
/** What a visitor or a search engine reads: no markup, no JSON punctuation. */
function words(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object")
    return Object.values(value).flatMap(words);
  return [];
}
const visibleText = (markup: string) =>
  markup.replace(/<(style|script)\b.*?<\/\1>/gs, "").replace(/<[^>]*>/g, " ");

const pair = (zh: string, en: string) => ({ zh, en });
const GOOD: Options = {
  home: {
    searchDesc: pair(
      "首頁 {mixPrice}／{transitionPrice}／{days}",
      "Home {mixPrice} / {transitionPrice} / {days}",
    ),
    ...Object.fromEntries(
      IDS.flatMap((id) => [
        [
          `${id}_lead`,
          pair(`開頭 ${id} {price}，{days}`, `Lead ${id} {price}, {days}`),
        ],
        [
          `${id}_intro`,
          pair(`搜尋 ${id} {price}，{days}`, `Search ${id} {price}, {days}`),
        ],
      ]),
    ),
  },
  software: {
    searchTitle: pair("自寫分頁名", "Own tab name"),
    searchDesc: pair("自寫開發描述", "Own software line"),
  },
};
const each = (value: string) =>
  Object.fromEntries(
    Object.keys(GOOD.home as object).map((key) => [key, pair(value, value)]),
  );
const BAD: Options = {
  home: each("壞 {nope} {price ｛days｝ {{mixPrice}}"),
  software: {
    searchTitle: pair("壞 {price}", "bad {"),
    searchDesc: pair("壞 ｝", "bad {days}"),
  },
};
const LANGS: Locale[] = ["zh", "en"];
const DAYS = {
  zh: { vocal_mix: "5～7 個工作日", edit_transition: "4～6 個工作日" },
  en: {
    vocal_mix: "5–7 business days",
    edit_transition: "4–6 business days",
  },
};

describe.each(LANGS)("filled service pages: %s", (lang) => {
  const lead = (id: Id, price: string, days: string) =>
    lang === "zh"
      ? `開頭 ${id} ${price}，${days}`
      : `Lead ${id} ${price}, ${days}`;
  const intro = (id: Id, price: string, days: string) =>
    lang === "zh"
      ? `搜尋 ${id} ${price}，${days}`
      : `Search ${id} ${price}, ${days}`;

  it.each(["vocal_mix", "edit_transition"] as const)(
    "shows the line, the search text and matching data: %s",
    (id) => {
      const data = deck(lang, GOOD);
      const price = id === "vocal_mix" ? "NT$4,000" : "NT$4,500";
      const tags = serviceTags(data, id);
      const page = html(data, PATHS[id]);
      const said = lead(id, price, DAYS[lang][id]);
      expect(page).toContain(`<p class="xsay">${said}</p>`);
      expect(description(tags)).toBe(intro(id, price, DAYS[lang][id]));
      expect(ogDescription(tags)).toBe(description(tags));
      const [found, ...more] = serviceData(tags);
      expect(more).toEqual([]);
      const url = `${ORIGIN}/${lang}${PATHS[id]}`;
      expect(found).toEqual({
        "@context": "https://schema.org",
        "@type": "Service",
        "@id": `${url}#service`,
        name: page.match(/<h1>([^<]*)<\/h1>/)?.[1],
        url,
        description: said,
        offers: {
          "@type": "Offer",
          priceSpecification: {
            "@type": "PriceSpecification",
            minPrice: id === "vocal_mix" ? 4000 : 4500,
            priceCurrency: "TWD",
          },
        },
      });
      expect(tags).toContainEqual({
        tagName: "link",
        rel: "canonical",
        href: url,
      });
      expect(JSON.stringify(structured(tags))).not.toMatch(
        /provider|Person|Review|Rating|FAQPage/,
      );
    },
  );

  it("changes the line, the search text and the data together", () => {
    const data = deck(lang, {
      ...GOOD,
      prices: { full_mix: 8800 },
      days: {
        full_mix: lang === "zh" ? "9–11 個工作日" : "9–11 business days",
      },
    });
    const days = lang === "zh" ? "9～11 個工作日" : "9–11 business days";
    const tags = serviceTags(data, "full_mix");
    const said = lead("full_mix", "NT$8,800", days);
    expect(html(data, PATHS.full_mix)).toContain(said);
    expect(description(tags)).toBe(intro("full_mix", "NT$8,800", days));
    expect(serviceData(tags)[0]).toMatchObject({
      description: said,
      offers: { priceSpecification: { minPrice: 8800 } },
    });
  });

  it("leaves out offers without a public starting price", () => {
    const data = deck(lang, {
      home: { full_mix_lead: pair("沒價格也能說", "Said without a price") },
      prices: { full_mix: null },
    });
    const [found] = serviceData(serviceTags(data, "full_mix"));
    expect(found?.description).toBe(
      lang === "zh" ? "沒價格也能說" : "Said without a price",
    );
    expect(found).not.toHaveProperty("offers");
  });

  it("gives data for the opening line only, not for the search text", () => {
    const own = (key: "lead" | "intro") => ({
      home: { full_mix_lead: undefined, [`full_mix_${key}`]: pair("甲", "A") },
    });
    const value = lang === "zh" ? "甲" : "A";
    const short = lang === "zh" ? "短述 full_mix" : "Short line full_mix";

    const onlyIntro = deck(lang, {
      home: { full_mix_intro: own("intro").home.full_mix_intro as never },
    });
    const introTags = serviceTags(onlyIntro, "full_mix");
    expect(description(introTags)).toBe(value);
    expect(serviceData(introTags)).toEqual([]);
    expect(html(onlyIntro, PATHS.full_mix)).toContain(
      `<p class="xsay">${short}</p>`,
    );

    const onlyLead = deck(lang, {
      home: { full_mix_lead: pair("甲", "A") },
    });
    const leadTags = serviceTags(onlyLead, "full_mix");
    expect(description(leadTags)).toBe(short);
    expect(serviceData(leadTags)[0]?.description).toBe(value);
    expect(html(onlyLead, PATHS.full_mix)).toContain(
      `<p class="xsay">${value}</p>`,
    );
  });

  it("gives no data when the line cannot be filled", () => {
    const data = deck(lang, { ...GOOD, prices: { vocal_mix: null } });
    const tags = serviceTags(data, "vocal_mix");
    const short = lang === "zh" ? "短述 vocal_mix" : "Short line vocal_mix";
    expect(serviceData(tags)).toEqual([]);
    expect(description(tags)).toBe(short);
    expect(html(data, PATHS.vocal_mix)).toContain(
      `<p class="xsay">${short}</p>`,
    );
  });

  it("gives no data without a known address, and one address per page", () => {
    const data = deck(lang, GOOD);
    expect(serviceData(serviceTags(data, "vocal_mix", { seo: false }))).toEqual(
      [],
    );
    const loud = serviceTags(data, "vocal_mix", {
      pathname: `/${lang.toUpperCase()}/Mixing/Vocal/`,
    });
    expect(serviceData(loud)[0]?.url).toBe(`${ORIGIN}/${lang}/mixing/vocal`);
  });
});

describe.each(LANGS)("home and software heads: %s", (lang) => {
  const bare = deck(lang);

  it("puts the filled description on the home page only", () => {
    const data = deck(lang, GOOD);
    const expected =
      lang === "zh"
        ? "首頁 NT$4,000／NT$1,000／2～14 個工作日"
        : "Home NT$4,000 / NT$1,000 / 2–14 business days";
    for (const path of [`/${lang}`, `/${lang}/`]) {
      const tags = homeTags(data, path);
      expect(description(tags)).toBe(expected);
      expect(ogDescription(tags)).toBe(expected);
    }
    for (const path of ["/software", "/terms", "/privacy"])
      expect(homeTags(data, `/${lang}${path}`)).toEqual(
        homeTags(bare, `/${lang}${path}`),
      );
  });

  it("uses the own title and description on the software page", () => {
    const tags = softwareTags(deck(lang, GOOD));
    expect(title(tags)).toBe(
      lang === "zh" ? "自寫分頁名 — Kamel" : "Own tab name — Kamel",
    );
    expect(description(tags)).toBe(
      lang === "zh" ? "自寫開發描述" : "Own software line",
    );
  });

  it("is exactly the empty page again when no line can be used", () => {
    const data = deck(lang, BAD);
    expect(homeTags(data)).toEqual(homeTags(bare));
    expect(softwareTags(data)).toEqual(softwareTags(bare));
    expect(title(softwareTags(data))).toBe(
      lang === "zh" ? "軟體開發 — Kamel" : "Software — Kamel",
    );
    for (const id of IDS) {
      expect(serviceTags(data, id)).toEqual(serviceTags(bare, id));
      expect(html(data, PATHS[id])).toBe(html(bare, PATHS[id]));
    }
  });
});

describe("no brace ever reaches a visitor", () => {
  const cases: [string, Options][] = [
    ["good lines", GOOD],
    ["bad lines", BAD],
    [
      "no prices",
      { ...GOOD, prices: Object.fromEntries(IDS.map((i) => [i, null])) },
    ],
    ["no days", { ...GOOD, days: Object.fromEntries(IDS.map((i) => [i, ""])) }],
  ];
  it.each(cases)("in heads, data or visible text: %s", (_, options) => {
    for (const lang of LANGS) {
      const data = deck(lang, options);
      const shown = [
        ...words(homeTags(data)),
        ...words(softwareTags(data)),
        visibleText(html(data, "")),
        visibleText(html(data, "/software")),
        ...IDS.flatMap((id) => [
          ...words(serviceTags(data, id)),
          visibleText(html(data, PATHS[id])),
        ]),
      ];
      expect(shown.join("\n")).not.toMatch(/[{}｛｝]/);
    }
  });
});
