/**
 * Services list (admin-architecture §4.3, §4.12): grouped by service group,
 * filters in the URL (search, status, group), live prices for commission
 * services, explicit order controls in manual order (no filters), and a row
 * menu for placement and status. `n` opens "New service".
 */
import { useCallback, useEffect, useMemo } from "react";
import { Link, useFetcher, useNavigate } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import type {
  ServiceStatusFilter,
  StudioServiceRow,
} from "../../../lib/cms/repositories/services.server";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import { studioRelative } from "../../../lib/time/studio-display";
import { type ActionData, useActionToasts } from "../settings/form-kit";
import { StudioPage } from "../shell/studio-page";
import {
  EmptyState,
  EntryRow,
  FilterBar,
  type Flag,
  OrderControls,
  RowList,
  useFailureCount,
  useKeyboardReorder,
  useStudioSession,
} from "../ui";
import { groupServices } from "./grouping";
import { servicePriceLabel } from "./price";

type Filters = {
  q: string;
  status: ServiceStatusFilter;
  groupTermId: string;
};

function termLabel(term: Term) {
  return term.label.zh === term.label.en
    ? term.label.zh
    : `${term.label.zh} · ${term.label.en}`;
}

function flagsOf(row: StudioServiceRow): Flag[] {
  const flags: Flag[] = [];
  if (row.hasUnpublishedChanges) flags.push("CHANGES");
  if (row.todoContent) flags.push("TODO_CONTENT");
  if (row.featured) flags.push("FEATURED");
  return flags;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

type Submit = (fields: Record<string, string>) => void;

function RowMenu({ row, submit }: { row: StudioServiceRow; submit: Submit }) {
  const linked = Boolean(row.commissionServiceId);
  const name = studioLabel(row.name, "服務");
  const act = (intent: string) => () => submit({ intent, id: row.id });
  return (
    <details
      className="studio-rowmenu"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary
        className="studio-rowmenu__button"
        aria-label={`「${name}」的操作`}
      >
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="studio-rowmenu__panel">
        <Link
          className="studio-rowmenu__item"
          to={`/studio/services/${row.id}`}
        >
          編輯
        </Link>
        <a
          className="studio-rowmenu__item"
          href={`/studio/preview/services/${row.id}?locale=zh`}
          target="_blank"
          rel="noopener"
        >
          預覽
        </a>
        {row.status !== "archived" ? (
          <>
            <button
              type="button"
              className="studio-rowmenu__item"
              onClick={act("duplicate")}
            >
              建立副本
            </button>
            <button
              type="button"
              className="studio-rowmenu__item"
              onClick={act(row.featured ? "unfeature" : "feature")}
            >
              {row.featured ? "取消主頁重點" : "列為主頁重點"}
            </button>
          </>
        ) : null}
        {row.status === "archived" ? (
          <button
            type="button"
            className="studio-rowmenu__item"
            onClick={act("restore")}
          >
            還原為草稿
          </button>
        ) : !linked ? (
          <button
            type="button"
            className="studio-rowmenu__item"
            onClick={act("archive")}
          >
            封存
          </button>
        ) : null}
      </div>
    </details>
  );
}

function ServiceRowItem({
  row,
  now,
  submit,
  handle,
}: {
  row: StudioServiceRow;
  now: string;
  submit: Submit;
  handle?: React.ReactNode;
}) {
  const zh = row.name.zh.trim();
  const en = row.name.en.trim();
  return (
    <EntryRow
      href={`/studio/services/${row.id}`}
      title={zh || en}
      secondary={zh && en && zh !== en ? en : undefined}
      status={row.status}
      flags={flagsOf(row)}
      meta={
        <span className="studio-service-row__meta">
          <span className="studio-service-row__price">
            {servicePriceLabel(row)}
          </span>
          {row.commissionServiceId ? (
            <span className="studio-service-row__tag">委託</span>
          ) : null}
        </span>
      }
      updated={studioRelative(row.updatedAt, now)}
      handle={handle}
      menu={<RowMenu row={row} submit={submit} />}
    />
  );
}

function GroupBlock({
  term,
  rows,
  now,
  manual,
  submit,
  resetKey,
}: {
  term: Term | null;
  rows: StudioServiceRow[];
  now: string;
  manual: boolean;
  submit: Submit;
  /**
   * Bumps after a failed action on the shared fetcher: the group goes back to
   * the saved order if it sent an order since its last restart.
   */
  resetKey: number;
}) {
  const ids = useMemo(() => rows.map((row) => row.id), [rows]);
  const byId = useMemo(
    () => new Map(rows.map((row) => [row.id, row] as const)),
    [rows],
  );
  const labelOf = useCallback(
    (id: string) => {
      const row = byId.get(id);
      return studioLabel(row?.name, "服務");
    },
    [byId],
  );
  const onCommit = useCallback(
    (order: string[]) =>
      submit({ intent: "reorder", ids: JSON.stringify(order) }),
    [submit],
  );
  const reorder = useKeyboardReorder({ ids, labelOf, onCommit, resetKey });
  const ordered = reorder.order
    .map((id) => byId.get(id))
    .filter((row): row is StudioServiceRow => Boolean(row));
  const heading = term ? termLabel(term) : "沒有群組";
  const area = typeof term?.data.area === "string" ? term.data.area : null;

  return (
    <section className="studio-service-group" aria-label={heading}>
      <header className="studio-service-group__head">
        <h2 className="studio-service-group__title">{heading}</h2>
        <span className="studio-service-group__count">{rows.length}</span>
        {area ? (
          <span className="studio-service-group__area">
            {area === "software"
              ? "列在 /services/software"
              : area === "mixing"
                ? "列在 /mixing"
                : "列在 /song-transition"}
          </span>
        ) : null}
        {term?.archivedAt ? (
          <span className="studio-service-group__area">已封存的群組</span>
        ) : null}
      </header>
      <RowList
        label={`服務：${heading}`}
        rows={ordered}
        empty={null}
        renderRow={(row, index) => (
          <ServiceRowItem
            key={row.id}
            row={row}
            now={now}
            submit={submit}
            handle={
              manual ? (
                <OrderControls
                  label={labelOf(row.id)}
                  index={index}
                  total={ordered.length}
                  picked={reorder.picked === row.id}
                  onMove={(delta) => reorder.move(row.id, delta)}
                  handleProps={reorder.handleProps(row.id)}
                />
              ) : undefined
            }
          />
        )}
      />
      <p className="visually-hidden" aria-live="assertive">
        {reorder.announcement}
      </p>
    </section>
  );
}

export function ServiceList({
  rows,
  groups,
  filters,
  now,
}: {
  rows: StudioServiceRow[];
  groups: Term[];
  filters: Filters;
  now: string;
}) {
  const fetcher = useFetcher<ActionData>();
  const navigate = useNavigate();
  const { csrfToken } = useStudioSession();
  useActionToasts(fetcher);
  const failures = useFailureCount(fetcher);

  const submit = useCallback<Submit>(
    (fields) => fetcher.submit({ csrfToken, ...fields }, { method: "post" }),
    [fetcher, csrfToken],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "n" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTyping(event.target)
      ) {
        return;
      }
      event.preventDefault();
      navigate("/studio/services/new");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const filtered =
    Boolean(filters.q) ||
    filters.status !== "active" ||
    Boolean(filters.groupTermId);
  const blocks = groupServices(rows, groups);

  return (
    <StudioPage
      title="服務"
      status={
        <span className="studio-service-total">{`共 ${rows.length} 項服務`}</span>
      }
      actions={
        <>
          <Link
            className="studio-btn studio-btn--ghost studio-btn--compact"
            to="/studio/services/pricing"
          >
            價格
          </Link>
          <Link
            className="studio-btn studio-btn--primary studio-btn--compact"
            to="/studio/services/new"
            aria-keyshortcuts="n"
          >
            新增服務
          </Link>
        </>
      }
    >
      <FilterBar q={filters.q} status={filters.status} label="篩選服務">
        <label className="studio-field">
          <span className="studio-field__label">群組</span>
          <select
            name="group"
            className="studio-input studio-select"
            defaultValue={filters.groupTermId}
          >
            <option value="">所有群組</option>
            {groups.map((term) => (
              <option key={term.id} value={term.id}>
                {termLabel(term)}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>
      <p className="studio-hint studio-service-note">
        委託服務的價格來自「價格」頁，這裡只能查看。
        {filtered ? "清除篩選後才能調整順序。" : "用拖曳把手調整群組內的順序。"}
      </p>
      {blocks.length === 0 ? (
        filtered ? (
          <EmptyState
            title={
              filters.q ? `找不到符合「${filters.q}」的結果` : "沒有符合的服務"
            }
            action={
              <Link className="studio-link" to="/studio/services">
                清除篩選
              </Link>
            }
          />
        ) : (
          <EmptyState
            title="還沒有服務"
            body="先輸入名稱和群組來新增服務，價格之後再設定。"
            action={
              <Link
                className="studio-btn studio-btn--primary studio-btn--compact"
                to="/studio/services/new"
              >
                新增服務
              </Link>
            }
          />
        )
      ) : (
        <div className="studio-service-groups">
          {blocks.map((block) => (
            <GroupBlock
              key={block.term?.id ?? "none"}
              term={block.term}
              rows={block.rows}
              now={now}
              manual={!filtered}
              submit={submit}
              resetKey={failures}
            />
          ))}
        </div>
      )}
    </StudioPage>
  );
}
