/**
 * Studio home (brief §26–27, admin-architecture §4.2): an editorial overview,
 * not analytics. Counts per type and status, the 15 latest edits, what needs
 * attention (each row links to the fix), the homepage as it is curated now,
 * and the commission queue. Every table is read here with its own queries
 * (read-only); one `db.batch` per page load, plus the commission readiness
 * reads (`getCommissionReadiness`, the one definition of an open form) and
 * the service names the Terms page labels its documents with.
 *
 * `collectAttention` also feeds the sidebar badge (`getStudioCounts`), so the
 * number next to HOME always equals the rows on the home list.
 */
import {
  type CommissionReadiness,
  getCommissionReadiness,
} from "../../commission/availability.server";
import { TERM_DOCUMENT_IDS } from "../../commission/term-outline";
import type { ServiceId } from "../../services/service-id";
import { studioLabel } from "../localized";
import {
  HOMEPAGE_SECTIONS,
  type HomepageSection,
} from "../schemas/site-settings";
import { settingsFromRows, settingsStatement } from "../settings.server";
import {
  ENTITY_TYPES,
  type EntityType,
  type EntryStatus,
  type Locale,
  type LocalizedText,
} from "../types";
import { serviceNamesOf, termDocumentInfo } from "./terms.server";

// ---- Types ---------------------------------------------------------------------

type AttentionSeverity = "high" | "medium" | "low";

export type AttentionItem = {
  /** Stable identity, e.g. `contact-email`, `changes:project:<id>`. */
  key: string;
  severity: AttentionSeverity;
  title: string;
  detail?: string;
  href: string;
  /** Label of the link that fixes it. */
  action: string;
  count?: number;
};

type ContentCountRow = {
  type: EntityType;
  label: string;
  href: string;
  published: number;
  draft: number;
  archived: number;
  todo: number;
};

type RecentChange = {
  kind: EntityType | "settings" | "social";
  id: string;
  label: string;
  status: EntryStatus | null;
  updatedAt: string;
  href: string;
};

type HomepageSummary = {
  showreel: { id: string; label: string; status: EntryStatus } | null;
  featuredProjects: Array<{ id: string; label: string; status: EntryStatus }>;
  featuredProjectLimit: number;
  featuredCounts: Record<Exclude<EntityType, "project">, number>;
  sections: { visible: HomepageSection[]; hidden: HomepageSection[] };
};

type CommissionQueue = {
  pendingReview: number;
  awaitingDeposit: number;
  inProduction: number;
  studentReviews: number;
  cleanupDue: number;
};

export type StudioHomeModel = {
  now: string;
  counts: ContentCountRow[];
  recent: RecentChange[];
  attention: AttentionItem[];
  homepage: HomepageSummary;
  commissions: CommissionQueue;
};

// ---- Type metadata ---------------------------------------------------------------

type TypeInfo = {
  table: string;
  label: string;
  /** Counter and noun for sentences ("6 件作品"). */
  noun: string;
  labelColumn: string;
  base: string;
  /** Localized columns that must be complete in both locales once live. */
  required: readonly string[];
};

const TYPE_INFO: Record<EntityType, TypeInfo> = {
  project: {
    table: "projects",
    label: "作品",
    noun: "件作品",
    labelColumn: "title_i18n",
    base: "/studio/projects",
    required: ["title_i18n", "short_description_i18n"],
  },
  music: {
    table: "music_tracks",
    label: "音樂",
    noun: "首音樂",
    labelColumn: "title_i18n",
    base: "/studio/music",
    required: ["title_i18n", "artist_i18n"],
  },
  recognition: {
    table: "recognitions",
    label: "獲獎與肯定",
    noun: "筆獲獎與肯定",
    labelColumn: "event_i18n",
    base: "/studio/recognition",
    required: ["event_i18n"],
  },
  writing: {
    table: "writings",
    label: "文章",
    noun: "篇文章",
    labelColumn: "title_i18n",
    base: "/studio/writing",
    required: ["title_i18n"],
  },
  service: {
    table: "services",
    label: "服務",
    noun: "項服務",
    labelColumn: "name_i18n",
    base: "/studio/services",
    required: ["name_i18n", "description_i18n"],
  },
};

