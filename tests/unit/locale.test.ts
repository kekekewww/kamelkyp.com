import { describe, expect, it } from "vitest";
import {
  getPreferredLocale,
  parseLocaleCookie,
} from "../../app/lib/i18n/locale-cookie.server";
import { localePath, switchLocalePath } from "../../app/lib/i18n/path";

describe("locale selection", () => {
  it("prefers an explicit cookie over Accept-Language", () => {
    expect(
      getPreferredLocale({
        cookieHeader: "kamel_locale=en",
        acceptLanguage: "zh-TW,zh;q=0.9",
      }),
    ).toBe("en");
  });

  it("uses zh only when the browser preference starts with zh", () => {
    expect(
      getPreferredLocale({ cookieHeader: null, acceptLanguage: "zh-TW" }),
    ).toBe("zh");
    expect(
      getPreferredLocale({ cookieHeader: null, acceptLanguage: "ja-JP" }),
    ).toBe("en");
  });

  it("with chineseFirst, defaults to zh unless English comes before Chinese", () => {
    const cases: Array<[string | null, "zh" | "en"]> = [
      [null, "zh"],
      ["", "zh"],
      ["*", "zh"],
      ["fr-CA", "zh"],
      ["ja-JP", "zh"],
      ["en-US,en;q=0.9", "en"],
      ["zh-TW,zh;q=0.9,en;q=0.8", "zh"],
      ["ja,en-US;q=0.9,zh;q=0.8", "en"],
      ["en;q=0.5,zh-TW;q=0.8", "zh"],
      ["zh;q=0,en", "en"],
      ["en;q=abc,zh", "zh"],
      ["EN-gb", "en"],
    ];
    for (const [acceptLanguage, expected] of cases) {
      expect(
        getPreferredLocale({
          cookieHeader: null,
          acceptLanguage,
          chineseFirst: true,
        }),
        `Accept-Language: ${acceptLanguage}`,
      ).toBe(expected);
    }
  });

  it("rejects an invalid locale cookie", () => {
    expect(parseLocaleCookie("kamel_locale=fr")).toBeNull();
  });

  it("switches locale without changing the rest of the path", () => {
    expect(switchLocalePath("/zh/mixing/full", "en")).toBe("/en/mixing/full");
    expect(localePath("zh", "/works")).toBe("/zh/works");
  });
});
