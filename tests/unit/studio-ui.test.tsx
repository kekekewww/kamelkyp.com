import { renderToStaticMarkup } from "react-dom/server";
import { type Blocker, createRoutesStub, MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import {
  BackupBanner,
  LeaveGuard,
} from "../../app/components/studio/settings/form-kit";
import {
  Checkbox,
  ConfirmDialog,
  EditorLayout,
  EmptyState,
  EntryRow,
  FilterBar,
  FlagBadge,
  ListEditor,
  LocalizedTextArea,
  LocalizedTextField,
  MediaField,
  MediaPicker,
  NumberInput,
  OrderControls,
  PreviewPane,
  PublicationPanel,
  RowList,
  SaveStateIndicator,
  Select,
  SlugField,
  StatusBadge,
  StudioForm,
  StudioSessionProvider,
  TagInput,
  TermMultiSelect,
  TermSelect,
  ToastProvider,
  TypeToConfirm,
  ValidationChecklist,
} from "../../app/components/studio/ui";
import type { EntityMeta } from "../../app/lib/cms/types";

function render(element: React.ReactNode) {
  return renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>);
}

const meta: EntityMeta = {
  id: "p1",
  type: "project",
  status: "draft",
  todoContent: false,
  featured: false,
  featuredOrder: null,
  sortOrder: 0,
  revision: 1,
  publishedRevision: null,
  hasUnpublishedChanges: false,
  slug: "signal-garden",
  publishedSlug: null,
  createdAt: "2026-09-24T00:00:00Z",
  updatedAt: "2026-09-24T00:00:00Z",
  publishedAt: null,
  firstPublishedAt: null,
  archivedAt: null,
};

