import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { StudioHome } from "../../app/components/studio/home/studio-home";
import { HomepageControl } from "../../app/components/studio/homepage/homepage-control";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import type { HomepageModel } from "../../app/lib/cms/repositories/homepage.server";
import type { StudioHomeModel } from "../../app/lib/cms/repositories/studio-home.server";
import { DEFAULT_BRAND_SETTINGS } from "../../app/lib/cms/schemas/brand-settings";
import { DEFAULT_SITE_SETTINGS } from "../../app/lib/cms/schemas/site-settings";

function render(element: React.ReactNode, path: string) {
  const Stub = createRoutesStub([
    {
      path,
      Component: () => (
        <StudioSessionProvider
          initial={{ csrfToken: "csrf", csrfExpiresAt: "", ownerEmail: "o" }}
        >
          <ToastProvider>{element}</ToastProvider>
        </StudioSessionProvider>
      ),
    },
  ]);
  return renderToStaticMarkup(<Stub initialEntries={[path]} />);
}

const count = (
  type: StudioHomeModel["counts"][number]["type"],
  label: string,
) => ({
  type,
  label,
  href: `/studio/${type === "project" ? "projects" : type}`,
  published: 2,
  draft: 3,
  archived: 0,
  todo: 1,
});

function homeModel(overrides: Partial<StudioHomeModel> = {}): StudioHomeModel {
  return {
    now: "2026-09-25T10:00:00.000Z",
    counts: [count("project", "Projects"), count("music", "Music")],
    recent: [
      {
        kind: "project",
        id: "p1",
        label: "Signal Garden",
        status: "draft",
        updatedAt: "2026-09-25T09:30:00.000Z",
        href: "/studio/projects/p1",
      },
      {
        kind: "settings",
        id: "brand",
        label: "Brand settings",
        status: null,
        updatedAt: "2026-09-24T09:00:00.000Z",
        href: "/studio/settings/brand",
      },
    ],
    attention: [
      {
        key: "contact-email",
        severity: "high",
        title: "Review the public contact email",
        detail: "Confirm the address or change it.",
        href: "/studio/settings/brand#contact",
        action: "Open brand settings",
      },
      {
        key: "todo:project",
        severity: "low",
        title: "6 projects still sample content",
        href: "/studio/projects?status=draft",
        action: "Open drafts",
        count: 6,
      },
    ],
    homepage: {
      showreel: { id: "t1", label: "Reel", status: "published" },
      featuredProjects: [
        { id: "p1", label: "Signal Garden", status: "published" },
        { id: "p2", label: "Tide Engine", status: "draft" },
      ],
      featuredProjectLimit: 4,
      featuredCounts: { music: 1, recognition: 0, writing: 2, service: 3 },
      sections: { visible: ["showreel", "selectedWork"], hidden: ["writing"] },
    },
    commissions: {
      pendingReview: 2,
      awaitingDeposit: 1,
      inProduction: 0,
      studentReviews: 0,
      cleanupDue: 0,
    },
    ...overrides,
  };
}

