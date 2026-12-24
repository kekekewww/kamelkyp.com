/**
 * Studio → Media (brief §18–19, admin-architecture §2.2, §5.11): upload and
 * URL registration panels, upload / analysis status, search and filters,
 * a ruled ledger of assets (thumbnail, type, size, duration or dimensions,
 * usage, state, copy URL, play) and cursor paging.
 */
import { useEffect, useId, useRef, useState } from "react";
import {
  Form,
  Link,
  useFetcher,
  useRevalidator,
  useSearchParams,
} from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import {
  formatBytes,
  formatDuration,
  type MediaSummary,
} from "../../../lib/cms/media/summary";
import type {
  LibraryItemView,
  MediaLibraryData,
} from "../../../lib/cms/repositories/media-library.server";
import type { MediaKind } from "../../../lib/cms/schemas/media-asset";
import { MEDIA_KIND_LABELS } from "../../../lib/cms/schemas/media-asset";
import { studioDate } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import { EmptyState } from "../ui/list";
import { MediaThumb } from "../ui/media-field";
import { StudioForm } from "../ui/studio-form";
import { useToast } from "../ui/toast";
import { useFetcherSettled } from "../ui/use-fetcher-settled";
import { CopyUrlButton } from "./copy-url";
import { MediaUploader } from "./uploader";

const KIND_OPTIONS: Array<{ value: MediaKind | ""; label: string }> = [
  { value: "", label: "所有類型" },
  ...(Object.keys(MEDIA_KIND_LABELS) as MediaKind[]).map((kind) => ({
    value: kind,
    label: MEDIA_KIND_LABELS[kind],
  })),
];

type ActionData = {
  ok?: boolean;
  message?: string;
  asset?: MediaSummary;
  assets?: number;
  usages?: number;
};

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function assetMeta(summary: MediaSummary): string {
  const parts: string[] = [MEDIA_KIND_LABELS[summary.kind]];
  const size = formatBytes(summary.sizeBytes);
  if (size) parts.push(size);
  const duration = formatDuration(summary.durationMs);
  if (duration) parts.push(duration);
  if (summary.width && summary.height) {
    parts.push(`${summary.width} × ${summary.height}`);
  }
  return parts.join(" · ");
}

function StatusStrip({ data }: { data: MediaLibraryData }) {
  const fetcher = useFetcher<ActionData>();
  const toast = useToast();
  useFetcherSettled(fetcher, {
    onSettled: (result) => {
      if (result?.ok) {
        toast.show({
          message: `已重建使用索引：${result.assets ?? 0} 個檔案共 ${result.usages ?? 0} 處使用`,
        });
      } else if (result) {
        toast.show({
          tone: "error",
          message: result.message ?? "無法重建使用索引。",
        });
      }
    },
  });

  const { uploads, analysis } = data;
  return (
    <section className="studio-media-status" aria-label="媒體狀態">
      <p className="studio-media-status__item">
        <span
          className="studio-media-status__dot"
          data-on={uploads.enabled ? "" : undefined}
          aria-hidden="true"
        />
        {uploads.enabled ? (
          <>
            上傳功能已開啟
            <span className="studio-media-status__host">{uploads.host}</span>
          </>
        ) : (
          <>
            上傳功能已關閉
            <span className="studio-media-status__note">
              沒有設定媒體儲存空間。仍可使用「加入 URL」。
            </span>
          </>
        )}
      </p>
      <p className="studio-media-status__item">
        <span
          className="studio-media-status__dot"
          data-on={analysis.enabled ? "" : undefined}
          aria-hidden="true"
        />
        {analysis.enabled ? "音訊分析已開啟" : "音訊分析已關閉"}
        {analysis.host ? (
          <span className="studio-media-status__host">{analysis.host}</span>
        ) : null}
        <span className="studio-media-status__note">
          {analysis.enabled
            ? "公開播放器會讀取這個主機上音訊的音量。"
            : analysis.host
              ? "請加上儲存空間的 CORS 規則，測試一個音訊檔案，再把主機加入 MEDIA_CORS_HOSTS。"
              : "請設定 MEDIA_PUBLIC_BASE_URL 才能提供上傳的檔案。"}
          {analysis.corsHosts.length > 0
            ? `分析適用於：${analysis.corsHosts.join("、")}。`
            : ""}
        </span>
      </p>
      {data.pendingCount > 0 ? (
        <p className="studio-media-status__item studio-media-status__item--warn">
          {`${data.pendingCount} 個上傳尚未完成或失敗`}
          <span className="studio-media-status__note">
            未完成的上傳會在 24 小時後移除。
          </span>
        </p>
      ) : null}
      <StudioForm fetcher={fetcher} className="studio-media-status__action">
        <button
          type="submit"
          name="intent"
          value="rebuild-usages"
          className="studio-btn studio-btn--ghost studio-btn--compact"
          aria-busy={fetcher.state !== "idle" || undefined}
        >
          {fetcher.state !== "idle" ? "重建中…" : "重建使用索引"}
        </button>
      </StudioForm>
    </section>
  );
}