describe("badges and state", () => {
  it("always names the status in words", () => {
    expect(render(<StatusBadge status="draft" />)).toContain(">草稿<");
    const published = render(<StatusBadge status="published" />);
    expect(published).toContain("studio-badge--published");
    expect(published).toContain(">已發布<");
    expect(render(<StatusBadge status="archived" />)).toContain(">已封存<");
    expect(render(<FlagBadge flag="TODO_CONTENT" />)).toContain("TODO_CONTENT");
    expect(render(<FlagBadge flag="CHANGES" />)).toContain(">有變更<");
    expect(render(<FlagBadge flag="FEATURED" />)).toContain(">精選<");
    expect(render(<FlagBadge flag="SHOWREEL" />)).toContain(">Showreel<");
  });

  it("announces the save state politely", () => {
    const html = render(
      <SaveStateIndicator state={{ kind: "unsaved", lastSavedAt: null }} />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("尚未儲存的變更");
  });
});

describe("fields", () => {
  it("renders localized pairs with lang attributes and the publish hint", () => {
    const html = render(
      <LocalizedTextField
        name="title"
        label="Title"
        required
        defaultValue={{ zh: "訊號", en: "" }}
      />,
    );
    expect(html).toContain('name="title.zh"');
    expect(html).toContain('name="title.en"');
    expect(html).toContain('lang="zh-Hant"');
    expect(html).toContain('lang="en"');
    expect(html).toContain("發布前必填");
    expect(html).toContain('value="訊號"');
    // The locale markers are words, with the fill state for screen readers
    // in the input's name (one string: "中文（已填寫）").
    expect(html).toMatch(
      /class="studio-localized__tag"[^>]*>.*?中文<\/label><input[^>]*aria-label="中文（已填寫）"/,
    );
    expect(html).toMatch(
      /class="studio-localized__tag"[^>]*>.*?英文<\/label><input[^>]*aria-label="英文（未填寫）"/,
    );
    expect(html).not.toMatch(/>(ZH|EN)</);
    const area = render(
      <LocalizedTextArea name="story.context" label="Context" />,
    );
    expect(area).toContain('name="story.context.zh"');
    expect(area).toContain("<textarea");
  });

  it("types numbers, booleans and tags for form parsing", () => {
    expect(render(<NumberInput name="year" label="Year" />)).toContain(
      'name="year:number"',
    );
    const checkbox = render(
      <Checkbox name="listed" label="Listed" defaultChecked />,
    );
    expect(checkbox).toContain(
      'type="hidden" name="listed:bool" value="false"',
    );
    expect(checkbox).toMatch(
      /<input[^>]*type="checkbox"[^>]*name="listed:bool"[^>]*value="true"/,
    );
    const tags = render(
      <TagInput name="tools" label="Tools" defaultValue={["D1", "Vite"]} />,
    );
    expect(tags).toContain('name="tools:json"');
    expect(tags).toContain("D1");
    const select = render(
      <Select
        name="platform"
        label="Platform"
        options={[{ value: "internal", label: "Internal" }]}
        defaultValue="internal"
      />,
    );
    expect(select).toContain("<select");
  });

  it("shows the public URL prefix next to the slug", () => {
    const html = render(
      <SlugField
        entityType="project"
        name="slug"
        prefix="/en/works/"
        defaultValue="signal-garden"
      />,
    );
    expect(html).toContain("/en/works/");
    expect(html).toContain('name="slug"');
    expect(html).toContain('value="signal-garden"');
    expect(html).toContain(">網址代稱</label>");
    const auto = render(
      <SlugField
        entityType="project"
        prefix="/en/works/"
        titleField="title.en"
      />,
    );
    expect(auto).toContain("依英文標題自動產生");
    const locked = render(
      <SlugField
        entityType="service"
        prefix="/en/services/"
        defaultValue="full-mix"
        locked
      />,
    );
    expect(locked).toContain("委託服務的網址代稱固定，無法更改。");
  });

  it("summarises the chosen media asset and offers the picker", () => {
    const html = render(
      <StudioSessionProvider
        initial={{ csrfToken: "t", csrfExpiresAt: "", ownerEmail: "o" }}
      >
        <MediaField
          name="coverImageId"
          label="Cover image"
          kind="image"
          value={{
            id: "a1",
            kind: "image",
            filename: "cover.jpg",
            url: "https://x.example/cover.jpg",
            alt: { zh: "", en: "" },
          }}
        />
      </StudioSessionProvider>,
    );
    expect(html).toContain('name="coverImageId"');
    expect(html).toContain('value="a1"');
    expect(html).toContain("cover.jpg");
    expect(html).toContain("圖片");
    expect(html).toContain("更換…");
    expect(html).toContain("移除");
    expect(html).toContain("缺少替代文字（發布前需要）");
    const empty = render(
      <StudioSessionProvider
        initial={{ csrfToken: "t", csrfExpiresAt: "", ownerEmail: "o" }}
      >
        <MediaField name="coverImageId" label="Cover image" value={null} />
      </StudioSessionProvider>,
    );
    expect(empty).toContain("尚未選擇");
    expect(empty).toContain("選擇…");
  });

  it("keeps URL in English in the media picker", () => {
    const html = render(
      <MediaPicker kind="image" onSelect={() => {}} onClose={() => {}} />,
    );
    expect(html).toContain(">選擇圖片<");
    expect(html).toMatch(/role="tab"[^>]*>媒體庫</);
    expect(html).toMatch(/role="tab"[^>]*>加入 URL</);
    expect(html).toMatch(/role="tab"[^>]*>上傳</);
    expect(html).toContain("媒體庫是空的。可以用「加入 URL」新增。");
    expect(html).not.toContain("加入網址");
  });
});

describe("forms and dialogs", () => {
  it("adds the CSRF token to every Studio form", () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => (
          <StudioSessionProvider
            initial={{
              csrfToken: "csrf-123",
              csrfExpiresAt: "",
              ownerEmail: "o",
            }}
          >
            <StudioForm>
              <button type="submit">Save</button>
            </StudioForm>
          </StudioSessionProvider>
        ),
      },
    ]);
    const html = renderToStaticMarkup(<Stub />);
    expect(html).toContain('name="csrfToken" value="csrf-123"');
    expect(html).toContain('method="post"');
  });

  it("keeps typed confirmation disabled until the text matches", () => {
    const html = render(
      <TypeToConfirm
        expected="signal-garden"
        label="輸入網址代稱以確認"
        confirmLabel="永久刪除"
        onConfirm={() => {}}
      />,
    );
    expect(html).toContain("輸入網址代稱以確認");
    expect(html).toContain("請一字不差地輸入 <code>signal-garden</code>。");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>永久刪除/);
    const dialog = render(
      <ConfirmDialog
        open
        title="Leave without saving?"
        onClose={() => {}}
        actions={<button type="button">Stay</button>}
      >
        <p>Your changes are not saved.</p>
      </ConfirmDialog>,
    );
    expect(dialog).toContain("<dialog");
    expect(dialog).toContain("Leave without saving?");
  });

  it("asks before leaving unsaved changes and offers a backup", () => {
    const blocker = {
      state: "blocked",
      reset: () => {},
      proceed: () => {},
      location: {
        pathname: "/studio",
        search: "",
        hash: "",
        state: null,
        key: "k",
      },
    } as unknown as Blocker;
    const guard = render(
      <LeaveGuard blocker={blocker} onSaveAndLeave={() => {}} />,
    );
    expect(guard).toContain("不儲存就離開嗎？");
    expect(guard).toContain(">繼續編輯<");
    expect(guard).toContain(">儲存後離開<");
    expect(guard).toContain(">捨棄變更<");
    expect(guard).toContain("這個頁面的變更尚未儲存。");
    const banner = render(
      <BackupBanner
        savedAt="2026-09-24T06:05:00Z"
        onRestore={() => {}}
        onDiscard={() => {}}
      />,
    );
    // 06:05 UTC is 14:05 in Taipei.
    expect(banner).toContain("找到 下午 2:05 尚未儲存的變更。");
    expect(banner).toContain(">還原<");
    expect(banner).toContain(">捨棄變更<");
  });

  it("renders a status region for toasts", () => {
    const html = render(
      <ToastProvider>
        <p>child</p>
      </ToastProvider>,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("child");
  });

  it("lists rows with Chinese controls and defaults", () => {
    const html = render(
      <ListEditor
        name="links"
        label="Links"
        items={[{ url: "" }]}
        create={() => ({ url: "" })}
        renderItem={() => null}
      />,
    );
    expect(html).toContain("將第 1 項上移");
    expect(html).toContain("將第 1 項下移");
    // The accessible name is one string: a visually-hidden span after the
    // visible word reads as its own chunk ("移除 第 1 項").
    expect(html).toMatch(
      /<button[^>]*aria-label="移除第 1 項"[^>]*>移除<\/button>/,
    );
    expect(html).toContain(">新增<");
    const empty = render(
      <ListEditor
        name="links"
        label="Links"
        items={[]}
        create={() => ({ url: "" })}
        renderItem={() => null}
      />,
    );
    expect(empty).toContain("尚無項目。");
    const tags = render(
      <TagInput name="tools" label="Tools" defaultValue={["D1"]} />,
    );
    expect(tags).toContain('aria-label="Tools：共 1 個"');
    expect(tags).toContain('aria-label="移除「D1」"');
    expect(tags).toContain('placeholder="輸入後按 Enter"');
  });

  it("offers Chinese term pickers", () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () => (
          <>
            <TermSelect name="primaryCategoryId" label="Category" terms={[]} />
            <TermMultiSelect
              name="tools"
              label="Tools"
              terms={[]}
              vocabulary="tool"
            />
          </>
        ),
      },
    ]);
    const html = renderToStaticMarkup(<Stub />);
    expect(html).toMatch(/<option value=""[^>]*>無<\/option>/);
    expect(html).toContain(">新增分類或標籤<");
  });
});