function editorHref(type: EntityType, id: string): string {
  return `${TYPE_INFO[type].base}/${id}`;
}

function counted(type: EntityType, count: number): string {
  return `${count} ${TYPE_INFO[type].noun}`;
}

const LOCALE_NAME: Record<Locale, string> = { zh: "中文", en: "英文" };

function isEntityType(value: string): value is EntityType {
  return (ENTITY_TYPES as readonly string[]).includes(value);
}

// ---- Attention ------------------------------------------------------------------

type SettingsRowShape = {
  key: "brand" | "site";
  data_json: string;
  revision: number;
};
type LabelRow = {
  type: string;
  id: string;
  label_json: string;
  status: EntryStatus;
};
type LocaleRow = LabelRow & { zh_missing: number; en_missing: number };

const unionAll = (parts: string[]) => parts.join("\nUNION ALL\n");

function emptyIn(column: string, locale: "zh" | "en") {
  return `trim(COALESCE(json_extract(${column}, '$.${locale}'), '')) = ''`;
}

function attentionStatements(db: D1Database, now: Date) {
  const stale = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  return [
    settingsStatement(db),
    db.prepare(
      "SELECT id, title_i18n AS label_json, status FROM music_tracks WHERE is_showreel = 1 LIMIT 1",
    ),
    db.prepare(
      "SELECT COUNT(*) AS n FROM projects WHERE featured = 1 AND status = 'published'",
    ),
    db.prepare(
      `${unionAll(
        ENTITY_TYPES.map((type) => {
          const info = TYPE_INFO[type];
          return `SELECT '${type}' AS type, id, ${info.labelColumn} AS label_json, status, updated_at
                  FROM ${info.table}
                  WHERE status = 'published' AND published_json IS NOT NULL
                    AND published_revision IS NOT NULL AND revision <> published_revision`;
        }),
      )} ORDER BY updated_at DESC LIMIT 50`,
    ),
    db.prepare(
      `${unionAll(
        ENTITY_TYPES.map((type) => {
          const info = TYPE_INFO[type];
          const zh = info.required.map((c) => emptyIn(c, "zh")).join(" OR ");
          const en = info.required.map((c) => emptyIn(c, "en")).join(" OR ");
          return `SELECT '${type}' AS type, id, ${info.labelColumn} AS label_json, status,
                    (${zh}) AS zh_missing, (${en}) AS en_missing, updated_at
                  FROM ${info.table}
                  WHERE status = 'published' AND ((${zh}) OR (${en}))`;
        }),
      )} ORDER BY updated_at DESC LIMIT 50`,
    ),
    db.prepare(
      unionAll(
        ENTITY_TYPES.map(
          (type) =>
            `SELECT '${type}' AS type, COUNT(*) AS n FROM ${TYPE_INFO[type].table}
             WHERE todo_content = 1 AND status <> 'archived'`,
        ),
      ),
    ),
    db.prepare(
      `SELECT COUNT(DISTINCT a.id) AS n FROM media_assets a
       JOIN media_usages u ON u.asset_id = a.id
       WHERE u.scope = 'published' AND a.kind = 'image'
         AND (${emptyIn("a.alt_i18n", "zh")} OR ${emptyIn("a.alt_i18n", "en")})`,
    ),
    db
      .prepare(
        `SELECT COALESCE(SUM(state = 'pending' AND created_at < ?1), 0) AS pending,
                COALESCE(SUM(state = 'failed'), 0) AS failed
         FROM media_assets`,
      )
      .bind(stale),
    db.prepare(
      `SELECT COALESCE(SUM(status = 'pending_review'), 0) AS review,
              COALESCE(SUM(status = 'pending_deposit'), 0) AS deposit,
              COALESCE(SUM(status = 'in_production'), 0) AS production
       FROM cases`,
    ),
    db
      .prepare(
        `SELECT COALESCE(SUM(student_review_state = 'pending'), 0) AS student,
                COALESCE(SUM(cleanup_due_at IS NOT NULL AND cleanup_due_at <= ?1), 0) AS cleanup
         FROM case_runtime`,
      )
      .bind(now.toISOString()),
  ];
}

