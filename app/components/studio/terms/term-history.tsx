/**
 * Version history of one legal document and locale (wp2 §4.9): immutable
 * versions, newest first, each readable in full and usable as the starting
 * point of a new draft.
 */
import type { TermVersionSummary } from "../../../lib/cms/repositories/terms.server";
import type { Locale } from "../../../lib/cms/types";
import { studioDateTime } from "../../../lib/time/studio-display";

export function TermHistory({
  history,
  locale,
  onUseAsStart,
}: {
  history: readonly TermVersionSummary[];
  locale: Locale;
  onUseAsStart: (version: TermVersionSummary) => void;
}) {
  if (history.length === 0) {
    return <p className="studio-hint">還沒有發布任何版本。</p>;
  }
  const lang = locale === "zh" ? "zh-Hant" : "en";
  return (
    <ol className="studio-term-history">
      {history.map((version) => (
        <li className="studio-term-history__item" key={version.id}>
          <details>
            <summary className="studio-term-history__summary">
              <span className="studio-term-history__version">
                {`v${version.versionNumber}`}
              </span>
              {version.live ? (
                <span className="studio-badge studio-badge--published">
                  已上線
                </span>
              ) : null}
              <span className="studio-term-history__meta">
                {`發布於 ${studioDateTime(version.effectiveFrom ?? version.createdAt)} · ${version.clauseCount} 條條文`}
              </span>
            </summary>
            <dl className="studio-term-history__clauses" lang={lang}>
              {version.clauses.map((clause) => (
                <div className="studio-term-history__clause" key={clause.key}>
                  <dt>
                    <code>{clause.key}</code> {clause.title}
                  </dt>
                  <dd>{clause.text}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact"
              onClick={() => onUseAsStart(version)}
            >
              以此版本為起點
              <span className="visually-hidden">{`（v${version.versionNumber}）`}</span>
            </button>
          </details>
        </li>
      ))}
    </ol>
  );
}
