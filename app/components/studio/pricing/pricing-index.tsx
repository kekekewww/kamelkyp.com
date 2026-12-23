/**
 * Studio → Pricing (wp2 §4.9): the active price rule of each commission
 * service, its next scheduled change, commission form availability and the
 * exchange rate. Every figure comes from `price_versions`.
 */
import { Link } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import type {
  PricingIndexData,
  PricingServiceSummary,
} from "../../../lib/cms/repositories/pricing.server";
import { bpsToPercentLabel } from "../../../lib/pricing/percent";
import {
  EDITABLE_PRICE_FIELDS,
  formatTwd,
  PRICE_FIELD_LABELS,
  type PriceValues,
} from "../../../lib/pricing/sample-quotes";
import { studioDateTime } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import { StatusBadge } from "../ui";
import { CommissionReadinessTable } from "./commission-readiness";
import { FxStatusPanel } from "./fx-status";

const RATE_ORDER: ReadonlyArray<keyof PriceValues> = [
  "studentDiscountBps",
  "rushBps",
  "sourcePrepBps",
  "consultationBps",
];

/** The service's Studio name: zh, then EN, then its id. */
export function serviceDisplayName(
  service: Pick<PricingServiceSummary, "serviceId" | "name">,
): string {
  return studioLabel(service.name, service.serviceId);
}

export function priceFigure(
  service: Pick<PricingServiceSummary, "serviceId">,
  values: PriceValues,
): string {
  const perSong = EDITABLE_PRICE_FIELDS[service.serviceId].includes(
    "perSongAfterFiveTwd",
  );
  return perSong
    ? `${formatTwd(values.baseTwd)}，${PRICE_FIELD_LABELS.perSongAfterFiveTwd} ${formatTwd(values.perSongAfterFiveTwd)}`
    : formatTwd(values.baseTwd);
}

export function rateLine(
  service: Pick<PricingServiceSummary, "serviceId">,
  values: PriceValues,
): string {
  const editable = EDITABLE_PRICE_FIELDS[service.serviceId];
  return RATE_ORDER.filter((field) => editable.includes(field))
    .map(
      (field) =>
        `${PRICE_FIELD_LABELS[field]} ${bpsToPercentLabel(values[field])}%`,
    )
    .join(" · ");
}

function ServiceRow({ service }: { service: PricingServiceSummary }) {
  const { active, next } = service;
  const headingId = `pricing-${service.serviceId}`;
  const name = serviceDisplayName(service);
  const en = service.name.en.trim();
  return (
    <article className="studio-pricing-row" aria-labelledby={headingId}>
      <div className="studio-pricing-row__head">
        <h2 className="studio-pricing-row__name" id={headingId}>
          {name}
        </h2>
        {en && en !== name ? (
          <span className="studio-pricing-row__secondary" lang="en">
            {en}
          </span>
        ) : null}
        {service.serviceRow ? (
          <StatusBadge status={service.serviceRow.status} />
        ) : null}
      </div>
      {active ? (
        <>
          <p className="studio-pricing-row__figure">
            {priceFigure(service, active)}
          </p>
          <p className="studio-pricing-row__rates">
            {rateLine(service, active)}
          </p>
          <p className="studio-pricing-row__meta">
            {`${studioDateTime(active.effectiveFrom)}（台北時間）起生效 · `}
            <code>{active.id}</code>
          </p>
        </>
      ) : (
        <p className="studio-pricing-row__missing">
          <strong>沒有生效中的價格。</strong>這項服務的委託表單目前關閉。
        </p>
      )}
      <p className="studio-pricing-row__next">
        {next
          ? `已排程：${priceFigure(service, next)}，${studioDateTime(next.effectiveFrom)}（台北時間）起生效。`
          : "沒有已排程的變更"}
      </p>
      <p className="studio-pricing-row__links">
        <Link
          className="studio-link"
          to={`/studio/services/pricing/${service.serviceId}`}
        >
          變更價格
        </Link>
        <a
          className="studio-link"
          href={`/zh${service.livePath}`}
          target="_blank"
          rel="noopener"
        >
          查看正式網站
        </a>
        {service.serviceRow ? (
          <Link
            className="studio-link"
            to={`/studio/services/${service.serviceRow.id}`}
          >
            編輯服務頁面
          </Link>
        ) : null}
      </p>
    </article>
  );
}

export function PricingIndex({ data }: { data: PricingIndexData }) {
  const names = Object.fromEntries(
    data.services.map((service) => [
      service.serviceId,
      serviceDisplayName(service),
    ]),
  );
  return (
    <StudioPage title="價格" width="narrow">
      <p className="studio-hint">
        委託價格。每次變更都會新增一個無法修改的價格版本；已送出的案件會保留當時鎖定的價格。
      </p>
      <div className="studio-pricing-list">
        {data.services.map((service) => (
          <ServiceRow key={service.serviceId} service={service} />
        ))}
      </div>
      <CommissionReadinessTable
        readiness={data.readiness}
        names={names}
        fx={data.fx}
      />
      <FxStatusPanel fx={data.fx} />
    </StudioPage>
  );
}
