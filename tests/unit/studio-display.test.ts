import { describe, expect, it } from "vitest";
import {
  studioDate,
  studioDateTime,
  studioRelative,
  studioTime,
} from "../../app/lib/time/studio-display";

describe("Studio display dates", () => {
  it("prints Taipei date-times on a 12-hour clock", () => {
    expect(studioDateTime("2026-10-29T07:15:00Z")).toBe("2026/10/29 下午 3:15");
    expect(studioDateTime("2026-10-28T16:05:00Z")).toBe(
      "2026/10/29 上午 12:05",
    );
    expect(studioDateTime("2026-10-29T04:00:00Z")).toBe(
      "2026/10/29 下午 12:00",
    );
  });

  it("prints the Taipei time and the Taipei calendar day alone", () => {
    expect(studioTime("2026-10-29T06:02:00Z")).toBe("下午 2:02");
    expect(studioDate("2026-09-01T16:30:00Z")).toBe("2026/09/02");
  });

  it("prints nothing for an unparseable value", () => {
    expect(studioDateTime("nope")).toBe("");
    expect(studioTime("nope")).toBe("");
    expect(studioDate("nope")).toBe("");
  });
});

describe("Studio relative time", () => {
  const now = "2026-10-29T07:00:00Z"; // Taipei 15:00

  it.each([
    ["2026-10-29T06:59:30Z", "剛剛"],
    ["2026-10-29T07:05:00Z", "剛剛"], // future
    ["2026-10-29T06:55:00Z", "5 分鐘前"],
    ["2026-10-29T04:00:00Z", "3 小時前"],
    ["2026-10-28T16:30:00Z", "14 小時前"], // Taipei 00:30 same day
    ["2026-10-28T15:30:00Z", "昨天"], // Taipei 23:30 previous day
    ["2026-10-26T07:00:00Z", "3 天前"],
    ["2026-09-02T07:00:00Z", "9月2日"],
    ["2025-12-31T07:00:00Z", "2025/12/31"],
    ["bad", ""],
  ])("describes %s as %s", (iso, expected) => {
    expect(studioRelative(iso, now)).toBe(expected);
  });
});
