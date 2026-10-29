import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import {
  RecognitionEditor,
  type RecognitionEditorData,
} from "../../app/components/studio/recognition/recognition-editor";
import {
  RecognitionList,
  type RecognitionListProps,
  type RecognitionListRow,
} from "../../app/components/studio/recognition/recognition-list";
import { SocialLinks } from "../../app/components/studio/social/social-links";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import {
  WritingEditor,
  type WritingEditorData,
} from "../../app/components/studio/writing/writing-editor";
import {
  WritingList,
  type WritingListRow,
} from "../../app/components/studio/writing/writing-list";
import type { SocialLink } from "../../app/lib/cms/schemas/social-link";
import type { Term } from "../../app/lib/cms/schemas/taxonomy";
import type { EntityMeta, ValidationIssue } from "../../app/lib/cms/types";

function render(element: React.ReactNode, path = "/studio/x") {
  const Stub = createRoutesStub([
    {
      path,
      Component: () => (
        <StudioSessionProvider
          initial={{ csrfToken: "csrf-1", csrfExpiresAt: "", ownerEmail: "o" }}
        >
          <ToastProvider>{element}</ToastProvider>
        </StudioSessionProvider>
      ),
    },
  ]);
  return renderToStaticMarkup(<Stub initialEntries={[path]} />);
}

const text = (zh: string, en = zh) => ({ zh, en });
const AWARD: Term = {
  id: "term-recognition_type-award",
  vocabulary: "recognition_type",
  slug: "award",
  label: text("獎項", "Award"),
  data: {},
  sortOrder: 10,
  archivedAt: null,
};

function meta(overrides: Partial<EntityMeta> = {}): EntityMeta {
  return {
    id: "entry-1",
    type: "recognition",
    status: "draft",
    todoContent: false,
    featured: false,
    featuredOrder: null,
    sortOrder: 0,
    revision: 3,
    publishedRevision: null,
    hasUnpublishedChanges: false,
    createdAt: "2026-09-20T00:00:00Z",
    updatedAt: "2026-09-24T10:00:00Z",
    publishedAt: null,
    firstPublishedAt: null,
    archivedAt: null,
    ...overrides,
  };
}

function recognitionRow(
  id: string,
  overrides: Partial<RecognitionListRow> = {},
): RecognitionListRow {
  return {
    id,
    status: "published",
    todoContent: false,
    featured: false,
    hasUnpublishedChanges: false,
    event: text(`活動 ${id}`, `Event ${id}`),
    organization: text(""),
    result: text(""),
    year: 2026,
    date: null,
    typeTermId: AWARD.id,
    updatedAt: "2026-09-24T09:00:00Z",
    ...overrides,
  };
}

const listProps = (
  rows: RecognitionListRow[],
  filters: Partial<RecognitionListProps["filters"]> = {},
): RecognitionListProps => ({
  rows,
  facets: { years: [2026, 2025], types: [AWARD] },
  filters: {
    q: "",
    status: "active",
    year: null,
    typeTermId: null,
    sort: "public",
    ...filters,
  },
  now: "2026-09-24T12:00:00Z",
});

