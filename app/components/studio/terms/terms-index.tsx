/**
 * Studio → Terms (wp2 §4.9): the six legal documents per language with the
 * live version, a draft marker and commission form availability.
 */
import { Link } from "react-router";
import { LOCALE_NAME, studioLabel } from "../../../lib/cms/localized";
import type {
  TermLocaleState,
  TermsIndexData,
} from "../../../lib/cms/repositories/terms.server";
import type { Locale } from "../../../lib/cms/types";
import { studioDateTime } from "../../../lib/time/studio-display";
import { CommissionReadinessTable } from "../pricing/commission-readiness";
import { ScrollRegion } from "../pricing/scroll-region";
import { StudioPage } from "../shell/studio-page";

const LOCALES: readonly Locale[] = ["zh", "en"];

function LocaleCell({
  state,
  href,
  label,
}: {
  state: TermLocaleState;
  href: string;
  label: string;
}) {
  const { live, draft } = state;
  const effective = live
    ? state.liveEffective
      ? `${studioDateTime(live.effectiveFrom ?? live.createdAt)} 起生效`
      : `尚未生效（${studioDateTime(live.effectiveFrom ?? live.createdAt)}）`
    : null;
  const liveText = live ? `v${live.versionNumber} · ${effective}` : "尚未發布";
  const draftText = draft
    ? `草稿 · 編輯於 ${studioDateTime(draft.updatedAt)}`
    : null;
  return (
    // One string for the name: a visually-hidden label before the visible
    // lines would read as its own chunk ("…（中文）： v1").
    <Link
      className="studio-terms-cell"
      to={href}
      aria-label={`${label}：${liveText}${draftText ? `，${draftText}` : ""}`}
    >
      {live ? (
        <span className="studio-terms-cell__live">
          {`v${live.versionNumber} · `}
          {state.liveEffective ? (
            effective
          ) : (
            <span className="studio-terms-cell__future">{effective}</span>
          )}
        </span>
      ) : (
        <span className="studio-terms-cell__none">{liveText}</span>
      )}
      {draftText ? (
        <span className="studio-terms-cell__draft">{draftText}</span>
      ) : null}
    </Link>
  );
}

export function TermsIndex({ data }: { data: TermsIndexData }) {
  const names = Object.fromEntries(
    Object.entries(data.serviceNames).map(([id, name]) => [
      id,
      studioLabel(name, id),
    ]),
  );
  return (
    <StudioPage title="條款" width="narrow">
      <p className="studio-hint">
        各語言的法律文件。已發布的版本不會再變更：編輯會建立草稿，每次發布都會新增一個版本，且只適用於新的委託。
      </p>
      <ScrollRegion label="法律文件">
        <table className="studio-table studio-terms-table">
          <caption className="studio-table__caption">法律文件</caption>
          <thead>
            <tr>
              <th scope="col">文件</th>
              <th scope="col">中文</th>
              <th scope="col">英文</th>
            </tr>
          </thead>
          <tbody>
            {data.documents.map((document) => (
              <tr key={document.id}>
                <th scope="row">
                  {document.label}
                  <span className="studio-terms-table__path">
                    {document.publicPath}
                  </span>
                </th>
                {LOCALES.map((locale) => (
                  <td key={locale}>
                    <LocaleCell
                      state={document.locales[locale]}
                      href={`/studio/services/terms/${document.id}/${locale}`}
                      label={`${document.label}（${LOCALE_NAME[locale]}）`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <CommissionReadinessTable
        readiness={data.readiness}
        names={names}
        fx={data.fx}
      />
    </StudioPage>
  );
}
