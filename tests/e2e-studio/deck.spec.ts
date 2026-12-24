import { Buffer } from "node:buffer";
import type { Locator } from "@playwright/test";
import { installMeter } from "./deck-meter";
import { expect, openStudio, test } from "./harness";

// The project declares only the subset of Node Buffer used by tests.
type FilePayload = Extract<
  Parameters<Locator["setInputFiles"]>[0],
  { name: string }
>;

// Generated tone long enough for seeking beyond the first encrypted block.
function tone(name: string, period: number) {
  const data = new Uint8Array(800044);
  const view = new DataView(data.buffer);
  data.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  for (const [offset, value] of [
    [4, data.length - 8],
    [16, 16],
    [24, 16000],
    [28, 16000],
    [40, data.length - 44],
  ])
    view.setUint32(offset, value, true);
  for (const [offset, value] of [
    [20, 1],
    [22, 1],
    [32, 1],
    [34, 8],
  ])
    view.setUint16(offset, value, true);
  data.set(new TextEncoder().encode("data"), 36);
  for (let i = 44; i < data.length; i++)
    data[i] = 128 + Math.round(4 * Math.sin((i * 2 * Math.PI) / period));
  return {
    name,
    mimeType: "audio/wav",
    buffer: Buffer.from(data) as FilePayload["buffer"],
  };
}

test("studio deck uploads two drafts, seeks across blocks, switches at the same time and stops", async ({
  page,
}) => {
  const measure = process.env.DECK_MEASURE === "1";
  if (measure) await installMeter(page);
  await openStudio(page, "/studio/music");
  await page.getByRole("link", { name: "前後試聽與多檔上傳" }).click();
  const label = `test-${Date.now()}`;
  await page
    .getByLabel("完成版音檔")
    .setInputFiles([tone(`${label}.wav`, 48), tone(`${label}-2.wav`, 52)]);
  await page
    .getByLabel("處理前音檔")
    .first()
    .setInputFiles(tone("input.wav", 64));
  await page.getByRole("button", { name: "加入 2 首草稿" }).click();
  const song = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
  await expect(song).toBeVisible({ timeout: 15000 });
  const tickets: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/studio/deck/audio"
    )
      tickets.push(request.postDataJSON().side);
  });
  const pause = song.getByRole("button", { name: "暫停" });
  const play = song.getByRole("button", { name: "播放", exact: true });
  const before = song.getByRole("button", { name: "處理前" });
  const after = song.getByRole("button", { name: "完成版" });
  const slider = song.getByRole("slider");
  await song.getByRole("button", { name: "試聽" }).click();
  await expect(after).toHaveAttribute("aria-pressed", "true");
  await pause.click();
  await expect(play).toBeEnabled();
  await slider.fill("39");
  await before.press("Space");
  await expect(before).toHaveAttribute("aria-pressed", "true");
  await expect(after).toHaveAttribute("aria-pressed", "false");
  await expect(before).toBeFocused();
  await expect(slider).toBeEnabled();
  await expect(slider).toHaveValue("39");
  await play.click();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(39);
  if (measure) await page.evaluate(() => window.deckMeter?.());
  await before.focus();
  await page.keyboard.press("Tab");
  await expect(after).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(after).toHaveAttribute("aria-pressed", "true");
  await expect(before).toHaveAttribute("aria-pressed", "false");
  await expect(after).toBeFocused();
  await expect(pause).toBeEnabled();
  const switched = Number(await slider.inputValue());
  expect(switched).toBeGreaterThan(39);
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(switched + 0.3);
  await before.press("Space");
  await expect(before).toHaveAttribute("aria-pressed", "true");
  await expect(before).toBeFocused();
  await expect(pause).toBeEnabled();
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(switched + 0.6);
  if (measure) {
    const result = await page.evaluate(() => window.deckMeter?.());
    console.log("Deck A/B", page.context().browser()?.version(), result);
    expect(result?.dropped).toBe(false);
    expect(result?.windows).toBeGreaterThanOrEqual(50);
    expect(result?.longestQuietMs).toBe(0);
  }
  await pause.click();
  await expect(play).toBeEnabled();
  expect(Number(await slider.inputValue())).toBeGreaterThan(switched);
  expect(tickets.sort()).toEqual(["after", "before"]);
  await song.getByRole("checkbox").click();
  await expect(song.getByRole("checkbox")).not.toBeChecked();
  await expect(song.getByRole("button", { name: "已停播" })).toBeDisabled();
  await openStudio(page, "/studio/music/deck");
  await expect(song.getByRole("checkbox")).not.toBeChecked();
});

test("concurrent drafts preserve the pending file without a second upload", async ({
  page,
  context,
}) => {
  await openStudio(page, "/studio/music/deck");
  const other = await context.newPage();
  await openStudio(other, "/studio/music/deck");
  const label = `parallel-${Date.now()}`;
  const input = "完成版音檔";
  const button = { name: "加入 1 首草稿" };
  let uploads = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/api/studio/deck/audio"))
      uploads++;
  });
  await page.getByLabel(input).setInputFiles(tone(`${label}.wav`, 42));
  await other.getByLabel(input).setInputFiles(tone(`${label}-other.wav`, 44));
  await other.getByRole("button", button).click();
  await expect(other.getByText("已加入歌曲草稿。")).toBeVisible();
  await other.close();
  await page.getByRole("button", button).click();
  await expect(page.getByText(/另一分頁已更新/)).toBeVisible();
  await expect(page.getByLabel("曲名", { exact: true })).toHaveValue(label);
  await page.getByRole("button", button).click();
  await expect(page.getByText("已加入歌曲草稿。")).toBeVisible();
  expect(uploads).toBe(1);
  await openStudio(page, "/studio/music/deck");
  for (const name of [label, `${label}-other`])
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
});