describe("StudioHome", () => {
  it("is titled 總覽 and offers the seven quick actions", () => {
    const html = render(<StudioHome model={homeModel()} />, "/studio");
    expect(html).toContain("<title>總覽 — KAMEL STUDIO</title>");
    expect(html).toMatch(/<h1[^>]*>總覽<\/h1>/);
    expect(html).toContain('aria-label="快速操作"');
    const actions: Array<[string, string]> = [
      ["新增作品", "/studio/projects/new"],
      ["新增音樂", "/studio/music/new"],
      ["新增獲獎與肯定", "/studio/recognition/new"],
      ["新增文章", "/studio/writing/new"],
      ["上傳媒體", "/studio/media"],
      ["編輯主頁", "/studio/homepage"],
      ["預覽網站", "/studio/preview/home?drafts=1"],
    ];
    for (const [label, href] of actions) {
      expect(html).toContain(label);
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).toContain("（在新分頁開啟）");
  });

  it("lists what needs attention with a link to each fix", () => {
    const html = render(<StudioHome model={homeModel()} />, "/studio");
    expect(html).toContain("待處理");
    expect(html).toContain("Review the public contact email");
    expect(html).toContain('href="/studio/settings/brand#contact"');
    expect(html).toContain("Open drafts");
    // Severity words.
    expect(html).toMatch(/studio-attention__severity">.*?高<\/span>/);
    expect(html).toMatch(/studio-attention__severity">.*?低<\/span>/);
  });

  it("says when nothing needs attention", () => {
    const html = render(
      <StudioHome model={homeModel({ attention: [] })} />,
      "/studio",
    );
    expect(html).toContain(
      "目前沒有待處理的事項。上線的內容都已完整並審閱過。",
    );
  });

  it("shows counts that link to filtered lists, recent changes and the homepage", () => {
    const html = render(<StudioHome model={homeModel()} />, "/studio");
    expect(html).toContain('href="/studio/projects?status=published"');
    expect(html).toContain('href="/studio/projects?status=draft"');
    for (const header of ["類型", "已發布", "草稿", "已封存", "示範內容"]) {
      expect(html).toContain(`<th scope="col">${header}</th>`);
    }
    expect(html).toContain("最近的變更");
    expect(html).toContain('studio-recent__kind">作品</span>');
    expect(html).toContain('studio-recent__kind">設定</span>');
    expect(html).toContain("Signal Garden");
    expect(html).toContain("30 分鐘前");
    expect(html).toContain("Tide Engine");
    expect(html).toContain("尚未上線");
    expect(html).toContain("Reel");
    expect(html).toContain("<dt>精選作品</dt>");
    expect(html).toContain("<dt>其他精選</dt>");
    expect(html).toContain("</span> 首曲目");
    expect(html).toContain("</span> 篇文章");
    expect(html).toContain("</span> 項服務");
    expect(html).toContain("<dt>隱藏的區塊</dt><dd>文章與貼文</dd>");
    expect(html).toContain("編輯主頁");
    expect(html).toContain("<dt>待審閱</dt>");
    expect(html).toContain("<dt>待付訂金</dt>");
    expect(html).toContain("<dt>製作中</dt>");
    expect(html).toContain("開啟委託");
    expect(html).toContain('href="/studio/commissions"');
    expect(html).not.toMatch(/analytics|visitors|page views/i);
  });

  it("names an empty recent list, showreel and featured list in Chinese", () => {
    const html = render(
      <StudioHome
        model={homeModel({
          recent: [],
          homepage: {
            ...homeModel().homepage,
            showreel: null,
            featuredProjects: [],
          },
        })}
      />,
      "/studio",
    );
    expect(html).toContain("還沒有任何編輯。");
    expect(html).toContain("尚未選擇");
    expect(html).toContain("沒有精選作品");
  });

  it("marks a featured project past the homepage limit", () => {
    const html = render(
      <StudioHome
        model={homeModel({
          homepage: {
            ...homeModel().homepage,
            featuredProjects: [
              { id: "p1", label: "Signal Garden", status: "published" },
              { id: "p3", label: "Loom", status: "published" },
            ],
            featuredProjectLimit: 1,
          },
        })}
      />,
      "/studio",
    );
    expect(html).toContain("超過上限（1 個）");
  });
});

function homepageModel(): HomepageModel {
  const entry = (id: string, label: string, status: "draft" | "published") => ({
    id,
    label,
    secondary: null,
    status,
    todoContent: false,
  });
  const group = (type: HomepageModel["featured"]["project"]["type"]) => ({
    type,
    items: [] as ReturnType<typeof entry>[],
    candidates: [] as ReturnType<typeof entry>[],
  });
  return {
    brand: {
      value: structuredClone(DEFAULT_BRAND_SETTINGS),
      revision: 1,
      updatedAt: "2026-09-24T00:00:00Z",
    },
    site: {
      value: structuredClone(DEFAULT_SITE_SETTINGS),
      revision: 2,
      updatedAt: "2026-09-24T00:00:00Z",
    },
    showreel: {
      current: null,
      candidates: [{ ...entry("t1", "Reel", "draft"), playable: true }],
    },
    featured: {
      project: {
        type: "project",
        items: [
          entry("p1", "Signal Garden", "published"),
          entry("p2", "Tide Engine", "draft"),
        ],
        candidates: [entry("p3", "Loom", "draft")],
      },
      music: group("music"),
      recognition: group("recognition"),
      writing: group("writing"),
      service: group("service"),
    },
  };
}

describe("HomepageControl", () => {
  it("is titled 主頁 and renders every curation block with its own save", () => {
    const html = render(
      <HomepageControl model={homepageModel()} />,
      "/studio/homepage",
    );
    expect(html).toContain("<title>主頁 — KAMEL STUDIO</title>");
    expect(html).toContain("預覽主頁");
    expect(html).toContain('value="save-hero"');
    expect(html).toContain('value="save-availability"');
    expect(html).toContain('value="save-sections"');
    expect(html).toContain('value="save-contact"');
    expect(html).toContain('name="heroStatement.zh"');
    expect(html).toContain('name="homepage.sections.showreel:bool"');
    expect(html).toContain('name="homepage.contactBandBody.en"');
    expect(html).toContain("儲存後立即上線");
    for (const form of ["主視覺", "接案狀態", "區塊", "聯絡區塊"]) {
      expect(html).toContain(`aria-label="${form}"`);
      expect(html).toContain(`儲存${form}`);
    }
    expect(html).toContain("<span>聯絡 CTA</span>");
    expect(html).toContain('aria-label="主頁區塊（依頁面順序）"');
    expect(html).toContain("精選作品數量");
    expect(html).toContain("新增角色");
    expect(html).toContain("主要按鈕文字");
    expect(html).toContain("主要按鈕連結");
    expect(html).toContain("顯示第二個按鈕");
    expect(html).toContain(">不顯示</option>");
    expect(html).toContain(">可接新案</option>");
  });

  it("orders featured projects and marks drafts as not live", () => {
    const html = render(
      <HomepageControl model={homepageModel()} />,
      "/studio/homepage",
    );
    expect(html.indexOf("Signal Garden")).toBeLessThan(
      html.indexOf("Tide Engine"),
    );
    expect(html).toContain("發布後才會上線");
    expect(html).toContain("調整順序：Signal Garden，第 1 個，共 2 個");
    expect(html).toMatch(
      /<button[^>]*aria-label="移除「Signal Garden」"[^>]*>移除<\/button>/,
    );
    expect(html).toContain("主頁依這個順序顯示前 4 個已發布的項目。");
    expect(html).toContain("加入作品");
    expect(html).toContain("Loom（草稿，發布後才會上線）");
    expect(html).toContain('id="featured-project"');
    expect(html).toContain("沒有精選音樂。");
    expect(html).toContain("沒有重點服務。");
  });

  it("offers tracks with audio for the showreel", () => {
    const html = render(
      <HomepageControl model={homepageModel()} />,
      "/studio/homepage",
    );
    expect(html).toContain('id="showreel"');
    expect(html).toContain("尚未選擇 Showreel。這個區塊會顯示空的播放器。");
    expect(html).toContain('value="set-showreel"');
    expect(html).toContain("設為 Showreel");
    expect(html).toContain("Reel（草稿）");
    expect(html).toContain("Showreel 不會自動播放。");
  });
});
