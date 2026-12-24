import { studioLabel } from "../cms/localized";
import { type Site, SiteSchema } from "./schema";

/** One item of the two-page document that shows a library picture. */
export type DeckPictureUse = {
  collection: "recognitions" | "videos" | "projects";
  itemId: string;
  /** Recognitions only. The draft's, or the release's when only that uses it. */
  kind?: Site["software"]["recognitions"][number]["kind"];
  label: string;
  /** In the owner's draft. */
  draft: boolean;
  /** In the release visitors get, unlisted items included. */
  live: boolean;
};
export type DeckPictureUses = {
  /** Every save and release raises it, so a later write can require it. */
  revision: number;
  uses: Map<string, DeckPictureUse[]>;
};

/** Pictures by id. Also a cover left on an entry that is no longer an award. */
function pictures(site: Site) {
  return [
    ...site.software.recognitions.map(
      (row) => ["recognitions", row, [row.coverId]] as const,
    ),
    ...site.home.videos.map((row) => ["videos", row, [row.coverId]] as const),
    // May also hold ids of videos. Those match no library picture.
    ...site.software.projects.map(
      (row) => ["projects", row, row.screenIds] as const,
    ),
  ];
}

/**
 * Library pictures the draft or the current release uses. Throws when either
 * cannot be read: "unknown" must never look like "unused".
 */
export async function readDeckPictureUses(
  db: D1Database,
): Promise<DeckPictureUses> {
  // One statement, so the draft, the release and the revision belong together.
  const row = await db
    .prepare(
      `SELECT p.revision, p.draft, p.published_id, v.snapshot FROM page_documents p
       LEFT JOIN publish_versions v ON v.id = p.published_id WHERE p.id = 1`,
    )
    .first<{
      revision: number;
      draft: string;
      published_id: string | null;
      snapshot: string | null;
    }>();
  if (!row || (row.published_id !== null && row.snapshot === null))
    throw new Error("deck_document_missing");
  const uses: DeckPictureUses["uses"] = new Map();
  const add = (body: string, scope: "draft" | "live") => {
    for (const [collection, item, ids] of pictures(
      SiteSchema.parse(JSON.parse(body)),
    ))
      for (const id of new Set(ids)) {
        if (!id) continue;
        const list = uses.get(id) ?? [];
        uses.set(id, list);
        const known = list.find(
          (use) => use.collection === collection && use.itemId === item.id,
        );
        if (known) known[scope] = true;
        else
          list.push({
            collection,
            itemId: item.id,
            kind: "kind" in item ? item.kind : undefined,
            label: studioLabel(item.title),
            draft: scope === "draft",
            live: scope === "live",
          });
      }
  };
  add(row.draft, "draft");
  if (row.snapshot !== null) add(row.snapshot, "live");
  return { revision: row.revision, uses };
}
