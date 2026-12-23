/**
 * `/studio/projects` (admin-architecture §4.3, §4.12): homepage order,
 * URL-driven filters, ruled rows that open the editor, a `⋯` menu per row
 * and explicit ordering in manual mode. Reversible actions happen at once
 * and offer Undo; nothing on this page deletes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import { studioRelative } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import {
  EmptyState,
  EntryRow,
  FilterBar,
  type Flag,
  OrderControls,
  RowList,
  Select,
  useKeyboardReorder,
  useToast,
} from "../ui";
import { FeaturedStrip, withHighlight } from "./featured-strip";
import { hasActiveFilters } from "./project-list";
import { RowMenu } from "./row-menu";
import type {
  ProjectActionData,
  ProjectsListData,
  StudioProjectRow,
} from "./types";
import { type SentFields, useProjectSubmit } from "./use-project-submit";

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function rowFlags(row: StudioProjectRow): Flag[] {
  const flags: Flag[] = [];
  if (row.hasUnpublishedChanges) flags.push("CHANGES");
  if (row.todoContent) flags.push("TODO_CONTENT");
  if (row.featured) flags.push("FEATURED");
  return flags;
}

function rowMeta(
  row: StudioProjectRow,
  labels: ProjectsListData["categoryLabels"],
): string {
  const parts: string[] = [];
  if (row.year) parts.push(String(row.year));
  const primary = row.primaryCategoryId
    ? studioLabel(labels[row.primaryCategoryId], "")
    : null;
  if (primary) {
    const others = row.categoryIds.filter(
      (id) => id !== row.primaryCategoryId,
    ).length;
    parts.push(others ? `${primary} +${others}` : primary);
  }
  if (!row.listed) parts.push("不公開列出");
  return parts.join(" · ") || "沒有年份或類別";
}

const label = (row: { label: string }) => row.label || "未命名";

/** Toast copy for a finished row action (and its Undo). */
function useRowFeedback(
  submitRef: { current: (fields: SentFields) => void },
  rowsById: Map<string, StudioProjectRow>,
) {
  const toast = useToast();
  const navigate = useNavigate();
  // The result arrives after revalidation, when an archived row has already
  // left the default (active) list; remember every name the list has shown.
  const knownNames = useRef(new Map<string, string>());
  for (const [id, row] of rowsById) knownNames.current.set(id, label(row));
  return useCallback(
    (data: ProjectActionData, sent: SentFields) => {
      const name =
        knownNames.current.get(sent.id ?? "") ?? label({ label: "" });
      if (!data.ok) {
        toast.show({
          tone: "error",
          message: data.message ?? "無法完成這個操作。",
        });
        return;
      }
      const undo = (fields: SentFields) => ({
        label: "復原",
        onAction: () => submitRef.current(fields),
      });
      switch (sent.intent) {
        case "feature":
          toast.show({
            message: `已將「${name}」設為主頁精選`,
            action: undo({ intent: "unfeature", id: sent.id ?? "" }),
          });
          break;
        case "unfeature":
          toast.show({
            message: `已將「${name}」從主頁移除`,
            action: undo({ intent: "feature", id: sent.id ?? "" }),
          });
          break;
        case "archive":
          toast.show({
            message: `已封存「${name}」`,
            action: undo({
              intent: "restore",
              id: sent.id ?? "",
              republish: data.wasPublished ? "1" : "0",
            }),
          });
          break;
        case "restore":
          toast.show({
            message:
              data.status === "published"
                ? `已還原並發布「${name}」`
                : data.republished === false
                  ? `已將「${name}」還原為草稿；需要修正後才能發布`
                  : `已將「${name}」還原為草稿`,
          });
          break;
        case "duplicate":
          toast.show({
            message: `已將「${name}」複製為草稿`,
            action: {
              label: "開啟副本",
              onAction: () => navigate(`/studio/projects/${data.id}`),
            },
          });
          break;
        default:
          break;
      }
    },
    [toast, navigate, submitRef],
  );
}