type AttentionFacts = {
  attention: AttentionItem[];
  settings: ReturnType<typeof settingsFromRows>;
  showreel: HomepageSummary["showreel"];
  commissions: CommissionQueue;
};

const SEVERITY_RANK: Record<AttentionSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function rows<T>(result: D1Result | undefined): T[] {
  return (result?.results ?? []) as T[];
}

function first<T>(result: D1Result | undefined): T | undefined {
  return rows<T>(result)[0];
}

/** What the "Commission form closed" row reads besides the batch. */
type CommissionFacts = {
  readiness: readonly CommissionReadiness[];
  /** Service names for the term document labels. */
  serviceNames: Partial<Record<ServiceId, LocalizedText>>;
};

async function commissionFacts(
  db: D1Database,
  now: Date,
): Promise<CommissionFacts> {
  const [readiness, serviceNames] = await Promise.all([
    getCommissionReadiness(db, now),
    serviceNamesOf(db),
  ]);
  return { readiness, serviceNames };
}

const LOCALES: readonly Locale[] = ["zh", "en"];

/**
 * A single row for the commission forms that are closed in a locale while
 * their service page is published (wp2 §4.6): no active price, or a term
 * document not in effect. Production starts without terms, so the row stays
 * until the general terms, the privacy notice and the service terms are
 * published in both locales. The detail names each missing document the way
 * the Terms page does ("Service terms · Vocal Mixing"), with the locales it
 * lacks.
 */
function commissionClosedRow({
  readiness,
  serviceNames,
}: CommissionFacts): AttentionItem | null {
  const closed = readiness.filter(
    (item) =>
      item.serviceStatus === "published" && (!item.open.zh || !item.open.en),
  );
  if (closed.length === 0) return null;
  const priceMissing = closed.some((item) => item.price === null);
  const documents = TERM_DOCUMENT_IDS.flatMap((id) => {
    const locales = LOCALES.filter((locale) =>
      closed.some((item) => item.terms[locale].missing.includes(id)),
    );
    if (locales.length === 0) return [];
    const tags = locales.map((locale) => LOCALE_NAME[locale]).join("、");
    return [`${termDocumentInfo(id, serviceNames).label}（${tags}）`];
  });
  const reasons = [
    ...(priceMissing ? ["沒有生效中的價格"] : []),
    ...(documents.length > 0 ? [`缺少條款：${documents.join("、")}`] : []),
  ];
  return {
    key: "commission-closed",
    severity: "high",
    title: `委託表單已關閉：${closed.length} 項服務`,
    detail: reasons.join("；"),
    href: priceMissing ? "/studio/services/pricing" : "/studio/services/terms",
    action: priceMissing ? "開啟價格" : "開啟條款",
    count: closed.length,
  };
}

