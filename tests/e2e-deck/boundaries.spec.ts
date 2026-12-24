import { expect, test } from "@playwright/test";

for (const locale of ["zh", "en"]) {
  test(`${locale} refuses preparation and submission before validating a case`, async ({
    request,
  }) => {
    // No usable draft, challenge or customer data, even on a misconfigured host.
    for (const endpoint of ["prepare", "submit"]) {
      const response = await request.post(`/api/commission/${endpoint}`, {
        maxRedirects: 0,
        data: {
          locale,
          draft: {},
          termVersionIds: [],
          termsAccepted: true,
          turnstileToken: "invalid",
        },
      });
      expect(response.status()).toBe(403);
      expect(await response.json()).toMatchObject({
        ok: false,
        error: { code: "commission_closed" },
      });
      expect(response.headers()["cache-control"]).toContain("no-store");
    }
  });
  test(`${locale} routes old links to the new public pages`, async ({
    request,
  }) => {
    for (const [from, to] of [
      ["services/software", "/software"],
      ["services", "#services"],
      ["commission", "#contact"],
      ["works", "#works"],
      ["mixing", "#services"],
      ["song-transition", "#services"],
      ["writing", ""],
      ["about", ""],
    ]) {
      const response = await request.get(`/${locale}/${from}`, {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(301);
      expect(response.headers()["cache-control"]).toBe("no-store");
      expect(new URL(response.headers().location, response.url()).href).toBe(
        new URL(`/${locale}${to}`, response.url()).href,
      );
    }
  });
  test(`${locale} keeps unpublished legal pages out of search`, async ({
    request,
  }) => {
    for (const path of ["terms", "privacy"]) {
      const response = await request.get(`/${locale}/${path}`);
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toContain('<meta name="robots" content="noindex"/>');
      expect(html).not.toContain('rel="canonical"');
    }
    for (const path of ["", "/software"]) {
      const html = await (await request.get(`/${locale}${path}`)).text();
      expect(html).not.toContain('name="robots"');
      expect(html).toContain('rel="canonical"');
    }
  });
}

test("the root still picks a language temporarily", async ({ request }) => {
  const response = await request.get("/", { maxRedirects: 0 });
  expect(response.status()).toBe(302);
});
