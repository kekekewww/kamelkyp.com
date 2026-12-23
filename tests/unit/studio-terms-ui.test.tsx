/**
 * Studio → Terms screens (wp2 §4.9, §6.1): static markup only. Dirty
 * tracking, backup restore and dialogs need a DOM and are covered by the
 * Studio e2e (`tests/e2e-studio/wp2-pricing-terms.spec.ts`).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { TermEditor } from "../../app/components/studio/terms/term-editor";
import { TermsIndex } from "../../app/components/studio/terms/terms-index";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import type {
  TermEditorData,
  TermLocaleState,
  TermsIndexData,
  TermVersionSummary,
} from "../../app/lib/cms/repositories/terms.server";
import { TERM_OUTLINE } from "../../app/lib/commission/term-outline";

function render(element: React.ReactNode, path = "/") {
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

const NOW = "2026-10-13T10:00:00.000Z";
const EMPTY: TermLocaleState = {
  live: null,
  liveEffective: false,
  draft: null,
};

function indexData(): TermsIndexData {
  const documents: TermsIndexData["documents"] = [
    {
      id: "common",
      kind: "common",
      serviceId: null,
      label: "通用委託條款",
      publicPath: "/terms",
      locales: {
        zh: {
          live: {
            id: "v-common-zh-1",
            versionNumber: 1,
            createdAt: "2026-10-13T09:00:00.000Z",
            effectiveFrom: "2026-10-13T10:02:00.000Z",
            clauseCount: 17,
            live: true,
          },
          liveEffective: true,
          draft: {
            revision: 2,
            updatedAt: "2026-10-13T06:02:00.000Z",
            baseVersionId: "v-common-zh-1",
            clauseCount: 18,
          },
        },
        en: EMPTY,
      },
    },
    {
      id: "privacy",
      kind: "privacy",
      serviceId: null,
      label: "隱私說明",
      publicPath: "/privacy",
      locales: {
        zh: EMPTY,
        en: {
          live: {
            id: "v-privacy-en-1",
            versionNumber: 1,
            createdAt: "2026-10-13T09:00:00.000Z",
            effectiveFrom: "2027-01-01T00:00:00.000Z",
            clauseCount: 4,
            live: true,
          },
          liveEffective: false,
          draft: null,
        },
      },
    },
  ];
  return {
    documents,
    readiness: [
      {
        serviceId: "full_mix",
        serviceStatus: "published",
        price: { versionId: "full-2026-08-10", baseTwd: 8000 },
        terms: {
          zh: { ready: false, missing: ["privacy", "full-mix"] },
          en: { ready: false, missing: ["common", "privacy", "full-mix"] },
        },
        enabled: true,
        open: { zh: false, en: false },
      },
    ],
    serviceNames: { full_mix: { zh: "完整歌曲混音", en: "Full Song Mixing" } },
    fx: {
      state: "ok",
      rateDate: "2026-10-12",
      rateScaled: 3250000,
      fetchedAt: "2026-10-13T01:15:00.000Z",
    },
    now: NOW,
  };
}

describe("TermsIndex", () => {
  it("shows the document x locale matrix with live, draft and not-published words", () => {
    const html = render(<TermsIndex data={indexData()} />);
    expect(html).toContain("<title>條款 — KAMEL STUDIO</title>");
    expect(html).toContain("已發布的版本不會再變更：編輯會建立草稿");
    expect(html).toContain("v1 · 2026/10/13 下午 6:02 起生效");
    expect(html).toContain("草稿 · 編輯於 2026/10/13 下午 2:02");
    expect(html).toContain("尚未發布");
    expect(html).toContain("尚未生效（2027/01/01 上午 8:00）");
    expect(html).toContain('href="/studio/services/terms/common/zh"');
    expect(html).toContain('href="/studio/services/terms/privacy/en"');
    expect(html).toContain(
      'aria-label="通用委託條款（中文）：v1 · 2026/10/13 下午 6:02 起生效，草稿 · 編輯於 2026/10/13 下午 2:02"',
    );
    expect(html).toContain("法律文件");
    expect(html).toContain('<th scope="col">文件</th>');
    expect(html).toContain("委託表單開放狀態");
    expect(html).toContain('<th scope="row">完整歌曲混音</th>');
    expect(html).toContain("缺少條款：隱私說明（中文）、服務條款（中文）");
    expect(html).not.toContain("USD 價格無法使用");
  });

  it("states a stale FX rate on open English cells, as Pricing does", () => {
    const data = indexData();
    const item = data.readiness[0];
    if (!item) throw new Error("no readiness row");
    data.readiness[0] = {
      ...item,
      terms: { ...item.terms, en: { ready: true, missing: [] } },
      open: { zh: false, en: true },
    };
    data.fx = { ...data.fx, state: "stale" };
    const html = render(<TermsIndex data={data} />);
    expect(html).toMatch(
      /開放中<\/span><span[^>]*> · USD 價格無法使用（匯率已過期）：無法送出英文委託/,
    );
  });
});

const LIVE: TermVersionSummary = {
  id: "v-common-zh-1",
  versionNumber: 1,
  createdAt: "2026-10-12T09:00:00.000Z",
  effectiveFrom: "2026-10-12T10:00:00.000Z",
  clauseCount: 1,
  live: true,
  clauses: [{ key: "deposit", title: "訂金", text: "示範條文。" }],
};

function editorData(
  locale: "zh" | "en",
  overrides: Partial<TermEditorData> = {},
): TermEditorData {
  return {
    document: {
      id: "common",
      kind: "common",
      serviceId: null,
      label: "通用委託條款",
      publicPath: "/terms",
    },
    locale,
    otherLocale: locale === "zh" ? "en" : "zh",
    live: LIVE,
    liveEffective: true,
    draft: null,
    otherLocaleKeys: ["deposit", "final_payment"],
    history: [LIVE],
    issues: [],
    diff: null,
    expected: TERM_OUTLINE.common,
    activeAmounts: null,
    now: NOW,
    ...overrides,
  };
}

describe("TermEditor", () => {
  it("renders the ZH editor with language-tagged clause inputs and the legal gate", () => {
    const html = render(<TermEditor data={editorData("zh")} />);
    expect(html).toContain("<title>通用委託條款 · 中文 — KAMEL STUDIO</title>");
    expect(html).toMatch(/name="clauses\.0\.key"/);
    expect(html).toMatch(
      /lang="zh-Hant"[^>]*name="clauses\.0\.title"|name="clauses\.0\.title"[^>]*lang="zh-Hant"/,
    );
    expect(html).toMatch(
      /name="clauses\.0\.text"[^>]*lang="zh-Hant"|lang="zh-Hant"[^>]*name="clauses\.0\.text"/,
    );
    expect(html).toContain('value="訂金"');
    // Legal review: present, never pre-checked, with the disclaimer.
    expect(html).toMatch(/<input[^>]*name="legalReviewConfirmed"[^>]*>/);
    expect(html).not.toMatch(
      /<input[^>]*name="legalReviewConfirmed"[^>]*checked/,
    );
    expect(html).toContain("已由合格的法律專業人士審閱此版本。");
    expect(html).toContain("這項確認不能取代專業的法律意見。");
    expect(html).toContain("發布中文版");
    expect(html).toContain("預覽變更");
    expect(html).toMatch(/name="locale"[^>]*value="zh"/);
    expect(html).toContain("已上線 v1");
    expect(html).toContain("切換到英文版");
    expect(html).toContain('href="/studio/services/terms/common/en"');
    expect(html).toContain("將第 1 條上移");
    expect(html).not.toMatch(/第 \d+ 條條文/);
    expect(html).toContain("新增條文");
    // Expected outline with topics.
    expect(html).toContain("應有的條文");
    expect(html).toContain("<code>payment_methods</code> 付款方式");
    expect(html).toMatch(/<code>deposit<\/code> 訂金與開工<span[^>]*>已有</);
    expect(html).toMatch(/<code>final_payment<\/code> 尾款<span[^>]*>缺少</);
    // History with the LIVE marker.
    expect(html).toContain("歷史紀錄");
    expect(html).toMatch(/v1[\s\S]*已上線/);
    expect(html).toMatch(/發布於 [^<]+ · 共 1 條</);
    expect(html).toMatch(
      /aria-label="以此版本為起點（v1）"[^>]*>以此版本為起點<\/button>/,
    );
  });

  it("names the blocking issues on the Publish button", () => {
    const html = render(
      <TermEditor
        data={editorData("zh", {
          issues: [
            {
              field: "clauses",
              code: "unchanged",
              severity: "error",
              message: "沒有可發布的內容：這與已上線的版本相同。",
            },
          ],
        })}
      />,
    );
    expect(html).toContain("發布 · 1 個問題");
    expect(html).not.toContain("發布中文版");
    expect(html).toContain("沒有可發布的內容：這與已上線的版本相同。");
  });

  it("tags EN clause inputs, offers start-over options without fixture text, and shows a draft", () => {
    const html = render(
      <TermEditor
        data={editorData("en", {
          live: null,
          history: [],
          liveEffective: false,
          draft: {
            clauses: [{ key: "scope", title: "Scope", text: "Draft text." }],
            revision: 3,
            updatedAt: "2026-10-13T09:30:00.000Z",
            baseVersionId: null,
          },
          diff: { added: ["scope"], removed: [], changed: [], unchanged: 0 },
          issues: [],
        })}
      />,
    );
    expect(html).toMatch(
      /name="clauses\.0\.title"[^>]*lang="en"|lang="en"[^>]*name="clauses\.0\.title"/,
    );
    expect(html).toMatch(/studio-term-status">尚未發布</);
    expect(html).toMatch(/studio-flag--changes">草稿</);
    expect(html).toMatch(/name="expectedRevision"[^>]*value="3"/);
    expect(html).toContain("修改 0 條 · 新增 1 條 · 移除 0 條");
    expect(html).toContain("尚未發布。發布後會建立 v1。");
    expect(html).toContain("發布英文版");
    expect(html).toMatch(/name="locale"[^>]*value="en"/);
    expect(html).toContain("從空白開始");
    expect(html).toContain("從中文版複製條文代號（標題與內文留空）");
    expect(html).toContain("從應有的條文大綱開始（只有代號）");
    expect(html).toContain("捨棄草稿");
    // The e2e fixture text is never offered as a starting point (the outline
    // topics are Studio labels, never clause values).
    expect(html).not.toContain("接受銀行匯款或 PayPal");
    expect(html).not.toContain('value="付款方式"');
  });
});
