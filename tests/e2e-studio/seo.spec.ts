/**
 * WP4 SEO on the dev-server Studio harness (WP4 §6.4): publishing a project
 * puts it in the sitemap with hreflang alternates, unlisting it removes it
 * and makes the page noindex, unpublishing a listed project removes it and
 * makes it 404. APP_ORIGIN is the harness origin here, so URLs are asserted
 * exactly. Titles carry a per-run token because the local D1 keeps rows
 * between runs, and the project is deleted afterwards whatever happened
 * (plan §4.3).
 */
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, openStudio, STUDIO_E2E_ORIGIN, test } from "./harness";

const token = `${Date.now().toString(36)}`;
const LISTED_HINT =
  "不公開列出的作品仍可透過 URL 開啟，但不會出現在 /works、主頁與網站地圖，並要求搜尋引擎不要收錄。發布後生效。";

/** The project this run created, removed by `afterEach`. */
let created: { id: string; slug: string } | null = null;

async function createProject(page: Page, en: string, zh: string) {
  await openStudio(page, "/studio/projects/new");
  await page.locator('input[name="title.zh"]').fill(zh);
  const titleEn = page.locator('input[name="title.en"]');
  // The slug follows the EN title once the page is interactive (retry until
  // hydrated rather than racing it).
  await expect(async () => {
    await titleEn.fill("");
    await titleEn.pressSequentially(en);
    await expect(page.locator('input[name="slug"]')).not.toHaveValue("", {
      timeout: 500,
    });
  }).toPass();
  await page.getByRole("button", { name: "建立草稿" }).click();
  await expect(page).toHaveURL(/\/studio\/projects\/[0-9a-f-]{36}$/);
  created = {
    id: new URL(page.url()).pathname.split("/").pop() ?? "",
    slug: await page.locator('input[name="slug"]').inputValue(),
  };
  await expect(page.locator(".studio-topbar .studio-save-state")).toHaveText(
    /已儲存|沒有變更/,
  );
}

/**
 * Archives the project (which takes a published one offline), then deletes
 * it (allowed once it is not published), through the editor action.
 */
async function removeProject(
  request: APIRequestContext,
  project: { id: string; slug: string },
) {
  const session = await request.get("/api/studio/session");
  expect(session.status()).toBe(200);
  const { csrfToken } = (await session.json()) as { csrfToken: string };
  const editor = `/studio/projects/${project.id}`;
  const post = (form: Record<string, string>) =>
    request.post(editor, {
      headers: { Origin: STUDIO_E2E_ORIGIN },
      form: { ...form, csrfToken },
    });
  expect((await post({ intent: "archive" })).status(), "archive").toBe(200);
  await post({ intent: "delete", confirm: project.slug });
  expect((await request.get(editor)).status(), "deleted").toBe(404);
}

test.afterEach(async ({ request }) => {
  const project = created;
  created = null;
  if (project) await removeProject(request, project);
});

/** The served sitemap (a 503 body is never mistaken for one). */
async function sitemap(request: APIRequestContext): Promise<string> {
  const response = await request.get("/sitemap.xml");
  expect(response.status(), "sitemap.xml").toBe(200);
  return response.text();
}

function badge(page: Page) {
  return page.locator(".studio-topbar .studio-badge").first();
}

function saveState(page: Page) {
  return page.locator(".studio-topbar .studio-save-state");
}

/** Editor sections are <details> that remember their state per browser. */
async function openSection(page: Page, id: string) {
  const section = page.locator(`#section-${id}`);
  if ((await section.getAttribute("open")) === null) {
    await section.locator("summary").first().click();
  }
  await expect(section).toHaveAttribute("open", "");
}