describe("recognition list", () => {
  it("groups rows by year and offers reordering only inside ties", () => {
    const html = render(
      <RecognitionList
        {...listProps([
          recognitionRow("a", { featured: true }),
          recognitionRow("b"),
          recognitionRow("c", { year: 2025, date: "2025-03-01" }),
        ])}
      />,
    );
    expect(html).toContain(">2026<");
    expect(html).toContain(">2025<");
    expect(html).toContain("活動 a");
    expect(html).toContain(">精選<");
    expect(html).toContain("調整順序：活動 a，第 1 個，共 2 個");
    expect(html).toContain("調整順序：活動 b，第 2 個，共 2 個");
    expect(html).not.toContain("調整順序：活動 c");
    expect(html).toContain("p3-handle-spacer");
    expect(html).toContain('aria-keyshortcuts="n"');
    expect(html).toContain('href="/studio/recognition/new"');
    expect(html).toContain('name="year"');
    expect(html).toContain('name="type"');
    // Taxonomy terms read zh first, en as the fallback (studioLabel).
    expect(html).toMatch(/<option value="[^"]*">獎項<\/option>/);
    expect(html).toContain("3 小時前");
    expect(html).toContain('aria-label="「活動 a」的操作"');
    expect(html).toContain("獲獎與肯定 — KAMEL STUDIO");
    expect(html).toContain(">新增獲獎與肯定<");
    expect(html).toContain('aria-label="篩選獲獎與肯定"');
    expect(html).toContain(">所有年份<");
    expect(html).toContain(">所有類型<");
    expect(html).toContain(">公開順序<");
    expect(html).toContain(">共 3 筆<");
    expect(html).toContain(">2 筆<");
    expect(html).toContain(
      "最新的年份在前。同一年份且同一日期的項目可以調整順序。",
    );
    expect(html).toContain('aria-label="2026 年的獲獎與肯定"');
  });

  it("names untitled entries in Chinese, also in the reorder handles", () => {
    const untitled = { event: text("") };
    const html = render(
      <RecognitionList
        {...listProps([
          recognitionRow("a", untitled),
          recognitionRow("b", untitled),
        ])}
      />,
    );
    expect(html).toContain("調整順序：未命名，第 1 個，共 2 個");
    expect(html).toContain('aria-label="「未命名」的操作"');
    expect(html).not.toContain("Untitled");
  });

  it("drops the order controls while filtering", () => {
    const html = render(
      <RecognitionList
        {...listProps([recognitionRow("a"), recognitionRow("b")], {
          year: 2026,
        })}
      />,
    );
    expect(html).not.toContain("調整順序：");
  });

  it("invites the first entry, or clearing filters", () => {
    expect(render(<RecognitionList {...listProps([])} />)).toContain(
      "還沒有獲獎與肯定",
    );
    expect(
      render(<RecognitionList {...listProps([], { q: "prize" })} />),
    ).toContain("找不到符合「prize」的結果");
    expect(
      render(<RecognitionList {...listProps([], { year: 2026 })} />),
    ).toContain("沒有符合這些篩選條件的項目");
  });
});

const recognitionData = (
  issues: ValidationIssue[] = [],
): RecognitionEditorData => ({
  meta: meta(),
  content: {
    typeTermId: null,
    disciplineTermId: null,
    projectId: null,
    year: null,
    date: null,
    organization: text(""),
    event: text("國際獎", ""),
    result: text(""),
    description: text(""),
    url: null,
    imageId: null,
  },
  issues,
  types: [AWARD],
  disciplines: [],
  projects: [{ id: "p1", label: "Signal Garden", status: "draft" }],
  assets: [],
  previewPath: "/studio/preview/recognition/entry-1",
});

describe("recognition editor", () => {
  it("renders the sections, save controls and publish readiness", () => {
    const issues: ValidationIssue[] = [
      {
        field: "event",
        locale: "en",
        code: "required_locale",
        severity: "error",
        message: "英文活動名稱為必填。",
      },
      {
        field: "year",
        code: "required",
        severity: "error",
        message: "年份為必填。",
      },
    ];
    const html = render(
      <RecognitionEditor data={recognitionData(issues)} onReset={() => {}} />,
    );
    expect(html).toContain("國際獎 — KAMEL STUDIO");
    expect(html).toContain('id="section-basic"');
    expect(html).toContain('id="section-details"');
    expect(html).toContain('id="section-publication"');
    expect(html).toContain('name="expectedRevision" value="3"');
    expect(html).toContain('name="event.zh"');
    expect(html).toContain('name="year:number"');
    expect(html).toContain('name="typeTermId"');
    expect(html).toContain("新增類型…");
    expect(html).toContain("Signal Garden（草稿）");
    expect(html).toContain("發布 · 2 個問題");
    expect(html).toContain("英文活動名稱為必填。");
    expect(html).toContain('form="recognition-editor-form"');
    expect(html).toContain("沒有變更");
    expect(html).toContain("輸入 DELETE 以確認");
    expect(html).toContain("設為主頁精選");
    for (const label of ["基本資料", "詳細資料", "發布"]) {
      expect(html).toContain(`<span>${label}</span>`);
    }
    expect(html).toContain(">獲獎與肯定</a>");
    expect(html).toContain("活動名稱");
    expect(html).toContain("主辦單位");
    expect(html).toContain(">選擇類型<");
    expect(html).toContain("領域");
    expect(html).toContain("相關作品");
    expect(html).toContain(">隱藏預覽<");
    expect(html).toContain(">預覽變更<");
    expect(html).toContain(">儲存<");
    expect(html).toContain(">更多<");
    expect(html).toContain(
      "立即生效。精選的獲獎與肯定會排在主頁清單最前面；順序在「主頁」設定。",
    );
  });

  it("names an entry without an event", () => {
    const data = recognitionData();
    const html = render(
      <RecognitionEditor
        data={{ ...data, content: { ...data.content, event: text("") } }}
        onReset={() => {}}
      />,
    );
    expect(html).toContain("未命名項目 — KAMEL STUDIO");
  });
});

