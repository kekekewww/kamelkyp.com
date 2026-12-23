/**
 * Studio → Music list (brief §9, §25; admin-architecture §4.3, §4.12): the
 * homepage showreel slot, filters (search, status, artist, year, role,
 * featured, sort), ruled rows with flags and a row menu, and explicit order
 * controls (keyboard reorder) in manual order.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Link, useFetcher, useNavigate } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import { formatDuration } from "../../../lib/cms/media/summary";
import type {
  MusicListData,
  StudioMusicRow,
} from "../../../lib/cms/repositories/music.server";
import type { ActionResult } from "../../../lib/cms/studio/responses";
import type { LocalizedText } from "../../../lib/cms/types";
import { studioDate } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import { type Flag, StatusBadge } from "../ui/badges";
import {
  EmptyState,
  EntryRow,
  FilterBar,
  OrderControls,
  RowList,
  useKeyboardReorder,
} from "../ui/list";
import { useStudioSession } from "../ui/studio-session";
import { useToast } from "../ui/toast";
import { useFailureCount, useFetcherSettled } from "../ui/use-fetcher-settled";

function label(text: LocalizedText): string {
  return studioLabel(text, "");
}

function musicMeta(row: StudioMusicRow): string {
  return [
    label(row.artist),
    label(row.role),
    row.year ? String(row.year) : "",
    formatDuration(row.durationMs) ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function flagsOf(row: StudioMusicRow): Flag[] {
  const flags: Flag[] = [];
  if (row.isShowreel) flags.push("SHOWREEL");
  if (row.featured) flags.push("FEATURED");
  if (row.hasUnpublishedChanges) flags.push("CHANGES");
  if (row.todoContent) flags.push("TODO_CONTENT");
  return flags;
}

type Submit = (fields: Record<string, string>) => void;

function useListActions() {
  const fetcher = useFetcher<ActionResult>();
  const { csrfToken } = useStudioSession();
  const toast = useToast();
  const pending = useRef<string | null>(null);
  const submit: Submit = useCallback(
    (fields) => {
      pending.current = fields.intent ?? null;
      fetcher.submit({ ...fields, csrfToken }, { method: "post" });
    },
    [fetcher, csrfToken],
  );
  // The intent is captured at submit (`pending`), so it is right even when
  // React skipped the busy renders.
  useFetcherSettled(fetcher, {
    onSettled: (result) => {
      if (result && !result.ok) {
        toast.show({ tone: "error", message: result.message });
      } else if (result?.ok) {
        const messages: Record<string, string> = {
          reorder: "已儲存順序",
          feature: "已設為主頁精選",
          unfeature: "已從主頁移除",
          "set-showreel": "已設定主頁 Showreel",
          "clear-showreel": "已清除主頁 Showreel",
          archive: "已封存",
          restore: "已還原為草稿",
          duplicate: "已複製為草稿",
        };
        const message = messages[pending.current ?? ""];
        if (message) toast.show({ message });
      }
    },
  });
  // Bumps after a failed action; a manual order sent since the last restart
  // goes back to the server's (a failed row action leaves the list alone).
  const failures = useFailureCount(fetcher);
  return { submit, busy: fetcher.state !== "idle", failures };
}

function ShowreelSlot({
  showreel,
  submit,
}: {
  showreel: MusicListData["showreel"];
  submit: Submit;
}) {
  return (
    <section className="studio-showreel" aria-labelledby="showreel-label">
      <h2 className="studio-section-label" id="showreel-label">
        主頁 Showreel
      </h2>
      <div className="studio-showreel__line">
        <span className="studio-showreel__trace" aria-hidden="true" />
        {showreel ? (
          <>
            <Link
              className="studio-showreel__title"
              to={`/studio/music/${showreel.id}`}
            >
              {showreel.title}
            </Link>
            <StatusBadge status={showreel.status} />
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact"
              onClick={() =>
                submit({ intent: "clear-showreel", id: showreel.id })
              }
            >
              清除
            </button>
          </>
        ) : (
          <span className="studio-showreel__empty">尚未設定主頁 Showreel</span>
        )}
      </div>
      <p className="studio-hint">
        {showreel && showreel.status !== "published"
          ? "這首曲目發布後才會上線。"
          : ""}
        {showreel && !showreel.ready
          ? "需要試聽音訊、完整音訊或 YouTube 連結。"
          : ""}
        {showreel
          ? "不會自動播放：訪客需要自己按下播放。"
          : "選一首曲目：打開它的 ⋯ 選單，選擇「設為 Showreel」。不會自動播放：訪客需要自己按下播放。"}
      </p>
    </section>
  );
}

function RowMenu({ row, submit }: { row: StudioMusicRow; submit: Submit }) {
  const title = studioLabel(row.title, "未命名");
  const item = (intent: string, text: string) => (
    <li>
      <button
        type="button"
        className="studio-menu__item"
        onClick={(event) => {
          event.currentTarget.closest("details")?.removeAttribute("open");
          submit({ intent, id: row.id });
        }}
      >
        {text}
      </button>
    </li>
  );
  return (
    <details className="studio-menu">
      <summary
        className="studio-menu__toggle"
        aria-label={`「${title}」的操作`}
      >
        <span aria-hidden="true">⋯</span>
      </summary>
      <ul className="studio-menu__list">
        <li>
          <Link className="studio-menu__item" to={`/studio/music/${row.id}`}>
            編輯
          </Link>
        </li>
        {row.status !== "archived"
          ? item(
              row.featured ? "unfeature" : "feature",
              row.featured ? "從主頁移除" : "設為主頁精選",
            )
          : null}
        {row.status !== "archived" && !row.isShowreel && row.showreelReady
          ? item("set-showreel", "設為 Showreel")
          : null}
        {row.isShowreel ? item("clear-showreel", "取消 Showreel") : null}
        {item("duplicate", "建立副本")}
        {row.status === "archived"
          ? item("restore", "還原為草稿")
          : item("archive", "封存")}
      </ul>
    </details>
  );
}

function Filters({ data }: { data: MusicListData }) {
  const { filters, facets } = data;
  return (
    <FilterBar q={filters.q} status={filters.status} label="篩選音樂">
      <label className="visually-hidden" htmlFor="music-filter-artist">
        藝人
      </label>
      <select
        id="music-filter-artist"
        className="studio-input studio-select"
        name="artist"
        defaultValue={filters.artist}
      >
        <option value="">所有藝人</option>
        {facets.artists.map((artist) => (
          <option key={artist} value={artist}>
            {artist}
          </option>
        ))}
      </select>
      <label className="visually-hidden" htmlFor="music-filter-year">
        年份
      </label>
      <select
        id="music-filter-year"
        className="studio-input studio-select"
        name="year"
        defaultValue={filters.year ? String(filters.year) : ""}
      >
        <option value="">所有年份</option>
        {facets.years.map((year) => (
          <option key={year} value={String(year)}>
            {year}
          </option>
        ))}
      </select>
      <label className="visually-hidden" htmlFor="music-filter-role">
        角色
      </label>
      <select
        id="music-filter-role"
        className="studio-input studio-select"
        name="role"
        defaultValue={filters.role}
      >
        <option value="">所有角色</option>
        {facets.roles.map((role) => (
          <option key={role} value={role}>
            {role}
          </option>
        ))}
      </select>
      <label className="studio-check">
        <input
          type="checkbox"
          name="featured"
          value="1"
          defaultChecked={filters.featured}
        />
        <span>精選</span>
      </label>
      <label className="visually-hidden" htmlFor="music-filter-sort">
        排序
      </label>
      <select
        id="music-filter-sort"
        className="studio-input studio-select"
        name="sort"
        defaultValue={filters.sort}
      >
        <option value="order">手動排序</option>
        <option value="updated">最近更新</option>
        <option value="year">年份</option>
      </select>
    </FilterBar>
  );
}

export function MusicListView({ data }: { data: MusicListData }) {
  const navigate = useNavigate();
  const { submit, failures } = useListActions();
  const rows = data.rows;
  const byId = useMemo(
    () => new Map(rows.map((row) => [row.id, row] as const)),
    [rows],
  );
  const labelOf = useCallback(
    (id: string) => studioLabel(byId.get(id)?.title, "未命名"),
    [byId],
  );
  const reorder = useKeyboardReorder({
    ids: rows.map((row) => row.id),
    labelOf,
    onCommit: (order) =>
      submit({ intent: "reorder", ids: JSON.stringify(order) }),
    resetKey: failures,
  });
  const ordered = data.manualOrder
    ? reorder.order
        .map((id) => byId.get(id))
        .filter((row): row is StudioMusicRow => Boolean(row))
    : rows;

  // `n` opens a new entry (list pages, admin-architecture §4.15).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.key !== "n" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (target &&
          (target.isContentEditable ||
            ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)))
      ) {
        return;
      }
      event.preventDefault();
      navigate("/studio/music/new");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const { filters } = data;
  const filtered = Boolean(
    filters.q ||
      filters.artist ||
      filters.year ||
      filters.role ||
      filters.featured ||
      filters.status !== "active",
  );

  return (
    <StudioPage
      title="音樂"
      actions={
        <Link
          className="studio-btn studio-btn--primary studio-btn--compact"
          to="/studio/music/new"
        >
          新增音樂
        </Link>
      }
    >
      <div className="studio-music">
        <Link className="studio-link" to="/studio/music/deck">
          前後試聽與多檔上傳
        </Link>
        <ShowreelSlot showreel={data.showreel} submit={submit} />
        <Filters data={data} />
        <p className="visually-hidden" aria-live="assertive">
          {reorder.announcement}
        </p>
        <RowList
          label="音樂"
          rows={ordered}
          empty={
            filtered ? (
              <EmptyState
                title={
                  filters.q
                    ? `找不到符合「${filters.q}」的結果`
                    : "沒有符合的結果"
                }
                action={
                  <Link className="studio-link" to="/studio/music">
                    清除篩選
                  </Link>
                }
              />
            ) : (
              <EmptyState
                title="還沒有音樂"
                body="先新增一首曲目，再選一首設為主頁 Showreel。"
                action={
                  <Link
                    className="studio-btn studio-btn--secondary studio-btn--compact"
                    to="/studio/music/new"
                  >
                    新增音樂
                  </Link>
                }
              />
            )
          }
          renderRow={(row, index) => {
            const title = studioLabel(row.title, "");
            const english = row.title.en.trim();
            return (
              <EntryRow
                key={row.id}
                href={`/studio/music/${row.id}`}
                title={title}
                secondary={english && english !== title ? english : undefined}
                status={row.status}
                flags={flagsOf(row)}
                meta={musicMeta(row)}
                updated={studioDate(row.updatedAt)}
                highlighted={reorder.picked === row.id}
                handle={
                  data.manualOrder ? (
                    <OrderControls
                      label={studioLabel(row.title, "未命名")}
                      index={index}
                      total={ordered.length}
                      picked={reorder.picked === row.id}
                      onMove={(delta) => reorder.move(row.id, delta)}
                      handleProps={reorder.handleProps(row.id)}
                    />
                  ) : undefined
                }
                menu={<RowMenu row={row} submit={submit} />}
              />
            );
          }}
        />
      </div>
    </StudioPage>
  );
}
