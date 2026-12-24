import { describe, expect, it } from "vitest";
import {
  homeDescription,
  serviceCopy,
  softwareSearch,
} from "../../app/components/deck/search-copy";
import {
  fill,
  money,
  serviceLine,
  unknownCodes,
} from "../../app/components/deck/search-fill";
import type { DeckData } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import type { ServiceId } from "../../app/lib/services/service-id";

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

const row = (
  amount: number | null = 4000,
  turnaround = "5～7 個工作日",
  currency = "TWD",
) => ({
  price: amount === null ? null : { amount, currency },
  turnaround,
});

describe("filling one line", () => {
  it("replaces every occurrence of the known codes", () => {
    expect(
      serviceLine(" 甲 {price} 起，乙 {days}，再一次 {price} ", row()),
    ).toBe("甲 NT$4,000 起，乙 5～7 個工作日，再一次 NT$4,000");
    expect(money(1234567)).toBe("NT$1,234,567");
  });

  it.each([
    ["an unknown code", "價格 {cost}"],
    ["a home code on a service", "價格 {mixPrice}"],
    ["a wrong capital", "價格 {Price}"],
    ["spaces inside", "價格 { price }"],
    ["an empty code", "價格 {}"],
    ["a property of Object", "{constructor}"],
    ["another property of Object", "{__proto__}"],
    ["an unclosed brace", "價格 {price"],
    ["an unopened brace", "價格 price}"],
    ["doubled braces", "價格 {{price}}"],
    ["nested braces", "價格 {pri{days}ce}"],
    ["full-width braces", "價格 ｛price｝"],
    ["one full-width brace", "{price} 起｝"],
    ["a good code beside a bad one", "{price} 起 {oops}"],
    ["nothing", ""],
    ["only spaces", "   "],
  ])("drops the whole line for %s", (_, template) => {
    expect(serviceLine(template, row())).toBeNull();
  });

  it("drops the line when a value it needs is missing", () => {
    expect(serviceLine("{price} 起", row(null))).toBeNull();
    expect(serviceLine("{price} 起", row(4000, "", "TWD"))).toBe("NT$4,000 起");
    expect(serviceLine("{price} 起", row(4000, "x", "USD"))).toBeNull();
    expect(serviceLine("約 {days}", row(4000, ""))).toBeNull();
    // A line that needs neither still reads.
    expect(serviceLine("可以先聊", row(null, ""))).toBe("可以先聊");
    expect(fill(undefined, {})).toBeNull();
  });

  it("does not let a value bring a brace or a replacement pattern in", () => {
    expect(serviceLine("約 {days}", row(4000, "{days}"))).toBeNull();
    expect(serviceLine("約 {days}", row(4000, "｛三天｝"))).toBeNull();
    expect(serviceLine("約 {days}", row(4000, "$& $1"))).toBe("約 $& $1");
  });

  it("names what is wrong as it was typed, and nothing that is right", () => {
    expect(unknownCodes("{price} {days}", ["price", "days"])).toEqual([]);
    expect(
      unknownCodes("{price} {cost} ｛days｝ {days", ["price", "days"]),
    ).toEqual(["{cost}", "｛", "｝", "{"]);
    expect(unknownCodes("{price}", [])).toEqual(["{price}"]);
  });
});

const template = (zh: string, en = "") => ({ zh, en });

describe("opening line and search text of a service", () => {
  const home = {
    vocal_mix_lead: template("人聲 {price} 起，{days}", "From {price}, {days}"),
    vocal_mix_intro: template("介紹 {price}／{days}", "About {price}, {days}"),
  };

  it("uses the current price and days, in each language's form", () => {
    expect(serviceCopy(deck("zh", { home }), "vocal_mix")).toMatchObject({
      lead: "人聲 NT$4,000 起，5～7 個工作日",
      intro: "介紹 NT$4,000／5～7 個工作日",
      amount: 4000,
      name: "人聲混音",
    });
    expect(serviceCopy(deck("en", { home }), "vocal_mix")).toMatchObject({
      lead: "From NT$4,000, 5–7 business days",
      intro: "About NT$4,000, 5–7 business days",
      name: "Vocal mixing",
    });
  });

  it("follows a changed price or turnaround", () => {
    const changed: Options = {
      home,
      prices: { vocal_mix: 5200 },
      days: { vocal_mix: "8–9 個工作日" },
    };
    expect(serviceCopy(deck("zh", changed), "vocal_mix")?.lead).toBe(
      "人聲 NT$5,200 起，8～9 個工作日",
    );
  });

  it("keeps the two fields and the two languages apart", () => {
    const only = { vocal_mix_lead: template("只有中文開頭句 {price}") };
    expect(serviceCopy(deck("zh", { home: only }), "vocal_mix")).toMatchObject({
      lead: "只有中文開頭句 NT$4,000",
      intro: null,
    });
    expect(serviceCopy(deck("en", { home: only }), "vocal_mix")).toMatchObject({
      lead: null,
      intro: null,
    });
    // Another service is untouched.
    expect(serviceCopy(deck("zh", { home }), "full_mix")).toMatchObject({
      lead: null,
      intro: null,
    });
  });

  it("is nothing for a service that is not published", () => {
    expect(
      serviceCopy(deck("zh", { home, without: ["vocal_mix"] }), "vocal_mix"),
    ).toBeNull();
  });
});

