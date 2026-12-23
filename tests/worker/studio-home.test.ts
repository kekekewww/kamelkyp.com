import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getStudioHome } from "../../app/lib/cms/repositories/studio-home.server";
import { getBrandSettings } from "../../app/lib/cms/settings.server";
import {
  acknowledgeRedesignCopy,
  confirmContactEmail,
} from "../../app/lib/cms/settings-write.server";
import { getStudioCounts } from "../../app/lib/cms/studio/attention.server";
import {
  clearPlacement,
  insertExternalAsset,
  insertMusicTrack,
  insertProject,
  publishViaView,
  restoreSettings,
  snapshotSettings,
  text,
  uniqueId,
} from "./studio-p4-fixtures";

const now = new Date("2026-09-25T10:00:00Z");

let seeded: Awaited<ReturnType<typeof snapshotSettings>>;
beforeAll(async () => {
  seeded = await snapshotSettings(env.DB);
});
beforeEach(async () => {
  await restoreSettings(env.DB, seeded);
  await clearPlacement(env.DB);
  await env.DB.prepare("DELETE FROM cases").run();
});

function keys(home: Awaited<ReturnType<typeof getStudioHome>>) {
  return home.attention.map((item) => item.key);
}

async function insertCase(status: string) {
  const id = uniqueId("KAM-TEST");
  await env.DB.prepare(
    "INSERT INTO cases (case_id, service_id, locked_price_minor, currency, submitted_at, status) VALUES (?, 'full_mix', 8000, 'TWD', '2026-09-20T00:00:00Z', ?)",
  )
    .bind(id, status)
    .run();
  return id;
}

describe("content counts", () => {
  it("counts every type by status, with seeded samples as TODO", async () => {
    const home = await getStudioHome(env.DB, now);
    const types = home.counts.map((row) => row.type);
    expect(types).toEqual([
      "project",
      "music",
      "recognition",
      "writing",
      "service",
    ]);
    expect(home.counts.map((row) => row.label)).toEqual([
      "作品",
      "音樂",
      "獲獎與肯定",
      "文章",
      "服務",
    ]);
    const projects = home.counts[0];
    expect(projects?.todo).toBeGreaterThanOrEqual(6);
    expect(projects?.draft).toBeGreaterThanOrEqual(projects?.todo ?? 0);
    const services = home.counts.find((row) => row.type === "service");
    expect(services?.published).toBeGreaterThan(0);
    expect(services?.href).toBe("/studio/services");
  });

  it("moves a row between columns when it is published", async () => {
    const before = await getStudioHome(env.DB, now);
    const id = await insertProject(env.DB);
    await publishViaView(env.DB, "projects", id);
    const after = await getStudioHome(env.DB, now);
    expect(after.counts[0]?.published).toBe(
      (before.counts[0]?.published ?? 0) + 1,
    );
  });
});

describe("recent changes", () => {
  it("lists the latest edits across content and settings, newest first", async () => {
    const brand = await getBrandSettings(env.DB);
    await confirmContactEmail(env.DB, brand.revision, now);
    const home = await getStudioHome(env.DB, now);
    expect(home.recent.length).toBeLessThanOrEqual(15);
    expect(home.recent[0]).toMatchObject({
      kind: "settings",
      label: "品牌設定",
      href: "/studio/settings/brand",
      updatedAt: now.toISOString(),
    });
  });

  it("names an untitled entry 未命名", async () => {
    const id = await insertProject(env.DB);
    await env.DB.prepare(
      "UPDATE projects SET title_i18n = ?, updated_at = ? WHERE id = ?",
    )
      .bind(JSON.stringify({ zh: "", en: "" }), now.toISOString(), id)
      .run();
    const home = await getStudioHome(env.DB, now);
    expect(home.recent.find((item) => item.id === id)?.label).toBe("未命名");
  });
});