export function ProjectsListView({ data }: { data: ProjectsListData }) {
  const navigate = useNavigate();
  const toast = useToast();
  // Bumps after a failed reorder; the list that sent it (strip or rows) goes
  // back to the server order, the other keeps a pick in progress.
  const [orderFailures, setOrderFailures] = useState(0);
  const filtered = hasActiveFilters(data.query);
  const rowsById = useMemo(
    () => new Map([...data.rows, ...data.featured].map((row) => [row.id, row])),
    [data.rows, data.featured],
  );

  // Row actions and their Undo share one fetcher.
  const submitRef = useRef<(fields: SentFields) => void>(() => {});
  const feedback = useRowFeedback(submitRef, rowsById);
  const rowAction = useProjectSubmit(feedback);
  submitRef.current = rowAction.submit;

  const orderAction = useProjectSubmit((result) => {
    if (result.ok) {
      toast.show({ message: "已儲存順序" });
    } else {
      toast.show({
        tone: "error",
        message: result.message ?? "順序沒有儲存，請再試一次。",
      });
      setOrderFailures((count) => count + 1);
    }
  });

  // `n` starts a new project (single-key shortcuts ignore text fields).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "n" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.defaultPrevented ||
        isTyping(event.target)
      ) {
        return;
      }
      event.preventDefault();
      navigate("/studio/projects/new");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const count = data.rows.length;

  return (
    <StudioPage
      title="作品"
      status={
        <span className="projects-count">
          {filtered ? `找到 ${count} 件作品` : `共 ${count} 件作品`}
        </span>
      }
      actions={
        <Link
          className="studio-btn studio-btn--primary"
          to="/studio/projects/new"
        >
          新增作品
        </Link>
      }
    >
      <FeaturedStrip
        resetKey={orderFailures}
        rows={data.featured}
        limit={data.featuredLimit}
        busy={orderAction.busy}
        onReorder={(ids) =>
          orderAction.submit({
            intent: "reorder",
            field: "featured_order",
            ids: JSON.stringify(ids),
          })
        }
        onRemove={(row) =>
          rowAction.submit({ intent: "unfeature", id: row.id })
        }
      />

      <FilterBar
        key={JSON.stringify(data.query)}
        q={data.query.q}
        status={data.query.status}
        label="篩選作品"
      >
        <TypeFilters data={data} />
      </FilterBar>

      {!data.manualOrder && data.rows.length > 1 ? (
        <p className="projects-order-hint">
          {filtered ? (
            <>
              需要在手動排序下顯示完整清單，才能調整順序。
              <Link className="studio-link" to="/studio/projects">
                清除篩選
              </Link>
            </>
          ) : (
            "將「排序」切換為「手動排序」後，才能調整作品順序。"
          )}
        </p>
      ) : null}

      <ProjectRows
        resetKey={orderFailures}
        data={data}
        filtered={filtered}
        onRowAction={rowAction.submit}
        onReorder={(ids) =>
          orderAction.submit({
            intent: "reorder",
            field: "sort_order",
            ids: JSON.stringify(ids),
          })
        }
      />
    </StudioPage>
  );
}

function ProjectRows({
  data,
  filtered,
  onRowAction,
  onReorder,
  resetKey,
}: {
  data: ProjectsListData;
  filtered: boolean;
  onRowAction: (fields: SentFields) => void;
  onReorder: (ids: string[]) => void;
  /** Bumps after a failed reorder: the rows go back to the saved order. */
  resetKey: number;
}) {
  const byId = useMemo(
    () => new Map(data.rows.map((row) => [row.id, row])),
    [data.rows],
  );
  const labelOf = useCallback(
    (id: string) => label(byId.get(id) ?? { label: "" }),
    [byId],
  );
  const reorder = useKeyboardReorder({
    ids: data.rows.map((row) => row.id),
    labelOf,
    onCommit: onReorder,
    resetKey,
  });
  const [moved, setMoved] = useState<string | null>(null);
  useEffect(() => {
    if (!moved) return;
    const timer = window.setTimeout(() => setMoved(null), 700);
    return () => window.clearTimeout(timer);
  }, [moved]);

  const manual = data.manualOrder;
  const rows = manual
    ? reorder.order
        .map((id) => byId.get(id))
        .filter((row): row is StudioProjectRow => Boolean(row))
    : data.rows;

  const empty = filtered ? (
    <EmptyState
      title={
        data.query.q
          ? `找不到符合「${data.query.q}」的結果`
          : "沒有符合這些篩選條件的作品"
      }
      body="試試其他關鍵字，或顯示所有未封存的作品。"
      action={
        <Link
          className="studio-btn studio-btn--secondary"
          to="/studio/projects"
        >
          清除篩選
        </Link>
      }
    />
  ) : (
    <EmptyState
      title="還沒有作品"
      body="先輸入標題就好，其他之後再補。草稿不會公開。"
      action={
        <Link
          className="studio-btn studio-btn--primary"
          to="/studio/projects/new"
        >
          新增作品
        </Link>
      }
    />
  );

  return (
    <div className="projects-list">
      <RowList
        label="作品"
        rows={rows}
        empty={empty}
        head={
          <>
            <span>標題</span>
            <span className="projects-rows__head-meta">
              狀態 · 年份 · 類別 · 更新時間
            </span>
          </>
        }
        renderRow={(row, index) => (
          <EntryRow
            key={row.id}
            href={`/studio/projects/${row.id}`}
            title={row.label}
            secondary={row.secondary ?? undefined}
            status={row.status}
            flags={rowFlags(row)}
            meta={rowMeta(row, data.categoryLabels)}
            updated={studioRelative(row.updatedAt, data.now)}
            highlighted={moved === row.id}
            handle={
              manual ? (
                <OrderControls
                  label={label(row)}
                  index={index}
                  total={rows.length}
                  picked={reorder.picked === row.id}
                  onMove={(delta) => {
                    setMoved(row.id);
                    reorder.move(row.id, delta);
                  }}
                  handleProps={withHighlight(reorder.handleProps(row.id), () =>
                    setMoved(row.id),
                  )}
                />
              ) : undefined
            }
            menu={
              <RowMenu label={label(row)}>
                <Link
                  className="projects-menu__item"
                  to={`/studio/projects/${row.id}`}
                >
                  編輯
                </Link>
                <a
                  className="projects-menu__item"
                  href={`/studio/preview/projects/${row.id}?locale=zh`}
                  target="_blank"
                  rel="noopener"
                >
                  預覽
                </a>
                <button
                  type="button"
                  className="projects-menu__item"
                  onClick={() =>
                    onRowAction({ intent: "duplicate", id: row.id })
                  }
                >
                  建立副本
                </button>
                {row.status !== "archived" ? (
                  <button
                    type="button"
                    className="projects-menu__item"
                    onClick={() =>
                      onRowAction({
                        intent: row.featured ? "unfeature" : "feature",
                        id: row.id,
                      })
                    }
                  >
                    {row.featured ? "從主頁移除" : "設為主頁精選"}
                  </button>
                ) : null}
                {row.status === "archived" ? (
                  <button
                    type="button"
                    className="projects-menu__item"
                    onClick={() =>
                      onRowAction({ intent: "restore", id: row.id })
                    }
                  >
                    還原為草稿
                  </button>
                ) : (
                  <button
                    type="button"
                    className="projects-menu__item"
                    onClick={() =>
                      onRowAction({ intent: "archive", id: row.id })
                    }
                  >
                    封存
                  </button>
                )}
                {manual && rows.length > 1 ? (
                  <MoveToPosition
                    total={rows.length}
                    current={index}
                    onMove={(target) => {
                      setMoved(row.id);
                      reorder.move(row.id, target - index);
                    }}
                  />
                ) : null}
              </RowMenu>
            }
          />
        )}
      />
      <p className="visually-hidden" aria-live="assertive">
        {reorder.announcement}
      </p>
    </div>
  );
}