function buildAttention(
  results: D1Result[],
  commission: CommissionFacts,
): AttentionFacts {
  const [
    settingsResult,
    showreelResult,
    featuredResult,
    changesResult,
    localeResult,
    todoResult,
    altResult,
    uploadsResult,
    casesResult,
    runtimeResult,
  ] = results;
  const settings = settingsFromRows(rows<SettingsRowShape>(settingsResult));
  const brand = settings.brand.value;
  const items: AttentionItem[] = [];

  if (!brand.contactEmailConfirmedAt) {
    items.push({
      key: "contact-email",
      severity: "high",
      title: brand.contactEmail ? "確認公開的聯絡信箱" : "加入公開的聯絡信箱",
      detail: brand.contactEmail
        ? "請確認這個信箱，或改用 Kamel 品牌的信箱。"
        : "設定信箱前，聯絡區塊不會顯示。",
      href: "/studio/settings/brand#contact",
      action: "開啟品牌設定",
    });
  }
  if (!brand.redesignCopyAcknowledgedAt) {
    items.push({
      key: "redesign-copy",
      severity: "medium",
      title: "審閱改版時搬過來的文案",
      detail:
        "「關於」、能力範圍、主視覺、軟體服務與服務領域的文案已照原樣上線。",
      href: "/studio/settings/brand#review",
      action: "審閱文案",
    });
  }

  const reel = first<{ id: string; label_json: string; status: EntryStatus }>(
    showreelResult,
  );
  const showreel = reel
    ? {
        id: reel.id,
        label: studioLabel(JSON.parse(reel.label_json)),
        status: reel.status,
      }
    : null;
  if (!showreel) {
    items.push({
      key: "showreel-missing",
      severity: "medium",
      title: "主頁沒有 Showreel",
      detail: "Showreel 區塊目前顯示空的播放器。",
      href: "/studio/homepage#showreel",
      action: "選擇曲目",
    });
  } else if (showreel.status !== "published") {
    items.push({
      key: "showreel-unpublished",
      severity: "high",
      title: `Showreel「${showreel.label}」尚未發布`,
      detail: "曲目發布前，訪客只會看到空的播放器。",
      href: editorHref("music", showreel.id),
      action: "開啟曲目",
    });
  }

  if ((first<{ n: number }>(featuredResult)?.n ?? 0) === 0) {
    items.push({
      key: "no-featured-projects",
      severity: "medium",
      title: "沒有已發布的精選作品",
      detail: "主頁的「精選作品」區塊會保持隱藏。",
      href: "/studio/homepage#featured-project",
      action: "設定精選作品",
    });
  }

  for (const row of rows<LocaleRow>(localeResult)) {
    if (!isEntityType(row.type)) continue;
    const missing = LOCALES.filter((locale) =>
      locale === "zh" ? row.zh_missing : row.en_missing,
    ).map((locale) => LOCALE_NAME[locale]);
    items.push({
      key: `locale:${row.type}:${row.id}`,
      severity: "high",
      title: `缺少${missing.join("和")}：${studioLabel(JSON.parse(row.label_json))}`,
      detail: `已發布，但在兩種語言的必填文字都完成前，${
        row.en_missing && !row.zh_missing ? "英文" : "中文"
      }網站不會顯示。`,
      href: editorHref(row.type, row.id),
      action: "補上翻譯",
    });
  }

  for (const row of rows<LabelRow>(changesResult)) {
    if (!isEntityType(row.type)) continue;
    items.push({
      key: `changes:${row.type}:${row.id}`,
      severity: "medium",
      title: `尚未發布的變更：${studioLabel(JSON.parse(row.label_json))}`,
      detail: "正式網站仍顯示上次發布的版本。",
      href: editorHref(row.type, row.id),
      action: "發布或還原",
    });
  }

  const altCount = first<{ n: number }>(altResult)?.n ?? 0;
  if (altCount > 0) {
    items.push({
      key: "missing-alt",
      severity: "medium",
      title: `正式網站上有 ${altCount} 張圖片缺少替代文字`,
      detail: "請在媒體庫加上中文和英文替代文字。",
      href: "/studio/media?missingAlt=1",
      action: "開啟媒體庫",
      count: altCount,
    });
  }

  for (const row of rows<{ type: string; n: number }>(todoResult)) {
    if (!isEntityType(row.type) || row.n === 0) continue;
    items.push({
      key: `todo:${row.type}`,
      severity: "low",
      title: `${counted(row.type, row.n)}仍是示範內容`,
      detail: "標記 TODO_CONTENT 的草稿不會上線。請替換內容或封存。",
      href: `${TYPE_INFO[row.type].base}?status=draft`,
      action: "開啟草稿",
      count: row.n,
    });
  }

  const uploads = first<{ pending: number; failed: number }>(uploadsResult);
  const stuck = (uploads?.pending ?? 0) + (uploads?.failed ?? 0);
  if (stuck > 0) {
    items.push({
      key: "uploads",
      severity: "low",
      title: `${stuck} 個上傳沒有完成`,
      detail: "請在媒體庫重試或移除。",
      href: "/studio/media",
      action: "開啟媒體庫",
      count: stuck,
    });
  }

  const cases = first<{ review: number; deposit: number; production: number }>(
    casesResult,
  );
  const runtime = first<{ student: number; cleanup: number }>(runtimeResult);
  const commissions: CommissionQueue = {
    pendingReview: cases?.review ?? 0,
    awaitingDeposit: cases?.deposit ?? 0,
    inProduction: cases?.production ?? 0,
    studentReviews: runtime?.student ?? 0,
    cleanupDue: runtime?.cleanup ?? 0,
  };
  const closedForms = commissionClosedRow(commission);
  if (closedForms) items.push(closedForms);

  // Each commissions row links to the place that fixes it (admin-architecture
  // §4.2): the filtered list or one of the inbox queues.
  const caseRow = (
    key: string,
    count: number,
    severity: AttentionSeverity,
    /** Counter and phrase after the number ("件委託等待審閱"). */
    noun: string,
    link: { href: string; action: string; detail: string },
  ) => {
    if (count > 0) {
      items.push({
        key,
        severity,
        title: `${count} ${noun}`,
        detail: link.detail,
        href: link.href,
        action: link.action,
        count,
      });
    }
  };
  caseRow(
    "commissions-review",
    commissions.pendingReview,
    "high",
    "件委託等待審閱",
    {
      href: "/studio/commissions?status=pending_review",
      action: "審閱案件",
      detail: "請在 Gmail 或 Google Form 閱讀需求，再設定狀態。",
    },
  );
  caseRow(
    "student-review",
    commissions.studentReviews,
    "high",
    "筆學生優惠待確認",
    {
      href: "/studio/commissions#student-reviews",
      action: "確認學生價",
      detail: "請在 Google Form 確認證明，再決定保留學生價或改收原價。",
    },
  );
  caseRow("cleanup-due", commissions.cleanupDue, "medium", "件案件資料待清理", {
    href: "/studio/commissions#cleanup-due",
    action: "確認清理",
    detail: "請刪除 Google 與 Gmail 中的紀錄，再確認清理。",
  });

  const attention = items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.item.severity] - SEVERITY_RANK[b.item.severity] ||
        a.index - b.index,
    )
    .map(({ item }) => item);

  return { attention, settings, showreel, commissions };
}

