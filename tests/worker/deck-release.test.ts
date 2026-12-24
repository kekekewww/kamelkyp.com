import { env } from "cloudflare:workers";
import type { ActionFunctionArgs } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { createCloudflareContextProvider } from "../../app/lib/cloudflare/context";
import {
  createStudioSession,
  ownerContext,
} from "../../app/lib/cms/studio/auth.server";
import { loadPublicDeck } from "../../app/lib/deck/public.server";
import { SiteSchema } from "../../app/lib/deck/schema";
import {
  changeSite,
  readDraft,
  readPublished,
} from "../../app/lib/deck/store.server";
import { action, loader } from "../../app/routes/api/studio/deck";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
const origin = "https://example.test";
const runtime = createTestEnv({ DB: db, MEDIA: env.MEDIA, APP_ORIGIN: origin });
const owner = { subject: "test", email: "admin@example.com" };
const name = (text: string) => ({ zh: text, en: text });
const song = (id: string, more: object = {}) => ({
  id,
  title: name(`song-${id}`),
  source: "title",
  ...more,
});
const page = (tracks = [song("a"), song("b")], intro = "intro-one") =>
  SiteSchema.parse({
    schema_version: 1,
    home: { text: { intro: name(intro) }, tracks },
    software: {},
  });

beforeEach(async () => {
  await db.batch([
    db.prepare(
      `UPDATE page_documents SET revision=0,published_id=NULL,muted='[]',draft='{"schema_version":1,"home":{},"software":{}}'`,
    ),
    db.prepare("DELETE FROM publish_versions"),
    db.prepare("DELETE FROM deck_audio"),
    db.prepare(
      "UPDATE site_switch SET redesign_enabled=0,commission_enabled=0",
    ),
  ]);
});

const revision = async () => (await readDraft(db)).revision;
async function run(command: Record<string, unknown>) {
  return changeSite(db, { revision: await revision(), ...command });
}
const save = (site: unknown) => run({ op: "save", site });
const publish = async (units?: string[]) =>
  (await run({ op: "publish", ...(units && { units }) })).publishedId as string;
const rows = async (sql: string) => (await db.prepare(sql).all()).results;
/** Everything a deck command may write. */
const dump = async () => ({
  document: await rows("SELECT * FROM page_documents"),
  versions: await rows("SELECT * FROM publish_versions ORDER BY revision"),
});
async function refused(command: Record<string, unknown>, status: number) {
  const before = await dump();
  await expect(changeSite(db, command)).rejects.toMatchObject({ status });
  expect(await dump()).toEqual(before);
}
const addAudio = (id: string) =>
  db
    .prepare(
      "INSERT INTO deck_audio VALUES (?,?,'test','audio/wav',1,1,'[]',0,'2026-12-01T00:00:00Z')",
    )
    .bind(id, `test/${id}`)
    .run();
const live = async () => {
  const site = await readPublished(db);
  if (!site) throw new Error("nothing published");
  return site;
};
const playable = async (id: string) =>
  (await live()).home.tracks.find((t) => t.id === id)?.playable;