describe("home description", () => {
  const home = {
    searchDesc: template(
      "混音 {mixPrice} 起，銜接 {transitionPrice} 起，{days}",
      "Mixing {mixPrice}, transitions {transitionPrice}, {days}",
    ),
  };

  it("takes the lowest price of each pair and the range of all four", () => {
    expect(homeDescription(deck("zh", { home }))).toBe(
      "混音 NT$4,000 起，銜接 NT$1,000 起，2～14 個工作日",
    );
    expect(homeDescription(deck("en", { home }))).toBe(
      "Mixing NT$4,000, transitions NT$1,000, 2–14 business days",
    );
  });

  it("moves with prices and days, whichever of the pair is cheaper", () => {
    expect(
      homeDescription(
        deck("zh", {
          home,
          prices: { vocal_mix: 9000, simple_transition: 8000 },
          days: { full_mix: "20 個工作日" },
        }),
      ),
    ).toBe("混音 NT$7,000 起，銜接 NT$4,500 起，2～20 個工作日");
  });

  it("takes the other of a pair when one has no price", () => {
    expect(
      homeDescription(deck("zh", { home, prices: { vocal_mix: null } })),
    ).toContain("混音 NT$7,000 起");
  });

  it("is left out when a pair has no price at all", () => {
    for (const pair of [
      ["vocal_mix", "full_mix"],
      ["simple_transition", "edit_transition"],
    ]) {
      const prices = Object.fromEntries(pair.map((id) => [id, null]));
      expect(homeDescription(deck("zh", { home, prices }))).toBeNull();
      expect(
        homeDescription(deck("zh", { home, without: pair as ServiceId[] })),
      ).toBeNull();
    }
  });

  it("drops {days} unless all four turnarounds are in the standard form", () => {
    for (const bad of ["", "約一週", "5 到 7 天", "5–7 個工作日起"]) {
      const options = { home, days: { edit_transition: bad } };
      expect(homeDescription(deck("zh", options)), bad).toBeNull();
    }
    expect(
      homeDescription(deck("zh", { home, without: ["full_mix"] })),
    ).toBeNull();
    // A line that does not ask for days is not affected.
    expect(
      homeDescription(
        deck("zh", {
          home: { searchDesc: template("{mixPrice} 起") },
          days: { edit_transition: "約一週" },
        }),
      ),
    ).toBe("NT$4,000 起");
  });

  it("does not know the service codes, and each language stands alone", () => {
    for (const code of ["{price}", "{nope}", "｛days｝"])
      expect(
        homeDescription(
          deck("zh", { home: { searchDesc: template(`x ${code}`) } }),
        ),
      ).toBeNull();
    const zhOnly = { searchDesc: template("只有中文") };
    expect(homeDescription(deck("zh", { home: zhOnly }))).toBe("只有中文");
    expect(homeDescription(deck("en", { home: zhOnly }))).toBeNull();
    expect(homeDescription(deck("zh"))).toBeNull();
  });
});

describe("software page search text", () => {
  it("takes plain words and refuses any code", () => {
    const software = {
      searchTitle: template("自寫工具", "Own tools"),
      searchDesc: template("做過的東西 {price}", "Things made"),
    };
    expect(softwareSearch(deck("zh", { software }))).toEqual({
      title: "自寫工具",
      description: null,
    });
    expect(softwareSearch(deck("en", { software }))).toEqual({
      title: "Own tools",
      description: "Things made",
    });
    expect(softwareSearch(deck("zh"))).toEqual({
      title: null,
      description: null,
    });
    for (const code of ["{days}", "{price}", "{", "｝"])
      expect(
        softwareSearch(
          deck("zh", {
            software: { searchTitle: template(`標題 ${code}`) },
          }),
        ).title,
      ).toBeNull();
  });
});
