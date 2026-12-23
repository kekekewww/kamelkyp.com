/**
 * Studio → Settings → Taxonomies (content-architecture §3.10, admin §4.9).
 * One vocabulary at a time: rename (ZH/EN), change the slug, choose the
 * service area of a service group, reorder with explicit controls, archive
 * (hidden from pickers and public filters) and delete only when unused.
 * Every change is live on save; terms have no draft state.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useFetcher } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import type { TaxonomyTermRow } from "../../../lib/cms/repositories/taxonomies.server";
import type { Vocabulary } from "../../../lib/cms/schemas/taxonomy";
import { StudioPage } from "../shell/studio-page";
import {
  ConfirmDialog,
  CsrfField,
  OrderControls,
  useFailureCount,
  useKeyboardReorder,
  useStudioSession,
} from "../ui";
import { type ActionData, useActionToasts } from "./form-kit";

const VOCABULARY_HINT: Record<Vocabulary, string> = {
  project_category: "作品類別用於 /works 的篩選與能力範圍的連結。",
  recognition_type: "獲獎與肯定類型用來將獎項、刊登、演講等項目分組。",
  service_group:
    "服務群組用來整理服務清單；服務領域決定哪個服務頁面會列出它們。",
  writing_category: "文章類別用來標示貼文與外部文章。",
};

const AREAS = [
  { value: "mixing", label: "混音頁面（/mixing）" },
  { value: "song_transition", label: "歌曲銜接頁面" },
  { value: "software", label: "軟體與互動頁面（/services/software）" },
];

function AreaSelect({ defaultValue }: { defaultValue?: string }) {
  return (
    <label className="studio-taxonomy__field">
      <span className="studio-taxonomy__label">服務領域</span>
      <select
        name="data.area"
        className="studio-input studio-select"
        defaultValue={defaultValue ?? ""}
        required
      >
        <option value="" disabled>
          選擇…
        </option>
        {AREAS.map((area) => (
          <option key={area.value} value={area.value}>
            {area.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function LabelInputs({
  zh = "",
  en = "",
  slug,
}: {
  zh?: string;
  en?: string;
  slug?: string;
}) {
  return (
    <>
      <label className="studio-taxonomy__field">
        <span className="studio-taxonomy__label">中文</span>
        <input
          className="studio-input"
          name="label.zh"
          lang="zh-Hant"
          defaultValue={zh}
          maxLength={80}
          required
        />
      </label>
      <label className="studio-taxonomy__field">
        <span className="studio-taxonomy__label">英文</span>
        <input
          className="studio-input"
          name="label.en"
          lang="en"
          defaultValue={en}
          maxLength={80}
          required
        />
      </label>
      <label className="studio-taxonomy__field">
        <span className="studio-taxonomy__label">網址代稱</span>
        <input
          className="studio-input studio-taxonomy__slug"
          name="slug"
          defaultValue={slug ?? ""}
          placeholder={slug === undefined ? "依英文名稱自動產生" : undefined}
          spellCheck={false}
          autoComplete="off"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          maxLength={96}
          required={slug !== undefined}
        />
      </label>
    </>
  );
}

function TermRow({
  term,
  vocabulary,
  handle,
  onDelete,
}: {
  term: TaxonomyTermRow;
  vocabulary: Vocabulary;
  handle?: React.ReactNode;
  onDelete: (term: TaxonomyTermRow) => void;
}) {
  const fetcher = useFetcher<ActionData>();
  useActionToasts(fetcher);
  const pending = fetcher.state !== "idle";
  const intent = pending ? fetcher.formData?.get("intent") : null;
  const error =
    fetcher.state === "idle" && fetcher.data?.ok === false
      ? fetcher.data.message
      : null;
  const archived = Boolean(term.archivedAt);
  return (
    <li
      className="studio-taxonomy__row"
      data-archived={archived ? "" : undefined}
    >
      {handle ? <div className="studio-taxonomy__handle">{handle}</div> : null}
      <fetcher.Form method="post" className="studio-taxonomy__form">
        <CsrfField />
        <input type="hidden" name="id" value={term.id} />
        <LabelInputs zh={term.label.zh} en={term.label.en} slug={term.slug} />
        {vocabulary === "service_group" ? (
          <AreaSelect
            defaultValue={
              typeof term.data.area === "string" ? term.data.area : undefined
            }
          />
        ) : null}
        <span className="studio-taxonomy__usage">
          {term.usage > 0
            ? `${term.usage} 個項目使用中`
            : archived
              ? "已封存"
              : "未使用"}
        </span>
        <div className="studio-taxonomy__actions">
          <button
            type="submit"
            name="intent"
            value="update"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            aria-busy={intent === "update" || undefined}
          >
            {intent === "update" ? "儲存中…" : "儲存"}
          </button>
          <button
            type="submit"
            name="intent"
            value={archived ? "restore" : "archive"}
            className="studio-btn studio-btn--ghost studio-btn--compact"
            formNoValidate
          >
            {archived ? "還原" : "封存"}
          </button>
          {term.usage === 0 ? (
            <button
              type="button"
              className="studio-btn studio-btn--danger studio-btn--compact"
              onClick={() => onDelete(term)}
            >
              刪除
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="studio-field__error" role="alert">
            {error}
          </p>
        ) : null}
      </fetcher.Form>
    </li>
  );
}

function AddTerm({ vocabulary }: { vocabulary: Vocabulary }) {
  const fetcher = useFetcher<ActionData>();
  useActionToasts(fetcher);
  const [formKey, setFormKey] = useState(0);
  const error =
    fetcher.state === "idle" && fetcher.data?.ok === false
      ? fetcher.data.message
      : null;
  // Clear the inputs once the new term is saved (errors keep what was typed).
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      setFormKey((key) => key + 1);
    }
  }, [fetcher.state, fetcher.data]);
  return (
    <fetcher.Form
      key={formKey}
      method="post"
      className="studio-taxonomy__add"
      aria-label="新增分類或標籤"
    >
      <CsrfField />
      <input type="hidden" name="vocabulary" value={vocabulary} />
      <p className="studio-section-label">新增分類或標籤</p>
      <LabelInputs />
      {vocabulary === "service_group" ? <AreaSelect /> : null}
      <button
        type="submit"
        name="intent"
        value="create"
        className="studio-btn studio-btn--primary studio-btn--compact"
        aria-busy={fetcher.state !== "idle" || undefined}
      >
        新增
      </button>
      {error ? (
        <p className="studio-field__error" role="alert">
          {error}
        </p>
      ) : null}
    </fetcher.Form>
  );
}

export function TaxonomyManager({
  vocabulary,
  vocabularies,
  terms,
}: {
  vocabulary: Vocabulary;
  vocabularies: Array<{ key: Vocabulary; label: string }>;
  terms: TaxonomyTermRow[];
}) {
  const orderFetcher = useFetcher<ActionData>();
  const deleteFetcher = useFetcher<ActionData>();
  useActionToasts(orderFetcher);
  useActionToasts(deleteFetcher);
  // A failed reorder puts the terms back in the saved order.
  const orderFailures = useFailureCount(orderFetcher);
  const { csrfToken } = useStudioSession();
  const [deleting, setDeleting] = useState<TaxonomyTermRow | null>(null);

  const active = useMemo(
    () => terms.filter((term) => !term.archivedAt),
    [terms],
  );
  const archived = terms.filter((term) => term.archivedAt);
  const byId = useMemo(
    () => new Map(terms.map((term) => [term.id, term] as const)),
    [terms],
  );
  const ids = useMemo(() => active.map((term) => term.id), [active]);
  const labelOf = useCallback(
    (id: string) => studioLabel(byId.get(id)?.label, "分類或標籤"),
    [byId],
  );
  const onCommit = useCallback(
    (order: string[]) =>
      orderFetcher.submit(
        {
          csrfToken,
          intent: "reorder",
          vocabulary,
          ids: JSON.stringify(order),
        },
        { method: "post" },
      ),
    [orderFetcher, csrfToken, vocabulary],
  );
  const reorder = useKeyboardReorder({
    ids,
    labelOf,
    onCommit,
    resetKey: orderFailures,
  });
  const current = vocabularies.find((item) => item.key === vocabulary);

  return (
    <StudioPage
      title="分類與標籤"
      breadcrumb={<Link to="/studio/settings">設定</Link>}
    >
      <nav className="studio-taxonomy__tabs" aria-label="分類清單">
        {vocabularies.map((item) => (
          <Link
            key={item.key}
            className="studio-taxonomy__tab"
            to={`/studio/settings/taxonomies?vocabulary=${item.key}`}
            aria-current={item.key === vocabulary ? "page" : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <p className="studio-hint">
        {`${VOCABULARY_HINT[vocabulary]}變更儲存後立即生效。使用中的分類或標籤請封存；只有未使用的才能刪除。`}
      </p>
      <section
        className="studio-taxonomy"
        aria-label={current?.label ?? "分類與標籤"}
      >
        {active.length === 0 ? (
          <p className="studio-taxonomy__empty">
            還沒有分類或標籤。請在下方新增第一個。
          </p>
        ) : (
          <ol className="studio-taxonomy__list">
            {reorder.order.map((id, index) => {
              const term = byId.get(id);
              if (!term) return null;
              return (
                <TermRow
                  key={term.id}
                  term={term}
                  vocabulary={vocabulary}
                  onDelete={setDeleting}
                  handle={
                    <OrderControls
                      label={labelOf(id)}
                      index={index}
                      total={reorder.order.length}
                      picked={reorder.picked === id}
                      onMove={(delta) => reorder.move(id, delta)}
                      handleProps={reorder.handleProps(id)}
                    />
                  }
                />
              );
            })}
          </ol>
        )}
        <p className="visually-hidden" aria-live="assertive">
          {reorder.announcement}
        </p>
        <AddTerm vocabulary={vocabulary} />
        {archived.length > 0 ? (
          <details className="studio-taxonomy__archived">
            <summary className="studio-section-label">
              {`已封存（${archived.length}）`}
            </summary>
            <ol className="studio-taxonomy__list">
              {archived.map((term) => (
                <TermRow
                  key={term.id}
                  term={term}
                  vocabulary={vocabulary}
                  onDelete={setDeleting}
                />
              ))}
            </ol>
          </details>
        ) : null}
      </section>
      {deleting ? (
        <ConfirmDialog
          open
          tone="danger"
          title={`要刪除「${studioLabel(deleting.label, "")}」嗎？`}
          onClose={() => setDeleting(null)}
          actions={
            <>
              <button
                type="button"
                className="studio-btn studio-btn--ghost studio-btn--compact"
                onClick={() => setDeleting(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="studio-btn studio-btn--danger-filled studio-btn--compact"
                onClick={() => {
                  deleteFetcher.submit(
                    { csrfToken, intent: "delete", id: deleting.id },
                    { method: "post" },
                  );
                  setDeleting(null);
                }}
              >
                刪除
              </button>
            </>
          }
        >
          <p>沒有項目使用它。刪除後無法復原；封存則可以還原。</p>
        </ConfirmDialog>
      ) : null}
    </StudioPage>
  );
}
