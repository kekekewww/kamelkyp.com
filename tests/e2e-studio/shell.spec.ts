import { expect, openStudio, test } from "./harness";

test("Studio opens the page editor and preserves the query", async ({
  page,
}) => {
  await page.goto("/studio?from=owner");
  await expect(page).toHaveURL("/studio/edit?from=owner");
  await expect(page.locator(".k-editor")).toBeVisible();
});

const NAV_GROUPS = ["內容", "網站", "設定", "營運"];

const NAV_ITEMS: Array<[string, string]> = [
  ["總覽", "/studio/overview"],
  ["作品", "/studio/projects"],
  ["音樂", "/studio/music"],
  ["獲獎與肯定", "/studio/recognition"],
  ["文章", "/studio/writing"],
  ["服務", "/studio/services"],
  ["主頁", "/studio/homepage"],
  ["社群連結", "/studio/social"],
  ["媒體庫", "/studio/media"],
  ["品牌", "/studio/settings/brand"],
  ["網站設定", "/studio/settings/site"],
  ["分類與標籤", "/studio/settings/taxonomies"],
  ["頁尾", "/studio/settings/footer"],
  ["委託", "/studio/commissions"],
  ["價格", "/studio/services/pricing"],
  ["條款", "/studio/services/terms"],
];

/**
 * A nav link's name: its label, plus the read-out badge count if any, as one
 * string with no space before the full-width comma.
 */
function navName(label: string): RegExp {
  return new RegExp(`^${label}(，\\d+ (項需要處理|件待審閱))?$`);
}

test("the dev owner reaches the Studio shell and its navigation", async ({
  page,
}) => {
  await openStudio(page);
  await expect(page).toHaveTitle(/KAMEL STUDIO/);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant");
  const nav = page.getByRole("navigation", { name: "Studio 導覽" });
  const projects = nav.getByRole("link", { name: navName("作品") });
  await projects.click();
  await expect(page).toHaveURL(/\/studio\/projects$/);
  await expect(projects).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the shell names every section, link and badge in Chinese", async ({
  page,
}) => {
  await openStudio(page);
  const nav = page.getByRole("navigation", { name: "Studio 導覽" });
  await expect(nav.locator(".studio-nav__label")).toHaveText(NAV_GROUPS);
  for (const [label, to] of NAV_ITEMS) {
    await expect(
      nav.getByRole("link", { name: navName(label) }),
      label,
    ).toHaveAttribute("href", to);
  }
  // The dashboard's attention count is read out with the Home item.
  await expect(
    nav.getByRole("link", { name: /^總覽，\d+ 項需要處理$/ }),
  ).toHaveAttribute("href", "/studio/overview");

  await expect(
    page.getByRole("link", { name: "跳至主要內容" }),
  ).toHaveAttribute("href", "#studio-main");
  const sidebar = page.getByRole("complementary", { name: "Studio" });
  await expect(sidebar.getByRole("link", { name: "預覽網站" })).toHaveAttribute(
    "href",
    "/studio/preview/home?drafts=1",
  );
  await expect(sidebar.getByRole("link", { name: "正式網站" })).toHaveAttribute(
    "href",
    "/zh",
  );

  await sidebar.getByText("studio-e2e-owner@example.com").click();
  await expect(sidebar.getByRole("link", { name: "登出" })).toHaveAttribute(
    "href",
    "/cdn-cgi/access/logout",
  );
  await sidebar.getByRole("button", { name: "鍵盤快捷鍵" }).click();
  const help = page.getByRole("dialog", { name: "鍵盤快捷鍵" });
  await expect(help).toBeVisible();
  await expect(help).toContainText("總覽、作品、音樂、獲獎與肯定、文章、服務");
  await expect(help).toContainText("發布沒有快捷鍵，一定要親手點按。");
  await help.getByRole("button", { name: "關閉" }).click();
  await expect(help).toHaveCount(0);

  // The shortcut keys themselves are unchanged: g then p opens 作品.
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  await expect(page).toHaveURL(/\/studio\/projects$/);
});

test("Studio pages are zh-Hant; previews follow the previewed locale", async ({
  page,
}) => {
  await openStudio(page, "/studio/settings/brand");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant");

  await page.goto("/studio/preview/home?locale=en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const bar = page.getByRole("complementary", { name: "預覽" });
  await expect(bar).toHaveAttribute("lang", "zh-Hant");
  await expect(bar).toContainText("預覽 · 尚未發布");
  await expect(
    bar.getByRole("link", { name: "英文", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveTitle("預覽：主頁 — KAMEL STUDIO");

  await page.goto("/studio/preview/home");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant");
  await expect(
    page
      .getByRole("complementary", { name: "預覽" })
      .getByRole("link", { name: "中文", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("the session endpoint issues a CSRF token for the dev owner", async ({
  request,
}) => {
  const response = await request.get("/api/studio/session");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = (await response.json()) as {
    ownerEmail: string;
    csrfToken: string;
  };
  expect(body.ownerEmail).toBe("studio-e2e-owner@example.com");
  expect(body.csrfToken.length).toBeGreaterThan(20);
});
