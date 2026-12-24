import { expect, test } from "@playwright/test";

test("approved embeds load on click while Dropbox remains a link", async ({
  page,
}) => {
  const browserErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });
  page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.route("https://drive.google.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Drive preview</p>" }),
  );
  await page.goto("/en/works/security-media-test");

  await expect(page.locator("iframe")).toHaveCount(0);
  const loadPreview = page.getByRole("button", { name: "Load preview" });
  const driveFrame = page.locator(
    'iframe[title="Google Drive: Drive preview"]',
  );
  await expect(async () => {
    if ((await driveFrame.count()) === 0) await loadPreview.click();
    await expect(driveFrame).toBeVisible();
  }).toPass();
  await expect(page.locator('iframe[src*="dropbox.com"]')).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open external media" }),
  ).toHaveAttribute("href", /dropbox\.com/);
  const localVite = process.env.PREVIEW_URL?.includes(":5173") ?? false;
  expect(
    browserErrors.filter((message) => {
      if (/hydrated but some attributes/i.test(message)) return true;
      if (/Loading the font 'data:font\//i.test(message)) return false;
      return !localVite && /content security policy/i.test(message);
    }),
  ).toEqual([]);
});
