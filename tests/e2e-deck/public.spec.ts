import { expect, type Page, test } from "@playwright/test";

const emptySnapshot = process.env.E2E_LOOPBACK === "1";
const services = [
  ["mixing", "full", "full_mix"],
  ["mixing", "vocal", "vocal_mix"],
  ["song-transition", "simple", "simple_transition"],
  ["song-transition", "edit", "edit_transition"],
] as const;

async function visit(page: Page, path: string, status = 200) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(status);
  expect(new URL(page.url()).pathname).toBe(path);
  await expect(page.locator("html")).toHaveAttribute(
    "lang",
    path.startsWith("/zh/") || path === "/zh" ? "zh-Hant" : "en",
  );
  await expect(
    page.locator(
      'a[href$="/terms"], a[href$="/privacy"], a[href*="/commission/"]',
    ),
  ).toHaveCount(0);
}

for (const lang of ["zh", "en"] as const) {
  const home = `/${lang}`;
  const en = lang === "en";
  test(`${lang} deck and software render safely before a first release`, async ({
    page,
  }) => {
    await visit(page, home);
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      page.url(),
    );
    await expect(page.locator("#services .srow .price")).toHaveCount(2);
    await expect(
      page.locator("#services .kinds").filter({ hasText: "NT$" }),
    ).toHaveCount(0);
    await expect(page.locator("#contact #form .svcs")).toBeVisible();
    await expect(page.locator("iframe, video[src], audio[src]")).toHaveCount(0);
    if (emptySnapshot) {
      await expect(page.locator("#works, #video")).toHaveCount(0);
    }
    if (emptySnapshot || !(await page.locator("#machine").count())) {
      await expect(page.locator('#machine, a[href="#machine"]')).toHaveCount(0);
    } else {
      await expect(page.locator("#machine #play")).toBeEnabled();
    }
    await expect(page.locator(`nav a[href="${home}/software"]`)).toHaveCount(1);
    await visit(page, `${home}/software`);
    await expect(page.locator("body.v-a main h1")).toBeVisible();
    await expect(page.locator('#contact a[href^="mailto:"]')).toBeVisible();
    if (emptySnapshot) {
      await expect(
        page.locator('article[id^="project-"], #works, #honors'),
      ).toHaveCount(0);
    }
  });

  for (const [category, kind, id] of services) {
    const path = `${home}/${category}/${kind}`;
    test(`${path} keeps the live price and selects the matching email brief`, async ({
      page,
    }) => {
      await visit(page, home);
      const link = page.locator(`#services a[href="${path}"]`);
      const group = page
        .locator("#services .srow")
        .filter({ has: page.locator(`a[href="${path}"]`) });
      const starting = await group.locator(".price").innerText();
      await link.click();
      await expect(page).toHaveURL(path);
      const cost = page.locator(".xsvc .xcost");
      // Preview has no FX seed. A usable quote adds whole USD only in English.
      await expect(cost).toHaveText(
        en
          ? /^From NT\$[1-9]\d{0,2}(?:,\d{3})*(?: \(about US\$\d{1,3}(?:,\d{3})*\))?$/
          : /^NT\$[1-9]\d{0,2}(?:,\d{3})* 起$/,
      );
      const amount = (text: string) =>
        Number(text.match(/NT\$([\d,]+)/)?.[1]?.replaceAll(",", ""));
      const other = services.find(([c, k]) => c === category && k !== kind);
      if (!other) throw new Error("Missing paired service");
      const own = amount(await cost.innerText());
      await visit(page, `${home}/${category}/${other[1]}`);
      const paired = amount(await cost.innerText());
      expect(amount(starting)).toBe(Math.min(own, paired));
      await visit(page, path);
      const book = page.locator(".xsvc a.xbook");
      const target = `${home}?service=${id}#contact`;
      await expect(book).toHaveAttribute("href", target);
      await book.click();
      await expect(page).toHaveURL(target);
      const mix = category === "mixing";
      await expect(
        page.locator(`#contact [data-svc-key="${mix ? "mix" : "transition"}"]`),
      ).toHaveAttribute("aria-expanded", "true");
      await expect(
        page.locator(
          `#fields input[name="${mix ? "scope" : "way"}"][value="${kind}"]`,
        ),
      ).toBeChecked();
      await expect(page.locator("#copyAll")).toBeVisible();
    });

    test(`${path} wizard stays closed`, async ({ page }) => {
      await visit(page, `${home}/commission/${category}/${kind}`, 404);
      await expect(page.locator(".xlost .xcode")).toHaveText("404");
      await expect(page.locator("form")).toHaveCount(0);
    });
  }

  for (const document of ["terms", "privacy"]) {
    test(`${lang} ${document} shows the unpublished state on direct access`, async ({
      page,
    }) => {
      await visit(page, `${home}/${document}`);
      await expect(page.locator(".xlaw .xblank")).toContainText(
        en ? "Not published yet" : "尚未發布",
      );
      await expect(page.locator(".xlaw article")).toHaveCount(0);
    });
  }
}
