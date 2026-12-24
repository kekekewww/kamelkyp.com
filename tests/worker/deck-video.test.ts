import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { uploadAudio } from "../../app/lib/deck/audio.server";
import { stream, ticket } from "../../app/lib/deck/play.server";
import { changeSite } from "../../app/lib/deck/store.server";
import { createTestEnv } from "../helpers/test-env";

it("requires a published file video for public tickets and rechecks its listing on every range", async () => {
  const runtime = createTestEnv({ DB: env.DB, MEDIA: env.MEDIA });
  // Synthetic container signature and bytes for transport only, no actual content.
  const body = new Uint8Array(64);
  body.set([0x1a, 0x45, 0xdf, 0xa3]);
  const request = new Request("https://example.test/upload", {
    method: "PUT",
    headers: {
      "Content-Type": "video/webm",
      "Content-Length": String(body.length),
    },
    body,
  });
  const { id: sourceId } = await uploadAudio(
    runtime,
    request,
    { durationMs: 1000, waveform: [0], volume: 0 },
    "video",
  );
  const video = {
    id: "sample",
    source: "file",
    sourceId,
    placement: "home",
    embed: true,
    title: { zh: "測試", en: "Test" },
  };
  const save = (revision: number, listed: boolean) =>
    changeSite(env.DB, {
      op: "save",
      revision,
      site: {
        schema_version: 1,
        home: { videos: [{ ...video, listed }] },
        software: {},
      },
    });
  const issue = () => ticket(runtime, false, { id: video.id, side: "video" });
  await env.DB.prepare(
    "UPDATE site_switch SET redesign_enabled=1 WHERE id=1",
  ).run();
  await save(0, true);
  await expect(issue()).rejects.toMatchObject({ status: 403 });
  await changeSite(env.DB, { op: "publish", revision: 1 });
  const { url, expiresAt, validFor } = await issue();
  expect(expiresAt).toBeGreaterThan(Date.now());
  expect(expiresAt - Date.now()).toBeLessThanOrEqual(180000);
  expect(validFor).toBeGreaterThanOrEqual(expiresAt - Date.now());
  expect(validFor).toBeLessThanOrEqual(180000);
  expect(url).toMatch(/^\/api\/deck\/audio\?ticket=/);
  const range = () =>
    stream(
      runtime,
      new Request("https://example.test" + url, {
        headers: { Range: "bytes=0-3" },
      }),
      false,
    );
  const response = await range();
  expect(response.status).toBe(206);
  expect(response.headers.get("Content-Type")).toBe("video/webm");
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(
    body.slice(0, 4),
  );
  await save(2, false);
  await changeSite(env.DB, { op: "publish", revision: 3 });
  await expect(issue()).rejects.toMatchObject({ status: 403 });
  await expect(range()).rejects.toMatchObject({ status: 403 });
});