function writingRow(
  id: string,
  overrides: Partial<WritingListRow> = {},
): WritingListRow {
  return {
    id,
    status: "draft",
    todoContent: false,
    featured: false,
    hasUnpublishedChanges: false,
    listed: true,
    title: text(`文章 ${id}`, `Post ${id}`),
    slug: `post-${id}`,
    date: "2026-09-01",
    platform: "internal",
    platformLabel: null,
    categoryTermId: null,
    externalUrl: null,
    hasContent: { zh: true, en: true },
    updatedAt: "2026-09-24T11:00:00Z",
    ...overrides,
  };
}

describe("writing list", () => {
  it("says where each entry goes", () => {
    const html = render(
      <WritingList
        rows={[
          writingRow("a"),
          writingRow("b", {
            platform: "threads",
            externalUrl: "https://www.threads.net/@kamel/post/1",
            hasContent: { zh: false, en: false },
          }),
          writingRow("c", {
            platform: "other",
            platformLabel: "Substack",
            date: null,
            listed: false,
          }),
        ]}
        facets={{ categories: [] }}
        filters={{
          q: "",
          platform: null,
          categoryTermId: null,
          status: "active",
          sort: "public",
        }}
        now="2026-09-24T12:00:00Z"
      />,
    );
    expect(html).toContain("2026.09.01 · 本站 · 文章頁面");
    expect(html).toContain("Threads · 外部連結 ↗");
    expect(html).toContain("沒有日期 · Substack · 缺少連結 · 不公開列出");
    expect(html).toContain(">沒有日期<");
    expect(html).toContain("調整順序：文章 a，第 1 個，共 2 個");
    expect(html).toContain("文章 — KAMEL STUDIO");
    expect(html).toContain(">新增文章<");
    expect(html).toContain(">所有平台<");
    expect(html).toContain(">所有類別<");
    expect(html).toContain('aria-label="沒有日期的文章"');
    expect(html).toContain("最新的在前。同一日期的項目可以調整順序。");
    expect(html).toContain('aria-label="「文章 a」的操作"');
  });

  it("invites the first article", () => {
    const html = render(
      <WritingList
        rows={[]}
        facets={{ categories: [] }}
        filters={{
          q: "",
          platform: null,
          categoryTermId: null,
          status: "active",
          sort: "public",
        }}
        now="2026-09-24T12:00:00Z"
      />,
    );
    expect(html).toContain("還沒有文章");
    expect(html).toContain(
      "在這裡撰寫文章，或新增連到 Threads、Instagram、Medium 或 Devpost 貼文的卡片。草稿在發布前不會公開。",
    );
  });
});

const writingData = (
  overrides: Partial<WritingEditorData["content"]> = {},
): WritingEditorData => ({
  meta: meta({ type: "writing", slug: "notes", publishedSlug: null }),
  content: {
    slug: "notes",
    listed: true,
    date: "2026-09-01",
    platform: "internal",
    platformLabel: null,
    categoryTermId: null,
    title: text("筆記", "Notes"),
    excerpt: text(""),
    content: { zh: [{ type: "paragraph", text: "內文" }], en: [] },
    externalUrl: null,
    coverImageId: null,
    socialImageId: null,
    seo: { title: text(""), description: text("") },
    ...overrides,
  },
  issues: [],
  categories: [],
  assets: [],
  previewPath: "/studio/preview/writing/entry-1",
  liveUrls: null,
  outboundUrl: null,
});

describe("writing editor", () => {
  it("edits an internal article with blocks and says where it publishes", () => {
    const html = render(
      <WritingEditor data={writingData()} onReset={() => {}} />,
    );
    for (const id of ["basic", "source", "content", "media", "publication"]) {
      expect(html).toContain(`id="section-${id}"`);
    }
    expect(html).toContain("/en/writing/");
    expect(html).toContain('name="slug"');
    expect(html).toContain('name="platform"');
    expect(html).toContain('name="content.zh:json"');
    expect(html).toContain('name="content.en:json"');
    expect(html).toContain("<code>/zh/writing/notes</code>");
    expect(html).toContain('name="listed:bool"');
    expect(html).toContain('name="seo.title.zh"');
    expect(html).toContain("新增類別…");
    expect(html).toContain('name="coverImageId"');
    for (const label of ["基本資料", "來源", "內容", "媒體", "發布"]) {
      expect(html).toContain(`<span>${label}</span>`);
    }
    expect(html).toContain(">文章</a>");
    expect(html).toContain("發布後成為");
    expect(html).toContain(
      "本站的文章頁面：<code>/zh/writing/notes</code> 與 <code>/en/writing/notes</code>",
    );
    expect(html).toContain(">本站<");
    expect(html).toContain(">其他<");
    expect(html).toContain("在本站撰寫：本站的文章頁面。");
    expect(html).toContain("原文連結");
    expect(html).toContain("在本站撰寫的文章可以不填。");
    expect(html).toContain("顯示在清單與主頁");
    expect(html).toContain("SEO 標題");
  });

  it("describes an external post as a card that links out", () => {
    const html = render(
      <WritingEditor
        data={writingData({
          platform: "medium",
          externalUrl: "https://medium.com/@kamel/notes",
        })}
        onReset={() => {}}
      />,
    );
    expect(html).toContain(
      "連到 <code>https://medium.com/@kamel/notes</code> 的外部連結卡片（本站不會有頁面）",
    );
    expect(html).toContain("內容區塊會保留但不顯示");
    expect(html).toContain("必填：公開的卡片會在新分頁開啟這個網址。");
  });
});

