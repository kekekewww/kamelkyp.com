import { z } from "zod";
import { findBrandViolations } from "../cms/brand-guard.server";
import { type Site, SiteSchema } from "./schema";
import {
  applyUnits,
  type Collection,
  rows,
  UNIT,
  visible,
  withStops,
} from "./site";

export async function switches(db: D1Database) {
  const row = await db
    .prepare(
      "SELECT redesign_enabled,commission_enabled FROM site_switch WHERE id=1",
    )
    .first();
  return {
    redesign: row?.redesign_enabled === 1,
    commission: row?.commission_enabled === 1,
  };
}
export async function readDraft(db: D1Database) {
  const row = await db
    .prepare(
      "SELECT draft, revision, published_id FROM page_documents WHERE id=1",
    )
    .first<{ draft: string; revision: number; published_id: string | null }>();
  if (!row) throw new Response(null, { status: 503 });
  return {
    site: SiteSchema.parse(JSON.parse(row.draft)),
    revision: row.revision,
    publishedId: row.published_id,
  };
}
/** The release visitors get, stops included, with its unlisted items. */
export async function readLive(db: D1Database): Promise<Site | null> {
  const row = await db
    .prepare("SELECT snapshot, muted FROM deck_published")
    .first<{ snapshot: string; muted: string }>();
  if (!row) return null;
  return withStops(
    SiteSchema.parse(JSON.parse(row.snapshot)),
    JSON.parse(row.muted) as string[],
  );
}
export async function readPublished(db: D1Database): Promise<Site | null> {
  const site = await readLive(db);
  return site && visible(site);
}
export async function readVersion(db: D1Database, id: string): Promise<Site> {
  const snapshot = await db
    .prepare("SELECT snapshot FROM publish_versions WHERE id=?")
    .bind(id)
    .first<string>("snapshot");
  if (!snapshot) fail(404);
  return SiteSchema.parse(JSON.parse(snapshot));
}
export async function history(db: D1Database) {
  return (
    await db
      .prepare(
        "SELECT id,revision,published_at FROM publish_versions ORDER BY revision DESC",
      )
      .all<{ id: string; revision: number; published_at: string }>()
  ).results;
}
const revision = z.int().nonnegative();
const target = z.strictObject({
  collection: z.enum(["tracks", "videos", "projects", "recognitions"]),
  id: z.string().min(1).max(96),
});
const command = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("save"), revision, site: SiteSchema }),
  z.strictObject({
    op: z.literal("publish"),
    revision,
    /** Only these changes (see site.ts). Without it, the whole draft. */
    units: z.array(z.string().regex(UNIT)).min(1).max(3000).optional(),
  }),
  // Both change what visitors see at once and keep every other draft edit.
  z.strictObject({ op: z.literal("withdraw"), revision, item: target }),
  z.strictObject({ op: z.literal("rollback"), revision, version: z.uuid() }),
  z.strictObject({
    op: z.literal("restore"),
    revision,
    version: z.uuid(),
    page: z.enum(["home", "software"]).optional(),
    item: target.optional(),
  }),
]);
function fail(status: number): never {
  throw new Response(null, { status });
}

