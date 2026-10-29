import { describe, expect, it } from "vitest";
import { groupServices } from "../../app/components/studio/services/grouping";
import {
  formatMoney,
  PRICE_MODE_OPTIONS,
  servicePriceLabel,
} from "../../app/components/studio/services/price";
import type { Term } from "../../app/lib/cms/schemas/taxonomy";
import { studioRelative } from "../../app/lib/time/studio-display";

describe("studioRelative", () => {
  const now = "2026-09-25T10:00:00.000Z"; // Taipei 18:00
  it("reads like a person would say it", () => {
    expect(studioRelative("2026-09-25T09:59:40.000Z", now)).toBe("剛剛");
    expect(studioRelative("2026-09-25T09:55:00.000Z", now)).toBe("5 分鐘前");
    expect(studioRelative("2026-09-25T07:00:00.000Z", now)).toBe("3 小時前");
    expect(studioRelative("2026-09-24T08:00:00.000Z", now)).toBe("昨天");
    expect(studioRelative("2026-09-21T10:00:00.000Z", now)).toBe("4 天前");
    expect(studioRelative("2026-09-02T10:00:00.000Z", now)).toBe("9月2日");
    expect(studioRelative("2025-12-31T10:00:00.000Z", now)).toBe("2025/12/31");
  });

  it("never shows a time in the future", () => {
    expect(studioRelative("2026-09-25T10:05:00.000Z", now)).toBe("剛剛");
  });
});

describe("service prices", () => {
  it("formats whole currency units with the currency prefix", () => {
    expect(formatMoney(8000, "TWD")).toBe("NT$8,000");
    expect(formatMoney(1200, "USD")).toBe("US$1,200");
  });

  it("labels every price mode without inventing a number", () => {
    const base = {
      commissionServiceId: null,
      livePrice: null,
      priceAmount: null,
      currency: null,
    } as const;
    expect(servicePriceLabel({ ...base, priceMode: "custom_quote" })).toBe(
      "客製報價",
    );
    expect(servicePriceLabel({ ...base, priceMode: "contact" })).toBe(
      "聯絡洽詢",
    );
    expect(servicePriceLabel({ ...base, priceMode: "fixed" })).toBe(
      "固定價格 · 尚未設定價格",
    );
    expect(servicePriceLabel({ ...base, priceMode: "starting_from" })).toBe(
      "起價 · 尚未設定價格",
    );
    expect(
      servicePriceLabel({
        ...base,
        priceMode: "starting_from",
        priceAmount: 500,
        currency: "USD",
      }),
    ).toBe("US$500 起");
    expect(
      servicePriceLabel({
        ...base,
        priceMode: "fixed",
        priceAmount: 3000,
        currency: "TWD",
      }),
    ).toBe("NT$3,000");
  });

  it("reads commission prices only from the live price rule", () => {
    expect(
      servicePriceLabel({
        commissionServiceId: "full_mix",
        livePrice: { baseTwd: 4321, versionId: "v1" },
        priceMode: "starting_from",
        priceAmount: null,
        currency: null,
      }),
    ).toBe("NT$4,321 起");
    expect(
      servicePriceLabel({
        commissionServiceId: "full_mix",
        livePrice: null,
        priceMode: "starting_from",
        priceAmount: null,
        currency: null,
      }),
    ).toBe("沒有生效中的價格");
  });

  it("offers the four price modes in the brief's order", () => {
    expect(PRICE_MODE_OPTIONS.map((option) => option.value)).toEqual([
      "fixed",
      "starting_from",
      "custom_quote",
      "contact",
    ]);
    expect(PRICE_MODE_OPTIONS.map((option) => option.label)).toEqual([
      "固定價格",
      "起價",
      "客製報價",
      "聯絡洽詢",
    ]);
    expect(PRICE_MODE_OPTIONS.map((option) => option.description)).toEqual([
      "整個服務一個價格。",
      "最低價格；最終報價依專案而定。",
      "不顯示數字。訪客會請你報價。",
      "不顯示數字。訪客會先與你聯絡。",
    ]);
  });
});

describe("groupServices", () => {
  const term = (id: string, en: string, archivedAt: string | null = null) =>
    ({
      id,
      vocabulary: "service_group",
      slug: id,
      label: { zh: en, en },
      data: {},
      sortOrder: 0,
      archivedAt,
    }) satisfies Term;

  it("groups rows in taxonomy order and keeps ungrouped rows last", () => {
    const groups = groupServices(
      [
        { id: "a", groupTermId: "g2" },
        { id: "b", groupTermId: null },
        { id: "c", groupTermId: "g1" },
        { id: "d", groupTermId: "g2" },
      ],
      [term("g1", "Mixing"), term("g2", "Software"), term("g3", "Empty")],
    );
    expect(
      groups.map((group) => [
        group.term?.id ?? null,
        group.rows.map((row) => row.id),
      ]),
    ).toEqual([
      ["g1", ["c"]],
      ["g2", ["a", "d"]],
      [null, ["b"]],
    ]);
  });
});
