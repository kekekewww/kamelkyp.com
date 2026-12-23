/**
 * Studio → Pricing screens (wp2 §4.9, §6.1): static markup only (the unit
 * environment has no DOM). The figures are the seeded price versions, as the
 * loaders would return them on a fresh database.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import { PriceVersionEditor } from "../../app/components/studio/pricing/price-version-editor";
import { PricingIndex } from "../../app/components/studio/pricing/pricing-index";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import type {
  FxStatus,
  PriceEditorData,
  PricingIndexData,
  PricingServiceSummary,
  StudioPriceVersion,
} from "../../app/lib/cms/repositories/pricing.server";
import type { CommissionReadiness } from "../../app/lib/commission/availability.server";
import { EDITABLE_PRICE_FIELDS } from "../../app/lib/pricing/sample-quotes";
import type { ServiceId } from "../../app/lib/services/service-id";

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

const NOW = "2026-10-13T02:00:00.000Z";

const SEEDS: Record<ServiceId, [string, number, number]> = {
  full_mix: ["full-2026-08-10", 8000, 0],
  vocal_mix: ["vocal-2026-08-10", 4000, 0],
  simple_transition: ["simple-2026-08-10", 1000, 200],
  edit_transition: ["edit-2026-08-10", 4000, 800],
};

const NAMES: Record<ServiceId, [string, string]> = {
  full_mix: ["完整歌曲混音", "Full Song Mixing"],
  vocal_mix: ["Vocal 混音", "Vocal Mixing"],
  simple_transition: ["單純歌曲銜接", "Simple Song Transition"],
  edit_transition: ["編輯／剪輯歌曲銜接", "Edited Song Transition"],
};

function seed(serviceId: ServiceId): StudioPriceVersion {
  const [id, baseTwd, perSongAfterFiveTwd] = SEEDS[serviceId];
  return {
    id,
    serviceId,
    baseTwd,
    perSongAfterFiveTwd,
    studentDiscountBps: 3000,
    rushBps: 5000,
    consultationBps: 5000,
    sourcePrepBps: 500,
    effectiveFrom: "2026-08-10T00:00:00Z",
    retiredAt: null,
    publishedAt: null,
    action: null,
    replacesVersionId: null,
    state: "active",
  };
}

function summary(
  serviceId: ServiceId,
  overrides: Partial<PricingServiceSummary> = {},
): PricingServiceSummary {
  const [zh, en] = NAMES[serviceId];
  return {
    serviceId,
    category: serviceId.endsWith("_mix") ? "mixing" : "song_transition",
    name: { zh, en },
    serviceRow: { id: `svc-${serviceId}`, status: "published" },
    active: seed(serviceId),
    next: null,
    livePath:
      serviceId === "full_mix"
        ? "/mixing/full"
        : serviceId === "vocal_mix"
          ? "/mixing/vocal"
          : serviceId === "simple_transition"
            ? "/song-transition/simple"
            : "/song-transition/edit",
    ...overrides,
  };
}

const IDS: ServiceId[] = [
  "full_mix",
  "vocal_mix",
  "simple_transition",
  "edit_transition",
];

function readiness(open: boolean): CommissionReadiness[] {
  return IDS.map((serviceId) => ({
    serviceId,
    serviceStatus: "published",
    price: { versionId: SEEDS[serviceId][0], baseTwd: SEEDS[serviceId][1] },
    terms: {
      zh: open
        ? { ready: true, missing: [] }
        : { ready: false, missing: ["common"] },
      en: { ready: true, missing: [] },
    },
    enabled: true,
    open: { zh: open, en: true },
  }));
}

function indexData(fx: FxStatus, open = false): PricingIndexData {
  return {
    services: IDS.map((id) => summary(id)),
    readiness: readiness(open),
    fx,
    now: NOW,
  };
}

const FX_OK: FxStatus = {
  state: "ok",
  rateDate: "2026-10-12",
  rateScaled: 3250000,
  fetchedAt: "2026-10-13T01:15:00.000Z",
};

describe("PricingIndex", () => {
  it("shows the active seeded prices, rates, readiness and FX with words", () => {
    const html = render(<PricingIndex data={indexData(FX_OK)} />);
    expect(html).toContain("<title>價格 — KAMEL STUDIO</title>");
    expect(html).toContain("NT$8,000");
    expect(html).toContain("NT$4,000");
    expect(html).toContain("NT$1,000，第 6 首起每首價格 NT$200");
    expect(html).toContain("NT$4,000，第 6 首起每首價格 NT$800");
    expect(html).toContain("學生優惠 30% · 急件 50% · 素材整理 5%");
    expect(html).toContain("諮詢 50%");
    expect(html).toContain("2026/08/10 上午 8:00（台北時間）起生效");
    expect(html).toContain("full-2026-08-10");
    expect(html).toContain("沒有已排程的變更");
    // zh name first, the EN name as a secondary line.
    expect(html).toMatch(
      /<h2 class="studio-pricing-row__name" id="pricing-full_mix">完整歌曲混音<\/h2><span class="studio-pricing-row__secondary" lang="en">Full Song Mixing<\/span>/,
    );
    expect(html).toContain("變更價格");
    expect(html).toContain("查看正式網站");
    expect(html).toContain("編輯服務頁面");
    expect(html).toContain('href="/studio/services/pricing/full_mix"');
    expect(html).toContain('href="/studio/services/svc-full_mix"');
    expect(html).toContain('href="/zh/mixing/full"');
    expect(html).toContain("委託表單開放狀態");
    expect(html).toContain('<th scope="row">完整歌曲混音</th>');
    expect(html).toContain("已關閉");
    expect(html).toContain("缺少條款：通用委託條款（中文）");
    expect(html).toContain("1 TWD = 0.0325 USD");
    expect(html).toContain("匯率日期 2026/10/12");
    expect(html).toContain("取得時間 2026/10/13 上午 9:15（台北時間）");
    expect(html).toContain("已是最新");
    expect(html).toContain('value="refresh-fx"');
    expect(html).toContain("立即更新");
  });

  it("states stale and missing FX in words and on the English readiness cells", () => {
    const stale = render(
      <PricingIndex data={indexData({ ...FX_OK, state: "stale" }, true)} />,
    );
    expect(stale).toContain("已過期（超過 3 個工作天沒有更新）");
    expect(stale).toContain("USD 價格無法使用（匯率已過期）：無法送出英文委託");
    expect(stale).toContain("開放中");
    const missing = render(
      <PricingIndex
        data={indexData({
          state: "missing",
          rateDate: null,
          rateScaled: null,
          fetchedAt: null,
        })}
      />,
    );
    expect(missing).toContain("沒有匯率資料：英文價格會顯示為無法使用");
    expect(missing).toContain("USD 價格無法使用（沒有匯率資料）");
  });

  it("says when a service has no active price and the form is closed", () => {
    const data = indexData(FX_OK);
    data.services[0] = summary("full_mix", { active: null });
    const html = render(<PricingIndex data={data} />);
    expect(html).toContain("沒有生效中的價格。");
    expect(html).toContain("這項服務的委託表單目前關閉。");
  });
});

function editorData(
  serviceId: ServiceId,
  extra: StudioPriceVersion[] = [],
): PriceEditorData {
  const history = [...extra, seed(serviceId)];
  const next = extra.find((row) => row.state === "scheduled") ?? null;
  return {
    service: summary(serviceId, { next }),
    editable: EDITABLE_PRICE_FIELDS[serviceId],
    history,
    versionCount: history.length,
    termMentions: [],
    now: NOW,
  };
}

const SCHEDULED: StudioPriceVersion = {
  ...seed("full_mix"),
  id: "v-scheduled",
  baseTwd: 8000,
  effectiveFrom: "2098-12-31T16:00:00.000Z",
  publishedAt: "2026-10-12T00:00:00.000Z",
  action: "publish",
  state: "scheduled",
};

describe("PriceVersionEditor", () => {
  it("prefills only the fields the full-mix quote uses and carries the rest as text", () => {
    const html = render(
      <PriceVersionEditor data={editorData("full_mix", [SCHEDULED])} />,
    );
    expect(html).toContain("<title>完整歌曲混音 · 價格 — KAMEL STUDIO</title>");
    expect(html).toContain("服務基價（NT$）");
    expect(html).toContain("學生優惠（%）");
    expect(html).toContain("日期與時間（台北時間，UTC+8）");
    expect(html).toMatch(/name="baseTwd:number"[^>]*value="8000"/);
    expect(html).toMatch(/name="studentDiscountPercent"[^>]*value="30"/);
    expect(html).toMatch(/name="rushPercent"[^>]*value="50"/);
    expect(html).toMatch(/name="sourcePrepPercent"[^>]*value="5"/);
    expect(html).not.toContain('name="perSongAfterFiveTwd:number"');
    expect(html).not.toContain('name="consultationPercent"');
    expect(html).toContain("這項服務不使用，沿用原值：");
    expect(html).toContain("諮詢 50%");
    expect(html).not.toMatch(/placeholder="[^"]*\d/);
    expect(html).toContain("立即發布");
    expect(html).toContain("服務基價 NT$8,000（不變） · 立即生效");
    expect(html).toContain(
      "已排程：NT$8,000，2099/01/01 上午 12:00（台北時間）起生效。",
    );
    expect(html).toContain(
      "已排程的變更（NT$8,000，2099/01/01 上午 12:00 起）在這次發布後仍會生效。",
    );
    expect(html).toMatch(/name="expectedVersionCount"[^>]*value="2"/);
    expect(html).toMatch(/name="basedOnVersionId"[^>]*value="full-2026-08-10"/);
    // The 8,680 sample (8,000 + rush 4,000 + source prep 400 − student 3,720).
    expect(html).toContain("NT$8,680");
    expect(html).toContain(
      '<th scope="row">服務基價 + 急件 + 素材整理 + 學生優惠</th>',
    );
    expect(html).toContain("範例報價（委託表單會鎖定的金額）");
    expect(html).toMatch(
      /請到「<a[^>]*href="\/studio\/services\/terms"[^>]*>條款<\/a>」檢查與價格相關的文字。/,
    );
    expect(html).not.toContain("儲存後離開");
  });

  it("renders the history with state words and a separate cancel form per scheduled change", () => {
    const html = render(
      <PriceVersionEditor data={editorData("full_mix", [SCHEDULED])} />,
    );
    expect(html).toContain("價格紀錄：完整歌曲混音");
    expect(html).toContain("生效中");
    expect(html).toContain("已排程");
    expect(html).toContain(
      '替換…<span class="visually-hidden"> 2099/01/01 上午 12:00 的變更</span>',
    );
    expect(html).toMatch(
      /aria-label="取消排程（2099\/01\/01 上午 12:00）"[^>]*>取消排程<\/button>/,
    );
    expect(html).toContain('value="cancel-scheduled"');
    expect(html).toMatch(/name="versionId"[^>]*value="v-scheduled"/);
    // No <form> is nested inside another.
    let depth = 0;
    let maxDepth = 0;
    for (const match of html.matchAll(/<(\/?)form\b/g)) {
      depth += match[1] ? -1 : 1;
      maxDepth = Math.max(maxDepth, depth);
    }
    expect(maxDepth).toBe(1);
    expect(html).toMatch(
      /<form[^>]*>(?:(?!<\/form>).)*value="cancel-scheduled"/s,
    );
  });

  it("names a cancelled change and its cancellation, with no actions on them", () => {
    const cancelled: StudioPriceVersion = {
      ...SCHEDULED,
      id: "v-cancelled",
      baseTwd: 9000,
      state: "cancelled",
    };
    const cancellation: StudioPriceVersion = {
      ...SCHEDULED,
      id: "v-cancellation",
      publishedAt: "2026-10-12T01:00:00.000Z",
      action: "cancel",
      replacesVersionId: "v-cancelled",
      state: "cancelled",
    };
    const html = render(
      <PriceVersionEditor
        data={editorData("full_mix", [cancellation, cancelled])}
      />,
    );
    expect(html).toContain("取消紀錄");
    expect(html).toContain("取消 2099/01/01 上午 12:00 的變更");
    expect(html).toContain("已取消（從未生效）");
    expect(html).not.toContain("取消排程");
    expect(html).not.toContain("替換…");
    expect(html).not.toContain("已排程：");
  });

  it("shows every input for simple transitions", () => {
    const html = render(
      <PriceVersionEditor data={editorData("simple_transition")} />,
    );
    for (const name of [
      "baseTwd:number",
      "perSongAfterFiveTwd:number",
      "studentDiscountPercent",
      "rushPercent",
      "consultationPercent",
      "sourcePrepPercent",
    ]) {
      expect(html).toContain(`name="${name}"`);
    }
    expect(html).not.toContain("沿用原值");
    expect(html).toContain("第 6 首起每首價格（NT$）");
    expect(html).toContain('<th scope="row">8 首 + 諮詢 + 急件</th>');
  });
});