describe("publication", () => {
  it("offers state-appropriate actions", () => {
    const draft = render(<PublicationPanel meta={meta} />);
    expect(draft).toContain('aria-label="發布狀態"');
    expect(draft).toContain(">草稿<");
    expect(draft).toContain(">發布<");
    expect(draft).toContain(">封存<");
    expect(draft).toContain(">建立副本<");
    expect(draft).toContain(">危險操作<");
    expect(draft).toContain("永久刪除…");
    expect(draft).toContain("要永久刪除嗎？");
    expect(draft).toContain(">取消<");
    expect(draft).toContain("輸入網址代稱以確認");
    expect(draft).toMatch(/<button[^>]*disabled[^>]*>永久刪除</);
    const noSlug = render(<PublicationPanel meta={{ ...meta, slug: null }} />);
    expect(noSlug).toContain("輸入 DELETE 以確認");

    const changed = render(
      <PublicationPanel
        meta={{
          ...meta,
          status: "published",
          hasUnpublishedChanges: true,
          publishedAt: "2026-09-24T14:02:00Z",
        }}
      />,
    );
    // 14:02 UTC is 22:02 in Taipei: the stamp is Taipei time, with no "UTC".
    expect(changed).toContain(
      'class="studio-publication__stamp">2026/09/24 下午 10:02</span>',
    );
    expect(changed).toContain(">有變更<");
    expect(changed).toContain(">發布變更<");
    expect(changed).toContain(">還原為已發布版本<");
    expect(changed).toContain(">取消發布<");
    expect(changed).not.toContain("永久刪除");

    const live = render(
      <PublicationPanel
        meta={{ ...meta, status: "published", publishedAt: meta.updatedAt }}
        liveUrls={{ zh: "/zh/works/a", en: "/en/works/a" }}
        previewUrl="/studio/preview/projects/p1"
      />,
    );
    expect(live).toContain("查看正式網站：");
    expect(live).toContain(
      'href="/zh/works/a" target="_blank" rel="noopener">中文<',
    );
    expect(live).toContain(
      'href="/en/works/a" target="_blank" rel="noopener">英文<',
    );
    expect(live).toContain(">預覽<");

    const archived = render(
      <PublicationPanel meta={{ ...meta, status: "archived" }} />,
    );
    expect(archived).toContain(">還原為草稿<");
  });

  it("names the pending publish and counts its blocking issues", () => {
    const html = render(
      <PublicationPanel
        meta={meta}
        pendingIntent="publish"
        issues={[
          {
            field: "title",
            code: "required_locale",
            severity: "error",
            message: "英文標題為必填。",
            locale: "en",
          },
          {
            field: "year",
            code: "required",
            severity: "error",
            message: "年份為必填。",
          },
        ]}
      />,
    );
    expect(html).toContain(">發布中…<");
    expect(html).toContain(">2 個問題<");
  });

  it("explains why TODO_CONTENT rows cannot be published", () => {
    const html = render(
      <PublicationPanel meta={{ ...meta, todoContent: true }} />,
    );
    expect(html).toContain(
      "這是預先填入的示範內容。請替換文字，再清除 TODO_CONTENT 標記。",
    );
    expect(html).toContain("這是正式內容");
    expect(html).toContain("儲存時會清除 TODO_CONTENT 標記。");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>發布</);
  });

  it("never offers archive or delete for commission services", () => {
    const html = render(
      <PublicationPanel
        meta={{
          ...meta,
          type: "service",
          status: "published",
          commissionServiceId: "full_mix",
        }}
      />,
    );
    expect(html).not.toContain(">封存<");
    expect(html).not.toContain("永久刪除");
    expect(html).toContain("這項服務已連結委託流程");
  });

  it("lists blocking issues before warnings", () => {
    const html = render(
      <ValidationChecklist
        issues={[
          {
            field: "story.reflection",
            code: "one_locale_only",
            severity: "warning",
            message: "心得只有中文版本，不會顯示在英文頁面。",
            locale: "en",
          },
          {
            field: "title",
            code: "required_locale",
            severity: "error",
            message: "英文標題為必填。",
            locale: "en",
          },
        ]}
      />,
    );
    expect(html).toContain("1 個問題阻擋發布 · 1 個警告");
    expect(html).toContain(">阻擋</span>英文標題為必填。");
    expect(html).toContain(">警告</span>心得只有中文版本");
    expect(html.indexOf("英文標題為必填")).toBeLessThan(
      html.indexOf("心得只有中文版本"),
    );
    expect(render(<ValidationChecklist issues={[]} />)).toContain(
      "可以發布：沒有缺漏。",
    );
    expect(
      render(
        <ValidationChecklist
          issues={[
            {
              field: "role",
              code: "one_locale_only",
              severity: "warning",
              message: "角色只有中文版本，不會顯示在英文頁面。",
              locale: "en",
            },
          ]}
        />,
      ),
    ).toContain("沒有阻擋發布的問題 · 1 個警告");
  });
});

