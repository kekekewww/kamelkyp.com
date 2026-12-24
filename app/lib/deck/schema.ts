import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/);
const title = z.strictObject({
  zh: z.string().trim().min(1).max(200),
  en: z.string().trim().min(1).max(200),
});
const copy = z.strictObject({
  zh: z.string().max(8000),
  en: z.string().max(8000),
});
const seconds = z.number().min(0).max(3600);
const link = z.url({ protocol: /^https$/ });
const entry = { id, title, listed: z.boolean().default(true) };
const video = z.strictObject({
  ...entry,
  source: z.enum(["youtube", "instagram", "file"]),
  sourceId: id,
  placement: z.enum(["home", "track", "software"]),
  embed: z.boolean(),
  coverId: id.nullable().default(null),
  durationMs: z.int().positive().optional(),
});
export const TrackSchema = z
  .strictObject({
    ...entry,
    category: z.string().max(80).default("mix"),
    subtitle: copy.optional(),
    source: z.enum(["file", "youtube", "title"]).default("file"),
    playable: z.boolean().default(true),
    beforeId: id.nullable().default(null),
    afterId: id.nullable().default(null),
    vocalId: id.nullable().default(null),
    videoId: id.nullable().default(null),
    comparison: z.enum(["mix", "vocal", "transition", "none"]).default("mix"),
    highlight: seconds.optional(),
    cue: seconds.optional(),
    end: seconds.optional(),
  })
  .refine(
    (t) =>
      (t.source !== "file" || t.afterId !== null) &&
      (t.source !== "youtube" || t.videoId !== null) &&
      (t.end === undefined || Math.max(t.cue ?? 0, t.highlight ?? 0) < t.end),
  );
const project = z.strictObject({
  ...entry,
  description: copy,
  role: copy,
  technology: copy.optional(),
  screenIds: z.array(id).max(40).default([]),
  actions: z
    .array(z.strictObject({ label: title, url: link }))
    .max(8)
    .default([]),
});
const recognition = z.strictObject({
  ...entry,
  kind: z.enum(["award", "publication", "press"]),
  date: z
    .string()
    .regex(/^\d{4}(-(?:0[1-9]|1[0-2])(-(?:0[1-9]|[12]\d|3[01]))?)?$/)
    .refine((s) => s.length !== 10 || z.iso.date().safeParse(s).success),
  url: link.optional(),
  description: copy.optional(),
  /** An award's place, e.g. 第一名. Older entries do not have it. */
  rank: copy.optional(),
  /** Small picture beside an award. Releases without it stay as they were. */
  coverId: id.optional(),
});
function list<T extends z.ZodType<{ id: string }>>(schema: T) {
  return z
    .array(schema)
    .max(500)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length);
}
const page = {
  text: z.record(id, copy).default({}),
  sections: z.record(id, z.boolean()).default({}),
  order: z
    .array(id)
    .max(100)
    .refine((a) => new Set(a).size === a.length)
    .default([]),
};
export const SiteSchema = z
  .strictObject({
    schema_version: z.literal(1),
    home: z.strictObject({
      ...page,
      tracks: list(TrackSchema).default([]),
      videos: list(video).default([]),
    }),
    software: z.strictObject({
      ...page,
      projects: list(project).default([]),
      recognitions: list(recognition).default([]),
    }),
  })
  .refine(({ home }) =>
    home.tracks.every(
      (t) =>
        !t.videoId ||
        home.videos.some(
          (v) =>
            v.id === t.videoId &&
            (!t.listed || v.listed) &&
            (t.source !== "youtube" || v.source === "youtube"),
        ),
    ),
  );
export type Site = z.infer<typeof SiteSchema>;
export type Track = Site["home"]["tracks"][number];
export const Side = z.enum(["before", "after", "vocal"]);
export type Side = z.infer<typeof Side>;
export function randomTrack(site: Site, random = Math.random) {
  const pool = site.home.tracks.filter(
    (t) => t.listed && t.playable && t.source === "file" && t.afterId,
  );
  return pool[Math.floor(random() * pool.length)] ?? null;
}
