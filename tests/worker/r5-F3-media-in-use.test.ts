/**
 * F3: a library picture the page document uses can be neither deleted nor
 * archived. Only the test's own in-memory D1 and R2, with made-up rows.
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createCloudflareContextProvider } from "../../app/lib/cloudflare/context";
import {
  handleMediaLibraryAction,
  listLibrary,
  loadMediaDetail,
} from "../../app/lib/cms/repositories/media-library.server";
import { emptySite } from "../../app/lib/deck/site";
import { changeSite, readDraft } from "../../app/lib/deck/store.server";
import { loader as publicPicture } from "../../app/routes/api/deck-picture";
import { uniqueId } from "../helpers/cms";
import { createTestEnv } from "../helpers/test-env";

const db = env.DB;
const runtime = createTestEnv({ DB: db, MEDIA: env.MEDIA });
type Result = {
  data: { ok: boolean; code?: string; message?: string };
  init: { status?: number } | null;
};

async function insertPicture() {
  const id = uniqueId("picture");
  await env.MEDIA.put(`test/${id}`, "fake");
  await db
    .prepare(
      `INSERT INTO media_assets (id, kind, source, provider, state, storage_key, mime_type, filename, created_at, updated_at)
       VALUES (?1, 'image', 'r2', 'r2', 'ready', ?2, 'image/png', 'fake.png', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`,
    )
    .bind(id, `test/${id}`)
    .run();
  return id;
}

const title = { zh: "假項目", en: "Fake item" };
const uses = {
  得獎小圖: (picture: string | null) => {
    const site = emptySite();
    site.software.recognitions.push({
      id: "award",
      kind: "award",
      date: "2025",
      title,
      listed: true,
      ...(picture ? { coverId: picture } : {}),
    });
    return site;
  },
  影片封面: (picture: string | null) => {
    const site = emptySite();
    site.home.videos.push({
      id: "video",
      title,
      listed: true,
      source: "youtube",
      sourceId: "abc123",
      placement: "home",
      embed: true,
      coverId: picture,
    });
    return site;
  },
  作品截圖: (picture: string | null) => {
    const site = emptySite();
    site.software.projects.push({
      id: "project",
      title,
      listed: true,
      description: { zh: "", en: "" },
      role: { zh: "", en: "" },
      screenIds: picture ? [picture] : [],
      actions: [],
    });
    return site;
  },
};
const cases = Object.entries(uses);

async function save(site: ReturnType<typeof emptySite>) {
  const { revision } = await readDraft(db);
  await changeSite(db, { op: "save", revision, site });
}
async function publish() {
  const { revision } = await readDraft(db);
  await changeSite(db, { op: "publish", revision });
}
async function act(
  intent: string,
  id: string,
  database: D1Database = db,
): Promise<Result> {
  const formData = new FormData();
  formData.set("id", id);
  // The strongest request the screen can send.
  formData.set("acknowledgeDraftUsages:bool", "true");
  return (await handleMediaLibraryAction({
    db: database,
    env: runtime,
    formData,
    intent,
    now: new Date("2026-12-24T00:00:00Z"),
  })) as unknown as Result;
}
async function stored(id: string) {
  const row = await db
    .prepare("SELECT archived_at FROM media_assets WHERE id = ?")
    .bind(id)
    .first<{ archived_at: string | null }>();
  return {
    row: row !== null,
    archived: row?.archived_at != null,
    file: (await env.MEDIA.head(`test/${id}`)) !== null,
  };
}
const kept = { row: true, archived: false, file: true };
async function expectBlocked(id: string, code = "media_asset_in_page_use") {
  for (const intent of ["delete", "archive"]) {
    const result = await act(intent, id);
    expect(result.data).toMatchObject({ ok: false, code });
    expect(await stored(id)).toEqual(kept);
  }
}
const detail = (id: string) =>
  loadMediaDetail({ params: { id }, db, env: runtime });
const visitor = async (id: string) =>
  (
    await publicPicture({
      params: { id },
      request: new Request("https://kamelkyp.com/x"),
      context: createCloudflareContextProvider(
        runtime,
        {} as ExecutionContext,
        { nonce: "n", requestId: "r" },
      ),
    } as unknown as Parameters<typeof publicPicture>[0])
  ).status;

beforeEach(async () => {
  await db.batch([
    db.prepare("UPDATE site_switch SET redesign_enabled = 1"),
    db
      .prepare(
        "UPDATE page_documents SET draft = ?, published_id = NULL WHERE id = 1",
      )
      .bind(JSON.stringify(emptySite())),
  ]);
});

describe.each(cases)("%s", (_name, withPicture) => {
  it("只在草稿使用：擋刪除與封存", async () => {
    const id = await insertPicture();
    await save(withPicture(id));
    await expectBlocked(id);
    expect((await detail(id)).deckUses).toMatchObject([
      { label: "假項目", draft: true, live: false },
    ]);
  });

  it("只在發布版使用：擋下，換掉並發布後才放行", async () => {
    const id = await insertPicture();
    const next = await insertPicture();
    await save(withPicture(id));
    await publish();
    await save(withPicture(next));
    await expectBlocked(id);
    await expectBlocked(next);
    expect((await detail(id)).deckUses).toMatchObject([
      { draft: false, live: true },
    ]);
    expect(await visitor(id)).toBe(200);

    await publish();
    expect((await detail(id)).deckUses).toEqual([]);
    expect((await act("archive", id)).data.ok).toBe(true);
    expect((await act("restore", id)).data.ok).toBe(true);
    expect((await act("delete", id)).data.ok).toBe(true);
    expect(await stored(id)).toEqual({
      row: false,
      archived: false,
      file: false,
    });
    await expectBlocked(next);
    expect(await visitor(next)).toBe(200);
  });

  it("已發布但沒列出的項目也算使用中", async () => {
    const id = await insertPicture();
    const site = withPicture(id);
    for (const row of [
      ...site.home.videos,
      ...site.software.projects,
      ...site.software.recognitions,
    ])
      row.listed = false;
    await save(site);
    await publish();
    await save(withPicture(null));
    await expectBlocked(id);
  });
});

describe("得獎、發表、報導的類別", () => {
  type Kind = "award" | "publication" | "press";
  const entry = (kind: Kind, picture: string | null) => {
    const site = uses.得獎小圖(picture);
    for (const row of site.software.recognitions) row.kind = kind;
    return site;
  };

  it.each(["award", "publication", "press"] as const)(
    "%s：草稿和發布版都照實際類別",
    async (kind) => {
      const id = await insertPicture();
      await save(entry(kind, id));
      expect((await detail(id)).deckUses).toMatchObject([
        { collection: "recognitions", kind, draft: true, live: false },
      ]);
      await publish();
      await save(emptySite());
      expect((await detail(id)).deckUses).toMatchObject([
        { collection: "recognitions", kind, draft: false, live: true },
      ]);
      await expectBlocked(id);
    },
  );

  it("兩版都用同一張圖而類別不同：取草稿", async () => {
    const id = await insertPicture();
    await save(entry("award", id));
    await publish();
    await save(entry("press", id));
    expect((await detail(id)).deckUses).toMatchObject([
      { itemId: "award", kind: "press", draft: true, live: true },
    ]);
    await expectBlocked(id);
  });

  it("草稿同一項已換圖又改類別：舊圖取發布版，新圖取草稿", async () => {
    const id = await insertPicture();
    const next = await insertPicture();
    await save(entry("publication", id));
    await publish();
    await save(entry("press", next));
    expect((await detail(id)).deckUses).toMatchObject([
      { itemId: "award", kind: "publication", draft: false, live: true },
    ]);
    expect((await detail(next)).deckUses).toMatchObject([
      { itemId: "award", kind: "press", draft: true, live: false },
    ]);
    await expectBlocked(id);
    await expectBlocked(next);
  });

  it("不認得的類別：照舊當成無法確認並擋下", async () => {
    const id = await insertPicture();
    const body = JSON.stringify(entry("award", id)).replace(
      '"kind":"award"',
      '"kind":"unknown"',
    );
    await db.prepare("UPDATE page_documents SET draft = ?").bind(body).run();
    expect((await detail(id)).deckUses).toBeNull();
    await expectBlocked(id, "media_asset_use_unknown");
  });
});

describe("媒體庫清單", () => {
  it("把網頁用到的圖算進使用中，沒用到的留在未使用", async () => {
    const used = await insertPicture();
    const unused = await insertPicture();
    await save(uses.得獎小圖(used));
    await publish();
    const ids = async (usage: "used" | "unused") =>
      (await listLibrary(db, { usage, limit: 100 })).items.map(
        (item) => item.asset.id,
      );
    expect(await ids("used")).toContain(used);
    expect(await ids("used")).not.toContain(unused);
    expect(await ids("unused")).toContain(unused);
    expect(await ids("unused")).not.toContain(used);
    const all = (await listLibrary(db, { limit: 100 })).items;
    expect(all.find((item) => item.asset.id === used)).toMatchObject({
      usageCount: 1,
      publishedUsageCount: 1,
    });
    expect(all.find((item) => item.asset.id === unused)).toMatchObject({
      usageCount: 0,
      publishedUsageCount: 0,
    });
  });
});

describe("讀不到時不放行", () => {
  it.each([
    ["草稿格式不合", "draft"],
    ["發布版格式不合", "snapshot"],
  ])("%s", async (_name, broken) => {
    const id = await insertPicture();
    const bad = JSON.stringify({ schema_version: 1, home: {}, unknown: 1 });
    if (broken === "draft")
      await db.prepare("UPDATE page_documents SET draft = ?").bind(bad).run();
    else {
      const version = crypto.randomUUID();
      await db.batch([
        db
          .prepare(
            "INSERT INTO publish_versions (id, revision, snapshot) VALUES (?, (SELECT 100000 + COUNT(*) FROM publish_versions), ?)",
          )
          .bind(version, bad),
        db
          .prepare("UPDATE page_documents SET published_id = ? WHERE id = 1")
          .bind(version),
      ]);
    }
    const all = await listLibrary(db, { limit: 100 });
    expect(all.items.find((row) => row.asset.id === id)?.usageUnknown).toBe(
      true,
    );
    const unused = await listLibrary(db, { usage: "unused", limit: 100 });
    expect(unused.items.some((row) => row.asset.id === id)).toBe(false);
    expect((await act("delete", id)).init?.status).toBe(503);
    await expectBlocked(id, "media_asset_use_unknown");
    expect((await detail(id)).deckUses).toBeNull();
  });

  it("資料庫查詢失敗", async () => {
    const id = await insertPicture();
    const failing = new Proxy(db, {
      get(target, key) {
        if (key !== "prepare") return Reflect.get(target, key);
        return (sql: string) => {
          if (sql.includes("publish_versions")) throw new Error("D1 down");
          return target.prepare(sql);
        };
      },
    });
    for (const intent of ["delete", "archive"])
      expect((await act(intent, id, failing)).data.code).toBe(
        "media_asset_use_unknown",
      );
    expect(await stored(id)).toEqual(kept);
  });
});

it.each(["delete", "archive"])(
  "檢查後、%s 前剛好有人存進草稿：不動檔案",
  async (intent) => {
    const id = await insertPicture();
    const write = intent === "delete" ? "DELETE FROM" : "UPDATE media_assets";
    let raced = false;
    const racing = new Proxy(db, {
      get(target, key) {
        if (key !== "prepare") return Reflect.get(target, key);
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.startsWith(write)) return statement;
          return {
            bind: (...values: unknown[]) => {
              const bound = statement.bind(...values);
              const after =
                (run: () => Promise<unknown>) => async (): Promise<unknown> => {
                  raced = true;
                  await save(uses.影片封面(id));
                  return run();
                };
              return {
                run: after(() => bound.run()),
                first: after(() => bound.first()),
              };
            },
          };
        };
      },
    });
    const result = await act(intent, id, racing);
    expect(raced).toBe(true);
    expect(result.data).toMatchObject({ ok: false, code: "stale_revision" });
    expect(await stored(id)).toEqual(kept);
  },
);

it("修正前就封存的圖仍可還原", async () => {
  const id = await insertPicture();
  await save(uses.作品截圖(id));
  await db
    .prepare("UPDATE media_assets SET archived_at = 'x' WHERE id = ?")
    .bind(id)
    .run();
  expect((await act("restore", id)).data.ok).toBe(true);
  expect(await stored(id)).toEqual(kept);
});