const PHONE = "(max-width: 767px)";

/**
 * Category, year, homepage and sort. Always visible on wider screens; on
 * phones they fold into a "Filters" disclosure (admin-architecture §4.14)
 * that names how many are active.
 */
function TypeFilters({ data }: { data: ProjectsListData }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const { query } = data;
  const active = [
    query.categoryId,
    query.year,
    query.featured,
    query.sort === "order" ? null : query.sort,
  ].filter((value) => value !== null).length;

  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const media = window.matchMedia(PHONE);
    const apply = () => {
      details.open = !media.matches;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  const submitOnChange = (event: React.ChangeEvent<HTMLSelectElement>) =>
    event.currentTarget.form?.requestSubmit();

  return (
    <details className="projects-filters" ref={ref} open>
      <summary className="projects-filters__toggle">
        {active ? `篩選 · ${active}` : "篩選"}
      </summary>
      <div className="projects-filters__body">
        <Select
          name="category"
          label="類別"
          placeholder="全部"
          defaultValue={query.categoryId ?? ""}
          options={data.facets.categories.map((term) => ({
            value: term.id,
            label: studioLabel(term.label, ""),
          }))}
          onChange={submitOnChange}
        />
        <Select
          name="year"
          label="年份"
          placeholder="全部"
          defaultValue={query.year ? String(query.year) : ""}
          options={data.facets.years.map((year) => ({
            value: String(year),
            label: String(year),
          }))}
          onChange={submitOnChange}
        />
        <Select
          name="featured"
          label="主頁"
          placeholder="不限"
          defaultValue={
            query.featured === null ? "" : query.featured ? "1" : "0"
          }
          options={[
            { value: "1", label: "精選" },
            { value: "0", label: "未精選" },
          ]}
          onChange={submitOnChange}
        />
        <Select
          name="sort"
          label="排序"
          defaultValue={query.sort}
          options={[
            { value: "order", label: "手動排序" },
            { value: "updated", label: "最近更新" },
            { value: "year", label: "年份" },
          ]}
          onChange={submitOnChange}
        />
      </div>
    </details>
  );
}

/** "Move to position…" inside the row menu (manual order only). */
function MoveToPosition({
  total,
  current,
  onMove,
}: {
  total: number;
  current: number;
  onMove: (index: number) => void;
}) {
  const [value, setValue] = useState(String(current + 1));
  const target = Number(value);
  const valid = Number.isInteger(target) && target >= 1 && target <= total;
  return (
    <div className="projects-menu__move">
      <label className="projects-menu__move-label">
        移到第幾個
        <input
          className="studio-input projects-menu__move-input"
          type="number"
          inputMode="numeric"
          min={1}
          max={total}
          value={value}
          onChange={(event) => setValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && valid) {
              event.preventDefault();
              onMove(target - 1);
            }
          }}
        />
      </label>
      <button
        type="button"
        className="studio-btn studio-btn--secondary studio-btn--compact projects-menu__item"
        disabled={!valid || target === current + 1}
        onClick={() => onMove(target - 1)}
      >
        移動
      </button>
    </div>
  );
}
