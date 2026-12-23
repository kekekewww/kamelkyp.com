import { z } from "zod";
import { findBrandViolations } from "../cms/brand-guard.server";
import { type Site, SiteSchema } from "./schema";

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
export async function readPublished(db: D1Database): Promise<Site | null> {
  const row = await db
    .prepare("SELECT snapshot, muted FROM deck_published")
    .first<{ snapshot: string; muted: string }>();
  if (!row) return null;
  const site = SiteSchema.parse(JSON.parse(row.snapshot));
  const muted = new Set<string>(JSON.parse(row.muted));
  site.home.tracks = site.home.tracks.filter((t) => t.listed);
  for (const t of site.home.tracks) if (muted.has(t.id)) t.playable = false;
  site.home.videos = site.home.videos.filter((v) => v.listed);
  site.software.projects = site.software.projects.filter((p) => p.listed);
  site.software.recognitions = site.software.recognitions.filter(
    (r) => r.listed,
  );
  return site;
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
const command = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("save"), revision, site: SiteSchema }),
  z.strictObject({ op: z.literal("publish"), revision }),
  z.strictObject({
    op: z.literal("restore"),
    revision,
    version: z.uuid(),
    page: z.enum(["home", "software"]).optional(),
    item: z
      .strictObject({
        collection: z.enum(["tracks", "videos", "projects", "recognitions"]),
        id: z.string().min(1).max(96),
      })
      .optional(),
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
  if (!ids.length) return;
  const count = await db
    .prepare(
      "SELECT count(*) AS n FROM deck_audio WHERE id IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(ids))
    .first<number>("n");
  if (count !== ids.length) fail(422);
}

// A single optimistic revision protects both pages and their list order.
// A stale insert selects no rows; a failed statement rolls back the D1 batch.
export async function changeSite(db: D1Database, input: unknown) {
  const parsed = command.safeParse(input);
  if (!parsed.success) fail(422);
  const cmd = parsed.data;
  const state = await readDraft(db);
  if (state.revision !== cmd.revision) fail(409);
  if (cmd.op === "publish") {
    if (findBrandViolations(state.site).length) fail(422);
    await validateAudio(db, state.site);
    const version = crypto.randomUUID();
    const [insert, update] = await db.batch([
      db
        .prepare(
          "INSERT INTO publish_versions(id,revision,snapshot) SELECT ?,revision+1,draft FROM page_documents WHERE id=1 AND revision=?",
        )
        .bind(version, cmd.revision),
      db
        .prepare(
          "UPDATE page_documents SET published_id=?,revision=revision+1,muted='[]' WHERE id=1 AND revision=?",
        )
        .bind(version, cmd.revision),
    ]);
    if (!insert.meta.changes || !update.meta.changes) fail(409);
    return { ...state, revision: cmd.revision + 1, publishedId: version };
  }
  let site: Site;
  if (cmd.op === "restore") {
    const snapshot = await db
      .prepare("SELECT snapshot FROM publish_versions WHERE id=?")
      .bind(cmd.version)
      .first<string>("snapshot");
    if (!snapshot) fail(404);
    const old = SiteSchema.parse(JSON.parse(snapshot));
    if (cmd.item) {
      if (cmd.page) fail(422);
      const { collection, id } = cmd.item;
      const rows = (s: Site) =>
        collection === "tracks" || collection === "videos"
          ? s.home[collection]
          : s.software[collection];
      const item = rows(old).find((row) => row.id === id);
      if (!item) fail(404);
      const draft = structuredClone(state.site);
      const current: { id: string }[] = rows(draft);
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
