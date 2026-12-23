import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { BrandSettingsForm } from "../../app/components/studio/settings/brand-form";
import { SettingsIndex } from "../../app/components/studio/settings/settings-index";
import { SiteSettingsForm } from "../../app/components/studio/settings/site-form";
import { TaxonomyManager } from "../../app/components/studio/settings/taxonomy-manager";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import {
  type BrandSettings,
  DEFAULT_BRAND_SETTINGS,
} from "../../app/lib/cms/schemas/brand-settings";
import { DEFAULT_SITE_SETTINGS } from "../../app/lib/cms/schemas/site-settings";

function render(element: React.ReactNode, path = "/studio/settings/brand") {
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

function brand(overrides: Partial<BrandSettings> = {}) {
  return {
    value: {
      ...structuredClone(DEFAULT_BRAND_SETTINGS),
      contactEmail: "owner@example.com",
      ...overrides,
    },
    revision: 3,
    updatedAt: "2026-09-24T00:00:00Z",
  };
}

describe("BrandSettingsForm", () => {
  it("shows the brand name and saves live", () => {
    const html = render(
      <BrandSettingsForm
        brand={brand()}
        contactNeedsReview={false}
        assets={{}}
        categories={[]}
      />,
    );
    expect(html).toContain("<title>品牌 — KAMEL STUDIO</title>");
    expect(html).toMatch(/href="\/studio\/settings"[^>]*>設定<\/a>/);
    expect(html).toContain('name="brandName"');
    expect(html).toContain('value="Kamel"');
    expect(html).toContain('name="expectedRevision" value="3"');
    expect(html).toContain("儲存後立即上線");
    expect(html).toContain("儲存後會套用到正式網站");
    for (const section of [
      "品牌識別",
      "主視覺",
      "關於",
      "能力範圍",
      "聯絡",
      "素材",
      "審閱",
    ]) {
      expect(html).toContain(`<span>${section}</span>`);
    }
    expect(html).toContain("品牌名稱");
    expect(html).toContain("網站唯一的公開身分。儲存時會拒絕個人姓名。");
    expect(html).toContain("主要按鈕連結");
    expect(html).toContain(
      "網站路徑（例如 /commission，語言會自動加上）或 https:// 開頭的網址。",
    );
    expect(html).toContain("聯絡信箱");
    expect(html).toContain("網站圖示");
  });

  it("notes a personal name in the contact email without changing it", () => {
    const html = render(
      <BrandSettingsForm
        brand={brand()}
        contactNeedsReview
        assets={{}}
        categories={[]}
      />,
    );
    expect(html).toContain('value="owner@example.com"');
    expect(html).toContain("這個信箱包含個人姓名，但公開品牌只有 Kamel。");
    expect(html).toContain("kamelkyp.com");
    expect(html).toContain('value="confirm-contact-email"');
    expect(html).toContain("確認這個信箱");
    expect(html).toContain('id="contact"');
  });

  it("drops the note and the confirm button when the address is fine and confirmed", () => {
    const html = render(
      <BrandSettingsForm
        brand={brand({ contactEmailConfirmedAt: "2026-09-24T10:00:00Z" })}
        contactNeedsReview={false}
        assets={{}}
        categories={[]}
      />,
    );
    expect(html).not.toContain("包含個人姓名");
    expect(html).not.toContain('value="confirm-contact-email"');
    expect(html).toContain("已確認 2026/09/24");
  });

  it("asks to review the copy migrated from the redesign", () => {
    const html = render(
      <BrandSettingsForm
        brand={brand()}
        contactNeedsReview={false}
        assets={{}}
        categories={[]}
      />,
    );
    expect(html).toContain('value="acknowledge-redesign-copy"');
    expect(html).toContain('id="review"');
    expect(html).toContain("標記文案為已審閱");
    expect(html).toContain("關於（中文）");
    expect(html).toContain("關於（英文）");
  });

  it("stamps reviewed copy with its date", () => {
    const html = render(
      <BrandSettingsForm
        brand={brand({ redesignCopyAcknowledgedAt: "2026-09-24T10:00:00Z" })}
        contactNeedsReview={false}
        assets={{}}
        categories={[]}
      />,
    );
    expect(html).toContain("文案已審閱 2026/09/24");
  });
});

describe("SiteSettingsForm", () => {
  it("covers SEO images, contact, navigation, footer, availability and homepage", () => {
    const html = render(
      <SiteSettingsForm
        site={{
          value: {
            ...structuredClone(DEFAULT_SITE_SETTINGS),
            serviceAreas: (["mixing", "song_transition"] as const).map(
              (key) => ({
                key,
                name: { zh: "", en: "" },
                summary: { zh: "", en: "" },
                linkLabel: { zh: "", en: "" },
              }),
            ),
          },
          revision: 1,
          updatedAt: "2026-09-24T00:00:00Z",
        }}
        contactEmail="owner@example.com"
        assets={{}}
      />,
      "/studio/settings/site",
    );
    expect(html).toContain("<title>網站設定 — KAMEL STUDIO</title>");
    expect(html).toContain("OpenGraph 圖片");
    expect(html).toContain('name="ogImageId"');
    expect(html).toContain("預設社群分享圖片");
    expect(html).toContain('name="defaultSocialImageId"');
    expect(html).toContain("<span>SEO</span>");
    expect(html).toContain("<span>服務頁面</span>");
    expect(html).toContain("網站標題");
    expect(html).toContain(">搜尋結果預設顯示的說明。</p>");
    expect(html).not.toContain("meta description");
    expect(html).toContain('aria-label="導覽項目（依順序）"');
    expect(html).toContain("將作品上移");
    expect(html).toContain("將文章下移");
    expect(html).toContain("版權聲明");
    expect(html).toContain("顯示為：");
    expect(html).toContain("混音領域");
    expect(html).toContain("歌曲銜接領域");
    expect(html).toContain("owner@example.com");
    expect(html).toContain('href="/studio/settings/brand#contact"');
    expect(html).toContain('name="navigation.items.0.key"');
    expect(html).toContain('name="footerMessage.zh"');
    expect(html).toContain('name="copyright.en"');
    expect(html).toContain('name="availability.status"');
    expect(html).toContain('name="homepage.sections.showreel:bool"');
    expect(html).toContain('name="homepage.featuredProjectCount:number"');
    expect(html).toContain('name="homepage.writingCount:number"');
    expect(html).toContain('name="homepage.recognitionCount:number"');
  });
});

describe("SettingsIndex", () => {
  it("links the four settings screens", () => {
    const html = render(<SettingsIndex />, "/studio/settings");
    expect(html).toContain("<title>設定 — KAMEL STUDIO</title>");
    expect(html).toContain('aria-label="設定頁面"');
    expect(html).toContain("設定儲存後立即套用到正式網站，沒有草稿階段。");
    for (const [href, title] of [
      ["/studio/settings/brand", "品牌"],
      ["/studio/settings/site", "網站設定"],
      ["/studio/settings/taxonomies", "分類與標籤"],
      ["/studio/settings/footer", "頁尾"],
    ]) {
      expect(html).toContain(`href="${href}"`);
      expect(html).toContain(`studio-settings-index__title">${title}</span>`);
    }
  });
});

describe("TaxonomyManager", () => {
  it("lists terms with usage and only offers delete for unused ones", () => {
    const html = render(
      <TaxonomyManager
        vocabulary="service_group"
        vocabularies={[
          { key: "project_category", label: "Project categories" },
          { key: "service_group", label: "Service groups" },
        ]}
        terms={[
          {
            id: "term-service_group-mixing",
            vocabulary: "service_group",
            slug: "mixing",
            label: { zh: "混音", en: "Mixing" },
            data: { area: "mixing" },
            sortOrder: 10,
            archivedAt: null,
            usage: 3,
          },
          {
            id: "term-service_group-new",
            vocabulary: "service_group",
            slug: "new",
            label: { zh: "新", en: "New" },
            data: { area: "software" },
            sortOrder: 20,
            archivedAt: null,
            usage: 0,
          },
        ]}
      />,
      "/studio/settings/taxonomies",
    );
    expect(html).toContain("<title>分類與標籤 — KAMEL STUDIO</title>");
    expect(html).toContain("3 個項目使用中");
    expect(html).toContain("未使用");
    expect(html.match(/>刪除</g)?.length).toBe(1);
    expect(html).not.toMatch(/>Delete</);
    expect(html).toContain(
      'href="/studio/settings/taxonomies?vocabulary=project_category"',
    );
    expect(html).toContain('name="data.area"');
    expect(html).toContain("服務領域");
    expect(html).toContain(">混音頁面（/mixing）</option>");
    expect(html).toContain('aria-label="新增分類或標籤"');
    expect(html).toContain('placeholder="依英文名稱自動產生"');
    expect(html).toContain(">網址代稱</span>");
    expect(html).toContain('aria-label="分類清單"');
    expect(html).toContain("使用中的分類或標籤請封存；只有未使用的才能刪除。");
  });
});
