/**
 * wp6 (a): Studio feedback for every finished action (brief §28–32,
 * admin-architecture §4.6–4.8) on a slow CPU. Throttling widens the window in
 * which React batches the router's transition updates and can skip the
 * "submitting"/"loading" renders; every handler must still report the result
 * (toast, SAVED 下午 h:mm, "Save and leave"). The skipped-render path itself is
 * pinned deterministically by tests/unit/studio-fetcher-settle.test.ts.
 *
 * Titles carry a per-run token because the local D1 keeps rows between runs.
 * Nothing a run changes stays live: the music track ends archived (never on
 * the homepage showreel, which is a single shared slot), and the homepage
 * availability message, which goes live immediately, is restored in a
 * `finally` block from a fresh copy of the page.
 */
import type { CDPSession, Page } from "@playwright/test";
import { expect as baseExpect, openStudio, test } from "./harness";

const token = Date.now().toString(36);
const expect = baseExpect.configure({ timeout: 20_000 });

async function throttle(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  return cdp;
}

/** Full speed again, for clean-up that must not depend on the slow path. */
async function unthrottle(cdp: CDPSession) {
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }).catch(() => {});
}

/** Clean-up leaves a page whose form may still be dirty (beforeunload). */
function acceptDialogs(page: Page) {
  page.on("dialog", (dialog) => {
    dialog.accept().catch(() => {});
  });
}

function toast(page: Page, message: string | RegExp) {
  return page.locator(".studio-toast__message").filter({ hasText: message });
}

function topSaveState(page: Page) {
  return page.locator(".studio-topbar .studio-save-state");
}

async function quickCreateMusic(page: Page, title: string) {
  await page.getByRole("textbox", { name: /ZH/ }).first().fill(title);
  await page.getByRole("textbox", { name: /EN/ }).first().fill(title);
  await page.getByRole("button", { name: "Create and edit" }).click();
  await expect(page).toHaveURL(/\/studio\/music\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
}

/** Failure path: archive the track, so it is neither public nor featured. */
async function archiveTrack(page: Page, cdp: CDPSession, path: string) {
  await unthrottle(cdp);
  acceptDialogs(page);
  await openStudio(page, path);
  const archive = page.getByRole("button", { name: "Archive", exact: true });
  if (await archive.isVisible()) {
    await archive.click();
    await expect(
      page.getByRole("button", { name: "Restore to draft" }),
    ).toBeVisible();
  }
}

/** Creates a project draft and waits for its editor (the slug needs hydration). */
async function createProjectDraft(page: Page, en: string): Promise<string> {
  await page.locator('input[name="title.zh"]').fill("回饋測試");
  const titleEn = page.locator('input[name="title.en"]');
  await expect(async () => {
    await titleEn.fill("");
    await titleEn.pressSequentially(en);
    await expect(page.locator('input[name="slug"]')).not.toHaveValue("", {
      timeout: 2_000,
    });
  }).toPass();
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/studio\/projects\/[0-9a-f-]{36}$/);
  await expect(topSaveState(page)).toHaveText(/SAVED|NO CHANGES/);
  return new URL(page.url()).pathname;
}

/** Saves the project form with Mod+S and waits for the action's answer. */
async function saveProject(page: Page, path: string) {
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === "POST" &&
      new URL(candidate.url()).pathname.startsWith(path),
  );
  await page.keyboard.press("ControlOrMeta+s");
  return response;
}

/** Clean-up: archive the project, so nothing a run publishes stays live. */
async function archiveProject(page: Page, cdp: CDPSession, path: string) {
  await unthrottle(cdp);
  acceptDialogs(page);
  await openStudio(page, path);
  const archive = page.getByRole("button", { name: "Archive", exact: true });
  if (await archive.isVisible()) {
    await archive.click();
    await expect(
      page.getByRole("button", { name: "Restore to draft" }),
    ).toBeVisible();
  }
}

function availability(page: Page) {
  const form = page.locator('form[data-section-form="availability"]');
  return {
    message: form.locator('input[name="availability.message.en"]'),
    state: form.locator(".studio-homepage-form__save .studio-save-state"),
    save: form.getByRole("button", { name: "Save availability" }),
  };
}

/**
 * Saves `original` from a fresh copy of the homepage screen and always
 * submits it. The form under test cannot be trusted here: after a missed
 * settle it stays at SAVING… or compares against a stale baseline, so typing
 * the original value back makes it look clean while the server holds the
 * token. A fresh page also shows SAVED before any click, so the save is
 * awaited by its response.
 */
