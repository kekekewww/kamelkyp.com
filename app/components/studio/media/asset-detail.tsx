/**
 * Studio → Media → asset (admin-architecture §4.4 "Media asset", §4.9):
 * preview, facts, public URL (copy), title / alt text / caption ZH·EN,
 * credit, focal point (images: a 5 × 5 grid of radio buttons over the image,
 * rendered with classes, no inline style), preview range (audio/video), tags,
 * every usage with a link, audio analysis status with "Test CORS", archive,
 * and delete with the safety rules (refused while live; drafts listed).
 * A picture the page editor's draft or release uses can be neither archived
 * nor deleted.
 */
import { useId, useState } from "react";
import { Link, useFetcher } from "react-router";
import {
  formatBytes,
  formatDuration,
  type MediaSummary,
} from "../../../lib/cms/media/summary";
import { focalClasses } from "../../../lib/cms/media/urls";
import type { MediaDetailData } from "../../../lib/cms/repositories/media-library.server";
import {
  MEDIA_KIND_LABELS,
  type MediaProvider,
} from "../../../lib/cms/schemas/media-asset";
import type { ActionResult } from "../../../lib/cms/studio/responses";
import type { DeckPictureUse } from "../../../lib/deck/picture-usage.server";
import { studioDate } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import { SaveStateIndicator } from "../ui/badges";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { NumberInput, TextInput } from "../ui/fields";
import { TagInput } from "../ui/list-editor";
import { LocalizedTextArea, LocalizedTextField } from "../ui/localized-field";
import { IntentButton, StudioForm } from "../ui/studio-form";
import { useToast } from "../ui/toast";
import { useEditorForm } from "../ui/use-editor-form";
import { useFetcherSettled } from "../ui/use-fetcher-settled";
import { CopyUrlButton } from "./copy-url";
import { CorsTest } from "./cors-test";
import { LeaveGuard } from "./leave-guard";
import { groupUsages, usageHref, usageTypeLabel } from "./usage";

const FOCAL_STEPS = [0, 0.25, 0.5, 0.75, 1] as const;

/** Where a registered URL points; the provider codes stay as stored. */
const PROVIDER_LABEL: Record<MediaProvider, string> = {
  r2: "已上傳",
  youtube: "YouTube",
  google_drive: "Google Drive",
  github_raw: "GitHub",
  direct: "檔案 URL",
  external_link: "連結",
};
const FORM_ID = "asset-form";

function quantize(value: number | null): number | null {
  if (value === null) return null;
  return FOCAL_STEPS.reduce((best, step) =>
    Math.abs(step - value) < Math.abs(best - value) ? step : best,
  );
}

function stepPercent(value: number): string {
  return String(Math.round(value * 100));
}

function FocalPoint({
  src,
  width,
  height,
  initial,
}: {
  src: string;
  width: number | null;
  height: number | null;
  initial: { x: number | null; y: number | null };
}) {
  const id = useId();
  const [point, setPoint] = useState(() => ({
    x: quantize(initial.x),
    y: quantize(initial.y),
  }));
  const classes = focalClasses({ focalX: point.x, focalY: point.y });
  return (
    <fieldset className="studio-focal" aria-describedby={`${id}-hint`}>
      <legend className="studio-field__label">焦點</legend>
      <input
        type="hidden"
        name="focalX:number"
        value={point.x === null ? "" : String(point.x)}
      />
      <input
        type="hidden"
        name="focalY:number"
        value={point.y === null ? "" : String(point.y)}
      />
      <div className="studio-focal__stage">
        <img
          className="studio-focal__image"
          src={src}
          alt=""
          width={width ?? undefined}
          height={height ?? undefined}
          decoding="async"
        />
        <div className="studio-focal__grid">
          {FOCAL_STEPS.flatMap((y) =>
            FOCAL_STEPS.map((x) => {
              const checked = point.x === x && point.y === y;
              return (
                <label
                  className="studio-focal__cell"
                  key={`${x}-${y}`}
                  data-checked={checked ? "" : undefined}
                >
                  <input
                    className="visually-hidden"
                    type="radio"
                    name="focal"
                    value={`${x},${y}`}
                    defaultChecked={checked}
                    onChange={() => setPoint({ x, y })}
                  />
                  <span className="visually-hidden">
                    {`焦點：距左 ${stepPercent(x)}%、距上 ${stepPercent(y)}%`}
                  </span>
                </label>
              );
            }),
          )}
        </div>
      </div>
      <div className="studio-focal__crops" aria-hidden="true">
        <img
          className={`studio-focal__crop studio-focal__crop--square ${classes}`}
          src={src}
          alt=""
          decoding="async"
        />
        <img
          className={`studio-focal__crop studio-focal__crop--wide ${classes}`}
          src={src}
          alt=""
          decoding="async"
        />
      </div>
      <p className="studio-hint" id={`${id}-hint`}>
        {point.x === null
          ? "置中。請選擇封面裁切時一定要保留的部分。"
          : `裁切時保留距左 ${stepPercent(point.x)}%、距上 ${stepPercent(point.y ?? 0.5)}% 的位置。`}
        {point.x !== null ? (
          <button
            type="button"
            className="studio-link studio-focal__reset"
            onClick={(event) => {
              setPoint({ x: null, y: null });
              const form = event.currentTarget.form;
              form
                ?.querySelectorAll<HTMLInputElement>('input[name="focal"]')
                .forEach((input) => {
                  input.checked = false;
                });
              form?.dispatchEvent(new Event("input", { bubbles: true }));
            }}
          >
            重設為置中
          </button>
        ) : null}
      </p>
    </fieldset>
  );
}