async function validateAudio(db: D1Database, site: Site) {
  const ids = [
    ...new Set(
      site.home.tracks
        .flatMap((t) => [t.beforeId, t.afterId, t.vocalId])
        .filter((id) => id !== null),
    ),
  ];
  const videos = [
    ...new Set(
      site.home.videos
        .filter((v) => v.source === "file")
        .map((v) => v.sourceId),
    ),
  ];
  if (videos.length) {
    const count = await db
      .prepare(
        "SELECT count(*) AS n FROM deck_audio WHERE mime_type LIKE 'video/%' AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(JSON.stringify(videos))
      .first<number>("n");
    if (count !== videos.length) fail(422);
  }
  if (!ids.length) return;
  const count = await db
    .prepare(
      "SELECT count(*) AS n FROM deck_audio WHERE mime_type LIKE 'audio/%' AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(ids))
    .first<number>("n");
  if (count !== ids.length) fail(422);
}

function find(site: Site, collection: Collection, id: string) {
  return (rows(site, collection) as { id: string; listed: boolean }[]).find(
    (row) => row.id === id,
  );
}

/** Songs stopped now or before they were deleted. */
async function stopped(db: D1Database, draft: Site) {
  const muted = await db
    .prepare("SELECT muted FROM page_documents WHERE id=1")
    .first<string>("muted");
  const off = [await readLive(db), draft].flatMap((site) =>
    site ? site.home.tracks.filter((t) => !t.playable).map((t) => t.id) : [],
  );
  return [...new Set([...(JSON.parse(muted ?? "[]") as string[]), ...off])];
}

type State = Awaited<ReturnType<typeof readDraft>>;
/** Adds one immutable version and points visitors to it, or changes nothing. */
async function release(
  db: D1Database,
  state: State,
  next: Site,
  draft = state.site,
) {
  const parsed = SiteSchema.safeParse(next);
  if (!parsed.success || !SiteSchema.safeParse(draft).success) fail(422);
  if (findBrandViolations(parsed.data).length) fail(422);
  await validateAudio(db, parsed.data);
  // The release says itself which of its songs play. A stop of a song that is
  // gone is remembered, in case an old version brings the song back.
  const present = new Set(parsed.data.home.tracks.map((t) => t.id));
  const muted = (await stopped(db, state.site)).filter(
    (id) => !present.has(id),
  );
  const version = crypto.randomUUID();
  const [insert, update] = await db.batch([
    db
      .prepare(
        "INSERT INTO publish_versions(id,revision,snapshot) SELECT ?,revision+1,? FROM page_documents WHERE id=1 AND revision=?",
      )
      .bind(version, JSON.stringify(parsed.data), state.revision),
    db
      .prepare(
        "UPDATE page_documents SET published_id=?,draft=?,revision=revision+1,muted=? WHERE id=1 AND revision=?",
      )
      .bind(
        version,
        JSON.stringify(draft),
        JSON.stringify(muted),
        state.revision,
      ),
  ]);
  if (!insert.meta.changes || !update.meta.changes) fail(409);
  return { site: draft, revision: state.revision + 1, publishedId: version };
}

// A single optimistic revision protects both pages and their list order.
// A stale insert selects no rows; a failed statement rolls back the D1 batch.
export async function changeSite(db: D1Database, input: unknown) {
  const parsed = command.safeParse(input);
  if (!parsed.success) fail(422);
  const cmd = parsed.data;
  const state = await readDraft(db);
  if (state.revision !== cmd.revision) fail(409);
  if (cmd.op === "publish")
    return release(
      db,
      state,
      cmd.units
        ? applyUnits(await readLive(db), state.site, cmd.units)
        : state.site,
    );
  if (cmd.op === "withdraw") {
    const live = await readLive(db);
    const { collection, id } = cmd.item;
    const hide = (from: Site) => {
      const site = structuredClone(from);
      const row = find(site, collection, id);
      if (row) row.listed = false;
      return site;
    };
    if (!live || !find(live, collection, id)) fail(404);
    return release(db, state, hide(live), hide(state.site));
  }
  if (cmd.op === "rollback") {
    const old = await readVersion(db, cmd.version);
    // Going back never restarts a song the owner stopped since.
    return release(db, state, withStops(old, await stopped(db, state.site)));
  }
  let site: Site;
  if (cmd.op === "restore") {
    const old = await readVersion(db, cmd.version);
    if (cmd.item) {
      if (cmd.page) fail(422);
      const { collection, id } = cmd.item;
      const item = find(old, collection, id);
      if (!item) fail(404);
      const draft = structuredClone(state.site);
      const current: { id: string }[] = rows(draft, collection);
      const index = current.findIndex((row) => row.id === id);
      if (index < 0) current.push(item);
      else current[index] = item;
      const restored = SiteSchema.safeParse(draft);
      if (!restored.success) fail(422);
      site = restored.data;
    } else site = cmd.page ? { ...state.site, [cmd.page]: old[cmd.page] } : old;
  } else site = cmd.site;
  const body = JSON.stringify(site);
  if (new TextEncoder().encode(body).length > 800000) fail(413);
  await validateAudio(db, site);
  // Explicit stops take effect immediately. Restoring a draft never reopens
  // access; only a new release can do so.
  const stops =
    cmd.op === "save"
      ? site.home.tracks.filter((t) => !t.playable).map((t) => t.id)
      : [];
  const result = await db
    .prepare(`UPDATE page_documents SET draft=?,revision=revision+1,
muted=(SELECT json_group_array(value) FROM (SELECT value FROM json_each(page_documents.muted) UNION SELECT value FROM json_each(?)))
WHERE id=1 AND revision=?`)
    .bind(body, JSON.stringify(stops), cmd.revision)
    .run();
  if (!result.meta.changes) fail(409);
  return { ...state, site, revision: cmd.revision + 1 };
}

// The waveform is shared between releases. Never include object or key data.
export async function analysisFor(db: D1Database, site: Site) {
  const ids = site.home.tracks
    .flatMap((t) => [t.beforeId, t.afterId, t.vocalId])
    .filter((id) => id !== null);
  if (!ids.length) return {};
  const rows = await db
    .prepare(
      "SELECT id,duration_ms,volume,waveform_json FROM deck_audio WHERE id IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(ids))
    .all<{
      id: string;
      duration_ms: number;
      volume: number;
      waveform_json: string;
    }>();
  return Object.fromEntries(
    rows.results.map((r) => [
      r.id,
      {
        durationMs: r.duration_ms,
        volume: r.volume,
        waveform: JSON.parse(r.waveform_json) as number[],
      },
    ]),
  );
}
