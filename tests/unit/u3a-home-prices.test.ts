import { describe, expect, it } from "vitest";
import {
  homeDescription,
  serviceCopy,
  softwareSearch,
} from "../../app/components/deck/search-copy";
import { CODES, unknownCodes } from "../../app/components/deck/search-fill";
import { SEARCH } from "../../app/components/editor/words";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import type { ServiceId } from "../../app/lib/services/service-id";

const IDS: ServiceId[] = [
  "vocal_mix",
  "full_mix",
  "simple_transition",
  "edit_transition",
];
const NEW = [
  "vocalMixPrice",
  "fullMixPrice",
  "simpleTransitionPrice",
  "editTransitionPrice",
] as const;
const OLD = ["mixPrice", "transitionPrice", "days"] as const;
const PAIRS: [code: (typeof NEW)[number], id: ServiceId, price: string][] = [
  ["vocalMixPrice", "vocal_mix", "NT$4,000"],
  ["fullMixPrice", "full_mix", "NT$7,000"],
  ["simpleTransitionPrice", "simple_transition", "NT$1,000"],
  ["editTransitionPrice", "edit_transition", "NT$4,500"],
];
const BASE: Record<ServiceId, [amount: number, days: string]> = {
  vocal_mix: [4000, "5–7"],
  full_mix: [7000, "7–14"],
  simple_transition: [1000, "2–3"],
  edit_transition: [4500, "4–6"],
};

type Line = { zh: string; en: string };
type Options = {
  home?: Record<string, Line>;
  software?: Record<string, Line>;
  prices?: Partial<Record<ServiceId, number | null>>;
  currency?: Partial<Record<ServiceId, string>>;
  without?: ServiceId[];
};

/** Published data of one language, with made-up text. */
function deck(lang: "zh" | "en", options: Options = {}): DeckData {
  return {
    lang,
    analysis: {},
    site: SiteSchema.parse({
      schema_version: 1,
      home: { text: options.home ?? {} },
      software: { text: options.software ?? {} },
    }),
    services: IDS.filter((id) => !options.without?.includes(id)).map((id) => {
      const [base, days] = BASE[id];
      const given = options.prices?.[id];
      const amount = given === undefined ? base : given;
      return {
        id,
        slug: id,
        commissionServiceId: id,
        area: null,
        group: null,
        name: id,
        shortDescription: id,
        description: [],
        priceMode: "starting_from",
        price:
          amount === null
            ? null
            : { amount, currency: options.currency?.[id] ?? "TWD" },
        turnaround:
          lang === "zh" ? `${days} 個工作日` : `${days} business days`,
        revisions: "",
        deliverables: ["WAV"],
        requirements: [],
        process: [],
        faq: [],
        inquirySubject: "",
        featured: false,
        todoContent: false,
      };
    }) as DeckData["services"],
    terms: null,
    privacy: null,
    fx: null,
    email: "demo@example.invalid",
  };
}

const line = (zh: string, en = zh): Line => ({ zh, en });
const desc = (zh: string, en = zh) => ({ searchDesc: line(zh, en) });
const say = (lang: "zh" | "en", text: string, options: Options = {}) =>
  homeDescription(deck(lang, { ...options, home: desc(text) }));

const ALL_NEW = NEW.map((code) => `{${code}}`).join("／");

