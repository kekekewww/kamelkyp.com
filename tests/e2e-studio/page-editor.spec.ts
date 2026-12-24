/**
 * The page editor (/studio/edit) in a real browser: the seven things the owner
 * does, on a computer and on a phone, plus an ended login, a second tab and
 * who may see a draft. Every name and tone is invented here.
 */
import { Buffer } from "node:buffer";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FrameLocator, Page } from "@playwright/test";
import { expect, runLocalD1File, STUDIO_E2E_ORIGIN, test } from "./harness";

async function sql(text: string) {
  const file = join(tmpdir(), `page-editor-${crypto.randomUUID()}.sql`);
  await writeFile(file, text);
  try {
    runLocalD1File(file);
  } finally {
    await rm(file, { force: true, recursive: true });
  }
}
// Visitors see the new pages only while these tests run, in the local database.
test.beforeAll(() =>
  sql("UPDATE site_switch SET redesign_enabled=1 WHERE id=1;"),
);
test.afterAll(() =>
  sql(
    'UPDATE site_switch SET redesign_enabled=0 WHERE id=1; UPDATE page_documents SET published_id=NULL,muted=\'[]\',revision=revision+1,draft=\'{"schema_version":1,"home":{},"software":{}}\' WHERE id=1;',
  ),
);

