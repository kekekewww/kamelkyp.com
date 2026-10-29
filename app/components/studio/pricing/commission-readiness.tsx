/**
 * Commission form availability per service and locale (wp2 §4.6), shared by
 * the Pricing and Terms indexes. A form is open when the service has an
 * active price and the general terms, the privacy notice and its service
 * terms are in effect in that locale. Status is always a word.
 */

import type { FxStatus } from "../../../lib/cms/repositories/pricing.server";
import type { Locale } from "../../../lib/cms/types";
import type { CommissionReadiness } from "../../../lib/commission/availability.server";
import type { TermDocumentId } from "../../../lib/commission/term-outline";
import { ScrollRegion } from "./scroll-region";

/** The public site's zh document titles (`legal-pages.tsx`, `terms.tsx`). */
const DOCUMENT_LABELS: Record<TermDocumentId, string> = {
  common: "通用委託條款",
  privacy: "隱私說明",
  "full-mix": "服務條款",
  "vocal-mix": "服務條款",
  "simple-transition": "服務條款",
  "edit-transition": "服務條款",
};

const LOCALES: readonly Locale[] = ["zh", "en"];

const LOCALE_NAME: Record<Locale, string> = { zh: "中文", en: "英文" };

const FX_PROBLEM: Record<Exclude<FxStatus["state"], "ok">, string> = {
  stale: "匯率已過期",
  missing: "沒有匯率資料",
};

function closedReason(item: CommissionReadiness, locale: Locale): string {
  const reasons: string[] = [];
  if (!item.price) reasons.push("沒有生效中的價格");
  const missing = item.terms[locale].missing;
  if (missing.length > 0) {
    reasons.push(
      `缺少條款：${missing
        .map((id) => `${DOCUMENT_LABELS[id]}（${LOCALE_NAME[locale]}）`)
        .join("、")}`,
    );
  }
  return reasons.join("；");
}

function fxNote(fx: FxStatus | undefined): string | null {
  if (!fx || fx.state === "ok") return null;
  return `USD 價格無法使用（${FX_PROBLEM[fx.state]}）：無法送出英文委託`;
}

export function CommissionReadinessTable({
  readiness,
  names,
  fx,
}: {
  readiness: readonly CommissionReadiness[];
  /** Studio service names (zh first) by commission service id. */
  names: Partial<Record<string, string>>;
  /** When given, open English cells state a missing or stale FX rate. */
  fx?: FxStatus;
}) {
  const note = fxNote(fx);
  return (
    <div className="studio-readiness">
      <ScrollRegion label="委託表單開放狀態">
        <table className="studio-table studio-readiness__table">
          <caption className="studio-table__caption">委託表單開放狀態</caption>
          <thead>
            <tr>
              <th scope="col">服務</th>
              <th scope="col">中文</th>
              <th scope="col">英文</th>
            </tr>
          </thead>
          <tbody>
            {readiness.map((item) => (
              <tr key={item.serviceId}>
                <th scope="row">{names[item.serviceId] ?? item.serviceId}</th>
                {LOCALES.map((locale) => {
                  const open = item.open[locale];
                  return (
                    <td
                      key={locale}
                      className={`studio-readiness__cell studio-readiness__cell--${open ? "open" : "closed"}`}
                    >
                      <span className="studio-readiness__word">
                        {open ? "開放中" : "已關閉"}
                      </span>
                      {open ? (
                        locale === "en" && note ? (
                          <span className="studio-readiness__reason">
                            {` · ${note}`}
                          </span>
                        ) : null
                      ) : (
                        <span className="studio-readiness__reason">
                          {` · ${closedReason(item, locale)}`}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </div>
  );
}