describe("publish, withdraw, rollback and restore", () => {
  it("publishes only the chosen units and still accepts the old form", async () => {
    await save(page());
    await publish();
    await save(page([song("a"), song("b"), song("c")], "intro-two"));
    await publish(["tracks:c"]);
    expect((await live()).home.text.intro.zh).toBe("intro-one");
    expect((await live()).home.tracks.map((t) => t.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect((await readDraft(db)).site.home.text.intro.zh).toBe("intro-two");
    await publish();
    expect((await live()).home.text.intro.zh).toBe("intro-two");
  });

  it("withdraws one item and keeps unpublished edits unpublished", async () => {
    await save(page());
    await publish();
    await save(page(undefined, "intro-draft"));
    await run({ op: "withdraw", item: { collection: "tracks", id: "a" } });
    expect((await live()).home.tracks.map((t) => t.id)).toEqual(["b"]);
    expect((await live()).home.text.intro.zh).toBe("intro-one");
    const draft = (await readDraft(db)).site;
    expect(draft.home.text.intro.zh).toBe("intro-draft");
    expect(draft.home.tracks[0]).toMatchObject({ id: "a", listed: false });
  });

  it("rolls back what visitors see and keeps the draft", async () => {
    await save(page());
    const first = await publish();
    await save(page(undefined, "intro-two"));
    await publish();
    await save(page(undefined, "intro-draft"));
    const draft = (await readDraft(db)).site;
    await run({ op: "rollback", version: first });
    expect((await live()).home.text.intro.zh).toBe("intro-one");
    expect((await readDraft(db)).site).toEqual(draft);
  });

  it("never restarts a stopped song by rollback or publishing another unit", async () => {
    await save(page());
    const first = await publish();
    await save(page([song("a", { playable: false }), song("b")]));
    expect(await playable("a")).toBe(false);
    await save(
      page([song("a", { playable: false }), song("b")], "intro-stopped"),
    );
    await publish(["text:home:intro"]);
    expect(await playable("a")).toBe(false);
    await run({ op: "rollback", version: first });
    expect(await playable("a")).toBe(false);
    // Re-opening in the draft alone is not a release.
    await save(page([song("a"), song("b")], "intro-three"));
    await publish(["text:home:intro"]);
    expect(await playable("a")).toBe(false);
    await run({ op: "rollback", version: first });
    expect(await playable("a")).toBe(false);
  });

  it("does not restart a stopped song that was deleted before the rollback", async () => {
    await save(page());
    const first = await publish();
    await save(page([song("a", { playable: false }), song("b")]));
    await save(page([song("b")]));
    await publish();
    await run({ op: "rollback", version: first });
    expect(await playable("a")).not.toBe(true);
  });

  it("restores into the draft without changing what visitors see", async () => {
    await save(page());
    const first = await publish();
    await save(page(undefined, "intro-two"));
    await publish();
    await run({ op: "restore", version: first });
    expect((await readDraft(db)).site.home.text.intro.zh).toBe("intro-one");
    expect((await live()).home.text.intro.zh).toBe("intro-two");
  });

  it("changes nothing for a stale revision", async () => {
    await save(page());
    const version = await publish();
    const stale = (await revision()) - 1;
    for (const command of [
      { op: "save", site: page() },
      { op: "publish" },
      { op: "publish", units: ["text:home:intro"] },
      { op: "withdraw", item: { collection: "tracks", id: "a" } },
      { op: "rollback", version },
      { op: "restore", version },
    ])
      await refused({ ...command, revision: stale }, 409);
  });

  it("lets exactly one of two concurrent releases through", async () => {
    await save(page());
    const at = await revision();
    const results = await Promise.allSettled([
      changeSite(db, { op: "publish", revision: at }),
      changeSite(db, { op: "publish", revision: at }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect((await dump()).versions).toHaveLength(1);
    expect(await revision()).toBe(at + 1);
  });

  it("leaves no version row when the pointer update fails", async () => {
    await save(page());
    await db
      .prepare(
        "CREATE TRIGGER test_break BEFORE UPDATE ON page_documents BEGIN SELECT RAISE(ABORT,'test'); END",
      )
      .run();
    try {
      const before = await dump();
      await expect(run({ op: "publish" })).rejects.toThrow();
      expect(await dump()).toEqual(before);
    } finally {
      await db.prepare("DROP TRIGGER test_break").run();
    }
  });

  it("refuses a release that would be invalid", async () => {
    const site = SiteSchema.parse({
      schema_version: 1,
      home: {
        videos: [
          {
            id: "v",
            title: name("clip"),
            source: "youtube",
            sourceId: "sample",
            placement: "track",
            embed: true,
          },
        ],
        tracks: [song("a", { videoId: "v" })],
      },
      software: {},
    });
    await save(site);
    await publish();
    await refused(
      {
        op: "withdraw",
        revision: await revision(),
        item: { collection: "videos", id: "v" },
      },
      422,
    );
  });

  it("refuses releases and restores whose audio is gone", async () => {
    await addAudio("sound");
    await save(page([song("a", { source: "file", afterId: "sound" })]));
    const version = await publish();
    await save(page());
    await publish();
    await db.prepare("DELETE FROM deck_audio").run();
    const at = await revision();
    await refused({ op: "rollback", revision: at, version }, 422);
    await refused({ op: "restore", revision: at, version }, 422);
    await refused(
      {
        op: "save",
        revision: at,
        site: page([song("a", { source: "file", afterId: "sound" })]),
      },
      422,
    );
    await addAudio("sound");
    await save(page([song("a", { source: "file", afterId: "sound" })]));
    await db.prepare("DELETE FROM deck_audio").run();
    await refused({ op: "publish", revision: await revision() }, 422);
  });

  it("refuses a unit that does not exist in the page, without crashing", async () => {
    await save(page());
    for (const unit of ["text:nowhere:x", "nothing:x"])
      await refused(
        { op: "publish", revision: await revision(), units: [unit] },
        422,
      );
  });

  it("never rewrites a version, and each one is a whole site", async () => {
    await save(page([song("a"), song("hidden", { listed: false })]));
    const first = await publish();
    const saved = (await dump()).versions;
    await save(page(undefined, "intro-two"));
    await publish(["text:home:intro"]);
    await run({ op: "withdraw", item: { collection: "tracks", id: "a" } });
    await run({ op: "rollback", version: first });
    await run({ op: "restore", version: first });
    const versions = (await dump()).versions;
    expect(versions).toHaveLength(4);
    expect(versions[0]).toEqual(saved[0]);
    for (const version of versions) {
      const site = SiteSchema.parse(JSON.parse(version.snapshot as string));
      expect(site.home.tracks.map((t) => t.id)).toContain("hidden");
    }
  });

  it("leaves switches, prices and terms alone", async () => {
    await db
      .prepare("UPDATE site_switch SET commission_enabled=1,redesign_enabled=1")
      .run();
    await db
      .prepare(
        "INSERT OR IGNORE INTO price_versions (id,service_id,base_twd,effective_from) VALUES ('test-price','full_mix',7000,'2026-12-01T00:00:00Z')",
      )
      .run();
    const tables = (
      await db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%price%' OR name LIKE '%term%' OR name LIKE '%discount%' OR name='site_switch')",
        )
        .all<{ name: string }>()
    ).results.map((r) => r.name);
    expect(tables).toEqual(
      expect.arrayContaining(["price_versions", "term_versions"]),
    );
    const read = () =>
      Promise.all(tables.map((table) => rows(`SELECT * FROM ${table}`)));
    const before = await read();
    await save(page());
    const first = await publish();
    await save(page(undefined, "intro-two"));
    await publish(["text:home:intro"]);
    await run({ op: "withdraw", item: { collection: "tracks", id: "a" } });
    await run({ op: "rollback", version: first });
    await run({ op: "restore", version: first });
    expect(await read()).toEqual(before);
  });

  it("never serves draft text to visitors", async () => {
    await db.prepare("UPDATE site_switch SET redesign_enabled=1").run();
    await save(page());
    const first = await publish();
    await save(
      page(
        [
          song("a", { title: name("SECRET-title") }),
          song("b"),
          song("c", { title: name("SECRET-new") }),
        ],
        "SECRET-intro",
      ),
    );
    const check = async () => {
      for (const lang of ["zh", "en"] as const)
        expect(
          JSON.stringify(await loadPublicDeck(db, lang, runtime)),
        ).not.toContain("SECRET");
    };
    await check();
    await publish(["tracks:b"]);
    await check();
    await run({ op: "withdraw", item: { collection: "tracks", id: "a" } });
    await check();
    await run({ op: "rollback", version: first });
    await check();
  });
});

async function args(
  init: RequestInit,
  { signedIn = true, csrf = true, query = "" } = {},
) {
  const context = createCloudflareContextProvider(
    runtime,
    {} as ExecutionContext,
    { nonce: "test", requestId: "test" },
  );
  if (signedIn) context.set(ownerContext, owner);
  const session = await createStudioSession(runtime, owner);
  return {
    context,
    params: {},
    request: new Request(`${origin}/api/studio/deck${query}`, {
      ...init,
      headers: {
        Origin: origin,
        ...(csrf && { "X-Studio-CSRF": session.csrfToken }),
      },
    }),
  } as unknown as ActionFunctionArgs;
}

describe("studio route", () => {
  it("needs CSRF and the owner for every mutation", async () => {
    await save(page());
    const version = await publish();
    const at = await revision();
    for (const command of [
      { op: "save", site: page(undefined, "intro-two") },
      { op: "publish" },
      { op: "publish", units: ["text:home:intro"] },
      { op: "withdraw", item: { collection: "tracks", id: "a" } },
      { op: "rollback", version },
      { op: "restore", version },
    ]) {
      const init = {
        method: "POST",
        body: JSON.stringify({ ...command, revision: at }),
      };
      for (const options of [{ csrf: false }, { signedIn: false }]) {
        const before = await dump();
        await expect(action(await args(init, options))).rejects.toMatchObject({
          status: 403,
        });
        expect(await dump()).toEqual(before);
      }
    }
  });

  it("serves an old version to the owner only", async () => {
    await save(page());
    const query = `?version=${await publish()}`;
    await expect(
      loader(await args({}, { signedIn: false, query })),
    ).rejects.toMatchObject({ status: 403 });
    const response = (await loader(await args({}, { query }))) as Response;
    expect(await response.json()).toEqual({ site: page() });
  });
});