function Preview({ data }: { data: MediaDetailData }) {
  const { asset, publicUrl } = data;
  if (!publicUrl) {
    return (
      <div className="studio-asset__missing">
        沒有公開網址：尚未設定 MEDIA_PUBLIC_BASE_URL。
      </div>
    );
  }
  switch (asset.kind) {
    case "image":
      return null; // The focal point stage shows the image.
    case "audio":
      return (
        <div className="studio-asset__player">
          {/* Never autoplays: nothing loads until the owner presses play. */}
          {/* biome-ignore lint/a11y/useMediaCaption: owner-side preview of an uploaded file */}
          <audio controls preload="none" src={publicUrl} />
        </div>
      );
    case "video":
      if (asset.provider === "youtube") break;
      return (
        <div className="studio-asset__player">
          {/* biome-ignore lint/a11y/useMediaCaption: owner-side preview of an uploaded file */}
          <video
            className="studio-asset__video"
            controls
            preload="none"
            src={publicUrl}
          />
        </div>
      );
    default:
      break;
  }
  return (
    <p className="studio-asset__external">
      <a
        className="studio-link"
        href={publicUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        {asset.provider === "youtube" ? "在 YouTube 開啟" : "開啟檔案"}
      </a>
    </p>
  );
}

function Facts({ data }: { data: MediaDetailData }) {
  const { asset } = data;
  const duration = formatDuration(asset.durationMs);
  return (
    <dl className="studio-facts studio-facts--wide">
      <div>
        <dt>類型</dt>
        <dd>
          {`${MEDIA_KIND_LABELS[asset.kind]}${asset.mimeType ? ` · ${asset.mimeType}` : ""}`}
        </dd>
      </div>
      {asset.sizeBytes ? (
        <div>
          <dt>大小</dt>
          <dd>{formatBytes(asset.sizeBytes)}</dd>
        </div>
      ) : null}
      {asset.width && asset.height ? (
        <div>
          <dt>尺寸</dt>
          <dd>
            {asset.width} × {asset.height}
          </dd>
        </div>
      ) : null}
      {duration ? (
        <div>
          <dt>長度</dt>
          <dd>{duration}</dd>
        </div>
      ) : null}
      <div>
        <dt>來源</dt>
        <dd>
          {asset.source === "r2"
            ? "已上傳"
            : `外部 · ${PROVIDER_LABEL[asset.provider]}`}
        </dd>
      </div>
      <div>
        <dt>加入日期</dt>
        <dd>{studioDate(asset.createdAt)}</dd>
      </div>
    </dl>
  );
}

const DECK_USE: Record<
  DeckPictureUse["collection"],
  { type: string; field: string; panel: string }
> = {
  recognitions: { type: "得獎", field: "小圖", panel: "recognition" },
  videos: { type: "影片", field: "封面", panel: "video" },
  projects: { type: "開發作品", field: "畫面", panel: "project" },
};

const RECOGNITION_TYPE: Record<NonNullable<DeckPictureUse["kind"]>, string> = {
  award: "得獎",
  publication: "發表",
  press: "報導",
};

function DeckUseRow({ use }: { use: DeckPictureUse }) {
  const { type, field, panel } = DECK_USE[use.collection];
  // An item the draft no longer has cannot be opened; its list can.
  const hash = use.draft
    ? `${panel}/${encodeURIComponent(use.itemId)}`
    : use.collection;
  return (
    <li className="studio-usages__row">
      <span className="studio-usages__type">
        {use.kind ? RECOGNITION_TYPE[use.kind] : type}
      </span>
      <Link className="studio-usages__link" to={`/studio/edit#${hash}`}>
        {use.label}
      </Link>
      <span className="studio-usages__fields">
        {use.draft ? field : `${field}（草稿已換掉，發布後才會停用）`}
      </span>
      {use.live ? (
        <span className="studio-badge studio-badge--published">已上線</span>
      ) : (
        <span className="studio-badge studio-badge--draft">僅草稿</span>
      )}
    </li>
  );
}

function Usages({ data }: { data: MediaDetailData }) {
  const groups = groupUsages(data.usages);
  const { deckUses = [] } = data;
  return (
    <section className="studio-asset__section" aria-labelledby="asset-usages">
      <h2 className="studio-section-label" id="asset-usages">
        使用位置
      </h2>
      {deckUses === null ? (
        <p className="studio-hint" role="status">
          現在讀不到網頁內容，無法確認網頁有沒有用到這個檔案。
        </p>
      ) : null}
      {groups.length === 0 && !deckUses?.length ? (
        deckUses && (
          <p className="studio-hint">
            目前的草稿和已發布內容都沒有使用這個檔案。
          </p>
        )
      ) : (
        <ul className="studio-usages">
          {deckUses?.map((use) => (
            <DeckUseRow key={`${use.collection}|${use.itemId}`} use={use} />
          ))}
          {groups.map((group) => (
            <li className="studio-usages__row" key={group.key}>
              <span className="studio-usages__type">
                {usageTypeLabel(group.usage)}
              </span>
              <Link className="studio-usages__link" to={usageHref(group.usage)}>
                {group.usage.label}
              </Link>
              <span className="studio-usages__fields">
                {group.fields.join("、")}
              </span>
              {group.live ? (
                <span className="studio-badge studio-badge--published">
                  已上線
                </span>
              ) : (
                <span className="studio-badge studio-badge--draft">僅草稿</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Archive and restore echo their intent (`media-library.server.ts`). */
type ArchiveResult = ActionResult<{
  intent?: "archive" | "restore";
  asset?: MediaSummary;
}>;

function DangerZone({ data }: { data: MediaDetailData }) {
  const deleteFetcher = useFetcher<ActionResult>();
  const archiveFetcher = useFetcher<ArchiveResult>();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const groups = groupUsages(data.usages);
  const live = groups.filter((group) => group.live);
  const drafts = groups.filter((group) => !group.live);
  const { asset, deckUses = [] } = data;
  const deckBlock =
    deckUses === null
      ? "現在讀不到網頁內容，無法確認有沒有用到這個檔案，暫時不能封存或刪除。請稍後重新整理。"
      : deckUses.length > 0
        ? `網頁的草稿或已發布的版本正在使用這張圖，不能封存或刪除：${[
            ...new Set(deckUses.map((use) => use.label)),
          ].join("、")}。請先換掉圖片並發布。`
        : null;
  // The message follows the echoed intent, never `asset.archivedAt`: the
  // loader data is already revalidated when the fetcher settles.
  useFetcherSettled(archiveFetcher, {
    onSettled: (result) => {
      if (result?.ok) {
        if (result.intent === "archive") toast.show({ message: "已封存" });
        else if (result.intent === "restore") {
          toast.show({ message: "已還原" });
        }
      } else if (result) {
        toast.show({ tone: "error", message: result.message });
      }
    },
  });

  const deleteError =
    deleteFetcher.data && !deleteFetcher.data.ok
      ? deleteFetcher.data.message
      : null;

  return (
    <section className="studio-asset__section" aria-labelledby="asset-danger">
      <h2 className="studio-section-label" id="asset-danger">
        封存與刪除
      </h2>
      {deckBlock ? <p className="studio-asset__blocked">{deckBlock}</p> : null}
      {asset.archivedAt || !deckBlock ? (
        <StudioForm fetcher={archiveFetcher} className="studio-asset__archive">
          <input type="hidden" name="id" value={asset.id} />
          <button
            type="submit"
            name="intent"
            value={asset.archivedAt ? "restore" : "archive"}
            className="studio-btn studio-btn--secondary studio-btn--compact"
          >
            {asset.archivedAt ? "還原" : "封存"}
          </button>
          <span className="studio-hint">
            {!asset.archivedAt
              ? "封存後不會出現在選擇器中；使用它的項目仍可正常運作。"
              : deckUses?.length
                ? "已封存：網頁現在不會顯示這張圖，還原後才會出現。"
                : "已封存：不會出現在選擇器中；使用它的項目仍可正常運作。"}
          </span>
        </StudioForm>
      ) : null}
      {deckBlock ? null : live.length > 0 ? (
        <p className="studio-asset__blocked">
          {`已發布的內容正在使用這個檔案。請先在這些項目中取消發布或替換：${live
            .map((group) => group.usage.label)
            .join("、")}。`}
        </p>
      ) : (
        <>
          <button
            type="button"
            className="studio-btn studio-btn--danger studio-btn--compact"
            onClick={() => setConfirming(true)}
          >
            刪除…
          </button>
          <ConfirmDialog
            open={confirming}
            tone="danger"
            title={`要刪除「${asset.filename}」嗎？`}
            onClose={() => setConfirming(false)}
            actions={
              <>
                <button
                  type="button"
                  className="studio-btn studio-btn--ghost studio-btn--compact"
                  onClick={() => setConfirming(false)}
                >
                  取消
                </button>
                <StudioForm fetcher={deleteFetcher}>
                  <input type="hidden" name="id" value={asset.id} />
                  <input type="hidden" name="filename" value={asset.filename} />
                  <input
                    type="hidden"
                    name="acknowledgeDraftUsages:bool"
                    value="true"
                  />
                  <button
                    type="submit"
                    name="intent"
                    value="delete"
                    className="studio-btn studio-btn--danger-filled"
                    aria-busy={deleteFetcher.state !== "idle" || undefined}
                  >
                    {deleteFetcher.state !== "idle" ? "刪除中…" : "永久刪除"}
                  </button>
                </StudioForm>
              </>
            }
          >
            {drafts.length > 0 ? (
              <>
                <p>
                  有草稿使用這個檔案。刪除會清除這些參照，草稿的其他內容不受影響：
                </p>
                <ul className="studio-usages studio-usages--compact">
                  {drafts.map((group) => (
                    <li key={group.key}>
                      {`${usageTypeLabel(group.usage)} · ${group.usage.label}（${group.fields.join("、")}）`}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>目前的草稿和已發布內容都沒有使用這個檔案。</p>
            )}
            <p>
              {asset.source === "r2"
                ? "檔案會從儲存空間移除，且無法復原。"
                : "連結會從媒體庫移除，且無法復原。"}
            </p>
            {asset.kind === "image" && (
              <p>如果舊版本用過這張圖，刪除後再退回該版本，圖片將無法顯示。</p>
            )}
            {deleteError ? (
              <p className="studio-field__error" role="alert">
                {deleteError}
              </p>
            ) : null}
          </ConfirmDialog>
        </>
      )}
    </section>
  );
}

export function MediaDetailView({ data }: { data: MediaDetailData }) {
  const fetcher = useFetcher<ActionResult>();
  const { asset } = data;
  const editor = useEditorForm({
    type: "media",
    id: asset.id,
    updatedAt: asset.updatedAt,
    fetcher,
    saveIntent: "update",
  });
  const toast = useToast();
  useFetcherSettled(fetcher, {
    onSettled: (result) => {
      if (result?.ok) toast.show({ message: "已儲存" });
    },
  });

  const issues =
    fetcher.data && !fetcher.data.ok ? (fetcher.data.issues ?? []) : [];
  const errorFor = (field: string, locale?: "zh" | "en") =>
    issues.find(
      (issue) =>
        issue.field === field &&
        (!locale || !issue.locale || issue.locale === locale),
    )?.message;
  const localeErrors = (field: string) => ({
    ...(errorFor(field, "zh") ? { zh: errorFor(field, "zh") } : {}),
    ...(errorFor(field, "en") ? { en: errorFor(field, "en") } : {}),
  });
  const timed = asset.kind === "audio" || asset.kind === "video";

  return (
    <StudioPage
      title={asset.filename}
      breadcrumb={<Link to="/studio/media">媒體庫</Link>}
      status={
        <>
          <SaveStateIndicator state={editor.state} />
          {asset.archivedAt ? (
            <span className="studio-badge studio-badge--archived">已封存</span>
          ) : null}
        </>
      }
      actions={
        <>
          {data.publicUrl ? <CopyUrlButton url={data.publicUrl} /> : null}
          <IntentButton
            form={FORM_ID}
            intent="update"
            variant="primary"
            compact
            pending={editor.state.kind === "saving"}
            pendingLabel="儲存中…"
          >
            儲存
          </IntentButton>
        </>
      }
    >
      {editor.state.kind === "error" ? (
        <p className="studio-editor-error" role="alert">
          {editor.state.message}
        </p>
      ) : null}
      <div className="studio-asset">
        <div className="studio-asset__media">
          <Preview data={data} />
          <Facts data={data} />
          {data.publicUrl ? (
            <div className="studio-asset__url">
              <label className="studio-field__label" htmlFor="asset-url">
                公開 URL
              </label>
              <input
                id="asset-url"
                className="studio-input"
                readOnly
                value={data.publicUrl}
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
          ) : null}
          {asset.kind === "audio" && data.publicUrl ? (
            <section
              className="studio-asset__section"
              aria-labelledby="asset-analysis"
            >
              <h2 className="studio-section-label" id="asset-analysis">
                音訊分析
              </h2>
              <p className="studio-hint">
                {data.analysable
                  ? "已開啟：公開播放器會即時讀取這個檔案的音量。"
                  : "已關閉：這個檔案播放時不會分析音量。它的主機不在 CORS 清單中。"}
              </p>
              <CorsTest
                url={data.publicUrl}
                host={new URL(data.publicUrl).hostname}
              />
            </section>
          ) : null}
        </div>

        <StudioForm
          fetcher={fetcher}
          id={FORM_ID}
          ref={editor.formRef}
          onInput={editor.onInput}
          className="studio-asset__form"
        >
          <input type="hidden" name="id" value={asset.id} />
          {asset.kind === "image" && data.publicUrl ? (
            <FocalPoint
              src={data.image?.src ?? data.publicUrl}
              width={asset.width}
              height={asset.height}
              initial={{ x: asset.focalX, y: asset.focalY }}
            />
          ) : null}
          <LocalizedTextField
            name="title"
            label="標題"
            defaultValue={asset.title}
            maxLength={300}
            errors={localeErrors("title")}
            sameInBoth
          />
          {asset.kind === "image" ? (
            <LocalizedTextArea
              name="alt"
              label="替代文字"
              hint="為看不到圖片的人描述圖片內容。已發布的項目要使用這張圖片前，中英文都必填。"
              required
              rows={2}
              defaultValue={asset.alt}
              maxLength={500}
              errors={localeErrors("alt")}
            />
          ) : null}
          <LocalizedTextArea
            name="caption"
            label="圖說"
            rows={2}
            defaultValue={asset.caption}
            maxLength={1000}
            errors={localeErrors("caption")}
          />
          <TextInput
            name="credit"
            label="署名"
            hint="例如：攝影：Kamel。"
            defaultValue={asset.credit ?? ""}
            maxLength={200}
            error={errorFor("credit")}
          />
          {timed ? (
            <div className="studio-asset__range">
              <NumberInput
                name="previewStartSeconds"
                label="試聽開始（秒）"
                min={0}
                defaultValue={asset.previewStartSeconds}
              />
              <NumberInput
                name="previewEndSeconds"
                label="試聽結束（秒）"
                min={1}
                defaultValue={asset.previewEndSeconds}
                error={errorFor("previewEndSeconds")}
              />
            </div>
          ) : null}
          <TagInput
            name="tags"
            label="標籤"
            hint="用於在媒體庫中搜尋，不會公開顯示。"
            defaultValue={asset.tags}
            max={20}
          />
          <div>
            <IntentButton
              intent="update"
              variant="primary"
              compact
              pending={editor.state.kind === "saving"}
              pendingLabel="儲存中…"
            >
              儲存
            </IntentButton>
          </div>
        </StudioForm>

        <div className="studio-asset__side">
          <Usages data={data} />
          <DangerZone data={data} />
        </div>
      </div>
      <LeaveGuard
        blocker={editor.blocker}
        formRef={editor.formRef}
        saveIntent="update"
        saveState={editor.state}
      />
    </StudioPage>
  );
}