function RegisterUrlPanel({ onDone }: { onDone: () => void }) {
  const fetcher = useFetcher<ActionData>();
  const toast = useToast();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  useFetcherSettled(fetcher, {
    onSettled: (result) => {
      if (result?.ok && result.asset) {
        toast.show({ message: `已加入 ${result.asset.filename}` });
        formRef.current?.reset();
        onDone();
      }
    },
  });

  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.message : null;
  return (
    <section className="studio-media-panel" aria-labelledby={`${id}-title`}>
      <h2 className="studio-section-label" id={`${id}-title`}>
        加入 URL
      </h2>
      <StudioForm
        fetcher={fetcher}
        ref={formRef}
        className="studio-media-register"
      >
        <label className="studio-field__label" htmlFor={`${id}-url`}>
          網址（https://）
        </label>
        <input
          id={`${id}-url`}
          className="studio-input"
          name="url"
          type="url"
          inputMode="url"
          required
          placeholder="https://www.youtube.com/watch?v=…"
          aria-describedby={`${id}-hint`}
        />
        <p className="studio-hint" id={`${id}-hint`}>
          YouTube、Google Drive、GitHub raw 音訊，或任何 https://
          的圖片、音訊、影片或 PDF。Dropbox 與 MediaFire 會保留為連結。
        </p>
        <div className="studio-picker__pair">
          <input
            className="studio-input"
            name="title.zh"
            lang="zh-Hant"
            aria-label="中文標題"
            placeholder="中文標題"
          />
          <input
            className="studio-input"
            name="title.en"
            lang="en"
            aria-label="英文標題"
            placeholder="英文標題"
          />
        </div>
        <div className="studio-picker__pair">
          <input
            className="studio-input"
            name="alt.zh"
            lang="zh-Hant"
            aria-label="中文替代文字（圖片）"
            placeholder="中文替代文字（圖片）"
          />
          <input
            className="studio-input"
            name="alt.en"
            lang="en"
            aria-label="英文替代文字（圖片）"
            placeholder="英文替代文字（圖片）"
          />
        </div>
        {error ? (
          <p className="studio-field__error" role="alert">
            {error}
          </p>
        ) : null}
        <div>
          <button
            type="submit"
            name="intent"
            value="register-url"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            aria-busy={fetcher.state !== "idle" || undefined}
          >
            {fetcher.state !== "idle" ? "加入中…" : "加入"}
          </button>
        </div>
      </StudioForm>
    </section>
  );
}