describe("lists and preview", () => {
  it("shows empty states that invite the next action", () => {
    expect(
      render(
        <EmptyState
          title="No projects yet"
          action={<a href="/studio/projects/new">New project</a>}
        />,
      ),
    ).toContain("No projects yet");
    const list = render(
      <RowList
        label="Projects"
        rows={[]}
        empty={<EmptyState title="No results for “x”" />}
        renderRow={() => null}
      />,
    );
    expect(list).toContain("No results for");
  });

  it("labels order controls with the row and position", () => {
    const html = render(
      <OrderControls
        label="Signal Garden"
        index={2}
        total={12}
        onMove={() => {}}
      />,
    );
    expect(html).toContain(
      'aria-label="調整順序：Signal Garden，第 3 個，共 12 個"',
    );
    expect(html).toContain(">上移<");
    expect(html).toContain(">下移<");
  });

  it("filters lists in Chinese and names untitled rows", () => {
    const Stub = createRoutesStub([
      { path: "/", Component: () => <FilterBar label="篩選作品" q="" /> },
    ]);
    const html = renderToStaticMarkup(<Stub />);
    expect(html).toContain('aria-label="篩選作品"');
    expect(html).toContain(">搜尋</label>");
    expect(html).toContain('placeholder="搜尋標題與內容  /"');
    expect(html).toContain(">狀態</legend>");
    for (const label of ["未封存", "草稿", "已發布", "已封存", "全部"]) {
      expect(html).toContain(`<span>${label}</span>`);
    }
    expect(html).toContain(">套用<");
    const row = render(
      <ul>
        <EntryRow href="/studio/projects/p1" title="" status="draft" />
      </ul>,
    );
    expect(row).toContain('class="studio-row__untitled">未命名<');
  });

  it("frames the preview route for the chosen locale", () => {
    const html = render(
      <PreviewPane
        src="/studio/preview/projects/p1"
        title="Signal Garden"
        onHide={() => {}}
      />,
    );
    expect(html).toContain('src="/studio/preview/projects/p1?locale=zh"');
    expect(html).toContain('name="studio-preview"');
    expect(html).toContain('title="預覽：Signal Garden"');
    expect(html).toContain('aria-label="預覽"');
    expect(html).toContain('aria-label="預覽語言"');
    expect(html).toContain('aria-label="預覽寬度"');
    // The toggle previews the public site in both languages.
    expect(html).toMatch(/aria-pressed="true"[^>]*>中文</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>英文</);
    expect(html).toContain(">桌機<");
    expect(html).toContain(">手機<");
    expect(html).toContain(">在新分頁開啟<");
    expect(html).toContain(">隱藏預覽<");
  });

  it("indexes editor sections in Chinese", () => {
    const html = render(
      <EditorLayout
        sections={[{ id: "basic", label: "基本資料", dirty: true, issues: 2 }]}
      >
        <p>form</p>
      </EditorLayout>,
    );
    expect(html).toContain('aria-label="區段"');
    expect(html).toContain(
      'aria-label="基本資料，有尚未儲存的變更，2 個問題阻擋發布"',
    );
    expect(html).not.toContain("visually-hidden");
  });
});