const title = (zh: string, en = zh) => ({ zh, en });
type Draft = { revision: number; publishedId: string | null };
async function command(page: Page, body: Record<string, unknown>) {
  const session = await (await page.request.get("/api/studio/session")).json();
  const { revision } = (await (
    await page.request.get("/api/studio/deck")
  ).json()) as Draft;
  const response = await page.request.post("/api/studio/deck", {
    headers: {
      Origin: STUDIO_E2E_ORIGIN,
      "X-Studio-CSRF": session.csrfToken,
    },
    data: { ...body, revision },
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as Draft;
}
function tone(name: string, seconds = 2) {
  const data = new Uint8Array(44 + 8000 * seconds).fill(128);
  const view = new DataView(data.buffer);
  data.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  for (const [at, value] of [
    [4, data.length - 8],
    [16, 16],
    [24, 8000],
    [28, 8000],
    [40, data.length - 44],
  ])
    view.setUint32(at, value, true);
  for (const [at, value] of [
    [20, 1],
    [22, 1],
    [32, 1],
    [34, 8],
  ])
    view.setUint16(at, value, true);
  data.set(new TextEncoder().encode("data"), 36);
  for (let i = 44; i < data.length; i++)
    data[i] = 128 + Math.round(20 * Math.sin(i / 4));
  return { name, mimeType: "audio/wav", buffer: Buffer.from(data) as never };
}

async function upload(page: Page, seconds = 2) {
  const session = await (await page.request.get("/api/studio/session")).json();
  const { buffer } = tone("tone.wav", seconds);
  const response = await page.request.put("/api/studio/deck/audio", {
    headers: {
      Origin: STUDIO_E2E_ORIGIN,
      "X-Studio-CSRF": session.csrfToken,
      "Content-Type": "audio/wav",
      "X-Peaks": "AA==",
      "X-Volume": "0.1",
      "X-Duration-Ms": String(seconds * 1000),
    },
    data: buffer,
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { id: string }).id;
}
const names = ["測試歌一", "測試歌二", "測試歌三"];
/** Three songs, the first with a tone, and one project, released. */
async function start(page: Page) {
  const afterId = await upload(page);
  await command(page, {
    op: "save",
    site: {
      schema_version: 1,
      home: {
        tracks: names.map((name, i) => ({
          id: `song-${i + 1}`,
          title: title(name, `Song ${i + 1}`),
          ...(i ? { source: "title" } : { source: "file", afterId }),
        })),
      },
      software: {
        projects: [
          {
            id: "work-1",
            title: title("測試作品", "Sample"),
            description: title("一句話", "One line"),
            role: title("", ""),
          },
        ],
      },
    },
  });
  await command(page, { op: "publish" });
}
async function open(page: Page, hash = ""): Promise<FrameLocator> {
  await page.goto(`/studio/edit${hash}`);
  const frame = page.frameLocator("iframe").first();
  await expect(frame.locator("#main")).toBeVisible({ timeout: 30000 });
  return frame;
}
const saved = (page: Page) =>
  expect(page.locator(".k-saved")).toHaveAttribute("data-status", "saved");
const visitor = async (page: Page, path = "/zh") =>
  (await page.request.get(path)).text();
async function publishAll(page: Page) {
  await page.getByRole("button", { name: /項修改$/ }).click();
  await page.getByRole("button", { name: /^發布 \d+ 項$/ }).click();
  await expect(page.locator(".k-toast")).toContainText("訪客看得到");
}
const order = async (page: Page) => {
  const { site } = await (await page.request.get("/api/studio/deck")).json();
  return site.home.tracks.map((t: { id: string }) => t.id);
};
/** Moves a handle over another row with real mouse or finger input. */
async function dragTo(page: Page, name: string, onto: string, touch: boolean) {
  const middle = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`Not on the screen: ${selector}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const from = await middle(`li[data-id="${name}"] .handle`);
  const over = await middle(`li[data-id="${onto}"]`);
  const to = over.y + (over.y > from.y ? 12 : -12);
  const steps = Array.from({ length: 8 }, (_, i) => ({
    x: from.x,
    y: from.y + ((to - from.y) * (i + 1)) / 8,
  }));
  if (!touch) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const { x, y } of steps) await page.mouse.move(x, y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, points: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: points,
    });
  await send("touchStart", [from]);
  for (const point of steps) await send("touchMove", [point]);
  await send("touchEnd", []);
  await cdp.detach();
}
for (const [device, viewport] of [
  ["computer", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 664 }],
] as const)
  test.describe(device, () => {
    test.use({ viewport, hasTouch: device === "phone" });
    test.beforeEach(({ page }) => start(page));

    test("changes a sentence on the page, publishes it and goes back", async ({
      page,
    }) => {
      const frame = await open(page);
      await frame.locator('[data-edit="text:home:works"]').click();
      const field = frame.getByRole("textbox", { name: /作品標題/ });
      await field.fill("新的作品標題");
      await field.press("Enter");
      await expect(frame.locator("#h-works")).toHaveText("新的作品標題");
      await saved(page);
      expect(await visitor(page)).not.toContain("新的作品標題");
      await publishAll(page);
      expect(await visitor(page)).toContain("新的作品標題");

      await page.getByRole("button", { name: "其他功能" }).click();
      await page.getByRole("menuitem", { name: "退回之前的版本" }).click();
      await page.getByRole("button", { name: "退回這一版" }).first().click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "退回這一版" })
        .click();
      await expect(page.locator(".k-toast")).toContainText("退回了");
      expect(await visitor(page)).not.toContain("新的作品標題");
      // The newer sentence waits in the draft.
      await expect(frame.locator("#h-works")).toHaveText("新的作品標題");
    });

    test("shows the other page and language at full size", async ({ page }) => {
      const frame = await open(page);
      const full = async () => {
        const [stage, inner] = await Promise.all(
          [".k-stage", ".k-stage iframe"].map((css) =>
            page.locator(css).boundingBox(),
          ),
        );
        expect(
          Math.abs((stage?.width ?? 0) - (inner?.width ?? 1)),
        ).toBeLessThan(2);
        expect(
          Math.abs((stage?.height ?? 0) - (inner?.height ?? 1)),
        ).toBeLessThan(2);
      };
      await full();
      await page.getByRole("button", { name: "開發頁" }).click();
      await expect(frame.locator("h1")).toContainText("軟體");
      await full();
      await page.getByRole("button", { name: "EN", exact: true }).click();
      await expect(frame.locator("h1")).toContainText("software");
      await full();
      // Text typed now is the English one. The Chinese stays.
      await frame.locator('[data-edit="text:software:hero"]').click();
      const field = frame.getByRole("textbox", { name: /開發頁標題（英文）/ });
      await field.fill("Another heading");
      await field.press("Enter");
      await saved(page);
      const { site } = await (
        await page.request.get("/api/studio/deck")
      ).json();
      expect(site.software.text.hero).toEqual({
        zh: "",
        en: "Another heading",
      });
    });

    test("adds a song, moves it first and publishes both", async ({ page }) => {
      const frame = await open(page, "#add-tracks");
      await page
        .getByRole("radio", { name: /自己的檔案/ })
        .check({ force: true });
      await page
        .locator(".k-drawer input[type=file][multiple]")
        .setInputFiles([
          tone("04_新加的歌.wav"),
          tone("04_新加的歌_處理前.wav"),
        ]);
      await page
        .getByRole("radio", { name: "混音", exact: true })
        .check({ force: true });
      await page.getByRole("button", { name: "加入 1 首" }).click();
      await expect
        .poll(
          async () => {
            const { site } = await (
              await page.request.get("/api/studio/deck")
            ).json();
            return site.home.tracks.find(
              (t: { title: { zh: string } }) => t.title.zh === "新加的歌",
            );
          },
          { timeout: 20000 },
        )
        .toMatchObject({
          source: "file",
          afterId: expect.any(String),
          beforeId: expect.any(String),
        });
      expect(await visitor(page)).not.toContain("新加的歌");
      await page.goto("/studio/edit#tracks");
      const handle = page.getByRole("button", { name: /移動「新加的歌」/ });
      await handle.focus();
      for (const _ of names) await page.keyboard.press("ArrowUp");
      const first = page.locator(".k-rows li").first();
      await expect(first).toContainText("新加的歌");
      await saved(page);
      if (device === "phone")
        await page.getByRole("button", { name: "關閉，回到網頁" }).click();
      await publishAll(page);
      const { live } = await (
        await page.request.get("/api/studio/deck")
      ).json();
      expect(live.home.tracks[0].title.zh).toBe("新加的歌");
      expect(await visitor(page)).toContain("新加的歌");
      await expect(frame.locator("#main")).toBeAttached();
    });

    test(`sorts by dragging with a ${device === "phone" ? "finger" : "mouse"}`, async ({
      page,
    }) => {
      await open(page, "#tracks");
      const body = page.locator(".k-body");
      const before = await body.evaluate((el) => el.scrollTop);
      await dragTo(page, "song-3", "song-1", device === "phone");
      await expect(page.locator(".k-toast")).toContainText(
        "「測試歌三」移到第 1 個",
      );
      await saved(page);
      expect(await order(page)).toEqual(["song-3", "song-1", "song-2"]);
      // The finger moves the row, not the list under it.
      expect(await body.evaluate((el) => el.scrollTop)).toBe(before);
      await dragTo(page, "song-3", "song-1", device === "phone");
      await expect(page.locator(".k-toast")).toContainText("移到第 2 個");
      await saved(page);
      expect(await order(page)).toEqual(["song-1", "song-3", "song-2"]);
      await page
        .locator(".k-toast")
        .getByRole("button", { name: "復原" })
        .click();
      await saved(page);
      expect(await order(page)).toEqual(["song-3", "song-1", "song-2"]);
      const html = await visitor(page);
      expect(html.indexOf("測試歌一")).toBeLessThan(html.indexOf("測試歌三"));
    });

    test("plays the processed vocal to the owner only", async ({ page }) => {
      const [beforeId, vocalId] = [
        await upload(page, 20),
        await upload(page, 20),
      ];
      const afterId = await upload(page, 20);
      const { site } = await (
        await page.request.get("/api/studio/deck")
      ).json();
      Object.assign(site.home.tracks[0], {
        afterId,
        beforeId,
        vocalId,
        comparison: "vocal",
      });
      await command(page, { op: "save", site });
      const urls = new Map<string, string>();
      const played = new Set<string>();
      page.on("response", async (response) => {
        const request = response.request();
        const { pathname, search } = new URL(response.url());
        if (pathname !== "/api/studio/deck/audio") return;
        if (request.method() === "POST")
          urls.set(
            request.postDataJSON().side,
            ((await response.json()) as { url: string }).url,
          );
        else if (response.status() === 206) played.add(pathname + search);
      });
      await open(page, "#track/song-1");
      const panel = page.getByRole("region", { name: "試聽" });
      await panel.getByRole("button", { name: "試聽" }).click();
      await expect(panel.getByRole("button", { name: "暫停" })).toBeVisible();
      const vocal = panel.getByRole("button", { name: "處理後人聲" });
      await vocal.click();
      await expect(vocal).toHaveAttribute("aria-pressed", "true");
      await expect(vocal).toBeFocused();
      expect([...urls.keys()].sort()).toEqual(["after", "before", "vocal"]);
      await expect
        .poll(() => played.has(urls.get("vocal") as string))
        .toBe(true);
      await expect(panel.locator("[role=status]")).toHaveText("");
      await expect(panel).toContainText(/0:0[1-9] \/ 0:20/);
      // A long panel scrolls inside itself. The editor around it stays put.
      expect(
        await page.evaluate(() => {
          const { scrollHeight, clientHeight } = document.documentElement;
          return scrollHeight - clientHeight;
        }),
      ).toBe(0);

      const url = urls.get("vocal") as string;
      const range = { headers: { Range: "bytes=0-9" } };
      expect((await page.request.get(url, range)).status()).toBe(206);
      const asked = await page.request.post("/api/deck/audio", {
        headers: { Origin: STUDIO_E2E_ORIGIN },
        data: { id: "song-1", side: "vocal" },
      });
      expect(asked.status()).toBe(403);
      const borrowed = url.replace("/studio/", "/");
      expect((await page.request.get(borrowed, range)).status()).toBe(403);

      await page.getByRole("switch", { name: /可以播放/ }).click();
      await saved(page);
      await expect(panel).toContainText("才能試聽");
      expect((await page.request.get(url, range)).status()).toBe(403);
    });

    test("stops a song at once and takes another off the page", async ({
      page,
    }) => {
      await open(page, "#tracks");
      const row = page.locator('.k-rows li[data-id="song-1"]');
      await row.getByRole("switch").click();
      await saved(page);
      const deck = await (await page.request.get("/api/studio/deck")).json();
      expect(deck.live.home.tracks[0].playable).toBe(false);

      const second = page.locator('.k-rows li[data-id="song-2"]');
      await second.getByRole("button", { name: /更多動作/ }).click();
      await page.getByRole("menuitem", { name: /下架/ }).click();
      await expect(page.locator(".k-toast")).toContainText("下架了");
      expect(await visitor(page)).not.toContain("測試歌二");
      await expect(second).toContainText("下架了");
      await page
        .locator(".k-toast")
        .getByRole("button", { name: "復原" })
        .click();
      await expect(page.locator(".k-toast")).toContainText("訪客看得到");
      expect(await visitor(page)).toContain("測試歌二");
      // Bringing a song back never restarts one that was stopped.
      const after = await (await page.request.get("/api/studio/deck")).json();
      expect(after.live.home.tracks[0].playable).toBe(false);
    });

    test("publishes only what is ticked", async ({ page }) => {
      await open(page, "#track/song-1");
      await page.getByLabel("中文").first().fill("先發布這首");
      await page.goto("/studio/edit#track/song-3");
      await page.getByLabel("中文").first().fill("這首還不要");
      await saved(page);
      if (device === "phone")
        await page.getByRole("button", { name: "關閉，回到網頁" }).click();
      await page.getByRole("button", { name: /項修改$/ }).click();
      await page.getByRole("checkbox", { name: /這首還不要/ }).uncheck();
      await page.getByRole("button", { name: "發布 1 項" }).click();
      await expect(page.locator(".k-toast")).toContainText("發布了");
      const html = await visitor(page);
      expect(html).toContain("先發布這首");
      expect(html).toContain("測試歌三");
      expect(html).not.toContain("這首還不要");
    });
  });

test.describe("keeping edits", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeEach(({ page }) => start(page));

  test("an ended login keeps the edit through a reload", async ({ page }) => {
    await open(page, "#track/song-1");
    await page.route("**/api/studio/**", (route) =>
      route.fulfill({ status: 403, body: "" }),
    );
    await page.getByLabel("中文").first().fill("過期前改的");
    await expect(page.getByRole("alert")).toContainText("登入過期了");
    await page.unroute("**/api/studio/**");
    page.on("dialog", (dialog) => dialog.accept());
    await page.reload();
    await expect(page.getByLabel("中文").first()).toHaveValue("過期前改的");
    await saved(page);
    const { site } = await (await page.request.get("/api/studio/deck")).json();
    expect(site.home.tracks[0].title.zh).toBe("過期前改的");
  });

  test("a second tab joins, and asks only about the same field", async ({
    page,
    context,
  }) => {
    await open(page, "#track/song-1");
    const other = await context.newPage();
    await open(other, "#track/song-2");
    await other.getByLabel("中文").first().fill("另一頁改第二首");
    await saved(other);
    await page.getByLabel("中文").first().fill("這一頁改第一首");
    await saved(page);
    let deck = await (await page.request.get("/api/studio/deck")).json();
    expect(
      deck.site.home.tracks
        .slice(0, 2)
        .map((t: { title: { zh: string } }) => t.title.zh),
    ).toEqual(["這一頁改第一首", "另一頁改第二首"]);

    await other.evaluate(() => {
      window.location.hash = "track/song-1";
    });
    await other.getByLabel("中文").first().fill("另一頁也改第一首");
    const ask = other.getByRole("dialog");
    await expect(ask).toContainText("另一個分頁也改了這裡");
    await other.keyboard.press("Escape");
    await expect(ask).toBeVisible();
    await expect(ask).toContainText("這一頁改第一首");
    await ask.getByRole("button", { name: "用這裡的" }).click();
    await saved(other);
    deck = await (await page.request.get("/api/studio/deck")).json();
    expect(deck.site.home.tracks[0].title.zh).toBe("另一頁也改第一首");
    expect(deck.site.home.tracks[1].title.zh).toBe("另一頁改第二首");
  });

  test("the draft frame cannot be read as a visitor's page", async ({
    page,
  }) => {
    await open(page, "#track/song-1");
    await page.getByLabel("中文").first().fill("只有我看得到的字");
    await saved(page);
    const frame = await page.request.get("/studio/preview/page/home");
    expect(frame.headers()["cache-control"]).toBe("no-store");
    expect(frame.headers()["x-robots-tag"]).toContain("noindex");
    expect(frame.headers()["content-security-policy"]).toContain(
      "frame-ancestors 'self'",
    );
    for (const path of ["/zh", "/en", "/zh/software", "/sitemap.xml"])
      expect(await visitor(page, path)).not.toContain("只有我看得到的字");
  });
});
