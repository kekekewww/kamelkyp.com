import { describe, expect, it } from "vitest";
import {
  hasActiveFilters,
  homepageSlots,
  isManualOrder,
  parseProjectListParams,
} from "../../app/components/studio/projects/project-list";
import { studioRelative } from "../../app/lib/time/studio-display";

const params = (query: string) => new URLSearchParams(query);

describe("parseProjectListParams", () => {
  it("defaults to active entries in manual order", () => {
    expect(parseProjectListParams(params(""))).toEqual({
      q: "",
      status: "active",
      categoryId: null,
      year: null,
      featured: null,
      sort: "order",
    });
  });

  it("reads every filter from the URL", () => {
    expect(
      parseProjectListParams(
        params(
          "q=%20Signal%20&status=archived&category=term-project_category-ai&year=2025&featured=1&sort=updated",
        ),
      ),
    ).toEqual({
      q: "Signal",
      status: "archived",
      categoryId: "term-project_category-ai",
      year: 2025,
      featured: true,
      sort: "updated",
    });
    expect(parseProjectListParams(params("featured=0")).featured).toBe(false);
  });

  it("ignores values it does not understand", () => {
    expect(
      parseProjectListParams(
        params(
          "status=deleted&year=nineteen&sort=random&featured=maybe&category=",
        ),
      ),
    ).toEqual({
      q: "",
      status: "active",
      categoryId: null,
      year: null,
      featured: null,
      sort: "order",
    });
    expect(parseProjectListParams(params("year=1800")).year).toBeNull();
    expect(
      parseProjectListParams(params(`q=${"x".repeat(300)}`)).q,
    ).toHaveLength(200);
  });
});

describe("manual order", () => {
  it("is available only without search, filters or another sort", () => {
    const base = parseProjectListParams(params(""));
    expect(isManualOrder(base)).toBe(true);
    expect(hasActiveFilters(base)).toBe(false);
    for (const query of [
      "q=signal",
      "status=draft",
      "category=term-project_category-ai",
      "year=2026",
      "featured=1",
      "sort=year",
    ]) {
      expect(isManualOrder(parseProjectListParams(params(query))), query).toBe(
        false,
      );
    }
    expect(hasActiveFilters(parseProjectListParams(params("sort=year")))).toBe(
      false,
    );
    expect(hasActiveFilters(parseProjectListParams(params("q=x")))).toBe(true);
  });
});

describe("homepageSlots", () => {
  const live = { status: "published" as const, listed: true };
  it("counts only live, listed rows against the homepage limit", () => {
    const slots = homepageSlots(
      [
        live,
        { status: "draft", listed: true },
        { status: "published", listed: false },
        live,
        live,
        { status: "draft", listed: true },
      ],
      2,
    );
    expect(slots.map((slot) => slot.state)).toEqual([
      "shown",
      "draft",
      "unlisted",
      "shown",
      "over",
      "draft",
    ]);
    // The cut line sits right before the first live row that does not fit.
    expect(slots.map((slot) => slot.cutBefore)).toEqual([
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it("draws no cut when everything fits", () => {
    const slots = homepageSlots([live, live], 4);
    expect(slots.some((slot) => slot.cutBefore)).toBe(false);
  });
});

describe("studioRelative", () => {
  const now = "2026-09-24T12:00:00Z"; // Taipei 20:00
  it("reads like a studio log", () => {
    expect(studioRelative("2026-09-24T11:59:40Z", now)).toBe("剛剛");
    expect(studioRelative("2026-09-24T11:55:00Z", now)).toBe("5 分鐘前");
    expect(studioRelative("2026-09-24T09:00:00Z", now)).toBe("3 小時前");
    expect(studioRelative("2026-09-22T12:00:00Z", now)).toBe("2 天前");
    expect(studioRelative("2026-08-01T12:00:00Z", now)).toBe("8月1日");
  });
});
