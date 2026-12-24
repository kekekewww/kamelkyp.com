import { expect, type Page, test } from "@playwright/test";

async function checkMeters(page: Page, status: 404 | 500) {
  const meters = page.locator(".xlost .xmets svg");
  await expect(meters).toHaveCount(2);
  for (const meter of await meters.all()) {
    const needle = meter.locator(".needle path");
    await expect(needle).toBeVisible();
    // Compare painted positions after both SVG and CSS transforms.
    const { x, y } = await needle.evaluate((path) => {
      const frame = path.closest("svg")?.getBoundingClientRect();
      if (!frame) throw new Error("Missing meter frame");
      const rect = path.getBoundingClientRect();
      return {
        x: (rect.left + rect.width / 2 - frame.left) / frame.width,
        y: (rect.top + rect.height / 2 - frame.top) / frame.height,
      };
    });
    expect(x).toBeGreaterThan(status === 404 ? 0.25 : 0.56);
    expect(x).toBeLessThan(status === 404 ? 0.44 : 0.75);
    expect(y).toBeGreaterThan(0.6);
    expect(y).toBeLessThan(0.85);
  }
}

for (const lang of ["zh", "en"] as const) {
  test(`${lang} both needles point left on 404 and right at the 500 angle`, async ({
    page,
    isMobile,
  }) => {
    await page.setViewportSize(
      isMobile ? { width: 390, height: 664 } : { width: 1440, height: 900 },
    );
    const path = `/${lang}/unknown`;
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.locator("html")).toHaveAttribute(
      "lang",
      lang === "zh" ? "zh-Hant" : "en",
    );
    await expect(page.locator(".xlost .xcode")).toHaveText("404");
    await checkMeters(page, 404);

    // CI has no public 500 route. Exercise the same SVG pivot at the other
    // extreme. The SSR tests verify both angles on the real error component.
    await page.locator(".xlost .xmets .needle").evaluateAll((hands) => {
      for (const hand of hands)
        hand.setAttribute("transform", "rotate(44 80 98)");
    });
    await checkMeters(page, 500);
  });
}
