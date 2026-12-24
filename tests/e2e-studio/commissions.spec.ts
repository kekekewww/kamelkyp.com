/**
 * Studio Commissions inbox (wp1 §7.4) on the dev-server harness. The steps
 * share and change four seeded cases, so they run in order; `beforeAll`
 * seeds them (a retried group starts from a fresh seed) and `afterAll`
 * removes them so the local Studio is not left with fake cases.
 *
 * The cleanup step never clicks "Confirm cleanup": the harness's Apps Script
 * URL is a real `script.google.com` address. Its success and failure paths
 * are covered by the worker tests.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, openStudio, runLocalD1File, test } from "./harness";

const ID = {
  review: "KAM-20261001-E2E0000001",
  production: "KAM-20261001-E2E0000002",
  student: "KAM-20261001-E2E0000003",
  due: "KAM-20261001-E2E0000004",
} as const;

const SENTINELS = [
  "sentinel-payload-hash",
  "sentinel-google-id",
  "sentinel-terms",
  "sentinel-error",
];

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  runLocalD1File("tests/fixtures/commissions-studio-e2e.sql");
});

test.afterAll(() => {
  runLocalD1File("tests/fixtures/commissions-studio-e2e-cleanup.sql");
});

function caseRow(page: Page, caseId: string): Locator {
  return page.getByRole("listitem", { name: `案件 ${caseId}`, exact: true });
}

/** The status control's select and Update button of one case row. */
function statusSelect(row: Locator, caseId: string): Locator {
  return row.getByRole("combobox", { name: `${caseId} 的狀態`, exact: true });
}

function updateButton(row: Locator, caseId: string): Locator {
  return row.getByRole("button", {
    name: `更新 ${caseId} 的狀態`,
    exact: true,
  });
}

/** The sidebar's pending-review count for Commissions (0 when hidden). */
async function pendingBadge(page: Page): Promise<number> {
  const link = page
    .getByRole("navigation", { name: "Studio 導覽" })
    .locator('a[href="/studio/commissions"]');
  const count = link.locator(".studio-nav__count [aria-hidden]");
  if ((await count.count()) === 0) return 0;
  return Number(await count.textContent());
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

test("shows only the permanent case fields", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openStudio(page, "/studio/commissions");
  await expect(
    page.getByRole("heading", { level: 1, name: "委託" }),
  ).toBeVisible();
  for (const caseId of Object.values(ID)) {
    await expect(caseRow(page, caseId)).toBeVisible();
  }
  await expect(caseRow(page, ID.review)).toContainText("NT$8,000");
  await expect(caseRow(page, ID.production)).toContainText("US$260.00");
  // The submitted date is the case ID's UTC date, and the header says so.
  await expect(page.locator(".studio-rows__head")).toContainText(
    "送出日期（UTC）",
  );
  await expect(caseRow(page, ID.review)).toContainText("2026/10/01");
  const html = await page.content();
  for (const sentinel of SENTINELS) expect(html).not.toContain(sentinel);

  await expectNoAxeViolations(page);

  const queue = page.locator("#cleanup-due");
  await queue.getByRole("button", { name: `確認清理 ${ID.due}` }).click();
  const dialog = page.getByRole("dialog", { name: `確認清理 ${ID.due}` });
  await expect(dialog).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("the home attention row deep-links to the student price queue", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/overview");
  await page.getByRole("link", { name: "確認學生價" }).click();
  await expect(page).toHaveURL(/\/studio\/commissions#student-reviews$/);
  const section = page.locator("#student-reviews");
  await expect(section).toBeInViewport();
  await expect(section).toContainText(ID.student);
});

test("changes a status with Undo, also when the row leaves a filtered list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  const before = await pendingBadge(page);
  expect(before).toBeGreaterThanOrEqual(2);

  const row = caseRow(page, ID.review);
  await statusSelect(row, ID.review).selectOption("pending_deposit");
  await updateButton(row, ID.review).click();
  const toasts = page.locator(".studio-toasts");
  await expect(toasts).toContainText(`${ID.review} 已改為「待付訂金」。`);
  // Hovering pauses the toast's dismiss timer.
  await toasts.locator(".studio-toast", { hasText: "已改為" }).hover();
  await expect.poll(() => pendingBadge(page)).toBe(before - 1);
  await expect(row).toContainText("待付訂金");

  await toasts.getByRole("button", { name: "復原" }).click();
  await expect(toasts).toContainText(`${ID.review} 已改回「待審閱」。`);
  await expect.poll(() => pendingBadge(page)).toBe(before);
  await expect(row).toContainText("待審閱");

  // Filtered: the changed row leaves the list, its toast and Undo stay.
  await openStudio(page, "/studio/commissions?status=pending_review");
  const filteredRow = caseRow(page, ID.review);
  await statusSelect(filteredRow, ID.review).selectOption("pending_deposit");
  await updateButton(filteredRow, ID.review).click();
  await expect(toasts).toContainText(`${ID.review} 已改為「待付訂金」。`);
  await toasts.locator(".studio-toast", { hasText: "已改為" }).hover();
  await expect(filteredRow).toHaveCount(0);
  await expect(page.locator("body")).not.toBeFocused();
  await toasts.getByRole("button", { name: "復原" }).click();
  await expect(toasts).toContainText(`${ID.review} 已改回「待審閱」。`);
  await expect(caseRow(page, ID.review)).toBeVisible();
  await expect.poll(() => pendingBadge(page)).toBe(before);
});

test("Update posts nothing while the selection is unchanged and keeps focus after a change", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  const statusPosts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("/studio/commissions/status")
    ) {
      statusPosts.push(request.url());
    }
  });
  const row = caseRow(page, ID.review);
  const select = statusSelect(row, ID.review);
  const update = updateButton(row, ID.review);
  // Unchanged: announced as unavailable, yet focusable (not `disabled`), so
  // focus can stay on it once a change has landed (wp1 §4.10).
  await expect(update).toHaveAttribute("aria-disabled", "true");
  await expect(update).not.toHaveAttribute("disabled");
  await update.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  expect(statusPosts).toEqual([]);
  await expect(page.locator(".studio-toasts")).not.toContainText(ID.review);
  await expect(update).toBeFocused();

  await select.selectOption("pending_deposit");
  await expect(update).not.toHaveAttribute("aria-disabled");
  await update.focus();
  await page.keyboard.press("Enter");
  const toasts = page.locator(".studio-toasts");
  await expect(toasts).toContainText(`${ID.review} 已改為「待付訂金」。`);
  await expect(row.locator(".commissions-status")).toHaveText("待付訂金");
  // The change landed: the selection equals the stored status again.
  await expect(update).toHaveAttribute("aria-disabled", "true");
  await expect(update).toBeFocused();
  expect(statusPosts).toHaveLength(1);

  // Back to the seeded status for the next steps.
  await toasts.locator(".studio-toast", { hasText: "已改為" }).hover();
  await toasts.getByRole("button", { name: "復原" }).click();
  await expect(row.locator(".commissions-status")).toHaveText("待審閱");
});

