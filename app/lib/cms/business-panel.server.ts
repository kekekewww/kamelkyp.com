/**
 * Prices, working days, footer links and the contact address for the page
 * editor. Each section publishes by itself, all of its changes or none, and
 * only while nothing moved since the owner looked at them (409 otherwise).
 *
 * Prices stay insert-only versions in force from now, with the values this
 * panel does not show carried over from the active rule. Working days change
 * that one text in the published service, so other unpublished edits of the
 * service stay unpublished.
 */
import { z } from "zod";
import { publishPriceVersions } from "../admin/service-catalog-service.server";
import { SERVICE_IDS, type ServiceId } from "../services/service-id";
import {
  type BusinessDays,
  type BusinessLink,
  type BusinessPrice,
  type BusinessPublish,
  type BusinessState,
  daysText,
  MAX_DAYS,
  publicEmail,
} from "./business-panel";
import { CmsError } from "./db/errors";
import { parseLocalizedText } from "./localized";
import { loadPriceEditor } from "./repositories/pricing.server";
import {
  normalizeSocialUrl,
  socialLinkIssues,
} from "./repositories/social-links.server";
import type { SocialPlatform } from "./schemas/social-link";
import { getBrandSettings } from "./settings.server";
import { patchBrandSettings } from "./settings-write.server";
import type { LocalizedText } from "./types";

const invalid = (field: string, message: string) =>
  new CmsError("invalid_content", {
    issues: [{ field, code: "invalid_value", severity: "error", message }],
  });
const sameWords = (a: LocalizedText | undefined, b: LocalizedText) =>
  a?.zh === b.zh && a.en === b.en;
const unchanged = () => invalid("values", "沒有變更，和訪客現在看到的一樣。");

// ---- Reads

