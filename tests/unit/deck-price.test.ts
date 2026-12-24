import { expect, it } from "vitest";
import { priceText } from "../../app/components/deck/price";
import type { FxSnapshot } from "../../app/lib/pricing/fx-repository.server";

const fx: FxSnapshot = {
  rateDate: "2026-12-22",
  rateScaled: 3_050_000,
  scale: 100_000_000,
  source: "Frankfurter",
  fetchedAt: "2026-12-22T15:00:00Z",
};

it("keeps currency labels and spaces in the text, rounding only the USD display", () => {
  expect(priceText("zh", 7000, fx)).toBe("NT$7,000 起");
  expect(priceText("en", 7000, fx)).toBe("From NT$7,000 (about US$214)");
  expect(priceText("en", 4000, fx)).toBe("From NT$4,000 (about US$122)");
  expect(priceText("en", null, fx)).not.toMatch(/\$|NaN|\(\)/);
  expect(priceText("zh", null, fx)).toBe("依專案報價");
});
it("omits the entire USD suffix if FX is missing or invalid", () => {
  expect(priceText("en", 7000, null)).toBe("From NT$7,000");
  for (const rateScaled of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
    expect(priceText("en", 7000, { ...fx, rateScaled })).toBe("From NT$7,000");
  }
});
