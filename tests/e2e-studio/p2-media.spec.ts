/**
 * P2 browser flows against the dev server (admin-architecture §3.6): music
 * entry lifecycle and the single homepage showreel, media library URL
 * registration, metadata, usage-safe deletion, and the upload API refusing
 * with 503 while no media base URL is configured (the harness sets none).
 */
import { expect, openStudio, STUDIO_E2E_ORIGIN, test } from "./harness";

test("a music entry goes from quick create to published homepage showreel", async ({
  page,
}) => {
  const title = `E2E reel ${Date.now()}`;
  await openStudio(page, "/studio/music/new");
  await page.getByRole("textbox", { name: /中文/ }).first().fill(title);
  await page.getByRole("textbox", { name: /英文/ }).first().fill(title);
  await page.getByRole("button", { name: "建立並編輯" }).click();
  await expect(page).toHaveURL(/\/studio\/music\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();

  // Publishing without a playable source saves, then lists what is missing.
  await page.getByRole("button", { name: "發布" }).first().click();
  await expect(
    page.getByText("已儲存為草稿。請先修正檢查清單中的問題"),
  ).toBeVisible();
  await expect(
    page.getByText(
      "請加入試聽音訊、完整音訊，或 Spotify、YouTube、SoundCloud 連結。",
    ),
  ).toBeVisible();

  await page.locator("#section-links > summary").click();
  await page
    .getByRole("textbox", { name: "YouTube" })
    .fill("https://www.youtube.com/watch?v=e2eReel01");
  await expect(page.getByRole("status").first()).toHaveText("尚未儲存的變更");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status").first()).toHaveText(
    /^已儲存 [上下]午 \d{1,2}:\d{2}$/,
  );

  await page.getByRole("button", { name: "發布" }).first().click();
  await expect(page.getByText("已發布", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "設為主頁 Showreel" }).click();
  await expect(
    page.getByRole("button", { name: "取消主頁 Showreel" }),
  ).toBeVisible();

  await openStudio(page, "/studio/music");
  const slot = page.getByRole("region", { name: "主頁 Showreel" });
  await expect(slot.getByRole("link", { name: title })).toBeVisible();
  await expect(slot.getByText("不會自動播放")).toBeVisible();
  expect(await page.locator("audio[autoplay], video[autoplay]").count()).toBe(
    0,
  );
});

test("the media library registers a URL, edits alt text and deletes an unused asset", async ({
  page,
}) => {
  const file = `e2e-${Date.now()}.jpg`;
  await openStudio(page, "/studio/media");
  await expect(
    page.getByRole("heading", { level: 1, name: "媒體庫" }),
  ).toBeVisible();
  await expect(page.getByText("上傳功能已關閉")).toBeVisible();

  await page.getByRole("button", { name: "加入 URL" }).click();
  await page
    .getByRole("textbox", { name: "網址（https://）" })
    .fill(`https://images.example.com/${file}`);
  await page.getByRole("button", { name: "加入", exact: true }).click();
  await expect(page.getByText(`已加入 ${file}`)).toBeVisible();

  await page.getByRole("link", { name: file }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: file }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: /中文/ }).nth(1).fill("測試圖片");
  await page.getByRole("textbox", { name: /英文/ }).nth(1).fill("Test image");
  await page.getByRole("button", { name: "儲存" }).first().click();
  await expect(page.getByRole("status").first()).toHaveText(/^已儲存/);
  // Scoped: the closed delete dialog also says it is not used anywhere.
  await expect(
    page
      .getByRole("region", { name: "使用位置" })
      .getByText("目前的草稿和已發布內容都沒有使用這個檔案。"),
  ).toBeVisible();

  await page.getByRole("button", { name: "刪除…" }).click();
  await page.getByRole("button", { name: "永久刪除" }).click();
  await expect(page).toHaveURL(/\/studio\/media\?deleted=/);
  await expect(page.getByText(`已刪除 ${file}`)).toBeVisible();
});

test("the upload API answers 503 uploads_not_configured without a base URL", async ({
  request,
}) => {
  const session = await request.get("/api/studio/session");
  const { csrfToken } = (await session.json()) as { csrfToken: string };
  const response = await request.post("/api/studio/media", {
    headers: {
      "X-Studio-CSRF": csrfToken,
      "Content-Type": "application/json",
      Origin: STUDIO_E2E_ORIGIN,
    },
    data: { filename: "a.png", mimeType: "image/png", sizeBytes: 10 },
  });
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toMatchObject({
    code: "uploads_not_configured",
  });
});
