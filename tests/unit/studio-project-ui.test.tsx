import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { ProjectCreateForm } from "../../app/components/studio/projects/project-create-form";
import { ProjectEditor } from "../../app/components/studio/projects/project-editor";
import { ProjectsListView } from "../../app/components/studio/projects/projects-list-view";
import type {
  ProjectEditorData,
  ProjectsListData,
  StudioProjectRow,
} from "../../app/components/studio/projects/types";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import { ProjectDraftSchema } from "../../app/lib/cms/schemas/project";
import type { Term } from "../../app/lib/cms/schemas/taxonomy";
import type { EntityMeta } from "../../app/lib/cms/types";

function render(element: React.ReactNode, path = "/") {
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

const terms: Term[] = [
  {
    id: "term-project_category-software",
    vocabulary: "project_category",
    slug: "software",
    label: { zh: "軟體", en: "Software" },
    data: {},
    sortOrder: 10,
    archivedAt: null,
  },
  {
    id: "term-project_category-ai",
    vocabulary: "project_category",
    slug: "ai",
    label: { zh: "AI", en: "AI" },
    data: {},
    sortOrder: 20,
    archivedAt: null,
  },
];

function row(overrides: Partial<StudioProjectRow>): StudioProjectRow {
  return {
    id: "p-1",
    title: { zh: "訊號花園", en: "Signal Garden" },
    label: "訊號花園",
    secondary: "Signal Garden",
    slug: "signal-garden",
    publishedSlug: null,
    status: "draft",
    todoContent: false,
    featured: false,
    featuredOrder: null,
    sortOrder: 0,
    hasUnpublishedChanges: false,
    listed: true,
    year: 2026,
    primaryCategoryId: "term-project_category-software",
    categoryIds: ["term-project_category-software", "term-project_category-ai"],
    updatedAt: "2026-09-24T09:00:00Z",
    ...overrides,
  };
}

function listData(overrides: Partial<ProjectsListData> = {}): ProjectsListData {
  return {
    query: {
      q: "",
      status: "active",
      categoryId: null,
      year: null,
      featured: null,
      sort: "order",
    },
    rows: [
      row({}),
      row({
        id: "p-2",
        label: "室內音",
        secondary: "Room Tone",
        title: { zh: "室內音", en: "Room Tone" },
        status: "published",
        publishedSlug: "room-tone",
        hasUnpublishedChanges: true,
        featured: true,
        todoContent: false,
        year: 2025,
        categoryIds: ["term-project_category-software"],
      }),
    ],
    featured: [
      row({
        id: "p-2",
        label: "室內音",
        status: "published",
        featured: true,
        featuredOrder: 0,
      }),
      row({
        id: "p-3",
        label: "草稿精選",
        status: "draft",
        featured: true,
        featuredOrder: 10,
      }),
      row({
        id: "p-4",
        label: "第二名",
        status: "published",
        featured: true,
        featuredOrder: 20,
      }),
      row({
        id: "p-5",
        label: "超出名額",
        status: "published",
        featured: true,
        featuredOrder: 30,
      }),
    ],
    facets: { years: [2026, 2025], categories: terms },
    categoryLabels: Object.fromEntries(terms.map((t) => [t.id, t.label])),
    manualOrder: true,
    featuredLimit: 2,
    now: "2026-09-24T12:00:00Z",
    ...overrides,
  };
}

describe("projects list", () => {
  it("renders ruled rows that link to the editor with status and meta", () => {
    const html = render(
      <ProjectsListView data={listData()} />,
      "/studio/projects",
    );
    expect(html).toContain('href="/studio/projects/p-1"');
    expect(html).toContain("訊號花園");
    expect(html).toContain("Signal Garden");
    expect(html).toContain("studio-badge--draft");
    expect(html).toContain("studio-badge--published");
    expect(html).toContain(">有變更<");
    expect(html).toContain(">精選<");
    expect(html).toContain("2026 · Software +1");
    expect(html).toContain("3 小時前");
    expect(html).toContain('href="/studio/projects/new"');
    expect(html).toContain("作品 — KAMEL STUDIO");
    expect(html).toContain(">共 2 件作品<");
    expect(html).toContain(">新增作品<");
    expect(html).toContain("狀態 · 年份 · 類別 · 更新時間");
    expect(html).toContain('aria-label="篩選作品"');
  });

  it("marks unlisted rows and rows without a year or category", () => {
    const html = render(
      <ProjectsListView
        data={listData({
          rows: [
            row({ listed: false }),
            row({ id: "p-9", year: null, primaryCategoryId: null }),
          ],
        })}
      />,
      "/studio/projects",
    );
    expect(html).toContain("2026 · Software +1 · 不公開列出");
    expect(html).toContain("沒有年份或類別");
  });

  it("offers keyboard reorder handles only in manual order", () => {
    const manual = render(
      <ProjectsListView data={listData()} />,
      "/studio/projects",
    );
    expect(manual).toContain(
      'aria-label="調整順序：訊號花園，第 1 個，共 2 個"',
    );
    const filtered = render(
      <ProjectsListView
        data={listData({
          manualOrder: false,
          query: { ...listData().query, q: "signal" },
        })}
      />,
      "/studio/projects",
    );
    expect(filtered).not.toContain("調整順序：訊號花園");
    expect(filtered).toContain("清除篩選");
    expect(filtered).toContain("需要在手動排序下顯示完整清單，才能調整順序。");
    expect(filtered).toContain(">找到 2 件作品<");
  });

  it("shows the homepage order with the cut-off after the configured count", () => {
    const html = render(
      <ProjectsListView data={listData()} />,
      "/studio/projects",
    );
    expect(html).toContain("主頁精選");
    expect(html).toContain("精選作品 · 已使用 2 / 2 個名額");
    expect(html).toContain('data-cut="主頁只顯示前 2 個"');
    // Drafts never take a homepage slot; the third live row is cut.
    expect(html).toContain("發布後才會上線");
    expect(html.match(/超過上限/g)).toHaveLength(1);
    expect(html).toMatch(/超出名額[\s\S]*超過上限/);
    expect(html).toContain('aria-label="調整順序：室內音，第 1 個，共 4 個"');
    expect(html).toContain("從主頁移除");
    expect(html).toContain('<span class="visually-hidden">：室內音</span>');
  });

  it("invites the next action when the list is empty", () => {
    const empty = render(
      <ProjectsListView data={listData({ rows: [], featured: [] })} />,
      "/studio/projects",
    );
    expect(empty).toContain("還沒有作品");
    expect(empty).toContain("先輸入標題就好，其他之後再補。草稿不會公開。");
    expect(empty).toContain("沒有精選作品。");
    const none = render(
      <ProjectsListView
        data={listData({
          rows: [],
          manualOrder: false,
          query: { ...listData().query, q: "nothing" },
        })}
      />,
      "/studio/projects",
    );
    // CJK corner brackets, the quotes of Chinese sentences.
    expect(none).toContain("找不到符合「nothing」的結果");
    expect(none).toContain('href="/studio/projects"');
  });

  it("groups the type filters in a disclosure that counts active ones", () => {
    const html = render(
      <ProjectsListView
        data={listData({
          manualOrder: false,
          query: {
            ...listData().query,
            year: 2025,
            categoryId: "term-project_category-ai",
          },
        })}
      />,
      "/studio/projects",
    );
    expect(html).toMatch(/<details class="projects-filters"[^>]*open/);
    expect(html).toContain("篩選 · 2");
    expect(html).toContain(">類別<");
    expect(html).toContain(">未精選<");
    expect(html).toContain(">手動排序<");
    expect(html).toContain(">最近更新<");
  });

  it("puts row actions in a menu: preview, duplicate, feature, archive", () => {
    const html = render(
      <ProjectsListView data={listData()} />,
      "/studio/projects",
    );
    expect(html).toContain('aria-label="「訊號花園」的操作"');
    expect(html).toContain('href="/studio/preview/projects/p-1?locale=zh"');
    expect(html).toContain(">編輯<");
    expect(html).toContain(">預覽<");
    expect(html).toContain(">複製<");
    expect(html).toContain(">設為主頁精選<");
    expect(html).toContain(">從主頁移除<");
    expect(html).toContain(">封存<");
    expect(html).toContain("移到第幾個");
  });
});

const meta: EntityMeta = {
  id: "p-1",
  type: "project",
  status: "draft",
  todoContent: false,
  featured: false,
  featuredOrder: null,
  sortOrder: 0,
  revision: 4,
  publishedRevision: null,
  hasUnpublishedChanges: false,
  slug: "signal-garden",
  publishedSlug: null,
  listed: true,
  createdAt: "2026-09-24T00:00:00Z",
  updatedAt: "2026-09-24T10:02:00Z",
  publishedAt: null,
  firstPublishedAt: null,
  archivedAt: null,
};

function editorData(
  overrides: Partial<ProjectEditorData> = {},
): ProjectEditorData {
  return {
    meta,
    content: ProjectDraftSchema.parse({
      slug: "signal-garden",
      title: { zh: "訊號花園", en: "Signal Garden" },
      primaryCategoryId: "term-project_category-software",
      categoryIds: ["term-project_category-software"],
      tools: ["Ableton Live"],
      story: {
        context: { zh: "背景", en: "Context" },
        problem: { zh: "問題", en: "" },
      },
      body: { zh: [{ type: "paragraph", text: "舊段落" }], en: [] },
    }),
    issues: [
      {
        field: "year",
        code: "required",
        severity: "error",
        message: "年份為必填。",
      },
      {
        field: "shortDescription",
        code: "required_locale",
        locale: "zh",
        severity: "error",
        message: "中文簡短說明為必填。",
      },
      {
        field: "story.problem",
        code: "one_locale_only",
        locale: "en",
        severity: "warning",
        message: "問題只有中文版本，不會顯示在英文頁面。",
      },
    ],
    terms,
    assets: {},
    music: [],
    redirects: [],
    changedSections: [],
    urls: { preview: "/studio/preview/projects/p-1", live: null },
    featuredLimit: 4,
    now: "2026-09-24T12:00:00Z",
    ...overrides,
  };
}

describe("project editor", () => {
  it("groups fields into the seven sections with an index", () => {
    const html = render(
      <ProjectEditor data={editorData()} />,
      "/studio/projects/p-1",
    );
    for (const id of [
      "basic",
      "media",
      "classification",
      "case-study",
      "links",
      "credits",
      "publication",
    ]) {
      expect(html).toContain(`id="section-${id}"`);
      expect(html).toContain(`href="#section-${id}"`);
    }
    expect(html).toContain('name="title.zh"');
    expect(html).toContain('value="訊號花園"');
    expect(html).toContain("/en/works/");
    expect(html).toContain('name="year:number"');
    expect(html).toContain('name="story.reflection.en"');
    expect(html).toContain('name="links:json"');
    expect(html).toContain('name="credits:json"');
    expect(html).toContain('name="expectedRevision" value="4"');
    for (const label of [
      "基本資料",
      "媒體",
      "分類",
      "案例研究",
      "連結",
      "參與人員",
      "發布",
    ]) {
      expect(html).toContain(`<span>${label}</span>`);
    }
    expect(html).toContain('aria-label="編輯「訊號花園」"');
    expect(html).toContain(">作品</a>");
  });

  it("labels the fields, the case study and the lists in Chinese", () => {
    const html = render(
      <ProjectEditor data={editorData()} />,
      "/studio/projects/p-1",
    );
    for (const label of [
      "背景",
      "問題",
      "方法",
      "過程",
      "系統與架構",
      "成果",
      "心得",
    ]) {
      expect(html).toContain(`title="${label}"`);
    }
    // Case-study coverage per locale (ZH: context and problem; EN: context).
    expect(html).toContain('projects-coverage__locale">中文<');
    expect(html).toContain('projects-coverage__locale">英文<');
    expect(html).toContain("已填寫 2 / 7 項");
    expect(html).toContain("已填寫 1 / 7 項");
    expect(html).toContain("簡短說明");
    expect(html).toContain("封面圖片");
    expect(html).toContain("社群分享圖片");
    expect(html).toContain("主要類別");
    expect(html).toContain(">新增連結<");
    expect(html).toContain(">新增參與人員<");
    expect(html).toContain("顯示在清單中");
    expect(html).toContain("SEO 標題");
    expect(html).toContain("SEO 說明");
    expect(html).toContain("輸入時即時更新");
    expect(html).toContain("未設為精選。主頁最多顯示 4 個精選作品。");
    expect(html).toContain(">設為主頁精選<");
    expect(html).toContain("立即生效");
    expect(html).toContain(">更多<");
  });

  it("shows the save state and a publish button that counts blocking issues", () => {
    const html = render(
      <ProjectEditor data={editorData()} />,
      "/studio/projects/p-1",
    );
    expect(html).toContain("已儲存");
    expect(html).toMatch(/發布 · 2 個問題/);
    expect(html).toContain('value="save"');
    expect(html).toContain("預覽變更");
    expect(html).toContain(">儲存<");
  });

  it("lists the checklist", () => {
    const html = render(
      <ProjectEditor data={editorData()} />,
      "/studio/projects/p-1",
    );
    expect(html).toContain("年份為必填。");
    expect(html).toContain("2 個問題阻擋發布");
  });

  it("edits the body blocks with the block editor, one field per locale", () => {
    const html = render(
      <ProjectEditor data={editorData()} />,
      "/studio/projects/p-1",
    );
    expect(html).toContain('name="body.zh:json"');
    expect(html).toContain('name="body.en:json"');
    expect(html).not.toContain('name="body:json"');
    // The stored ZH paragraph is the editor's starting value.
    expect(html).toContain(
      `value="${JSON.stringify([{ type: "paragraph", text: "舊段落" }]).replaceAll('"', "&quot;")}"`,
    );
    // Empty EN blocks, on the EN field itself (the gallery, links and
    // credits post `[]` too).
    expect(html).toContain('name="body.en:json" value="[]"');
    expect(html).toContain("其他內容區塊");
    expect(html).toContain("在公開頁面上顯示於案例研究之後。");
    expect(html).toContain(" · 1 個區塊");
    expect(html).not.toContain("Remove the blocks on save");
    expect(html).not.toContain("Imported from the old admin");
  });

  it("marks the block locale a server finding names, with its message", () => {
    const base = editorData();
    const html = render(
      <ProjectEditor
        data={editorData({
          content: {
            ...base.content,
            body: {
              zh: [{ type: "media", mediaId: "img-no-en-alt" }],
              en: [{ type: "media", mediaId: "img-pending" }],
            },
          },
          issues: [
            ...base.issues,
            {
              field: "body.zh",
              code: "alt_required",
              locale: "en",
              severity: "error",
              message: "發布前請為這張圖片加上英文替代文字。",
            },
            {
              field: "body.en",
              code: "missing_asset",
              severity: "error",
              message: "這個媒體檔案已不存在。",
            },
          ],
        })}
      />,
      "/studio/projects/p-1",
    );
    const blocks = html.slice(html.indexOf('class="studio-blocks"'));
    // Both locale tabs are marked; the open ZH tab shows its message inline
    // (not only in the checklist).
    expect(blocks).toMatch(
      /class="studio-blocks__tab" data-invalid="">中文<span/,
    );
    expect(blocks).toMatch(
      /class="studio-blocks__tab" data-invalid="">英文<span/,
    );
    expect(blocks).toContain(
      '<p class="studio-field__error" role="alert">發布前請為這張圖片加上英文替代文字。</p>',
    );
  });

  it("frames the preview route for the working copy", () => {
    const html = render(
      <ProjectEditor data={editorData()} />,
      "/studio/projects/p-1",
    );
    expect(html).toContain('src="/studio/preview/projects/p-1?locale=zh"');
    expect(html).toContain('name="studio-preview"');
  });

  it("marks unpublished changes, live links and old slugs of a published project", () => {
    const html = render(
      <ProjectEditor
        data={editorData({
          meta: {
            ...meta,
            status: "published",
            publishedSlug: "signal-garden",
            publishedRevision: 3,
            hasUnpublishedChanges: true,
            publishedAt: "2026-09-24T09:00:00Z",
            featured: true,
            featuredOrder: 10,
          },
          changedSections: ["basic", "case-study"],
          redirects: [
            { fromSlug: "old-garden", createdAt: "2026-09-20T00:00:00Z" },
          ],
          urls: {
            preview: "/studio/preview/projects/p-1",
            live: {
              zh: "/zh/works/signal-garden",
              en: "/en/works/signal-garden",
            },
          },
        })}
      />,
      "/studio/projects/p-1",
    );
    expect(html).toContain(
      "尚未發布的變更：基本資料、案例研究。正式網站仍顯示已發布的版本。",
    );
    expect(html).toContain('href="/en/works/signal-garden"');
    expect(html).toContain("/en/works/old-garden");
    expect(html).toContain("舊網址");
    expect(html).toContain(
      "作品發布期間，這些網址在中英文版都會轉址（301）到這裡。",
    );
    expect(html).toContain(">發布變更<");
    expect(html).toContain("發布變更 · 2 個問題");
    expect(html).toContain("從主頁移除");
    expect(html).toContain("已列入「精選作品」。順序請在「作品」清單調整。");
    expect(html).toContain(">取消發布<");
  });

  it("explains seeded TODO_CONTENT rows", () => {
    const html = render(
      <ProjectEditor
        data={editorData({ meta: { ...meta, todoContent: true } })}
      />,
      "/studio/projects/p-1",
    );
    expect(html).toContain("這是正式內容");
  });
});

describe("quick create", () => {
  it("asks for a title, slug and primary category only", () => {
    const html = render(
      <ProjectCreateForm categories={terms} />,
      "/studio/projects/new",
    );
    expect(html).toContain('name="title.zh"');
    expect(html).toContain('name="title.en"');
    expect(html).toContain('name="slug"');
    expect(html).toContain("依英文標題自動產生");
    expect(html).toContain('name="primaryCategoryId"');
    expect(html).toContain('value="create"');
    expect(html).toContain(">建立草稿<");
    expect(html).toContain("網址代稱會依英文標題產生。");
    expect(html).toContain(">稍後再選<");
    expect(html).toContain(">取消<");
  });
});
