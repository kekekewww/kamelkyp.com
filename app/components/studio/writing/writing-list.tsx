/**
 * Writing list (admin-architecture §4.3): filters platform, status and
 * category, search in both locales; rows in a year rail in public order
 * (date → manual order). Each row says whether it is an article page or a
 * card that links out.
 */
import { Link } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type { WritingPlatform } from "../../../lib/cms/schemas/writing";
import type { EntryStatus, LocalizedText } from "../../../lib/cms/types";
import { studioRelative } from "../../../lib/time/studio-display";
import { groupByYear } from "../recognition/kit/editorial";
import {
  NewEntryLink,
  RowMenu,
  submitFilters,
  TieOrderedRows,
  useListActions,
  YearRail,
} from "../recognition/kit/list-kit";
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
import {
  PLATFORM_OPTIONS,
  platformDisplay,
  writingRoute,
  writingTieKey,
} from "./writing-form";

export type WritingListRow = {
  id: string;
  status: EntryStatus;
  todoContent: boolean;
  featured: boolean;
  hasUnpublishedChanges: boolean;
  listed: boolean;
  title: LocalizedText;
  slug: string;
  date: string | null;
  platform: WritingPlatform;
  platformLabel: string | null;
  categoryTermId: string | null;
  externalUrl: string | null;
  hasContent: { zh: boolean; en: boolean };
  updatedAt: string;
};

type WritingListProps = {
  rows: readonly WritingListRow[];
  facets: { categories: readonly Term[] };
  filters: {
    q: string;
    platform: WritingPlatform | null;
    categoryTermId: string | null;
    status: StatusFilter;
    sort: "public" | "updated";
  };
  now: string;
};

const BASE = "/studio/writing";

function secondary(text: LocalizedText): string | undefined {
  const zh = text.zh.trim();
  const en = text.en.trim();
  return zh && en && zh !== en ? en : undefined;
}

function yearOf(date: string | null): number | null {
  const year = Number(date?.slice(0, 4));
  return Number.isInteger(year) && year > 0 ? year : null;
}

function routeLabel(row: WritingListRow): string {
  const route = writingRoute(row);
  if (route.kind === "article") return "文章頁面";
  if (route.kind === "link") return "外部連結 ↗";
  return "缺少連結";
}

export function WritingList({ rows, facets, filters, now }: WritingListProps) {
  const actions = useListActions({ editorBase: BASE });
  const categoryLabel = new Map(
    facets.categories.map((term) => [term.id, term.label.en || term.label.zh]),
  );
  const filtered =
    Boolean(filters.q) ||
    filters.status !== "active" ||
    filters.platform !== null ||
    filters.categoryTermId !== null;
  const reorderable = filters.sort === "public" && !filtered;

  const renderRow = (row: WritingListRow, handle: React.ReactNode) => {
    const title = studioLabel(row.title, "");
    const label = title || "未命名";
    const flags: Flag[] = [];
    if (row.featured) flags.push("FEATURED");
    if (row.hasUnpublishedChanges) flags.push("CHANGES");
    if (row.todoContent) flags.push("TODO_CONTENT");
    const meta = [
      row.date ? row.date.replaceAll("-", ".") : "沒有日期",
      platformDisplay(row.platform, row.platformLabel),
      routeLabel(row),
      row.categoryTermId ? categoryLabel.get(row.categoryTermId) : null,
      row.listed ? null : "不公開列出",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <EntryRow
        key={row.id}
        href={`${BASE}/${row.id}`}
        title={title}
        secondary={secondary(row.title)}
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
                href: `/studio/preview/writing/${row.id}?locale=zh`,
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

  const list = (items: readonly WritingListRow[], label: string) => (
    <TieOrderedRows
      label={label}
      rows={items}
      reorderable={reorderable}
      tieKeyOf={writingTieKey}
      idOf={(row) => row.id}
      labelOf={(row) => studioLabel(row.title, "未命名")}
      onCommit={(ids) =>
        actions.submit("reorder", { ids: JSON.stringify(ids) })
      }
      renderRow={renderRow}
      resetKey={actions.failures}
    />
  );

  return (
    <StudioPage
      title="文章"
      actions={<NewEntryLink href={`${BASE}/new`} label="新增文章" />}
    >
      <FilterBar q={filters.q} status={filters.status} label="篩選文章">
        <Select
          name="platform"
          label="平台"
          placeholder="所有平台"
          defaultValue={filters.platform ?? ""}
          options={PLATFORM_OPTIONS}
          onChange={submitFilters}
        />
        <Select
          name="category"
          label="類別"
          placeholder="所有類別"
          defaultValue={filters.categoryTermId ?? ""}
          options={facets.categories.map((term) => ({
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
          <span>最新的在前。同一日期的項目可以調整順序。</span>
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
            title="還沒有文章"
            body="在這裡撰寫文章，或新增連到 Threads、Instagram、Medium 或 Devpost 貼文的卡片。草稿在發布前不會公開。"
            action={
              <Link
                className="studio-btn studio-btn--primary"
                to={`${BASE}/new`}
              >
                新增文章
              </Link>
            }
          />
        )
      ) : filters.sort === "updated" ? (
        <div className="studio-rows">{list(rows, "文章，依最近更新排序")}</div>
      ) : (
        groupByYear(rows, (row) => yearOf(row.date)).map((group) => (
          <YearRail
            key={group.year ?? "none"}
            year={group.year}
            count={group.rows.length}
            emptyLabel="沒有日期"
          >
            {list(
              group.rows,
              group.year === null ? "沒有日期的文章" : `${group.year} 年的文章`,
            )}
          </YearRail>
        ))
      )}
    </StudioPage>
  );
}