function Filters({ filters }: { filters: MediaLibraryData["filters"] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || isTyping(event.target)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const submit = () => formRef.current?.requestSubmit();
  return (
    <Form
      ref={formRef}
      method="get"
      role="search"
      aria-label="篩選媒體"
      className="studio-filterbar"
      preventScrollReset
    >
      <div className="studio-filterbar__search">
        <label className="visually-hidden" htmlFor={`${id}-q`}>
          搜尋媒體
        </label>
        <input
          ref={searchRef}
          id={`${id}-q`}
          className="studio-input"
          type="search"
          name="q"
          placeholder="搜尋檔名、標題、替代文字  /"
          defaultValue={filters.q}
        />
      </div>
      <label className="visually-hidden" htmlFor={`${id}-kind`}>
        類型
      </label>
      <select
        id={`${id}-kind`}
        className="studio-input studio-select studio-media-filter__kind"
        name="kind"
        defaultValue={filters.kind ?? ""}
        onChange={submit}
      >
        {KIND_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <fieldset className="studio-segmented">
        <legend className="visually-hidden">使用情況</legend>
        {[
          { value: "", label: "不限" },
          { value: "used", label: "使用中" },
          { value: "unused", label: "未使用" },
        ].map((option) => (
          <label className="studio-segmented__option" key={option.value}>
            <input
              type="radio"
              name="usage"
              value={option.value}
              defaultChecked={(filters.usage ?? "") === option.value}
              onChange={submit}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      <label className="studio-check studio-media-filter__check">
        <input
          type="checkbox"
          name="missingAlt"
          value="1"
          defaultChecked={filters.missingAlt}
          onChange={submit}
        />
        <span>缺少替代文字</span>
      </label>
      <label className="studio-check studio-media-filter__check">
        <input
          type="checkbox"
          name="archived"
          value="1"
          defaultChecked={filters.archived}
          onChange={submit}
        />
        <span>已封存</span>
      </label>
      <button
        type="submit"
        className="studio-btn studio-btn--ghost studio-btn--compact"
      >
        套用
      </button>
    </Form>
  );
}

function usageLabel(item: LibraryItemView): string {
  if (item.usageUnknown)
    return item.usageCount ? "使用中，總數待確認" : "使用情況待確認";
  if (item.usageCount === 0) return "未使用";
  return `用於 ${item.usageCount} 處`;
}

function Row({ item }: { item: LibraryItemView }) {
  const { summary } = item;
  const title = studioLabel(summary.title, "");
  const playable =
    Boolean(summary.url) &&
    (summary.kind === "audio" || summary.kind === "video") &&
    item.provider !== "youtube";
  return (
    <li className="studio-media-row" data-state={summary.state}>
      <MediaThumb asset={summary} />
      <div className="studio-media-row__main">
        <Link
          className="studio-media-row__name"
          to={`/studio/media/${summary.id}`}
        >
          {summary.filename}
        </Link>
        {title ? (
          <span className="studio-media-row__title">{title}</span>
        ) : null}
        <span className="studio-media-row__meta">{assetMeta(summary)}</span>
      </div>
      <div className="studio-media-row__flags">
        <span className="studio-media-row__usage">{usageLabel(item)}</span>
        {item.publishedUsageCount > 0 ? (
          <span className="studio-badge studio-badge--published">已上線</span>
        ) : null}
        {item.missingAlt ? (
          <span className="studio-badge studio-media-flag--warn">
            缺少替代文字
          </span>
        ) : null}
        {summary.state === "pending" ? (
          <span className="studio-badge studio-media-flag--warn">
            上傳未完成
          </span>
        ) : null}
        {summary.state === "failed" ? (
          <span className="studio-badge studio-media-flag--danger">
            上傳失敗
          </span>
        ) : null}
        {item.archived ? (
          <span className="studio-badge studio-badge--archived">已封存</span>
        ) : null}
      </div>
      <span className="studio-media-row__date">
        {studioDate(item.createdAt)}
      </span>
      <div className="studio-media-row__actions">
        {summary.url ? <CopyUrlButton url={summary.url} /> : null}
        {playable && summary.url ? (
          <details className="studio-media-row__play">
            <summary className="studio-btn studio-btn--ghost studio-btn--compact">
              播放
            </summary>
            {summary.kind === "audio" ? (
              // biome-ignore lint/a11y/useMediaCaption: owner-side preview of an uploaded file
              <audio controls preload="none" src={summary.url} />
            ) : (
              // biome-ignore lint/a11y/useMediaCaption: owner-side preview of an uploaded file
              <video controls preload="none" src={summary.url} />
            )}
          </details>
        ) : null}
      </div>
    </li>
  );
}

function pageHref(params: URLSearchParams, cursor: string | null): string {
  const next = new URLSearchParams(params);
  if (cursor) next.set("cursor", cursor);
  else next.delete("cursor");
  const query = next.toString();
  return query ? `?${query}` : "?";
}

export function MediaLibraryView({ data }: { data: MediaLibraryData }) {
  const [params] = useSearchParams();
  const revalidator = useRevalidator();
  const toast = useToast();
  const [panel, setPanel] = useState<"upload" | "url" | null>(() =>
    params.get("upload") === "1" ? "upload" : null,
  );
  const deleted = params.get("deleted");
  const shownDeleted = useRef<string | null>(null);
  useEffect(() => {
    if (deleted && shownDeleted.current !== deleted) {
      shownDeleted.current = deleted;
      toast.show({ message: `已刪除 ${deleted}` });
    }
  }, [deleted, toast]);

  const filtered = Boolean(
    data.filters.q ||
      data.filters.kind ||
      data.filters.usage ||
      data.filters.missingAlt ||
      data.filters.archived,
  );
  const toggle = (value: "upload" | "url") =>
    setPanel((current) => (current === value ? null : value));

  return (
    <StudioPage
      title="媒體庫"
      actions={
        <>
          <button
            type="button"
            className="studio-btn studio-btn--primary studio-btn--compact"
            aria-expanded={panel === "upload"}
            onClick={() => toggle("upload")}
          >
            上傳
          </button>
          <button
            type="button"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            aria-expanded={panel === "url"}
            onClick={() => toggle("url")}
          >
            加入 URL
          </button>
        </>
      }
    >
      <div className="studio-media">
        <StatusStrip data={data} />
        {panel === "upload" ? (
          <section className="studio-media-panel" aria-label="上傳">
            <MediaUploader
              variant="library"
              onUploaded={() => revalidator.revalidate()}
            />
          </section>
        ) : null}
        {panel === "url" ? (
          <RegisterUrlPanel onDone={() => revalidator.revalidate()} />
        ) : null}
        <Filters filters={data.filters} />
        {data.items.length === 0 ? (
          filtered ? (
            <EmptyState
              title="沒有符合篩選條件的媒體"
              action={
                <Link className="studio-link" to="/studio/media">
                  清除篩選
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="還沒有媒體"
              body="上傳檔案或加入 URL，開始建立媒體庫。"
              action={
                <button
                  type="button"
                  className="studio-btn studio-btn--secondary studio-btn--compact"
                  onClick={() => setPanel("upload")}
                >
                  上傳
                </button>
              }
            />
          )
        ) : (
          <ul className="studio-media-rows" aria-label="媒體檔案">
            {data.items.map((item) => (
              <Row key={item.summary.id} item={item} />
            ))}
          </ul>
        )}
        {data.next || data.filters.cursor ? (
          <nav className="studio-media-pager" aria-label="分頁">
            {data.filters.cursor ? (
              <Link className="studio-link" to={pageHref(params, null)}>
                最新
              </Link>
            ) : null}
            {data.next ? (
              <Link className="studio-link" to={pageHref(params, data.next)}>
                較舊的媒體
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </StudioPage>
  );
}
