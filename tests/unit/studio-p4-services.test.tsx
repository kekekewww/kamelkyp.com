import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { PriceFields } from "../../app/components/studio/services/price-fields";
import { ServiceEditor } from "../../app/components/studio/services/service-editor";
import { ServiceList } from "../../app/components/studio/services/service-list";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import type { ServiceContent } from "../../app/lib/cms/schemas/service";
import type { Term } from "../../app/lib/cms/schemas/taxonomy";
import type { EntityMeta } from "../../app/lib/cms/types";

function renderInRouter(element: React.ReactNode, path = "/") {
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

const groups: Term[] = [
  {
    id: "term-service_group-mixing",
    vocabulary: "service_group",
    slug: "mixing",
    label: { zh: "混音", en: "Mixing" },
    data: { area: "mixing" },
    sortOrder: 10,
    archivedAt: null,
  },
  {
    id: "term-service_group-software-development",
    vocabulary: "service_group",
    slug: "software-development",
    label: { zh: "軟體開發", en: "Software Development" },
    data: { area: "software" },
    sortOrder: 40,
    archivedAt: null,
  },
];

const empty = { zh: "", en: "" };

function content(overrides: Partial<ServiceContent> = {}): ServiceContent {
  return {
    slug: "sound-design",
    groupTermId: "term-service_group-software-development",
    commissionServiceId: null,
    name: { zh: "聲音設計", en: "Sound Design" },
    shortDescription: empty,
    description: empty,
    priceMode: "custom_quote",
    priceAmount: null,
    currency: null,
    turnaround: empty,
    revisions: empty,
    deliverables: [],
    requirements: [],
    process: [],
    faq: [],
    inquirySubject: empty,
    ...overrides,
  };
}

function meta(overrides: Partial<EntityMeta> = {}): EntityMeta {
  return {
    id: "svc-1",
    type: "service",
    status: "draft",
    todoContent: false,
    featured: false,
    featuredOrder: null,
    sortOrder: 0,
    revision: 2,
    publishedRevision: null,
    hasUnpublishedChanges: false,
    slug: "sound-design",
    publishedSlug: null,
    commissionServiceId: null,
    createdAt: "2026-09-24T00:00:00Z",
    updatedAt: "2026-09-24T00:00:00Z",
    publishedAt: null,
    firstPublishedAt: null,
    archivedAt: null,
    ...overrides,
  };
}

describe("PriceFields", () => {
  it("shows a commission price read-only with a pointer to Pricing", () => {
    const html = renderInRouter(
      <PriceFields
        commissionLinked
        commissionServiceId="full_mix"
        livePrice={{ baseTwd: 4321, versionId: "v-test" }}
        defaultMode="starting_from"
        defaultAmount={null}
        defaultCurrency={null}
      />,
    );
    expect(html).toContain("NT$4,321");
    expect(html).toContain("v-test");
    expect(html).toContain('href="/studio/services/pricing/full_mix"');
    expect(html).toContain("到「價格」頁修改");
    expect(html).toContain("網站上顯示的價格");
    expect(html).toContain("NT$4,321 起");
    expect(html).toContain("與委託表單報價使用的規則相同。");
    expect(html).not.toContain('name="priceAmount:number"');
    expect(html).not.toContain('name="priceMode"');
  });

  it("says so when a commission service has no active price", () => {
    const html = renderInRouter(
      <PriceFields
        commissionLinked
        livePrice={null}
        defaultMode="starting_from"
        defaultAmount={null}
        defaultCurrency={null}
      />,
    );
    expect(html).toContain("沒有生效中的價格");
    expect(html).toContain("發布價格版本後，訪客才能開始委託。");
  });

  it("asks for no number in custom quote mode", () => {
    const html = renderInRouter(
      <PriceFields
        commissionLinked={false}
        livePrice={null}
        defaultMode="custom_quote"
        defaultAmount={null}
        defaultCurrency={null}
      />,
    );
    expect(html).toMatch(
      /<input[^>]*(checked=""[^>]*value="custom_quote"|value="custom_quote"[^>]*checked="")/,
    );
    expect(html).not.toContain('name="priceAmount:number"');
    expect(html).toContain("不顯示數字");
    expect(html).toContain("定價方式");
    expect(html).toContain("發布前必填");
    expect(html).toContain(
      "不一定要填數字。沒有確定的價格時，請選擇「客製報價」或「聯絡洽詢」。",
    );
  });

  it("offers an amount and currency for fixed prices, without a sample number", () => {
    const html = renderInRouter(
      <PriceFields
        commissionLinked={false}
        livePrice={null}
        defaultMode="fixed"
        defaultAmount={null}
        defaultCurrency={null}
      />,
    );
    expect(html).toContain('name="priceAmount:number"');
    expect(html).toContain('name="currency"');
    expect(html).not.toMatch(/placeholder="[^"]*\d/);
    expect(html).toContain(">價格<");
    expect(html).toContain(">幣別<");
    expect(html).toContain(">選擇…<");
  });
});

