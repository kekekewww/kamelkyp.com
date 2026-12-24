import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Process } from "../../app/components/deck/contact-process";
import {
  type DayRange,
  DEFAULT_EMAIL,
  daysLabel,
  daysText,
  liveDays,
  parseAmount,
  parseDay,
  processRange,
  publicEmail,
} from "../../app/lib/cms/business-panel";

describe("parseAmount", () => {
  it.each([
    ["4000", 4000],
    ["4,000", 4000],
    ["1,234,567", 1234567],
    [" 4000 ", 4000],
    ["NT$4,000", 4000],
    ["nt$ 4000", 4000],
    ["NT 4000", 4000],
    ["４０００", 4000],
    ["ＮＴ＄４，０００", 4000],
    ["ＮＴ$ 4000", 4000],
  ])("reads %j", (raw, value) => {
    expect(parseAmount(raw)).toBe(value);
  });

  it.each([
    "",
    "   ",
    "0",
    "-1",
    "4000.5",
    "4000.00",
    "1,00",
    "10,0000",
    ",100",
    "4000元",
    "abc",
    "NT$",
    "1e3",
    "9".repeat(30),
  ])("refuses %j", (raw) => {
    expect(parseAmount(raw)).toBeNull();
  });
});

describe("parseDay", () => {
  it("reads whole days from 1 to 365", () => {
    expect(parseDay("1")).toBe(1);
    expect(parseDay(" 14 ")).toBe(14);
    expect(parseDay("１４")).toBe(14);
    expect(parseDay("365")).toBe(365);
  });

  it.each(["", "0", "366", "-1", "1.5", "7天", "1000"])("refuses %j", (raw) => {
    expect(parseDay(raw)).toBeNull();
  });
});

describe("liveDays and daysText", () => {
  it("reads the seeded format and a single day", () => {
    expect(liveDays({ zh: "7–14 個工作日", en: "7–14 business days" })).toEqual(
      [7, 14],
    );
    expect(liveDays({ zh: "5 個工作日", en: "5 business days" })).toEqual([
      5, 5,
    ]);
    expect(liveDays({ zh: "1 個工作日", en: "1 business day" })).toEqual([
      1, 1,
    ]);
  });

  it("gives null for free text or two different ranges", () => {
    expect(liveDays({ zh: "約兩週", en: "About two weeks" })).toBeNull();
    expect(liveDays({ zh: "7 個工作日", en: "About a week" })).toBeNull();
    expect(liveDays({ zh: "", en: "" })).toBeNull();
    expect(
      liveDays({ zh: "7–14 個工作日", en: "5–14 business days" }),
    ).toBeNull();
    expect(
      liveDays({ zh: "7–14 個工作日", en: "7–10 business days" }),
    ).toBeNull();
  });

  it.each<DayRange>([
    [1, 1],
    [2, 2],
    [1, 3],
    [7, 14],
    [365, 365],
  ])("round-trips %i to %i", (from, to) => {
    expect(liveDays(daysText([from, to]))).toEqual([from, to]);
  });
});

describe("processRange", () => {
  const four: DayRange[] = [
    [5, 7],
    [7, 14],
    [3, 5],
    [7, 14],
  ];

  it("spans all four services", () => {
    expect(processRange(four)).toEqual([3, 14]);
  });

  it("shows nothing unless all four state a range", () => {
    expect(processRange([...four.slice(0, 3), null])).toBeNull();
    expect(processRange(four.slice(0, 3))).toBeNull();
    expect(processRange([])).toBeNull();
  });
});

describe("agreement with the process section", () => {
  const ids = ["vocal_mix", "full_mix", "simple_transition", "edit_transition"];
  const cases: DayRange[][] = [
    [
      [5, 7],
      [7, 14],
      [3, 5],
      [7, 14],
    ],
    [
      [5, 5],
      [5, 5],
      [5, 5],
      [5, 5],
    ],
    [
      [1, 1],
      [1, 1],
      [1, 1],
      [1, 1],
    ],
    [
      [1, 2],
      [30, 30],
      [10, 20],
      [2, 4],
    ],
  ];

  it.each(cases)("prints the same range (%#)", (...ranges) => {
    const range = processRange(ranges);
    if (!range) throw new Error("expected a range");
    for (const lang of ["zh", "en"] as const) {
      const days = Object.fromEntries(
        ids.map((id, i) => [id, daysText(ranges[i] as DayRange)[lang]]),
      );
      const html = renderToStaticMarkup(
        createElement(Process, { lang, days, text: {} }),
      );
      const expected = lang === "zh" ? daysLabel(range) : daysText(range).en;
      expect(html).toContain(`<p class="days">${expected}</p>`);
    }
  });
});

describe("publicEmail", () => {
  const stored = "owner@example.com";

  it("uses the stored address only once confirmed", () => {
    expect(
      publicEmail({ contactEmail: stored, contactEmailConfirmedAt: null }),
    ).toBe(DEFAULT_EMAIL);
    expect(
      publicEmail({
        contactEmail: stored,
        contactEmailConfirmedAt: "2026-12-01T00:00:00Z",
      }),
    ).toBe(stored);
  });

  it("falls back when the confirmed address is blank", () => {
    expect(
      publicEmail({
        contactEmail: "  ",
        contactEmailConfirmedAt: "2026-12-01T00:00:00Z",
      }),
    ).toBe(DEFAULT_EMAIL);
  });
});