test("a status change made while another is in flight waits, and both report", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  // Slow every status post down, so the second Update is clicked while the
  // first change is still in flight on the inbox's one status fetcher.
  await page.route("**/studio/commissions/status*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue().catch(() => {});
  });
  const changes = [
    {
      caseId: ID.review,
      next: "pending_deposit",
      label: "待付訂金",
      seeded: "pending_review",
      seededLabel: "待審閱",
    },
    {
      caseId: ID.production,
      next: "preview_approval",
      label: "待確認預覽",
      seeded: "in_production",
      seededLabel: "製作中",
    },
  ] as const;
  for (const change of changes) {
    const row = caseRow(page, change.caseId);
    await statusSelect(row, change.caseId).selectOption(change.next);
    await updateButton(row, change.caseId).click();
  }

  const toasts = page.locator(".studio-toasts");
  for (const change of changes) {
    await expect(
      toasts
        .locator(".studio-toast", {
          hasText: `${change.caseId} 已改為「${change.label}」`,
        })
        .getByRole("button", { name: "復原" }),
    ).toBeVisible();
    await expect(
      caseRow(page, change.caseId).locator(".commissions-status"),
    ).toHaveText(change.label);
  }

  // Back to the seeded statuses for the next steps.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  for (const change of changes) {
    const row = caseRow(page, change.caseId);
    await statusSelect(row, change.caseId).selectOption(change.seeded);
    await updateButton(row, change.caseId).click();
    await expect(row.locator(".commissions-status")).toHaveText(
      change.seededLabel,
    );
  }
});