describe("ServiceEditor", () => {
  it("renders the grouped editor with the publication panel", () => {
    const html = renderInRouter(
      <ServiceEditor
        data={{
          meta: meta(),
          content: content(),
          published: null,
          issues: [
            {
              field: "description",
              code: "required_locale",
              locale: "en",
              severity: "error",
              message: "英文說明為必填。",
            },
          ],
          groups,
          livePrice: null,
        }}
      />,
      "/studio/services/svc-1",
    );
    for (const section of ["基本資料", "價格", "詳細資料", "發布"]) {
      expect(html).toContain(`<span>${section}</span>`);
    }
    expect(html).toContain("Sound Design");
    expect(html).toContain("英文說明為必填。");
    expect(html).toContain('name="expectedRevision" value="2"');
    expect(html).toContain("已儲存 ");
    expect(html).toContain(">服務</a>");
    expect(html).toContain('aria-label="服務"');
    expect(html).toContain('title="預覽：聲音設計"');
    expect(html).toContain("群組在「設定 → 分類與標籤」管理。");
    for (const label of [
      "交件時間",
      "修改次數",
      "交付內容",
      "需要準備",
      "流程",
      "常見問題",
      "洽詢信件主旨",
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain(">新增步驟<");
    expect(html).toContain(">新增問題<");
    expect(html).toContain("未列入主頁重點。");
    expect(html).toContain(">列為主頁重點<");
    expect(html).toContain(
      'studio-kit-footer__state" aria-hidden="true">已儲存<',
    );
  });

  it("locks the slug and hides archive for commission services", () => {
    const html = renderInRouter(
      <ServiceEditor
        data={{
          meta: meta({
            commissionServiceId: "full_mix",
            status: "published",
            publishedRevision: 2,
            publishedAt: "2026-09-24T00:00:00Z",
          }),
          content: content({
            commissionServiceId: "full_mix",
            groupTermId: "term-service_group-mixing",
            priceMode: "starting_from",
          }),
          published: content(),
          issues: [],
          groups,
          livePrice: { baseTwd: 4321, versionId: "v-test" },
        }}
      />,
      "/studio/services/svc-1",
    );
    expect(html).toContain("委託服務的網址代稱固定，無法更改。");
    expect(html).not.toContain('value="archive"');
    expect(html).toContain("NT$4,321");
    expect(html).toContain('href="/en/mixing/full"');
  });
});

describe("ServiceList", () => {
  it("groups rows, shows live prices and offers a new service", () => {
    const html = renderInRouter(
      <ServiceList
        now="2026-09-25T10:00:00Z"
        groups={groups}
        filters={{ q: "", status: "active", groupTermId: "" }}
        rows={[
          {
            id: "svc-full_mix",
            slug: "full-mix",
            name: { zh: "完整混音", en: "Full Mix" },
            status: "published",
            todoContent: false,
            featured: true,
            featuredOrder: 10,
            sortOrder: 10,
            groupTermId: "term-service_group-mixing",
            commissionServiceId: "full_mix",
            priceMode: "starting_from",
            priceAmount: null,
            currency: null,
            livePrice: { baseTwd: 4321, versionId: "v-test" },
            hasUnpublishedChanges: false,
            updatedAt: "2026-09-25T09:00:00Z",
          },
          {
            id: "svc-web",
            slug: "web",
            name: { zh: "網站", en: "Websites" },
            status: "draft",
            todoContent: false,
            featured: false,
            featuredOrder: null,
            sortOrder: 20,
            groupTermId: "term-service_group-software-development",
            commissionServiceId: null,
            priceMode: "custom_quote",
            priceAmount: null,
            currency: null,
            livePrice: null,
            hasUnpublishedChanges: false,
            updatedAt: "2026-09-20T09:00:00Z",
          },
        ]}
      />,
      "/studio/services",
    );
    expect(html).toContain(
      '<h2 class="studio-service-group__title">混音 · Mixing</h2>',
    );
    expect(html).toContain("軟體開發 · Software Development");
    expect(html).toContain("NT$4,321 起");
    expect(html).toContain("客製報價");
    expect(html).toContain('href="/studio/services/new"');
    expect(html).toContain('href="/studio/services/svc-web"');
    expect(html).toContain("1 小時前");
    expect(html).toContain("服務 — KAMEL STUDIO");
    expect(html).toContain(">共 2 項服務<");
    expect(html).toContain(">新增服務<");
    expect(html).toContain(">委託<");
    expect(html).toContain("列在 /mixing");
    // Studio lists name an entry zh first (studioLabel).
    expect(html).toContain('aria-label="「完整混音」的操作"');
    expect(html).toContain(">所有群組<");
    expect(html).toContain(
      "委託服務的價格來自「價格」頁，這裡只能查看。用拖曳把手調整群組內的順序。",
    );
  });

  it("invites the first service when there are none", () => {
    const html = renderInRouter(
      <ServiceList
        now="2026-09-25T10:00:00Z"
        groups={groups}
        filters={{ q: "", status: "active", groupTermId: "" }}
        rows={[]}
      />,
      "/studio/services",
    );
    expect(html).toContain("還沒有服務");
    expect(html).toContain("先輸入名稱和群組來新增服務，價格之後再設定。");
  });
});