/** The attention list alone (sidebar badge). */
export async function collectAttention(
  db: D1Database,
  now: Date,
): Promise<AttentionFacts> {
  const [results, commission] = await Promise.all([
    db.batch(attentionStatements(db, now)),
    commissionFacts(db, now),
  ]);
  return buildAttention(results, commission);
}

// ---- Studio home ------------------------------------------------------------------

const RECENT_LIMIT = 15;

function homeStatements(db: D1Database) {
  return [
    db.prepare(
      unionAll(
        ENTITY_TYPES.map(
          (type) =>
            `SELECT '${type}' AS type, status,
                    COALESCE(SUM(todo_content = 1 AND status <> 'archived'), 0) AS todo,
                    COUNT(*) AS n
             FROM ${TYPE_INFO[type].table} GROUP BY status`,
        ),
      ),
    ),
    // D1 allows at most five terms per compound SELECT: content in one
    // statement, settings and social links in another, merged below.
    db.prepare(
      `${unionAll(
        ENTITY_TYPES.map((type) => {
          const info = TYPE_INFO[type];
          return `SELECT '${type}' AS kind, id, ${info.labelColumn} AS label_json, status, updated_at FROM ${info.table}`;
        }),
      )} ORDER BY updated_at DESC, kind, id LIMIT ${RECENT_LIMIT}`,
    ),
    db.prepare(
      `${unionAll([
        "SELECT 'settings' AS kind, key AS id, NULL AS label_json, NULL AS status, updated_at FROM settings",
        "SELECT 'social' AS kind, id, label_i18n AS label_json, NULL AS status, updated_at FROM social_links",
      ])} ORDER BY updated_at DESC, kind, id LIMIT ${RECENT_LIMIT}`,
    ),
    db.prepare(
      `SELECT id, title_i18n AS label_json, status FROM projects
       WHERE featured = 1 AND status <> 'archived'
       ORDER BY featured_order, sort_order, id`,
    ),
    db.prepare(
      unionAll(
        (["music", "recognition", "writing", "service"] as const).map(
          (type) =>
            `SELECT '${type}' AS type, COUNT(*) AS n FROM ${TYPE_INFO[type].table}
             WHERE featured = 1 AND status <> 'archived'`,
        ),
      ),
    ),
  ];
}