test("keeps the student price after an inline confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  const queue = page.locator("#student-reviews");
  const item = queue.getByRole("listitem", {
    name: `學生價，案件 ${ID.student}`,
  });
  await expect(item).toContainText("NT$8,000");
  await expect(item).toContainText("NT$5,600");
  await item
    .getByRole("button", { name: `保留學生價 ${ID.student}`, exact: true })
    .click();
  // Both buttons of the confirmation name their case (wp1 §4.10).
  const confirm = item.getByRole("button", {
    name: `確認 ${ID.student} 的決定`,
    exact: true,
  });
  await expect(confirm).toBeFocused();
  await expect(
    item.getByRole("button", {
      name: `取消 ${ID.student} 的決定`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(item).toContainText(
    `要為 ${ID.student} 保留學生價 NT$5,600 嗎？此操作無法復原。`,
  );
  await confirm.click();
  await expect(page.locator(".studio-toasts")).toContainText(
    `已保留 ${ID.student} 的學生價：NT$5,600。請寄信告知客戶結果。`,
  );
  await expect(item).toHaveCount(0);
  await expect(
    queue.getByRole("heading", { name: /待確認的學生價/ }),
  ).toBeFocused();
  await expect(caseRow(page, ID.student)).toContainText("NT$5,600");
  await expect(caseRow(page, ID.student)).not.toContainText("學生價待確認");
});

test("a decided student price leaves focus where the owner moved it", async ({
  page,
}) => {
  // A fresh seed: case 3 has its pending student price again.
  runLocalD1File("tests/fixtures/commissions-studio-e2e.sql");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  // Slow the decision down, so focus can move on while it is in flight.
  await page.route("**/studio/commissions/student-discount*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue().catch(() => {});
  });
  const item = page.locator("#student-reviews").getByRole("listitem", {
    name: `學生價，案件 ${ID.student}`,
  });
  await item
    .getByRole("button", { name: `改收原價 ${ID.student}`, exact: true })
    .click();
  await expect(item).toContainText(
    `要將 ${ID.student} 改收原價 NT$8,000 嗎？此操作無法復原。`,
  );
  await item
    .getByRole("button", {
      name: `確認 ${ID.student} 的決定`,
      exact: true,
    })
    .click();
  const select = statusSelect(caseRow(page, ID.review), ID.review);
  await select.focus();

  await expect(page.locator(".studio-toasts")).toContainText(
    `已將 ${ID.student} 改為原價：NT$8,000。請寄信告知客戶結果。`,
  );
  await expect(item).toHaveCount(0);
  // The decided item had no focus any more: nothing pulls focus away.
  await expect(select).toBeFocused();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("the cleanup checklist needs all three confirmations", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  const queue = page.locator("#cleanup-due");
  const opener = queue.getByRole("button", { name: `確認清理 ${ID.due}` });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: `確認清理 ${ID.due}` });
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole("button", {
    name: "確認清理",
    exact: true,
  });
  await expect(dialog).toContainText("勾選全部三項後才能繼續。");
  const boxes = dialog.getByRole("checkbox");
  await expect(boxes).toHaveCount(3);
  await expect(confirm).toBeDisabled();
  await boxes.nth(0).check();
  await expect(confirm).toBeDisabled();
  await boxes.nth(1).check();
  await expect(confirm).toBeDisabled();
  await boxes.nth(2).check();
  await expect(confirm).toBeEnabled();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(
    queue.getByRole("listitem", { name: `清理，案件 ${ID.due}` }),
  ).toBeVisible();

  // Reopening starts from an empty checklist.
  await opener.click();
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
});

test("the legacy query string selects the same view", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(
    page,
    "/studio/commissions?service=full_mix&status=pending_review",
  );
  const filters = page.getByRole("search", { name: "篩選案件" });
  await expect(filters.getByLabel("狀態", { exact: true })).toHaveValue(
    "pending_review",
  );
  await expect(filters.getByLabel("服務", { exact: true })).toHaveValue(
    "full_mix",
  );
  await expect(caseRow(page, ID.review)).toBeVisible();
  await expect(caseRow(page, ID.student)).toBeVisible();
  await expect(caseRow(page, ID.production)).toHaveCount(0);
  await expect(caseRow(page, ID.due)).toHaveCount(0);

  await openStudio(page, "/studio/commissions?cursor=bogus");
  await expect(page.locator(".commissions-notice")).toHaveText(
    "這個分頁連結已失效。目前顯示最新的案件。",
  );
});

test("a filter change keeps focus on its select", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  const filters = page.getByRole("search", { name: "篩選案件" });
  const status = filters.getByLabel("狀態", { exact: true });
  await status.focus();
  await status.selectOption("pending_review");
  await expect(page).toHaveURL(/[?&]status=pending_review/);
  await expect(caseRow(page, ID.production)).toHaveCount(0);
  // The list changed under the same select, which keeps focus.
  await expect(status).toBeFocused();
  await expect(status).toHaveValue("pending_review");

  // Back to the unfiltered list: the select follows the URL.
  await page.goBack();
  await expect(caseRow(page, ID.production)).toBeVisible();
  await expect(status).toHaveValue("");
});

test("stacks rows on a phone without horizontal scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page, "/studio/commissions");
  const row = caseRow(page, ID.review);
  await expect(row).toBeVisible();
  const select = statusSelect(row, ID.review);
  // Stacked: the status control sits under the case ID, full width.
  const id = await row.locator(".commissions-id").boundingBox();
  const control = await select.boundingBox();
  expect(id && control && control.y > id.y + id.height).toBe(true);

  await select.selectOption("pending_deposit");
  await updateButton(row, ID.review).click();
  await expect(page.locator(".studio-toasts")).toContainText(
    `${ID.review} 已改為「待付訂金」。`,
  );
  await expect(row).toContainText("待付訂金");
  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(fits).toBe(true);
});

// Last: it removes the seeded cases (afterAll removes them again).
test("a change to a case removed meanwhile moves focus to the list heading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStudio(page, "/studio/commissions");
  const row = caseRow(page, ID.production);
  await expect(row).toBeVisible();
  // The case disappears behind the page's back (as an orphan cleanup can).
  runLocalD1File("tests/fixtures/commissions-studio-e2e-cleanup.sql");
  await statusSelect(row, ID.production).selectOption("preview_approval");
  await updateButton(row, ID.production).click();
  await expect(page.locator(".studio-toasts")).toContainText(
    "這個案件已不存在。列表已重新整理。",
  );
  await expect(row).toHaveCount(0);
  // The reload removed the focused row: focus is on the heading, not <body>.
  await expect(
    page.getByRole("heading", { level: 2, name: "案件", exact: true }),
  ).toBeFocused();
});
