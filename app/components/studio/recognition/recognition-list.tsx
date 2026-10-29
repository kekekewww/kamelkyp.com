/**
 * Recognition list (admin-architecture §4.3): filters year and type, status,
 * search in both locales; rows grouped in a year rail in public order
 * (year → date → manual order), with order controls where manual order
 * decides the public position.
 */
import { Link } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type { EntryStatus, LocalizedText } from "../../../lib/cms/types";
import { studioRelative } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import {
  EmptyState,
  EntryRow,
  FilterBar,
  type Flag,
  SegmentedControl,
  Select,
  type StatusFilter,
} from "../ui";
import { groupByYear } from "./kit/editorial";
import {
  NewEntryLink,
  RowMenu,
  submitFilters,
  TieOrderedRows,
  useListActions,
  YearRail,
} from "./kit/list-kit";
import { recognitionTieKey } from "./recognition-form";

export type RecognitionListRow = {
  id: string;
  status: EntryStatus;
  todoContent: boolean;
  featured: boolean;
  hasUnpublishedChanges: boolean;
  event: LocalizedText;
  organization: LocalizedText;
  result: LocalizedText;
  year: number | null;
  date: string | null;
  typeTermId: string | null;
  updatedAt: string;
};

export type RecognitionListProps = {
  rows: readonly RecognitionListRow[];
  facets: { years: readonly number[]; types: readonly Term[] };
  filters: {
    q: string;
    status: StatusFilter;
    year: number | null;
    typeTermId: string | null;
    sort: "public" | "updated";
  };
  now: string;
};

const BASE = "/studio/recognition";

function secondary(text: LocalizedText): string | undefined {
  const zh = text.zh.trim();
  const en = text.en.trim();
  return zh && en && zh !== en ? en : undefined;
}

export function RecognitionList({
  rows,
  facets,
  filters,
  now,
}: RecognitionListProps) {
  const actions = useListActions({ editorBase: BASE });
  const typeLabel = new Map(
    facets.types.map((term) => [term.id, term.label.en || term.label.zh]),
  );
  const filtered =
    Boolean(filters.q) ||
    filters.status !== "active" ||
    filters.year !== null ||
    filters.typeTermId !== null;
  const reorderable = filters.sort === "public" && !filtered;

  const renderRow = (row: RecognitionListRow, handle: React.ReactNode) => {
    const title = studioLabel(row.event, "");
    const label = title || "未命名";
    const flags: Flag[] = [];
    if (row.featured) flags.push("FEATURED");
    if (row.hasUnpublishedChanges) flags.push("CHANGES");
    if (row.todoContent) flags.push("TODO_CONTENT");
    const meta = [
      row.typeTermId ? typeLabel.get(row.typeTermId) : "沒有類型",
      row.date ?? (filters.sort === "updated" ? row.year : null),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <EntryRow
        key={row.id}
        href={`${BASE}/${row.id}`}
        title={title}
        secondary={secondary(row.event)}
        status={row.status}
        flags={flags}
        meta={meta}
        updated={studioRelative(row.updatedAt, now)}
        handle={handle ?? undefined}
        menu={
          <RowMenu
            label={label}
            items={[
              { label: "編輯", href: `${BASE}/${row.id}` },
              {
                label: "預覽",
                href: `/studio/preview/recognition/${row.id}?locale=zh`,
                newTab: true,
              },
              {
                label: "複製",
                onSelect: () => actions.submit("duplicate", { id: row.id }),
              },
              ...(row.status === "archived"
                ? [
                    {
                      label: "還原為草稿",
                      onSelect: () => actions.submit("restore", { id: row.id }),
                    },
                  ]
                : [
                    {
                      label: row.featured ? "從主頁移除" : "設為主頁精選",
                      onSelect: () =>
                        actions.submit(row.featured ? "unfeature" : "feature", {
                          id: row.id,
                        }),
                    },
                    {
                      label: "封存",
                      onSelect: () => actions.submit("archive", { id: row.id }),
                    },
                  ]),
            ]}
          />
        }
      />
    );
  };

  const list = (items: readonly RecognitionListRow[], label: string) => (
    <TieOrderedRows
      label={label}
      rows={items}
      reorderable={reorderable}
      tieKeyOf={recognitionTieKey}
      idOf={(row) => row.id}
      labelOf={(row) => studioLabel(row.event, "未命名")}
      onCommit={(ids) =>
        actions.submit("reorder", { ids: JSON.stringify(ids) })
      }
      renderRow={renderRow}
      resetKey={actions.failures}
    />
  );

  return (
    <StudioPage
      title="獲獎與肯定"
      actions={<NewEntryLink href={`${BASE}/new`} label="新增獲獎與肯定" />}
    >
      <FilterBar q={filters.q} status={filters.status} label="篩選獲獎與肯定">
        <Select
          name="year"
          label="年份"
          placeholder="所有年份"
          defaultValue={filters.year ? String(filters.year) : ""}
          options={facets.years.map((year) => ({
            value: String(year),
            label: String(year),
          }))}
          onChange={submitFilters}
        />
        <Select
          name="type"
          label="類型"
          placeholder="所有類型"
          defaultValue={filters.typeTermId ?? ""}
          options={facets.types.map((term) => ({
            value: term.id,
            label: term.label.en || term.label.zh,
          }))}
          onChange={submitFilters}
        />
        <SegmentedControl
          name="sort"
          legend="排序"
          defaultValue={filters.sort}
          options={[
            { value: "public", label: "公開順序" },
            { value: "updated", label: "最近更新" },
          ]}
          onChange={submitFilters}
        />
      </FilterBar>

      <p className="p3-count" aria-live="polite">
        <span className="p3-count__n">{`共 ${rows.length} 筆`}</span>
        {reorderable && rows.length > 1 ? (
          <span>最新的年份在前。同一年份且同一日期的項目可以調整順序。</span>
        ) : null}
      </p>

      {rows.length === 0 ? (
        filtered ? (
          <EmptyState
            title={
              filters.q
                ? `找不到符合「${filters.q}」的結果`
                : "沒有符合這些篩選條件的項目"
            }
            action={
              <Link className="studio-link" to={BASE}>
                清除篩選
              </Link>
            }
          />
        ) : (
          <EmptyState
            title="還沒有獲獎與肯定"
            body="獎項、刊物、演講、活動、競賽與研究，各自在這裡建立一筆紀錄。草稿在發布前不會公開。"
            action={
              <Link
                className="studio-btn studio-btn--primary"
                to={`${BASE}/new`}
              >
                新增獲獎與肯定
              </Link>
            }
          />
        )
      ) : filters.sort === "updated" ? (
        <div className="studio-rows">
          {list(rows, "獲獎與肯定，依最近更新排序")}
        </div>
      ) : (
        groupByYear(rows, (row) => row.year).map((group) => (
          <YearRail
            key={group.year ?? "none"}
            year={group.year}
            count={group.rows.length}
          >
            {list(
              group.rows,
              group.year === null
                ? "沒有年份的獲獎與肯定"
                : `${group.year} 年的獲獎與肯定`,
            )}
          </YearRail>
        ))
      )}
    </StudioPage>
  );
}
