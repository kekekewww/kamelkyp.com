/**
 * Studio home "Commission form closed" (plan §9 C3 f, brief §26). A file of
 * its own: it publishes every term document, and term versions are
 * immutable, so no other home test would see a fresh database again.
 */
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getStudioHome } from "../../app/lib/cms/repositories/studio-home.server";
import { getStudioCounts } from "../../app/lib/cms/studio/attention.server";
import {
  TERM_DOCUMENT_IDS,
  type TermDocumentId,
} from "../../app/lib/commission/term-outline";

beforeAll(async () => {
  await env.DB.prepare(
    "UPDATE site_switch SET commission_enabled = 1 WHERE id = 1",
  ).run();
});

// Seeded prices are active from 2026-08-10.
const NOW = new Date("2026-10-28T00:00:00.000Z");
const BODY = '[{"key":"test","title":"Test","text":"Test terms"}]';
const EFFECTIVE = "2026-08-10T00:00:00Z";
const BOTH = "中文、英文";

/**
 * The Terms page's document names, pinned literally (the public site's zh
 * titles; service terms by the seeded zh service name), so a wrong name in
 * `termDocumentInfo` cannot pass here.
 */
const DOCUMENT_NAMES: Record<TermDocumentId, string> = {
  common: "通用委託條款",
  privacy: "隱私說明",
  "full-mix": "服務條款 · 完整歌曲混音",
  "vocal-mix": "服務條款 · Vocal 混音",
  "simple-transition": "服務條款 · 單純歌曲銜接",
  "edit-transition": "服務條款 · 編輯／剪輯歌曲銜接",
};

/** "缺少條款：…" with each document named, then the locales it lacks. */
function termsMissing(...documents: Array<[TermDocumentId, string]>): string {
  return `缺少條款：${documents
    .map(([id, locales]) => `${DOCUMENT_NAMES[id]}（${locales}）`)
    .join("、")}`;
}

async function publish(documentId: string, locale: "zh" | "en") {
  const id = `closed-${documentId}-${locale}`;
  await env.DB.prepare(
    "INSERT INTO term_versions (id, document_id, locale, version_number, body_json, created_at, effective_from) " +
      "VALUES (?, ?, ?, 1, ?, ?, ?)",
  )
    .bind(id, documentId, locale, BODY, EFFECTIVE, EFFECTIVE)
    .run();
  await env.DB.prepare(
    "INSERT INTO term_publications (document_id, locale, version_id, effective_from) VALUES (?, ?, ?, ?)",
  )
    .bind(documentId, locale, id, EFFECTIVE)
    .run();
}

async function closedRow(at = NOW) {
  const home = await getStudioHome(env.DB, at);
  return {
    home,
    row: home.attention.find((item) => item.key === "commission-closed"),
  };
}

describe("needs attention: commission form closed", () => {
  it("is one high row on a fresh database, naming the missing documents", async () => {
    const { home, row } = await closedRow();
    expect(row).toEqual({
      key: "commission-closed",
      severity: "high",
      title: "委託表單已關閉：4 項服務",
      // The Terms page's document names, each with the locales it lacks.
      detail: termsMissing(
        ...TERM_DOCUMENT_IDS.map((id): [TermDocumentId, string] => [id, BOTH]),
      ),
      href: "/studio/services/terms",
      action: "開啟條款",
      count: 4,
    });
    expect(
      home.attention.filter((item) => item.key === "commission-closed"),
    ).toHaveLength(1);
    const counts = await getStudioCounts(env.DB, NOW);
    expect(counts.attention).toBe(home.attention.length);
  });

  it("links to Pricing when a service has no active price", async () => {
    const { row } = await closedRow(new Date("2026-01-01T00:00:00.000Z"));
    expect(row).toMatchObject({
      href: "/studio/services/pricing",
      action: "開啟價格",
    });
    expect(row?.detail).toMatch(/^沒有生效中的價格；缺少條款：/);
  });

  it("counts only services whose form is closed in a locale", async () => {
    for (const locale of ["zh", "en"] as const) {
      await publish("common", locale);
      await publish("privacy", locale);
      await publish("full-mix", locale);
    }
    await publish("vocal-mix", "zh");
    const { row } = await closedRow();
    expect(row?.title).toBe("委託表單已關閉：3 項服務");
    // Each service document is named: which one to publish, in which locale.
    expect(row?.detail).toBe(
      termsMissing(
        ["vocal-mix", "英文"],
        ["simple-transition", BOTH],
        ["edit-transition", BOTH],
      ),
    );
    expect(row?.count).toBe(3);
  });

  it("ignores a service whose marketing row is not published", async () => {
    await env.DB.prepare(
      "UPDATE services SET status = 'draft' WHERE commission_service_id IN ('simple_transition', 'edit_transition')",
    ).run();
    try {
      const { row } = await closedRow();
      expect(row?.title).toBe("委託表單已關閉：1 項服務");
      expect(row?.detail).toBe(termsMissing(["vocal-mix", "英文"]));
    } finally {
      await env.DB.prepare(
        "UPDATE services SET status = 'published' WHERE commission_service_id IN ('simple_transition', 'edit_transition')",
      ).run();
    }
  });

  it("is gone once every document is published in both locales", async () => {
    const published = new Set(
      (
        await env.DB.prepare(
          "SELECT document_id || ':' || locale AS key FROM term_publications",
        ).all<{ key: string }>()
      ).results.map((item) => item.key),
    );
    for (const documentId of TERM_DOCUMENT_IDS) {
      for (const locale of ["zh", "en"] as const) {
        if (!published.has(`${documentId}:${locale}`)) {
          await publish(documentId, locale);
        }
      }
    }
    const { home, row } = await closedRow();
    expect(row).toBeUndefined();
    const counts = await getStudioCounts(env.DB, NOW);
    expect(counts.attention).toBe(home.attention.length);
  });
});
