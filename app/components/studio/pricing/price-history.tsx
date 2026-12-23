/**
 * Price history of one service (wp2 §4.3, §4.9): every immutable version
 * with its state in words. A cancelled change and its cancellation row are
 * never active. A scheduled change can be replaced (the editor
 * fills its form with that version) or cancelled; each cancel is its own
 * small form outside the price form, so no form is nested and a cancel
 * never posts the unsaved price fields.
 */
import type { FetcherWithComponents } from "react-router";
import type { StudioPriceVersion } from "../../../lib/cms/repositories/pricing.server";
import { bpsToPercentLabel } from "../../../lib/pricing/percent";
import type { PriceVersionState } from "../../../lib/pricing/price-history";
import {
  formatTwd,
  PRICE_FIELD_LABELS,
} from "../../../lib/pricing/sample-quotes";
import { studioDateTime } from "../../../lib/time/studio-display";
import { IntentButton, StudioForm } from "../ui";
import { ScrollRegion } from "./scroll-region";

const STATE_WORD: Record<PriceVersionState, string> = {
  active: "生效中",
  scheduled: "已排程",
  superseded: "已被取代",
  replaced: "已替換（從未生效）",
  cancelled: "已取消（從未生效）",
  retired: "已停用",
};

/** A cancellation row is a marker: the rule before its instant applies. */
function stateWord(
  version: Pick<StudioPriceVersion, "state" | "action">,
): string {
  return version.action === "cancel" && version.state === "cancelled"
    ? "取消紀錄"
    : STATE_WORD[version.state];
}

function PriceStateBadge({
  version,
}: {
  version: Pick<StudioPriceVersion, "state" | "action" | "effectiveFrom">;
}) {
  return (
    <span className="studio-price-state">
      <span
        className={`studio-badge studio-price-state__badge studio-price-state__badge--${version.state}`}
      >
        {stateWord(version)}
      </span>
      {version.action === "cancel" ? (
        <span className="studio-price-state__note">
          {`取消 ${studioDateTime(version.effectiveFrom)} 的變更`}
        </span>
      ) : null}
    </span>
  );
}

const percent = (bps: number) => `${bpsToPercentLabel(bps)}%`;

export function PriceHistoryTable({
  name,
  history,
  versionCount,
  cancelFetcher,
  onCancelClick,
  onReplace,
}: {
  /** Studio service name (zh first). */
  name: string;
  history: readonly StudioPriceVersion[];
  versionCount: number;
  cancelFetcher: FetcherWithComponents<unknown>;
  /** Runs before a cancel is sent; `preventDefault()` holds it back. */
  onCancelClick?: (
    event: React.MouseEvent<HTMLButtonElement>,
    version: StudioPriceVersion,
  ) => void;
  onReplace: (version: StudioPriceVersion) => void;
}) {
  const pendingCancel =
    cancelFetcher.state !== "idle"
      ? (cancelFetcher.formData?.get("versionId") as string | null)
      : null;
  return (
    <ScrollRegion label={`價格紀錄：${name}`}>
      <table className="studio-table studio-price-history">
        <caption className="studio-table__caption">{`價格紀錄：${name}`}</caption>
        <thead>
          <tr>
            <th scope="col">狀態</th>
            <th scope="col">生效時間（台北時間）</th>
            <th scope="col">{PRICE_FIELD_LABELS.baseTwd}</th>
            <th scope="col">{PRICE_FIELD_LABELS.perSongAfterFiveTwd}</th>
            <th scope="col">{PRICE_FIELD_LABELS.studentDiscountBps}</th>
            <th scope="col">{PRICE_FIELD_LABELS.rushBps}</th>
            <th scope="col">{PRICE_FIELD_LABELS.consultationBps}</th>
            <th scope="col">{PRICE_FIELD_LABELS.sourcePrepBps}</th>
            <th scope="col">發布時間</th>
            <th scope="col">版本</th>
          </tr>
        </thead>
        <tbody>
          {history.map((version) => {
            const when = studioDateTime(version.effectiveFrom);
            return (
              <tr
                key={version.id}
                className={`studio-price-history__row studio-price-history__row--${version.state}`}
              >
                <th scope="row">
                  <PriceStateBadge version={version} />
                  {version.state === "scheduled" ? (
                    <div className="studio-price-history__actions">
                      <button
                        type="button"
                        className="studio-btn studio-btn--ghost studio-btn--compact"
                        onClick={() => onReplace(version)}
                      >
                        替換…
                        <span className="visually-hidden">
                          {` ${when} 的變更`}
                        </span>
                      </button>
                      <StudioForm
                        fetcher={cancelFetcher}
                        className="studio-price-history__cancel"
                      >
                        <input
                          type="hidden"
                          name="versionId"
                          value={version.id}
                        />
                        <input
                          type="hidden"
                          name="expectedVersionCount"
                          value={String(versionCount)}
                        />
                        <IntentButton
                          intent="cancel-scheduled"
                          variant="danger"
                          compact
                          pending={pendingCancel === version.id}
                          pendingLabel="取消中…"
                          aria-label={
                            pendingCancel === version.id
                              ? undefined
                              : `取消排程（${when}）`
                          }
                          onClick={(event) => onCancelClick?.(event, version)}
                        >
                          取消排程
                        </IntentButton>
                      </StudioForm>
                    </div>
                  ) : null}
                </th>
                <td>{when}</td>
                <td>{formatTwd(version.baseTwd)}</td>
                <td>{formatTwd(version.perSongAfterFiveTwd)}</td>
                <td>{percent(version.studentDiscountBps)}</td>
                <td>{percent(version.rushBps)}</td>
                <td>{percent(version.consultationBps)}</td>
                <td>{percent(version.sourcePrepBps)}</td>
                <td>
                  {version.publishedAt
                    ? studioDateTime(version.publishedAt)
                    : "—"}
                </td>
                <td>
                  <code>{version.id}</code>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
