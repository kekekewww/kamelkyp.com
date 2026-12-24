import { expect, type Locator, type Page, test } from "@playwright/test";

// Keyboard input must land wherever the pointer actually focused.
async function typeAt(page: Page, field: Locator, value: string) {
  await field.click();
  await expect(field).toBeFocused();
  await page.keyboard.type(value);
  await expect(field).toHaveValue(value);
  await expect(field).toHaveCSS("font-size", "16px");
}

test.use({ serviceWorkers: "block" });

for (const lang of ["zh", "en"]) {
  test(`${lang} contact fields accept clicks and compose three local drafts`, async ({
    page,
    context,
    baseURL,
    isMobile,
  }) => {
    const en = lang === "en";
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(
      isMobile ? { width: 390, height: 664 } : { width: 1440, height: 900 },
    );
    const origin = new URL(baseURL ?? "").origin;
    const blocked: string[] = [];
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && request.method() === "GET")
        return route.continue();
      blocked.push(request.method());
      return route.abort();
    });
    // Keep drafts in this page, away from the OS clipboard and mail client.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          async writeText(text: string) {
            document.body.dataset.draft = text;
          },
        },
      });
      document.execCommand = () => false;
      window.open = (url) => {
        document.body.dataset.compose = String(url);
        return null;
      };
    });
    await page.goto(`/${lang}`);
    await expect(page.locator("#due")).toHaveAttribute("min", /^\d{4}-/);
    const choose = async (key: string) => {
      const button = page.locator(`#form [data-svc-key="${key}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
    };
    const copy = page.locator("#copyAll");
    const draft = async () => {
      await copy.click();
      await expect(copy).toHaveText(en ? "Copied" : "已複製");
      return page.locator("body").getAttribute("data-draft");
    };

    await choose("mix");
    const feel = page.locator("#feel");
    const genre = page.locator("#genre2");
    await typeAt(page, feel, "warm");
    await expect(genre).toHaveValue("");
    await expect(genre).toHaveCSS("opacity", "1");
    await page.locator('label:has([name="scope"][value="full"])').click();
    await expect(page.locator('[name="scope"][value="full"]')).toBeChecked();
    await page.locator('label:has([name="genre"][value="pop"])').click();
    await expect(page.locator('[name="genre"][value="pop"]')).toBeChecked();
    await typeAt(page, genre, "dub");
    await page.keyboard.press("Tab");
    await expect(feel).toBeFocused();
    await copy.click();
    await expect(page.locator("#who")).toBeFocused();
    await expect(page.locator("body")).not.toHaveAttribute("data-draft");
    await typeAt(page, page.locator("#who"), "Demo");
    await typeAt(page, page.locator("#email"), "demo@example.invalid");
    const mix = await draft();
    expect(mix).toContain(en ? "Genre: Pop, dub" : "曲風：流行、dub");
    expect(mix).toContain(en ? "The feel: warm" : "想要的感覺：warm");
    expect(mix).toContain("demo@example.invalid");
    if (!isMobile) {
      await page.locator("#mailGo").click();
      const href = await page.locator("body").getAttribute("data-compose");
      const params = new URL(href ?? "").searchParams;
      expect(params.get("body")).toBe(mix);
      expect(params.get("su")).toBe(
        en ? "[Full song mixing] Demo" : "【完整歌曲混音】Demo",
      );
    }

    await choose("transition");
    await expect(genre).toBeHidden();
    const songs = page.locator("#songs .s-name");
    await typeAt(page, songs.first(), "Sample A");
    await page.keyboard.press("Enter");
    await expect(songs.nth(1)).toBeFocused();
    await page.keyboard.type("Sample B");
    const transition = await draft();
    expect(transition).toContain("1. Sample A\n2. Sample B");
    expect(transition).not.toContain("dub");

    await choose("other");
    await expect(feel).toBeHidden();
    await typeAt(page, page.locator("#want"), "demo request");
    const other = await draft();
    expect(other).toContain(
      en ? "What I want: demo request" : "想做什麼：demo request",
    );
    expect(other).not.toMatch(/warm|dub|Sample/);
    expect(blocked).toEqual([]);
  });
}
