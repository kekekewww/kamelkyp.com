import { env } from "cloudflare:workers";
import type { ActionFunctionArgs } from "react-router";
import { beforeEach, expect, it } from "vitest";
import { createCloudflareContextProvider } from "../../app/lib/cloudflare/context";
import { createEntity, getEntity } from "../../app/lib/cms/db/lifecycle.server";
import {
  createStudioSession,
  ownerContext,
} from "../../app/lib/cms/studio/auth.server";
import { stream, ticket } from "../../app/lib/deck/play.server";
import { randomTrack, SiteSchema } from "../../app/lib/deck/schema";
import {
  changeSite,
  history,
  readDraft,
  readPublished,
  switches,
} from "../../app/lib/deck/store.server";
import { action as edit } from "../../app/routes/api/studio/deck";
import { action as upload } from "../../app/routes/api/studio/deck-audio";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
beforeEach(async () => {
  await db
    .prepare(
      "UPDATE page_documents SET revision=0,published_id=NULL,muted='[]',draft=?",
    )
    .bind(JSON.stringify({ schema_version: 1, home: {}, software: {} }))
    .run();
});
const origin = "https://example.test";
const runtime = createTestEnv({ DB: db, MEDIA: env.MEDIA, APP_ORIGIN: origin });
const title = { zh: "測試", en: "Test" };
const owner = { subject: "test", email: "admin@example.com" };
async function args(init: RequestInit, valid = true) {
  const context = createCloudflareContextProvider(
    runtime,
    {} as ExecutionContext,
    { nonce: "test", requestId: "test" },
  );
  context.set(ownerContext, owner);
  const session = await createStudioSession(runtime, owner);
  return {
    context,
    params: {},
    request: new Request(`${origin}/api/studio/deck`, {
      ...init,
      headers: {
        Origin: origin,
        "X-Studio-CSRF": valid ? session.csrfToken : "",
        ...init.headers,
      },
    }),
  } as unknown as ActionFunctionArgs;
}
const page = (text: string) => ({
  schema_version: 1,
  home: {
    text: { intro: { zh: text, en: text } },
    tracks: Array.from({ length: 36 }, (_, i) => ({
      id: String(i),
      title,
      source: "title",
    })),
  },
  software: { sections: { projects: true } },
});
it("keeps legacy v1 music and versioned release order independent", async () => {
  const legacy = await createEntity(
    db,
    "music",
    { title, artist: title },
    { now: new Date() },
  );
  expect(await switches(db)).toEqual({ redesign: false, commission: false });
  expect(await readPublished(db)).toBeNull();
  await changeSite(db, { op: "save", revision: 0, site: page("A") });
  const first = await changeSite(db, { op: "publish", revision: 1 });
  const next = page("B");
  next.home.tracks.reverse();
  next.home.tracks[0].title = { zh: "新版", en: "Updated" };
  next.software.sections.projects = false;
  await changeSite(db, { op: "save", revision: 2, site: next });
  expect((await readPublished(db))?.home.tracks[0].id).toBe("0");
  await changeSite(db, { op: "publish", revision: 3 });
  expect((await readPublished(db))?.home.tracks[0].id).toBe("35");
  const single = await changeSite(db, {
    op: "restore",
    item: { collection: "tracks", id: "35" },
    version: first.publishedId,
    revision: 4,
  });
  expect(single.site.home.tracks[0]).toMatchObject({ id: "35", title });
  expect(single.site.home.text.intro.zh).toBe("B");
  expect((await readPublished(db))?.home.tracks[0].title.en).toBe("Updated");
  const partial = await changeSite(db, {
    op: "restore",
    page: "home",
    revision: 5,
    version: first.publishedId,
  });
  expect(partial.site.software.sections.projects).toBe(false);
  expect((await readPublished(db))?.home.text.intro.zh).toBe("B");
  await changeSite(db, {
    op: "restore",
    revision: 6,
    version: first.publishedId,
  });
  await changeSite(db, { op: "publish", revision: 7 });
  expect(await readPublished(db)).toEqual(first.site);
  expect(await history(db)).toHaveLength(3);
  expect((await getEntity(db, "music", legacy.id))?.content.title).toEqual(
    title,
  );
});
it("refuses stale writers, missing assets, invalid batches and requests without CSRF", async () => {
  const cmd = { op: "save", revision: 0, site: page("A") };
  await expect(
    edit(await args({ method: "POST", body: JSON.stringify(cmd) }, false)),
  ).rejects.toMatchObject({ status: 403 });
  const invalid = page("X");
  invalid.home.tracks[34].source = "file";
  await expect(changeSite(db, { ...cmd, site: invalid })).rejects.toMatchObject(
    { status: 422 },
  );
  Object.assign(invalid.home.tracks[34], { afterId: "missing" });
  await expect(changeSite(db, { ...cmd, site: invalid })).rejects.toMatchObject(
    { status: 422 },
  );
  expect((await readDraft(db)).revision).toBe(0);
  const results = await Promise.allSettled([
    changeSite(db, cmd),
    changeSite(db, { ...cmd, site: page("B") }),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find((r) => r.status === "rejected")).toMatchObject({
    reason: { status: 409 },
  });
  await expect(
    changeSite(db, { op: "publish", revision: 0 }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await history(db)).some((v) => v.revision === 1)).toBe(false);
  expect(await readPublished(db)).toBeNull();
});
async function sample() {
  const samples = new Uint8Array(844).fill(128);
  samples.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  const header = new DataView(samples.buffer);
  for (const [pos, n] of [
    [4, 836],
    [16, 16],
    [24, 8000],
    [28, 8000],
    [40, 800],
  ])
    header.setUint32(pos, n, true);
  for (const [pos, n] of [
    [20, 1],
    [22, 1],
    [32, 1],
    [34, 8],
  ])
    header.setUint16(pos, n, true);
  samples.set(new TextEncoder().encode("data"), 36);
  const response = await upload(
    await args({
      method: "PUT",
      body: samples,
      headers: {
        "Content-Type": "audio/wav",
        "Content-Length": String(samples.length),
        "X-Peaks": "AA==",
        "X-Volume": "0",
        "X-Duration-Ms": "100",
      },
    }),
  );
  return ((await response.json()) as { id: string }).id;
}
it("scopes draft and public tickets and revokes issued ranges immediately on stop", async () => {
  await db.prepare("UPDATE page_documents SET revision=10").run();
  const afterId = await sample();
  const site = SiteSchema.parse({
    schema_version: 1,
    home: { tracks: [{ id: "test", title, afterId }] },
    software: {},
  });
  const input = { id: "test", side: "after" };
  const res = await edit(
    await args({
      method: "POST",
      body: JSON.stringify({ op: "save", revision: 10, site }),
    }),
  );
  expect(res.status).toBe(200);
  const draft = await ticket(runtime, true, input);
  const request = (url: string) =>
    new Request(origin + url, { headers: { Range: "bytes=10-14" } });
  await expect(
    stream(runtime, request(draft.url), false),
  ).rejects.toMatchObject({ status: 403 });
  await changeSite(db, { op: "publish", revision: 11 });
  await expect(ticket(runtime, false, input)).rejects.toMatchObject({
    status: 403,
  });
  await db.prepare("UPDATE site_switch SET redesign_enabled=1").run();
  const live = await ticket(runtime, false, input);
  expect((await stream(runtime, request(live.url), false)).status).toBe(206);
  expect(randomTrack((await readPublished(db)) ?? site)?.id).toBe("test");
  site.home.tracks[0].playable = false;
  await changeSite(db, { op: "save", revision: 12, site });
  expect(randomTrack((await readPublished(db)) ?? site)).toBeNull();
  for (const isDraft of [true, false]) {
    await expect(ticket(runtime, isDraft, input)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      stream(runtime, request(isDraft ? draft.url : live.url), isDraft),
    ).rejects.toMatchObject({ status: 403 });
  }
});
it("lets only the owner hear a draft's processed vocal, until it is stopped or taken off", async () => {
  await db.batch([
    db.prepare("UPDATE page_documents SET revision=20"),
    db.prepare("UPDATE site_switch SET redesign_enabled=1"),
  ]);
  const [afterId, beforeId, vocalId] = [
    await sample(),
    await sample(),
    await sample(),
  ];
  const site = SiteSchema.parse({
    schema_version: 1,
    home: {
      tracks: [{ id: "voice", title, afterId, beforeId, comparison: "vocal" }],
    },
    software: {},
  });
  const [track] = site.home.tracks;
  let revision = 20;
  const save = async () => {
    await changeSite(db, { op: "save", revision: revision++, site });
  };
  const input = JSON.stringify({ id: "voice", side: "vocal" });
  const ask = async (valid = true) =>
    upload(
      await args(
        {
          method: "POST",
          body: input,
          headers: { "Content-Type": "application/json" },
        },
        valid,
      ),
    );
  const range = (url: string) =>
    new Request(origin + url, { headers: { Range: "bytes=10-14" } });

  // Without a file there is nothing to hear, and nobody is told it plays.
  await save();
  await expect(ask()).rejects.toMatchObject({ status: 403 });
  await changeSite(db, { op: "publish", revision: revision++ });

  track.vocalId = vocalId;
  await save();
  await expect(ask(false)).rejects.toMatchObject({ status: 403 });
  const response = await ask();
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  const draft = (await response.json()) as { url: string; expiresAt: number };
  expect(draft.url).toMatch(/^\/api\/studio\/deck\/audio\?ticket=/);
  expect(draft.expiresAt - Date.now()).toBeLessThanOrEqual(180000);
  expect((await stream(runtime, range(draft.url), true)).status).toBe(206);

  // A visitor gets neither a ticket for it nor any use out of the owner's.
  await expect(ticket(runtime, false, JSON.parse(input))).rejects.toMatchObject(
    { status: 403 },
  );
  await expect(stream(runtime, range(draft.url), false)).rejects.toMatchObject({
    status: 403,
  });

  for (const change of [
    { playable: false },
    { playable: true, vocalId: null },
  ]) {
    Object.assign(track, change);
    await save();
    await expect(ask()).rejects.toMatchObject({ status: 403 });
    await expect(stream(runtime, range(draft.url), true)).rejects.toMatchObject(
      { status: 403 },
    );
  }
});