/** Sets "顯示在清單中", saves and publishes from the editor (desktop). */
async function publishListed(page: Page, editor: string, listed: boolean) {
  await openStudio(page, editor);
  await openSection(page, "publication");
  const checkbox = page.getByLabel("顯示在清單中");
  await expect(checkbox).toBeChecked({ checked: !listed });
  await expect(
    page.locator(".studio-check", { has: checkbox }).locator(".studio-hint"),
  ).toHaveText(LISTED_HINT);
  await checkbox.setChecked(listed);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(saveState(page)).toHaveText(/已儲存 [上下]午 \d{1,2}:\d\d/);
  await page.locator('header button[value="publish"]').click();
  await expect(saveState(page)).toHaveText(/已儲存|沒有變更/);
}

test("publish, unlist and unpublish drive the sitemap and the page head", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const slug = `seo-flow-${token}`;
  const enUrl = `${STUDIO_E2E_ORIGIN}/en/works/${slug}`;
  const zhUrl = `${STUDIO_E2E_ORIGIN}/zh/works/${slug}`;
  await createProject(page, `SEO Flow ${token}`, `搜尋測試${token}`);
  await expect(page.locator('input[name="slug"]')).toHaveValue(slug);
  const editor = new URL(page.url()).pathname;

  // 1. Complete and publish: listed in the sitemap in both locales.
  await openSection(page, "basic");
  await openSection(page, "classification");
  await page.locator('input[name="year:number"]').fill("2026");
  await page
    .locator('select[name="primaryCategoryId"]')
    .selectOption("term-project_category-software");
  await page.locator('textarea[name="shortDescription.zh"]').fill("搜尋摘要");
  await page
    .locator('textarea[name="shortDescription.en"]')
    .fill("Search summary");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(saveState(page)).toHaveText(/已儲存 [上下]午 \d{1,2}:\d\d/);
  await page.locator('header button[value="publish"]').click();
  await expect(badge(page)).toHaveText("已發布");

  const listed = await sitemap(request);
  expect(listed).toContain(`<loc>${enUrl}</loc>`);
  expect(listed).toContain(`<loc>${zhUrl}</loc>`);
  expect(listed).toContain(`hreflang="zh-Hant" href="${zhUrl}"`);

  await page.goto(`/en/works/${slug}`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    enUrl,
  );
  await expect(
    page.locator('link[rel="alternate"][hreflang="x-default"]'),
  ).toHaveAttribute("href", enUrl);
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

  // 2. Unlist and publish: out of the sitemap, noindex, no canonical.
  await publishListed(page, editor, false);
  await expect(async () => {
    expect(await sitemap(request)).not.toContain(slug);
  }).toPass();

  await page.goto(`/en/works/${slug}`);
  await expect(
    page.locator('meta[name="robots"][content="noindex"]'),
  ).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);

  // 3. List it again (so unpublishing has an entry to remove), then
  // unpublish from the editor's 更多 panel (phone layout): gone and 404.
  await publishListed(page, editor, true);
  await expect(async () => {
    expect(await sitemap(request)).toContain(`<loc>${enUrl}</loc>`);
  }).toPass();
  expect((await request.get(`/en/works/${slug}`)).status()).toBe(200);

  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page, editor);
  await expect(badge(page)).toHaveText("已發布");
  const bar = page.locator(".projects-editor__mobilebar");
  await bar.locator("summary", { hasText: "更多" }).click();
  await bar.locator('button[value="unpublish"]').click();
  await expect(badge(page)).toHaveText("草稿");
  expect(await sitemap(request)).not.toContain(slug);
  expect((await request.get(`/en/works/${slug}`)).status()).toBe(404);

  // 4. The Studio stays out of search: its rendered shell (not an error
  // body, which would have no canonical either) is noindex and canonical-free.
  const studio = await request.get("/studio");
  expect(studio.status(), "Studio shell").toBe(200);
  expect(studio.headers()["content-type"]).toContain("text/html");
  expect(studio.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  const shell = await studio.text();
  expect(shell).toContain("KAMEL STUDIO");
  expect(shell).not.toContain('rel="canonical"');
});