async function restoreAvailability(page: Page, original: string) {
  acceptDialogs(page);
  await openStudio(page, "/studio/homepage");
  const { message, state, save } = availability(page);
  await message.fill(original);
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === "POST" &&
      new URL(candidate.url()).pathname.startsWith("/studio/homepage"),
  );
  await save.click();
  expect((await response).ok()).toBe(true);
  await expect(state).toHaveText(/^SAVED [上下]午 \d{1,2}:\d{2}$/);
}

test.describe("studio feedback on a slow CPU", () => {
  // Every step runs at a sixth of the CPU against the dev server, which
  // serves unbundled modules: a flow takes one to two minutes.
  test.setTimeout(240_000);

  test("music editor: publish, save and placement report their result", async ({
    page,
  }) => {
    const title = `P6 music ${token}`;
    await openStudio(page, "/studio/music/new");
    const cdp = await throttle(page);
    let editorPath: string | null = null;
    let archived = false;
    try {
      await quickCreateMusic(page, title);
      editorPath = new URL(page.url()).pathname;
      const backupKey = `studio:music:${editorPath.split("/").pop()}`;
      const storedBackup = () =>
        page.evaluate((key) => sessionStorage.getItem(key), backupKey);

      // A change first, so SAVED can only come from this submission.
      await page.locator('input[name="role.en"]').fill("Mixing");
      await expect(topSaveState(page)).toHaveText("UNSAVED CHANGES");
      await page.getByRole("button", { name: "Publish" }).first().click();
      await expect(
        toast(page, "Saved as a draft. Fix the checklist"),
      ).toBeVisible();
      await expect(topSaveState(page)).toHaveText(
        /^SAVED [上下]午 \d{1,2}:\d{2}$/,
      );

      await page.locator("#section-links > summary").click();
      await page
        .getByRole("textbox", { name: "YouTube" })
        .fill("https://www.youtube.com/watch?v=p6Feedback");
      await expect(topSaveState(page)).toHaveText("UNSAVED CHANGES");
      // SAVED alone does not prove the save settled: the editor re-baselines
      // on the revalidated server copy too. Only the settled save clears the
      // local backup the editor keeps while dirty.
      await expect.poll(storedBackup).not.toBeNull();
      await page.keyboard.press("ControlOrMeta+s");
      await expect(topSaveState(page)).toHaveText(
        /^SAVED [上下]午 \d{1,2}:\d{2}$/,
      );
      await expect.poll(storedBackup).toBeNull();

      await page.getByRole("button", { name: "Publish" }).first().click();
      await expect(toast(page, /^Published$/)).toBeVisible();

      // Placement through this track's own flag: the single showreel slot
      // would replace whatever showreel the local D1 holds.
      await page.getByRole("button", { name: "Feature on homepage" }).click();
      await expect(toast(page, /^Homepage updated$/)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Remove from homepage", exact: true }),
      ).toBeVisible();

      // Archiving reports its result and takes the track off the public
      // pages and the homepage again.
      await page.getByRole("button", { name: "Archive", exact: true }).click();
      await expect(toast(page, /^Archived$/)).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Restore to draft" }),
      ).toBeVisible();
      archived = true;
    } finally {
      if (editorPath && !archived) await archiveTrack(page, cdp, editorPath);
    }
  });

  test("media: register, archive, restore, save and rebuild report their result", async ({
    page,
  }) => {
    const file = `p6-${token}.jpg`;
    await openStudio(page, "/studio/media");
    await throttle(page);

    await page.getByRole("button", { name: "Register URL" }).click();
    const address = page.getByRole("textbox", { name: "Address (https://)" });
    await address.fill(`https://images.example.com/${file}`);
    await page.getByRole("button", { name: "Register", exact: true }).click();
    await expect(toast(page, `Registered ${file}`)).toBeVisible();
    // Only the settled handler resets the form; the panel stays open for the
    // next address (`onDone` revalidates the list).
    await expect(address).toHaveValue("");

    await page.getByRole("link", { name: file }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: file }),
    ).toBeVisible();

    // The message follows the action, not the revalidated asset.
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(toast(page, /^Archived$/)).toBeVisible();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(toast(page, /^Restored$/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Archive", exact: true }),
    ).toBeVisible();

    await page.getByRole("textbox", { name: /EN/ }).nth(1).fill("P6 image");
    await expect(topSaveState(page)).toHaveText("UNSAVED CHANGES");
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(toast(page, /^Saved$/)).toBeVisible();
    await expect(topSaveState(page)).toHaveText(
      /^SAVED [上下]午 \d{1,2}:\d{2}$/,
    );

    // Clean up, then rebuild the usage index from the library.
    await page.getByRole("button", { name: "Delete…" }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect(page).toHaveURL(/\/studio\/media\?deleted=/);
    await page.getByRole("button", { name: "Rebuild usage index" }).click();
    await expect(toast(page, /^Usage index rebuilt: /)).toBeVisible();
  });

  test("project: Save and leave saves, then leaves", async ({ page }) => {
    await openStudio(page, "/studio/projects/new");
    await throttle(page);
    await page.locator('input[name="title.zh"]').fill("回饋測試");
    const titleEn = page.locator('input[name="title.en"]');
    // The slug follows the EN title once the page is interactive.
    await expect(async () => {
      await titleEn.fill("");
      await titleEn.pressSequentially(`P6 Leave ${token}`);
      await expect(page.locator('input[name="slug"]')).not.toHaveValue("", {
        timeout: 2_000,
      });
    }).toPass();
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/studio\/projects\/[0-9a-f-]{36}$/);
    await expect(topSaveState(page)).toHaveText(/SAVED|NO CHANGES/);
    const editorUrl = page.url();

    const role = `Sound ${token}`;
    await page.locator('input[name="role.en"]').fill(role);
    await expect(topSaveState(page)).toHaveText("UNSAVED CHANGES");
    await page
      .locator("header")
      .getByRole("link", { name: "Projects" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await dialog.getByRole("button", { name: "Save and leave" }).click();
    // The guard proceeds once the save settles; the list route's modules
    // then load at a sixth of the CPU, which can take longer than 20 s.
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/studio\/projects$/, { timeout: 90_000 });

    await openStudio(page, new URL(editorUrl).pathname);
    await expect(page.locator('input[name="role.en"]')).toHaveValue(role);
  });

  test("project: revert remounts the editor with the published copy", async ({
    page,
  }) => {
    // Publishing at a sixth of the CPU, plus the clean-up, takes longer.
    test.setTimeout(360_000);
    await openStudio(page, "/studio/projects/new");
    const cdp = await throttle(page);
    let editorPath: string | null = null;
    let published = false;
    try {
      editorPath = await createProjectDraft(page, `P6 Revert ${token}`);
      const role = page.locator('input[name="role.en"]');
      const publishedRole = `Published role ${token}`;
      await page.locator('input[name="year:number"]').fill("2026");
      await page.locator("#section-classification > summary").click();
      await page
        .locator('select[name="primaryCategoryId"]')
        .selectOption("term-project_category-software");
      await page.locator('textarea[name="shortDescription.zh"]').fill("摘要");
      await page
        .locator('textarea[name="shortDescription.en"]')
        .fill("Summary");
      await role.fill(publishedRole);
      await page.locator('header button[value="publish"]').click();
      await expect(toast(page, /^Published$/)).toBeVisible();
      published = true;

      // An unpublished change, saved.
      await role.fill(`Draft role ${token}`);
      await expect(topSaveState(page)).toHaveText("UNSAVED CHANGES");
      expect((await saveProject(page, editorPath)).ok()).toBe(true);
      const revert = page.getByRole("button", { name: "Revert to published" });
      await expect(revert).toBeVisible();

      // Typing while the revert is in flight renders the editor urgently,
      // which widens the window in which the revert settles before the
      // revalidated loader data commits. The remount must still show the
      // published copy (whatever was typed is replaced by it). The toast
      // (4 s) can come and go while the slow typing runs, so it is awaited
      // from the click on.
      await revert.click();
      const reverted = toast(page, "Reverted to the published version")
        .waitFor({ timeout: 60_000 })
        .then(
          () => true,
          () => false,
        );
      await page
        .locator('input[name="role.zh"]')
        .pressSequentially("typing meanwhile");
      expect(await reverted).toBe(true);
      await expect(role).toHaveValue(publishedRole);
      await expect(revert).toBeHidden();

      // The next save keeps the published text: the fields came from the
      // reverted copy, not from the pre-revert working copy.
      await page.locator('textarea[name="description.en"]').fill("After");
      await expect(topSaveState(page)).toHaveText("UNSAVED CHANGES");
      expect((await saveProject(page, editorPath)).ok()).toBe(true);
      await openStudio(page, editorPath);
      await expect(page.locator('input[name="role.en"]')).toHaveValue(
        publishedRole,
      );
      await expect(page.locator('textarea[name="description.en"]')).toHaveValue(
        "After",
      );
    } finally {
      if (editorPath && published) await archiveProject(page, cdp, editorPath);
    }
  });

  test("project: Reload latest after a conflict shows the server copy", async ({
    page,
  }) => {
    // At full speed: "Reload latest" awaits the revalidation, then remounts.
    // The remount must render the revalidated data, not the copy it replaced.
    await openStudio(page, "/studio/projects/new");
    const path = await createProjectDraft(page, `P6 Reload ${token}`);
    const role = page.locator('input[name="role.en"]');
    // Non-empty before the conflict: a field remounted from a stale copy
    // keeps that text even after the newer copy arrives.
    await role.fill(`First role ${token}`);
    expect((await saveProject(page, path)).ok()).toBe(true);

    // Another tab saves a newer copy.
    const other = await page.context().newPage();
    await openStudio(other, path);
    const otherRole = `Other tab role ${token}`;
    await other.locator('input[name="role.en"]').fill(otherRole);
    expect((await saveProject(other, path)).ok()).toBe(true);
    await other.close();

    // This tab's save is refused as stale; Reload latest shows the newer copy.
    await role.fill(`This tab role ${token}`);
    expect((await saveProject(page, path)).ok()).toBe(false);
    await page.getByRole("button", { name: "Reload latest" }).click();
    await expect(role).toHaveValue(otherRole);
    await expect(topSaveState(page)).not.toHaveText("UNSAVED CHANGES");

    // Saving from the reloaded editor is accepted and keeps the newer copy.
    await page.locator('textarea[name="description.en"]').fill("Reloaded");
    expect((await saveProject(page, path)).ok()).toBe(true);
    await openStudio(page, path);
    await expect(page.locator('input[name="role.en"]')).toHaveValue(otherRole);
  });

  test("homepage section: saving reaches SAVED", async ({ page }) => {
    await openStudio(page, "/studio/homepage");
    const cdp = await throttle(page);
    const { message, state, save } = availability(page);
    const original = await message.inputValue();
    try {
      await message.fill(`P6 availability ${token}`);
      await expect(state).toHaveText("UNSAVED CHANGES");
      await save.click();
      await expect(state).toHaveText(/^SAVED [上下]午 \d{1,2}:\d{2}$/);
    } finally {
      // The section goes live immediately: never leave the token behind,
      // whatever the save state under test shows.
      await unthrottle(cdp);
      await expect(state)
        .not.toHaveText("SAVING…")
        .catch(() => {});
      await restoreAvailability(page, original);
    }
    // The server copy, not only this form, holds the original value again.
    await openStudio(page, "/studio/homepage");
    await expect(availability(page).message).toHaveValue(original);
  });

  test("localized fields keep their spacing and locale grid", async ({
    page,
  }) => {
    const layout = () =>
      page.evaluate(() => {
        const probe = document.createElement("div");
        probe.style.setProperty("margin-top", "var(--space-5)");
        probe.style.setProperty("padding-right", "var(--space-4)");
        document.body.appendChild(probe);
        const { marginTop: space5, paddingRight: space4 } =
          getComputedStyle(probe);
        probe.remove();
        const fieldsets = Array.from(
          document.querySelectorAll("fieldset.studio-localized"),
        ).map((element) => {
          const previous = element.previousElementSibling;
          return {
            after: previous?.matches(".studio-field")
              ? "field"
              : previous?.matches(".studio-localized")
                ? "localized"
                : "other",
            marginTop: getComputedStyle(element).marginTop,
            marginBottom: getComputedStyle(element).marginBottom,
            display: getComputedStyle(element).display,
          };
        });
        const pairs = Array.from(
          document.querySelectorAll(".studio-localized__pair"),
        ).map((pair) => {
          const [first, second] = Array.from(pair.children).map((child) =>
            getComputedStyle(child),
          );
          return {
            display: [first?.display, second?.display],
            firstPaddingRight: first?.paddingRight,
            secondBorderLeft: second?.borderLeftStyle,
          };
        });
        return { space5, space4, fieldsets, pairs };
      });

    await openStudio(page, "/studio/music/new");
    await throttle(page);
    await quickCreateMusic(page, `P6 layout ${token}`);
    await page.setViewportSize({ width: 1280, height: 800 });
    const music = await layout();
    expect(music.fieldsets.length).toBeGreaterThan(2);
    const stacked = music.fieldsets.filter((entry) => entry.after !== "other");
    expect(stacked.length).toBeGreaterThan(0);
    for (const entry of stacked) expect(entry.marginTop).toBe(music.space5);
    for (const entry of music.fieldsets) {
      expect(entry.display).toBe("grid");
      expect(entry.marginBottom).toBe("0px");
      if (entry.after === "other") expect(entry.marginTop).toBe("0px");
    }
    expect(music.pairs.length).toBeGreaterThan(0);
    for (const pair of music.pairs) {
      expect(pair.display).toEqual(["grid", "grid"]);
      expect(pair.firstPaddingRight).toBe(music.space4);
      expect(pair.secondBorderLeft).toBe("solid");
    }

    // A localized field directly after a plain field (Availability).
    await openStudio(page, "/studio/homepage");
    const home = await layout();
    const afterField = home.fieldsets.filter(
      (entry) => entry.after === "field",
    );
    expect(afterField.length).toBeGreaterThan(0);
    for (const entry of afterField) {
      expect(entry.marginTop).not.toBe("0px");
      expect(entry.marginTop).toBe(home.space5);
    }
  });
});
