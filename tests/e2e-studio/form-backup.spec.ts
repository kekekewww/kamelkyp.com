/**
 * The local backup of a Studio form (`useEditorForm`): written at most every
 * 2 s while dirty, cleared by a save that succeeded, kept by one that did not.
 * The browser's clock stands still, so no step depends on how fast it runs.
 */
import type { Page } from "@playwright/test";
import { expect, openStudio, test } from "./harness";

/** A new draft track, with the clock stopped a minute ahead of the server. */
async function draft(page: Page) {
  await openStudio(page, "/studio/music/new");
  const title = `Backup ${crypto.randomUUID().slice(0, 8)}`;
  await page.getByRole("textbox", { name: /中文/ }).first().fill(title);
  await page.getByRole("textbox", { name: /英文/ }).first().fill(title);
  await page.getByRole("button", { name: "建立並編輯" }).click();
  await expect(page).toHaveURL(/\/studio\/music\/[0-9a-f-]{36}$/);
  const path = new URL(page.url()).pathname;
  const now = Date.now() + 60_000;
  await page.clock.setFixedTime(now);
  await openStudio(page, path);
  const key = `studio:music:${path.split("/").pop()}`;
  return {
    path,
    role: page.locator('input[name="role.en"]'),
    pass: (ms: number) => page.clock.setFixedTime(now + ms),
    /** The backed-up role, or null without a backup. */
    stored: () =>
      page.evaluate((k) => {
        const raw = sessionStorage.getItem(k);
        if (!raw) return null;
        const fields: [string, string][] = JSON.parse(JSON.parse(raw).fields);
        return fields.find(([name]) => name === "role.en")?.[1] ?? "";
      }, key),
  };
}
const save = (page: Page) => page.keyboard.press("ControlOrMeta+s");

test("an edit right after a save can be restored without typing again", async ({
  page,
}) => {
  const { role, pass, stored } = await draft(page);
  await role.fill("Mixing");
  expect(await stored()).toBe("Mixing");
  await save(page);
  await expect.poll(stored).toBeNull();

  // Within two seconds of the backup that the save has just cleared.
  await pass(1000);
  await role.fill("Mastering");
  expect(await stored()).toBe("Mastering");

  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(role).toHaveValue("Mixing");
  const found = page.locator(".studio-backup");
  await found.getByRole("button", { name: "還原", exact: true }).click();
  await expect(role).toHaveValue("Mastering");
});

test("a refused save keeps the backup and its two-second pace", async ({
  page,
  context,
}) => {
  const { path, role, pass, stored } = await draft(page);
  const other = await context.newPage();
  await openStudio(other, path);
  await other.locator('input[name="role.en"]').fill("Elsewhere");
  const answer = other.waitForResponse((r) => r.request().method() === "POST");
  await save(other);
  expect((await answer).ok()).toBe(true);
  await other.close({ runBeforeUnload: false });

  await role.fill("First");
  await pass(1000);
  await role.fill("Second");
  expect(await stored()).toBe("First");
  await save(page);
  await expect(page.locator(".studio-editor-error")).toBeVisible();
  expect(await stored()).toBe("First");
  await pass(2000);
  await role.fill("Third");
  expect(await stored()).toBe("First");
  await pass(2001);
  await role.fill("Fourth");
  expect(await stored()).toBe("Fourth");
});