describe("home price codes", { timeout: 5000 }, () => {
  it("fills each new code from its own service", () => {
    for (const lang of ["zh", "en"] as const)
      expect(say(lang, ALL_NEW)).toBe("NT$4,000／NT$7,000／NT$1,000／NT$4,500");
  });

  it("mixes old and new codes, each language from its own line", () => {
    const home = desc(
      "人聲 {vocalMixPrice}、全曲 {fullMixPrice}、混音 {mixPrice} 起；簡單 {simpleTransitionPrice}、剪輯 {editTransitionPrice}、銜接 {transitionPrice} 起，{days}",
      "Vocal {vocalMixPrice}, full {fullMixPrice}, mix {mixPrice}; simple {simpleTransitionPrice}, edit {editTransitionPrice}, transition {transitionPrice}; {days}",
    );
    expect(homeDescription(deck("zh", { home }))).toBe(
      "人聲 NT$4,000、全曲 NT$7,000、混音 NT$4,000 起；簡單 NT$1,000、剪輯 NT$4,500、銜接 NT$1,000 起，2～14 個工作日",
    );
    expect(homeDescription(deck("en", { home }))).toBe(
      "Vocal NT$4,000, full NT$7,000, mix NT$4,000; simple NT$1,000, edit NT$4,500, transition NT$1,000; 2–14 business days",
    );
  });

  it("follows changed prices while old codes still take the lower", () => {
    const prices = {
      vocal_mix: 9000,
      full_mix: 8500,
      simple_transition: 6000,
      edit_transition: 5500,
    };
    for (const lang of ["zh", "en"] as const)
      expect(
        say(lang, `${ALL_NEW}|{mixPrice}|{transitionPrice}`, { prices }),
      ).toBe("NT$9,000／NT$8,500／NT$6,000／NT$5,500|NT$8,500|NT$5,500");
  });

  describe.each(PAIRS)("{%s}", (code, id) => {
    const missing: [string, Options][] = [
      ["has no price", { prices: { [id]: null } }],
      ["is not in TWD", { currency: { [id]: "USD" } }],
      ["is not published", { without: [id] }],
    ];
    const others = PAIRS.filter(([other]) => other !== code);

    it.each(missing)("drops the line if its service %s", (_, options) => {
      for (const lang of ["zh", "en"] as const) {
        expect(say(lang, `x {${code}}`, options)).toBeNull();
        expect(say(lang, ALL_NEW, options)).toBeNull();
      }
    });

    it.each(missing)("is unused by others if it %s", (_, options) => {
      const text = others.map(([other]) => `{${other}}`).join("|");
      const want = others.map(([, , price]) => price).join("|");
      for (const lang of ["zh", "en"] as const)
        expect(say(lang, text, options)).toBe(want);
    });
  });

  it.each([
    "{VocalMixPrice}",
    "{vocalmixprice}",
    "{FullMixPrice}",
    "{simpletransitionPrice}",
    "{editTransitionprice}",
    "{ vocalMixPrice }",
    "｛vocalMixPrice｝",
    "｛fullMixPrice｝",
    "﹛simpleTransitionPrice﹜",
    "{editTransitionPrice｝",
  ])("still drops the whole line for %s", (bad) => {
    for (const lang of ["zh", "en"] as const)
      expect(say(lang, `{vocalMixPrice} ${bad}`)).toBeNull();
    expect(unknownCodes(bad, CODES.home)).not.toEqual([]);
  });
});

describe("where the new codes are allowed", { timeout: 5000 }, () => {
  it("lists them for home only", () => {
    expect(CODES.home).toEqual(expect.arrayContaining([...NEW, ...OLD]));
    for (const code of NEW) {
      expect(CODES.service).not.toContain(code);
      expect(CODES.software).not.toContain(code);
      expect(unknownCodes(`{${code}}`, CODES.home)).toEqual([]);
      expect(unknownCodes(`{${code}}`, CODES.service)).toEqual([`{${code}}`]);
      expect(unknownCodes(`{${code}}`, CODES.software)).toEqual([`{${code}}`]);
    }
  });

  it.each(NEW)("makes a service line null for {%s}", (code) => {
    for (const id of IDS)
      for (const lang of ["zh", "en"] as const) {
        const home = {
          [`${id}_lead`]: line(`x {${code}}`),
          [`${id}_intro`]: line(`{price} {${code}}`),
        };
        expect(serviceCopy(deck(lang, { home }), id)).toMatchObject({
          lead: null,
          intro: null,
        });
      }
  });

  it.each(NEW)("makes the software search text null for {%s}", (code) => {
    const software = {
      searchTitle: line(`x {${code}}`),
      searchDesc: line(`y {${code}}`),
    };
    for (const lang of ["zh", "en"] as const)
      expect(softwareSearch(deck(lang, { software }))).toEqual({
        title: null,
        description: null,
      });
  });
});

describe("editor hint of the home group", { timeout: 5000 }, () => {
  it("names the four new codes and the three old ones", () => {
    const group = SEARCH.home.find((item) => item.title === "首頁");
    for (const code of [...NEW, ...OLD])
      expect(group?.hint).toContain(`{${code}}`);
    expect(group?.codes).toBe(CODES.home);
  });
});