const SETTINGS_LABEL: Record<string, string> = {
  brand: "品牌設定",
  site: "網站設定",
};

export async function getStudioHome(
  db: D1Database,
  now: Date,
): Promise<StudioHomeModel> {
  const attentionPart = attentionStatements(db, now);
  const [results, commission] = await Promise.all([
    db.batch([...attentionPart, ...homeStatements(db)]),
    commissionFacts(db, now),
  ]);
  const facts = buildAttention(
    results.slice(0, attentionPart.length),
    commission,
  );
  const [
    countsResult,
    recentContentResult,
    recentOtherResult,
    featuredResult,
    featuredCountsResult,
  ] = results.slice(attentionPart.length);

  const counts: ContentCountRow[] = ENTITY_TYPES.map((type) => ({
    type,
    label: TYPE_INFO[type].label,
    href: TYPE_INFO[type].base,
    published: 0,
    draft: 0,
    archived: 0,
    todo: 0,
  }));
  for (const row of rows<{
    type: string;
    status: EntryStatus;
    todo: number;
    n: number;
  }>(countsResult)) {
    const target = counts.find((count) => count.type === row.type);
    if (!target) continue;
    target[row.status] += row.n;
    target.todo += row.todo;
  }

  type RecentRow = {
    kind: string;
    id: string;
    label_json: string | null;
    status: EntryStatus | null;
    updated_at: string;
  };
  const recentRows = [
    ...rows<RecentRow>(recentContentResult),
    ...rows<RecentRow>(recentOtherResult),
  ]
    .sort(
      (a, b) =>
        b.updated_at.localeCompare(a.updated_at) ||
        a.kind.localeCompare(b.kind) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, RECENT_LIMIT);
  const recent: RecentChange[] = recentRows.map((row) => {
    if (isEntityType(row.kind)) {
      return {
        kind: row.kind,
        id: row.id,
        label: studioLabel(JSON.parse(row.label_json ?? "{}")),
        status: row.status,
        updatedAt: row.updated_at,
        href: editorHref(row.kind, row.id),
      };
    }
    if (row.kind === "settings") {
      return {
        kind: "settings",
        id: row.id,
        label: SETTINGS_LABEL[row.id] ?? "設定",
        status: null,
        updatedAt: row.updated_at,
        href: `/studio/settings/${row.id === "site" ? "site" : "brand"}`,
      };
    }
    return {
      kind: "social",
      id: row.id,
      label: studioLabel(JSON.parse(row.label_json ?? "{}"), "社群連結"),
      status: null,
      updatedAt: row.updated_at,
      href: "/studio/social",
    };
  });

  const featuredCounts = { music: 0, recognition: 0, writing: 0, service: 0 };
  for (const row of rows<{ type: keyof typeof featuredCounts; n: number }>(
    featuredCountsResult,
  )) {
    if (row.type in featuredCounts) featuredCounts[row.type] = row.n;
  }

  const site = facts.settings.site.value;
  const homepage: HomepageSummary = {
    showreel: facts.showreel,
    featuredProjects: rows<{
      id: string;
      label_json: string;
      status: EntryStatus;
    }>(featuredResult).map((row) => ({
      id: row.id,
      label: studioLabel(JSON.parse(row.label_json)),
      status: row.status,
    })),
    featuredProjectLimit: site.homepage.featuredProjectCount,
    featuredCounts,
    sections: {
      visible: HOMEPAGE_SECTIONS.filter((key) => site.homepage.sections[key]),
      hidden: HOMEPAGE_SECTIONS.filter((key) => !site.homepage.sections[key]),
    },
  };

  return {
    now: now.toISOString(),
    counts,
    recent,
    attention: facts.attention,
    homepage,
    commissions: facts.commissions,
  };
}