describe("needs attention", () => {
  it("flags the seeded review items and missing homepage content", async () => {
    const home = await getStudioHome(env.DB, now);
    expect(keys(home)).toEqual(
      expect.arrayContaining([
        "contact-email",
        "redesign-copy",
        "showreel-missing",
        "no-featured-projects",
        "todo:project",
      ]),
    );
    const contact = home.attention.find((item) => item.key === "contact-email");
    expect(contact).toMatchObject({
      href: "/studio/settings/brand#contact",
      title: "確認公開的聯絡信箱",
      detail: "請確認這個信箱，或改用 Kamel 品牌的信箱。",
      action: "開啟品牌設定",
    });
    const find = (key: string) =>
      home.attention.find((item) => item.key === key);
    expect(find("redesign-copy")).toMatchObject({
      title: "審閱改版時搬過來的文案",
      action: "審閱文案",
    });
    expect(find("showreel-missing")).toMatchObject({
      title: "主頁沒有 Showreel",
      detail: "Showreel 區塊目前顯示空的播放器。",
      action: "選擇曲目",
    });
    expect(find("no-featured-projects")).toMatchObject({
      title: "沒有已發布的精選作品",
      detail: "主頁的「精選作品」區塊會保持隱藏。",
      action: "設定精選作品",
    });
    const todo = find("todo:project");
    expect(todo?.title).toMatch(/^\d+ 件作品仍是示範內容$/);
    expect(todo).toMatchObject({
      detail: "標記 TODO_CONTENT 的草稿不會上線。請替換內容或封存。",
      action: "開啟草稿",
    });
    // Highest severity first.
    expect(home.attention[0]?.severity).toBe("high");
  });

  it("drops the brand items once reviewed", async () => {
    const brand = await getBrandSettings(env.DB);
    const confirmed = await confirmContactEmail(env.DB, brand.revision, now);
    await acknowledgeRedesignCopy(env.DB, confirmed.revision, now);
    const home = await getStudioHome(env.DB, now);
    expect(keys(home)).not.toContain("contact-email");
    expect(keys(home)).not.toContain("redesign-copy");
  });

  it("links unpublished changes and one-locale entries to their editors", async () => {
    const changed = await insertProject(env.DB, { title: "Changed" });
    await publishViaView(env.DB, "projects", changed);
    await env.DB.prepare(
      "UPDATE projects SET revision = revision + 1 WHERE id = ?",
    )
      .bind(changed)
      .run();
    const legacy = await insertProject(env.DB, { title: "Legacy" });
    await env.DB.prepare("UPDATE projects SET title_i18n = ? WHERE id = ?")
      .bind(JSON.stringify({ zh: "舊作品", en: "" }), legacy)
      .run();
    await publishViaView(env.DB, "projects", legacy);

    const home = await getStudioHome(env.DB, now);
    const change = home.attention.find(
      (item) => item.key === `changes:project:${changed}`,
    );
    expect(change).toMatchObject({
      href: `/studio/projects/${changed}`,
      title: "尚未發布的變更：Changed",
      detail: "正式網站仍顯示上次發布的版本。",
      action: "發布或還原",
    });
    const locale = home.attention.find(
      (item) => item.key === `locale:project:${legacy}`,
    );
    expect(locale).toMatchObject({
      title: "缺少英文：舊作品",
      detail: "已發布，但在兩種語言的必填文字都完成前，英文網站不會顯示。",
      action: "補上翻譯",
    });
  });

  it("warns about a draft showreel and a featured list without live projects", async () => {
    const audio = await insertExternalAsset(env.DB, {
      kind: "audio",
      url: "https://media.example.com/reel.mp3",
    });
    const track = await insertMusicTrack(env.DB, {
      showreel: true,
      audioPreviewId: audio,
    });
    const home = await getStudioHome(env.DB, now);
    const reel = home.attention.find(
      (item) => item.key === "showreel-unpublished",
    );
    expect(reel).toMatchObject({
      href: `/studio/music/${track}`,
      title: "Showreel「Fixture track」尚未發布",
      detail: "曲目發布前，訪客只會看到空的播放器。",
      action: "開啟曲目",
    });
    expect(keys(home)).not.toContain("showreel-missing");
    expect(home.homepage.showreel?.id).toBe(track);
  });

  it("counts images on live pages without alt text", async () => {
    const image = await insertExternalAsset(env.DB, { alt: "" });
    const project = await insertProject(env.DB, { coverImageId: image });
    await publishViaView(env.DB, "projects", project);
    await env.DB.prepare(
      "INSERT INTO media_usages (asset_id, entity_type, entity_id, field, scope) VALUES (?, 'project', ?, 'coverImageId', 'published')",
    )
      .bind(image, project)
      .run();
    const home = await getStudioHome(env.DB, now);
    const alt = home.attention.find((item) => item.key === "missing-alt");
    expect(alt?.count).toBeGreaterThanOrEqual(1);
    expect(alt?.href).toBe("/studio/media?missingAlt=1");
    expect(alt?.title).toBe(`正式網站上有 ${alt?.count} 張圖片缺少替代文字`);
    expect(alt).toMatchObject({
      detail: "請在媒體庫加上中文和英文替代文字。",
      action: "開啟媒體庫",
    });
  });

  it("counts uploads that did not finish", async () => {
    const id = await insertExternalAsset(env.DB);
    await env.DB.prepare(
      "UPDATE media_assets SET state = 'failed' WHERE id = ?",
    )
      .bind(id)
      .run();
    try {
      const home = await getStudioHome(env.DB, now);
      const uploads = home.attention.find((item) => item.key === "uploads");
      expect(uploads?.title).toBe(`${uploads?.count} 個上傳沒有完成`);
      expect(uploads).toMatchObject({
        detail: "請在媒體庫重試或移除。",
        action: "開啟媒體庫",
      });
    } finally {
      await env.DB.prepare("DELETE FROM media_assets WHERE id = ?")
        .bind(id)
        .run();
    }
  });

  it("surfaces commissions waiting for review", async () => {
    await insertCase("pending_review");
    await insertCase("pending_review");
    await insertCase("in_production");
    const home = await getStudioHome(env.DB, now);
    const review = home.attention.find(
      (item) => item.key === "commissions-review",
    );
    expect(review?.count).toBe(2);
    expect(review?.href).toBe("/studio/commissions?status=pending_review");
    expect(review?.title).toBe("2 件委託等待審閱");
    expect(review?.action).toBe("審閱案件");
    expect(review?.detail).toBe(
      "請在 Gmail 或 Google Form 閱讀需求，再設定狀態。",
    );
    expect(home.commissions).toMatchObject({
      pendingReview: 2,
      awaitingDeposit: 0,
      inProduction: 1,
    });
  });

  it("links student price checks to their queue", async () => {
    const id = await insertCase("preview_approval");
    await env.DB.prepare(
      "INSERT INTO case_runtime (case_id, cleanup_due_at, student_review_state, standard_price_minor, student_price_minor, updated_at) VALUES (?, NULL, 'pending', 8000, 5600, '2026-09-20T00:00:00Z')",
    )
      .bind(id)
      .run();
    const home = await getStudioHome(env.DB, now);
    const student = home.attention.find(
      (item) => item.key === "student-review",
    );
    expect(student?.count).toBe(1);
    expect(student?.href).toBe("/studio/commissions#student-reviews");
    expect(student?.title).toBe("1 筆學生優惠待確認");
    expect(student?.action).toBe("確認學生價");
    expect(student?.detail).toBe(
      "請在 Google Form 確認證明，再決定保留學生價或改收原價。",
    );
  });

  it("links due cleanups to their queue", async () => {
    const id = await insertCase("delivered");
    await env.DB.prepare(
      "INSERT INTO case_runtime (case_id, cleanup_due_at, student_review_state, standard_price_minor, student_price_minor, updated_at) VALUES (?, '2026-09-24T00:00:00Z', 'none', NULL, NULL, '2026-09-17T00:00:00Z')",
    )
      .bind(id)
      .run();
    const home = await getStudioHome(env.DB, now);
    const cleanup = home.attention.find((item) => item.key === "cleanup-due");
    expect(cleanup?.count).toBe(1);
    expect(cleanup?.href).toBe("/studio/commissions#cleanup-due");
    expect(cleanup?.title).toBe("1 件案件資料待清理");
    expect(cleanup?.action).toBe("確認清理");
    expect(cleanup?.detail).toBe(
      "請刪除 Google 與 Gmail 中的紀錄，再確認清理。",
    );
  });

  it("gives the sidebar the same number as the attention list", async () => {
    const home = await getStudioHome(env.DB, now);
    const counts = await getStudioCounts(env.DB, now);
    expect(counts.attention).toBe(home.attention.length);
  });
});

describe("homepage summary", () => {
  it("shows featured projects in order and the section visibility", async () => {
    const first = await insertProject(env.DB, { title: "Alpha" });
    const second = await insertProject(env.DB, { title: "Beta" });
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE projects SET featured = 1, featured_order = 20 WHERE id = ?",
      ).bind(first),
      env.DB.prepare(
        "UPDATE projects SET featured = 1, featured_order = 10, title_i18n = ? WHERE id = ?",
      ).bind(text("貝塔", "Beta"), second),
    ]);
    const home = await getStudioHome(env.DB, now);
    expect(home.homepage.featuredProjects.map((item) => item.id)).toEqual([
      second,
      first,
    ]);
    expect(home.homepage.featuredProjects[0]?.label).toBe("貝塔");
    expect(home.homepage.sections.visible).toContain("showreel");
    expect(home.homepage.featuredCounts).toMatchObject({
      music: 0,
      recognition: 0,
      writing: 0,
      service: 0,
    });
  });
});