type ServiceRow = {
  id: string;
  service_id: ServiceId;
  revision: number;
  visible: number;
  working: string;
  live: string | null;
};
async function readServices(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT id, commission_service_id AS service_id, revision,
              (status = 'published' AND todo_content = 0 AND published_json IS NOT NULL) AS visible,
              turnaround_i18n AS working,
              json_extract(published_json, '$.details.turnaround_i18n') AS live
       FROM services WHERE commission_service_id IS NOT NULL`,
    )
    .all<ServiceRow>();
  return new Map(results.map((row) => [row.service_id, row]));
}

type LinkRow = {
  id: string;
  platform: SocialPlatform;
  label_i18n: string;
  url: string;
  enabled: number;
  sort_order: number;
};
const NEW_LINKS = {
  instagram: "Instagram",
  youtube: "YouTube",
  github: "GitHub",
} as const;
/** Changes with every edit of a link, but not with their order. */
const LINKS_TOKEN = `(SELECT json_group_array(json_array(id, url, enabled, updated_at))
  FROM (SELECT * FROM social_links ORDER BY id))`;

async function readLinks(db: D1Database) {
  const [links, tokens] = await db.batch([
    db.prepare(
      "SELECT id, platform, label_i18n, url, enabled, sort_order FROM social_links ORDER BY sort_order, id",
    ),
    db.prepare(`SELECT ${LINKS_TOKEN} AS token`),
  ]);
  const [current] = (tokens?.results ?? []) as { token: string }[];
  return {
    rows: (links?.results ?? []) as LinkRow[],
    token: current?.token ?? "",
  };
}

export async function loadBusiness(
  db: D1Database,
  now: Date,
): Promise<BusinessState> {
  const [services, editors, { rows, token }, group, brand] = await Promise.all([
    readServices(db),
    Promise.all(SERVICE_IDS.map((id) => loadPriceEditor(db, id, now))),
    readLinks(db),
    db
      .prepare("SELECT enabled FROM link_groups WHERE stable_key = 'find_me'")
      .first<{ enabled: number }>(),
    getBrandSettings(db),
  ]);
  const prices = editors.map(({ service, versionCount, termMentions }) => {
    const { active, next } = service;
    return {
      serviceId: service.serviceId,
      visible: services.get(service.serviceId)?.visible === 1,
      active: active && {
        id: active.id,
        values: {
          baseTwd: active.baseTwd,
          perSongAfterFiveTwd: active.perSongAfterFiveTwd,
          studentDiscountBps: active.studentDiscountBps,
          rushBps: active.rushBps,
          consultationBps: active.consultationBps,
          sourcePrepBps: active.sourcePrepBps,
        },
      },
      versionCount,
      next: next && {
        effectiveFrom: next.effectiveFrom,
        baseTwd: next.baseTwd,
      },
      termAmounts: [...new Set(termMentions.flatMap((term) => term.amounts))],
    } satisfies BusinessPrice;
  });
  const days = SERVICE_IDS.flatMap((serviceId): BusinessDays[] => {
    const row = services.get(serviceId);
    if (!row) return [];
    const working = parseLocalizedText(row.working);
    const text = row.live ? parseLocalizedText(row.live) : working;
    return [
      {
        serviceId,
        id: row.id,
        revision: row.revision,
        visible: row.visible === 1,
        text,
        draft:
          working.zh !== text.zh || working.en !== text.en
            ? working.zh || working.en
            : null,
      },
    ];
  });
  // The page shows web addresses only; an email row is not a footer link.
  const web = rows.filter((row) => row.url.startsWith("https://"));
  const links: BusinessLink[] = web.map((row) => {
    const label = parseLocalizedText(row.label_i18n);
    return {
      key: row.id,
      platform: row.platform,
      label: label.zh || label.en || row.platform,
      url: row.url,
      shown: row.enabled === 1,
    };
  });
  for (const [platform, label] of Object.entries(NEW_LINKS))
    if (!web.some((row) => row.platform === platform))
      links.push({
        key: `new:${platform}`,
        platform,
        label,
        url: "",
        shown: false,
      });
  return {
    prices,
    days,
    footer: { links, token, groupShown: group?.enabled !== 0 },
    email: { live: publicEmail(brand.value), revision: brand.revision },
  };
}

// ---- Publishing

const count = z.number().int().nonnegative();
const day = z.number().int().min(1).max(MAX_DAYS);
const id = z.string().min(1).max(100);
const PublishSchema: z.ZodType<BusinessPublish> = z.discriminatedUnion(
  "section",
  [
    z.object({
      section: z.literal("prices"),
      items: z
        .array(
          z.object({
            serviceId: z.enum(SERVICE_IDS),
            baseTwd: z.number().int().positive(),
            activeId: id,
            versionCount: count,
          }),
        )
        .min(1),
    }),
    z.object({
      section: z.literal("days"),
      items: z
        .array(
          z
            .object({ id, revision: count, from: day, to: day })
            .refine((item) => item.from <= item.to),
        )
        .min(1)
        .max(SERVICE_IDS.length),
    }),
    z.object({
      section: z.literal("footer"),
      token: z.string(),
      items: z
        .array(z.object({ key: id, url: z.string().max(2048) }))
        .min(1)
        .max(100),
    }),
    z.object({
      section: z.literal("email"),
      revision: count,
      value: z.string().trim().max(254),
    }),
  ],
);
type Part<S extends BusinessPublish["section"]> = Extract<
  BusinessPublish,
  { section: S }
>;

/** Publishes one section, or throws a CmsError and changes nothing. */
export async function publishBusiness(
  db: D1Database,
  body: unknown,
  now: Date,
): Promise<void> {
  const parsed = PublishSchema.safeParse(body);
  if (!parsed.success) throw invalid("values", "有欄位沒有填好，沒有發布。");
  const input = parsed.data;
  if ("items" in input) {
    const keys = input.items.map((item) =>
      "serviceId" in item ? item.serviceId : "id" in item ? item.id : item.key,
    );
    if (new Set(keys).size !== keys.length)
      throw invalid("values", "同一項送了兩次，沒有發布。");
  }
  switch (input.section) {
    case "prices":
      return publishPrices(db, input, now);
    case "days":
      return publishDays(db, input, now);
    case "footer":
      return publishLinks(db, input, now);
    case "email":
      return publishEmail(db, input, now);
  }
}

async function publishPrices(
  db: D1Database,
  { items }: Part<"prices">,
  now: Date,
) {
  const at = now.toISOString();
  const versions = await Promise.all(
    items.map(async (item) => {
      const { service, versionCount } = await loadPriceEditor(
        db,
        item.serviceId,
        now,
      );
      const { active } = service;
      // A scheduled change may have taken effect without a new version.
      if (versionCount !== item.versionCount || active?.id !== item.activeId)
        throw new CmsError("stale_revision");
      if (active.baseTwd === item.baseTwd) throw unchanged();
      return {
        serviceId: item.serviceId,
        baseTwd: item.baseTwd,
        perSongAfterFiveTwd: active.perSongAfterFiveTwd,
        studentDiscountBps: active.studentDiscountBps,
        rushBps: active.rushBps,
        consultationBps: active.consultationBps,
        sourcePrepBps: active.sourcePrepBps,
        effectiveFrom: at,
        publishedAt: at,
        expectedVersionCount: item.versionCount,
      };
    }),
  );
  try {
    await publishPriceVersions(db, versions);
  } catch (error) {
    if (error instanceof Error && error.message === "price_history_changed")
      throw new CmsError("stale_revision");
    throw error;
  }
}

async function publishDays(db: D1Database, { items }: Part<"days">, now: Date) {
  const rows = items.map(({ id, revision, from, to }) => ({
    id,
    revision,
    text: daysText([from, to]),
  }));
  const live = new Map(
    [...(await readServices(db)).values()].map((row) => [
      row.id,
      parseLocalizedText(row.live),
    ]),
  );
  if (rows.every(({ id, text }) => sameWords(live.get(id), text)))
    throw unchanged();
  const { meta } = await db
    .prepare(
      `UPDATE services SET
         turnaround_i18n = json(json_extract(j.value, '$.text')),
         published_json = json_set(published_json, '$.details.turnaround_i18n', json(json_extract(j.value, '$.text'))),
         published_revision = CASE WHEN published_revision = revision THEN revision + 1 ELSE published_revision END,
         revision = revision + 1,
         published_at = ?2,
         updated_at = ?2
       FROM json_each(?1) AS j
       WHERE services.id = json_extract(j.value, '$.id')
         AND (SELECT COUNT(*) FROM json_each(?1) AS k JOIN services AS s
                ON s.id = json_extract(k.value, '$.id')
               AND s.revision = json_extract(k.value, '$.revision')
              WHERE s.commission_service_id IS NOT NULL
                AND s.status = 'published' AND s.todo_content = 0) = json_array_length(?1)`,
    )
    .bind(JSON.stringify(rows), now.toISOString())
    .run();
  if (meta.changes !== rows.length) throw new CmsError("stale_revision");
}

async function publishLinks(
  db: D1Database,
  { token, items }: Part<"footer">,
  now: Date,
) {
  const stored = await readLinks(db);
  if (stored.token !== token) throw new CmsError("stale_revision");
  let last = Math.max(-10, ...stored.rows.map((row) => row.sort_order));
  const changed: LinkRow[] = [];
  for (const item of items) {
    const platform = item.key.replace(/^new:/, "") as keyof typeof NEW_LINKS;
    const row = stored.rows.find((link) => link.id === item.key);
    if (
      !row &&
      !(item.key.startsWith("new:") && Object.hasOwn(NEW_LINKS, platform))
    )
      throw new CmsError("stale_revision");
    const url = normalizeSocialUrl(row?.platform ?? platform, item.url);
    if (!url) {
      // Hidden, not deleted: the address stays for later.
      if (row?.enabled) changed.push({ ...row, enabled: 0 });
      continue;
    }
    if (row && row.enabled === 1 && row.url === url) continue;
    const name = NEW_LINKS[platform];
    if (!row) last += 10;
    const next: LinkRow = row
      ? { ...row, url, enabled: 1 }
      : {
          id: crypto.randomUUID(),
          platform,
          label_i18n: JSON.stringify({ zh: name, en: name }),
          url,
          enabled: 1,
          sort_order: last,
        };
    const problem = socialLinkIssues({
      platform: next.platform,
      label: parseLocalizedText(next.label_i18n),
      url,
    }).find((issue) => issue.field === "url");
    if (problem) throw invalid(item.key, problem.message);
    changed.push(next);
  }
  if (!changed.length) throw unchanged();
  const { meta } = await db
    .prepare(
      `INSERT INTO social_links (id, platform, label_i18n, url, enabled, sort_order, created_at, updated_at)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.platform'),
              json_extract(value, '$.label_i18n'), json_extract(value, '$.url'),
              json_extract(value, '$.enabled'), json_extract(value, '$.sort_order'), ?2, ?2
       FROM json_each(?1)
       WHERE ${LINKS_TOKEN} = ?3
       ON CONFLICT (id) DO UPDATE SET
         url = excluded.url, enabled = excluded.enabled, updated_at = excluded.updated_at`,
    )
    .bind(JSON.stringify(changed), now.toISOString(), token)
    .run();
  if (meta.changes !== changed.length) throw new CmsError("stale_revision");
}

async function publishEmail(
  db: D1Database,
  { revision, value }: Part<"email">,
  now: Date,
) {
  if (!value) throw invalid("email", "要留一個信箱，客人才能寫信給你。");
  const brand = await getBrandSettings(db);
  if (brand.revision !== revision) throw new CmsError("stale_revision");
  if (publicEmail(brand.value) === value) throw unchanged();
  await patchBrandSettings(db, revision, { contactEmail: value }, now, {
    confirmContactEmail: true,
  });
}