const social = (id: string, enabled: boolean, label: string): SocialLink => ({
  id,
  platform: "github",
  label: text(label),
  url: `https://github.com/${id}`,
  username: null,
  icon: null,
  enabled,
  sortOrder: 0,
});

describe("social links", () => {
  it("lists links with a show/hide switch and previews the footer", () => {
    const html = render(
      <SocialLinks
        links={[
          social("profile", true, "GitHub"),
          social("repository", false, "Website repository"),
        ]}
      />,
    );
    expect(html).toContain("<title>社群連結 — KAMEL STUDIO</title>");
    expect(html).toContain(
      "每項變更儲存後立即上線。共 2 個連結，其中 1 個顯示在頁尾。",
    );
    expect(html).toContain('role="switch" aria-checked="true"');
    expect(html).toContain('role="switch" aria-checked="false"');
    expect(html).toMatch(
      /aria-label="隱藏（網站上的「Website repository」）"[^>]*>.*?<span class="p3-switch__label">隱藏<\/span>/,
    );
    for (const head of [
      "平台",
      "中文名稱",
      "英文名稱",
      "網址",
      "使用者名稱",
      "圖示",
    ]) {
      expect(html).toContain(`<span>${head}</span>`);
    }
    expect(html).toContain('aria-label="社群連結"');
    expect(html).toContain('placeholder="選填"');
    expect(html).toContain(">平台預設</option>");
    expect(html).toContain(">電子郵件</option>");
    expect(html).toContain(">其他</option>");
    expect(html).toContain(">刪除…</button>");
    expect(html).toContain("顯示在網站上");
    const preview = html.slice(html.indexOf("p3-footer-preview"));
    expect(preview).toContain("公開頁尾");
    expect(preview).toContain('aria-label="預覽語言"');
    expect(preview).toContain("GitHub");
    expect(preview).not.toContain("Website repository");
    expect(preview).toContain("只會依這個順序列出設為「顯示」的連結。");
    expect(html).toContain('value="update"');
    expect(html).toContain('value="create"');
    expect(html).toContain("調整順序：GitHub，第 1 個，共 2 個");
    // Edits never carry the enabled flag; only the switch changes it.
    const rowForm = html.slice(
      html.indexOf('aria-label="連結：GitHub"'),
      html.indexOf("新增連結"),
    );
    expect(rowForm).toContain(">儲存</button>");
    expect(rowForm).not.toContain('name="enabled:bool"');
  });

  it("invites the first link", () => {
    const html = render(<SocialLinks links={[]} />);
    expect(html).toContain("還沒有社群連結");
    expect(html).toContain("沒有顯示中的連結，所以頁尾不會列出這個群組。");
  });

  it("previews the Find Me group as Settings → Footer names it", () => {
    const html = render(
      <SocialLinks
        links={[social("profile", true, "GitHub")]}
        findMe={{ label: text("找我", "Elsewhere"), enabled: true }}
      />,
    );
    const preview = html.slice(html.indexOf("p3-footer-preview"));
    expect(preview).toContain("Elsewhere");
    expect(preview).toContain('href="/studio/settings/footer"');
    expect(preview).toContain(
      "到「設定 → 頁尾」重新命名、移動或隱藏這個群組。",
    );
    expect(preview).not.toContain("這個群組已在");
  });

  it("says when Settings → Footer hides the Find Me group", () => {
    const html = render(
      <SocialLinks
        links={[social("profile", true, "GitHub")]}
        findMe={{ label: text("", ""), enabled: false }}
      />,
    );
    const preview = html.slice(html.indexOf("p3-footer-preview"));
    expect(preview).toContain("Find Me");
    expect(preview).toContain("這個群組已在「設定 → 頁尾」中隱藏。");
  });
});
