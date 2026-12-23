/**
 * Exchange rate status (wp2 §4.3, §4.9). English prices follow the daily
 * TWD→USD snapshot; after three business days without an update they show
 * as unavailable and English commissions cannot be submitted (design spec
 * §4.2). "Refresh now" asks the upstream again; rates are never typed in.
 */
import { useFetcher } from "react-router";
import type { FxStatus } from "../../../lib/cms/repositories/pricing.server";
import { formatFxRate } from "../../../lib/pricing/fx";
import { studioDate, studioDateTime } from "../../../lib/time/studio-display";
import { type ActionData, useActionToasts } from "../settings/form-kit";
import { IntentButton, StudioForm } from "../ui";

const STATE_TEXT: Record<FxStatus["state"], string> = {
  ok: "已是最新",
  stale:
    "已過期（超過 3 個工作天沒有更新）：英文價格會顯示為無法使用，也無法送出英文委託",
  missing: "沒有匯率資料：英文價格會顯示為無法使用，也無法送出英文委託",
};

export function FxStatusPanel({ fx }: { fx: FxStatus }) {
  const fetcher = useFetcher<ActionData>();
  useActionToasts(fetcher);
  const pending = fetcher.state !== "idle";
  return (
    <section className="studio-fx" aria-labelledby="fx-status-title">
      <h2 className="studio-section-label" id="fx-status-title">
        匯率
      </h2>
      <p className={`studio-fx__state studio-fx__state--${fx.state}`}>
        {STATE_TEXT[fx.state]}
      </p>
      {fx.rateScaled !== null && fx.rateDate ? (
        <p className="studio-fx__rate">
          {`1 TWD = ${formatFxRate(fx.rateScaled)} USD · 匯率日期 ${studioDate(fx.rateDate)}`}
          {fx.fetchedAt
            ? ` · 取得時間 ${studioDateTime(fx.fetchedAt)}（台北時間）`
            : null}
        </p>
      ) : null}
      <StudioForm fetcher={fetcher} className="studio-fx__form">
        <IntentButton
          intent="refresh-fx"
          compact
          pending={pending}
          pendingLabel="更新中…"
        >
          立即更新
        </IntentButton>
      </StudioForm>
    </section>
  );
}
