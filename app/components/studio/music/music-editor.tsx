/**
 * Studio → Music → entry (brief §9–10; admin-architecture §4.4–4.7): sections
 * BASIC · AUDIO · LINKS · CREDITS · RELATIONS · PUBLICATION, the four-state
 * save indicator, Mod+S, the unsaved-changes guard and local backup
 * (`useEditorForm`), the publication panel, and the live placement controls
 * (homepage feature, the single homepage showreel) in their own small form so
 * they never touch the unsaved edits.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useFetcher, useNavigate, useRevalidator } from "react-router";
import { studioLabel } from "../../../lib/cms/localized";
import {
  formatDuration,
  type MediaSummary,
} from "../../../lib/cms/media/summary";
import type { MusicEditorData } from "../../../lib/cms/repositories/music.server";
import type { ActionResult } from "../../../lib/cms/studio/responses";
import type {
  CreditItem,
  EntityMeta,
  LinkItem,
  ValidationIssue,
} from "../../../lib/cms/types";
import { studioTime } from "../../../lib/time/studio-display";
import { LeaveGuard } from "../media/leave-guard";
import { StudioPage } from "../shell/studio-page";
import {
  FlagBadge,
  SaveStateIndicator,
  StatusBadge,
  statusLabel,
} from "../ui/badges";
import { EditorLayout, EditorSection } from "../ui/editor-layout";
import { NumberInput, Select, TextInput } from "../ui/fields";
import { ListEditor } from "../ui/list-editor";
import { LocalizedTextArea, LocalizedTextField } from "../ui/localized-field";
import { MediaField } from "../ui/media-field";
import { PreviewPane } from "../ui/preview-pane";
import { PublicationPanel } from "../ui/publication-panel";
import { CsrfField, IntentButton, StudioForm } from "../ui/studio-form";
import { useToast } from "../ui/toast";
import { useEditorForm } from "../ui/use-editor-form";
import { useFetcherSettled } from "../ui/use-fetcher-settled";

const FORM_ID = "music-form";
const PLACEMENT_ID = "music-placement";
const STORAGE_KEY = "studio:sections:music";

type EditorResult = ActionResult<{
  /** Echoed by the server for every successful editor submission. */
  intent?: string;
  meta?: EntityMeta;
  issues?: ValidationIssue[];
  published?: boolean;
  reset?: boolean;
  redirectTo?: string;
}>;

const SECTION_FIELDS: Record<string, readonly string[]> = {
  basic: ["title", "artist", "year", "role", "genre", "description"],
  audio: [
    "audioPreviewId",
    "fullAudioId",
    "duration",
    "durationMs",
    "previewStartSeconds",
    "previewEndSeconds",
    "artworkId",
  ],
  links: ["spotifyUrl", "youtubeUrl", "soundcloudUrl", "otherLinks"],
  credits: ["credits"],
  relations: ["projectId"],
  publication: ["todoContent", "snapshot"],
};

function sectionOf(field: string): string {
  const head = field.split(".")[0] ?? field;
  for (const [section, fields] of Object.entries(SECTION_FIELDS)) {
    if (fields.includes(head)) return section;
  }
  return "publication";
}

function issueText(
  issues: readonly ValidationIssue[],
  field: string,
  locale?: "zh" | "en",
): string | undefined {
  return issues.find(
    (issue) =>
      issue.severity === "error" &&
      issue.field === field &&
      (locale ? issue.locale === locale : true),
  )?.message;
}

function localeErrors(issues: readonly ValidationIssue[], field: string) {
  const zh = issueText(issues, field, "zh");
  const en = issueText(issues, field, "en");
  return { ...(zh ? { zh } : {}), ...(en ? { en } : {}) };
}

function PlacementControls({
  meta,
  showreel,
  showreelReady,
}: {
  meta: EntityMeta;
  showreel: MusicEditorData["showreel"];
  showreelReady: boolean;
}) {
  const archived = meta.status === "archived";
  const other = showreel && showreel.id !== meta.id ? showreel : null;
  return (
    <fieldset className="studio-placement">
      <legend className="studio-field__label">主頁</legend>
      <p className="studio-hint">這些設定會立即生效，不需要儲存或發布。</p>
      <div className="studio-placement__row">
        <button
          type="submit"
          form={PLACEMENT_ID}
          name="intent"
          value={meta.featured ? "unfeature" : "feature"}
          className="studio-btn studio-btn--secondary studio-btn--compact"
          disabled={archived && !meta.featured}
        >
          {meta.featured ? "從主頁移除" : "設為主頁精選"}
        </button>
        {meta.featured ? <FlagBadge flag="FEATURED" /> : null}
      </div>
      <div className="studio-placement__row">
        <button
          type="submit"
          form={PLACEMENT_ID}
          name="intent"
          value={meta.isShowreel ? "clear-showreel" : "set-showreel"}
          className="studio-btn studio-btn--secondary studio-btn--compact"
          disabled={!meta.isShowreel && (archived || !showreelReady)}
        >
          {meta.isShowreel ? "取消主頁 Showreel" : "設為主頁 Showreel"}
        </button>
        {meta.isShowreel ? <FlagBadge flag="SHOWREEL" /> : null}
      </div>
      <p className="studio-hint">
        {meta.isShowreel && meta.status !== "published"
          ? "這是主頁 Showreel，但要發布後才會上線。"
          : ""}
        {!meta.isShowreel && other
          ? `會取代目前的 Showreel：${other.title}。`
          : ""}
        {!meta.isShowreel && !showreelReady
          ? "加入試聽音訊、完整音訊或 YouTube 連結（並儲存）後，才能設為 Showreel。"
          : ""}
        不會自動播放：訪客需要自己按下播放。
      </p>
    </fieldset>
  );
}

export function MusicEditorView({ data }: { data: MusicEditorData }) {
  const { meta, content } = data;
  const fetcher = useFetcher<EditorResult>();
  const placement = useFetcher<ActionResult>();
  const editor = useEditorForm({
    type: "music",
    id: meta.id,
    updatedAt: meta.updatedAt,
    fetcher,
  });
  const toast = useToast();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const title = studioLabel(content.title, "未命名曲目");

  // Remount the form with server values when the copy changed elsewhere
  // (revert, reload after a conflict) but not after this form's own save.
  const [formKey, setFormKey] = useState(`${meta.id}:${meta.updatedAt}`);
  const ownSave = useRef<string | null>(null);
  useEffect(() => {
    const result = fetcher.data;
    if (result?.ok && result.meta && !result.reset) {
      ownSave.current = result.meta.updatedAt;
    }
  }, [fetcher.data]);
  useEffect(() => {
    if (meta.updatedAt !== ownSave.current) {
      setFormKey(`${meta.id}:${meta.updatedAt}`);
    }
  }, [meta.id, meta.updatedAt]);

  // The submitted intent, for the busy labels only: those exist only during
  // busy renders, where `fetcher.formData` is set.
  const pendingIntent = useRef<string | null>(null);
  if (fetcher.formData) {
    pendingIntent.current = String(fetcher.formData.get("intent") ?? "");
  }
  // Feedback for the editor's own submissions. The toast follows the intent
  // the server echoes, never `pendingIntent`: when React skips the submitting
  // render, that ref still holds the previous submission's intent.
  useFetcherSettled(fetcher, {
    onSettled: (result) => {
      if (!result?.ok) return;
      const intent = result.intent;
      if (intent === "publish") {
        toast.show(
          result.published
            ? { message: "已發布" }
            : {
                tone: "info",
                message: "已儲存為草稿。請先修正檢查清單中的問題，再發布。",
              },
        );
      } else if (intent === "unpublish") {
        toast.show({ message: "已取消發布" });
      } else if (intent === "archive") {
        toast.show({ message: "已封存" });
      } else if (intent === "restore") {
        toast.show({ message: "已還原為草稿" });
      } else if (intent === "revert") {
        toast.show({ message: "已還原為已發布版本" });
      }
    },
  });

  // Duplicate / delete leave once the save state has settled (no prompt).
  const redirectTo =
    fetcher.state === "idle" && fetcher.data?.ok
      ? fetcher.data.redirectTo
      : undefined;
  useEffect(() => {
    if (redirectTo && !editor.dirty) navigate(redirectTo);
  }, [redirectTo, editor.dirty, navigate]);

  // Placement feedback.
  useFetcherSettled(placement, {
    onSettled: (result) => {
      if (result && !result.ok) {
        toast.show({ tone: "error", message: result.message });
      } else if (result?.ok) {
        toast.show({ message: "主頁已更新" });
      }
    },
  });

  const issues: readonly ValidationIssue[] =
    fetcher.state === "idle" && fetcher.data?.ok && fetcher.data.issues
      ? fetcher.data.issues
      : data.issues;
  const structural =
    fetcher.data && !fetcher.data.ok ? (fetcher.data.issues ?? []) : [];
  const allIssues = [...structural, ...issues];

  const sections = (() => {
    const count = (id: string) =>
      allIssues.filter(
        (issue) => issue.severity === "error" && sectionOf(issue.field) === id,
      ).length;
    return [
      { id: "basic", label: "基本資料" },
      { id: "audio", label: "音訊" },
      { id: "links", label: "連結" },
      { id: "credits", label: "製作名單" },
      { id: "relations", label: "關聯" },
      { id: "publication", label: "發布" },
    ].map((section) => ({ ...section, issues: count(section.id) }));
  })();

  const [audio, setAudio] = useState<{
    preview: MediaSummary | null;
    full: MediaSummary | null;
  }>(() => ({
    preview: content.audioPreviewId
      ? (data.assets[content.audioPreviewId] ?? null)
      : null,
    full: content.fullAudioId
      ? (data.assets[content.fullAudioId] ?? null)
      : null,
  }));
  const touch = () => window.setTimeout(editor.onInput, 0);
  const assetDuration = audio.full?.durationMs ?? audio.preview?.durationMs;
  const showreelReady = Boolean(
    content.audioPreviewId || content.fullAudioId || content.youtubeUrl,
  );
  const conflict =
    editor.state.kind === "error" &&
    fetcher.data &&
    !fetcher.data.ok &&
    fetcher.data.code === "stale_revision";

  return (
    <StudioPage
      title={title}
      breadcrumb={<Link to="/studio/music">音樂</Link>}
      status={
        <>
          <SaveStateIndicator state={editor.state} />
          <StatusBadge status={meta.status} />
          {meta.hasUnpublishedChanges ? <FlagBadge flag="CHANGES" /> : null}
          {meta.isShowreel ? <FlagBadge flag="SHOWREEL" /> : null}
        </>
      }
      actions={
        <>
          <IntentButton
            form={FORM_ID}
            intent="save"
            compact
            pending={
              editor.state.kind === "saving" && pendingIntent.current === "save"
            }
            pendingLabel="儲存中…"
          >
            儲存
          </IntentButton>
          {meta.status !== "archived" &&
          (meta.status === "draft" || meta.hasUnpublishedChanges) ? (
            <IntentButton
              form={FORM_ID}
              intent="publish"
              variant="primary"
              compact
              disabled={meta.todoContent}
              pending={
                editor.state.kind === "saving" &&
                pendingIntent.current === "publish"
              }
              pendingLabel="發布中…"
            >
              發布
            </IntentButton>
          ) : null}
        </>
      }
    >
      {editor.state.kind === "error" ? (
        <div className="studio-editor-error" role="alert">
          <p>{editor.state.message}</p>
          {conflict ? (
            <button
              type="button"
              className="studio-btn studio-btn--secondary studio-btn--compact"
              onClick={() => revalidator.revalidate()}
            >
              載入最新版本
            </button>
          ) : null}
        </div>
      ) : null}
      {editor.backup ? (
        <div className="studio-backup" role="status">
          <p>找到 {studioTime(editor.backup.savedAt)} 尚未儲存的變更。</p>
          <button
            type="button"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            onClick={editor.restoreBackup}
          >
            還原
          </button>
          <button
            type="button"
            className="studio-btn studio-btn--ghost studio-btn--compact"
            onClick={editor.discardBackup}
          >
            捨棄變更
          </button>
        </div>
      ) : null}

      <placement.Form
        id={PLACEMENT_ID}
        method="post"
        className="studio-placement-form"
      >
        <CsrfField />
      </placement.Form>

      <EditorLayout
        sections={sections}
        preview={
          <PreviewPane
            src={data.previewUrl}
            title={title}
            reloadKey={meta.updatedAt}
          />
        }
      >
        <StudioForm
          key={formKey}
          fetcher={fetcher}
          id={FORM_ID}
          ref={editor.formRef}
          onInput={editor.onInput}
          noValidate
          className="studio-music-form"
        >
          <input type="hidden" name="expectedRevision" value={meta.revision} />

          <EditorSection
            id="basic"
            label="基本資料"
            storageKey={STORAGE_KEY}
            defaultOpen
          >
            <LocalizedTextField
              name="title"
              label="標題"
              required
              sameInBoth
              maxLength={200}
              defaultValue={content.title}
              errors={localeErrors(allIssues, "title")}
            />
            <LocalizedTextField
              name="artist"
              label="藝人"
              required
              sameInBoth
              maxLength={200}
              hint="你自己的作品以 Kamel 署名。"
              defaultValue={content.artist}
              errors={localeErrors(allIssues, "artist")}
            />
            <div className="studio-music-form__pair">
              <NumberInput
                name="year"
                label="年份"
                min={1990}
                max={2100}
                defaultValue={content.year}
                error={issueText(allIssues, "year")}
              />
            </div>
            <LocalizedTextField
              name="role"
              label="角色"
              maxLength={200}
              hint="例如：混音、製作。"
              defaultValue={content.role}
            />
            <LocalizedTextField
              name="genre"
              label="曲風"
              maxLength={100}
              defaultValue={content.genre}
            />
            <LocalizedTextArea
              name="description"
              label="說明"
              rows={4}
              maxLength={4000}
              hint="純文字。空一行開始新段落；以連字號加空格開頭的行會成為清單。"
              defaultValue={content.description}
            />
          </EditorSection>

          <EditorSection
            id="audio"
            label="音訊"
            storageKey={STORAGE_KEY}
            defaultOpen
          >
            <MediaField
              name="audioPreviewId"
              label="試聽音訊"
              kind="audio"
              hint="播放器使用的短片段。可以上傳檔案或加入連結。"
              value={audio.preview}
              error={issueText(allIssues, "audioPreviewId")}
              onChange={(asset) => {
                setAudio((current) => ({ ...current, preview: asset }));
                touch();
              }}
            />
            <MediaField
              name="fullAudioId"
              label="完整音訊"
              kind="audio"
              value={audio.full}
              error={issueText(allIssues, "fullAudioId")}
              onChange={(asset) => {
                setAudio((current) => ({ ...current, full: asset }));
                touch();
              }}
            />
            <div className="studio-music-form__duration">
              <TextInput
                name="duration"
                label="長度"
                inputMode="numeric"
                placeholder="3:15"
                hint="格式為「分:秒」，例如 3:15。顯示在播放器旁邊。"
                defaultValue={formatDuration(content.durationMs) ?? ""}
                error={
                  issueText(allIssues, "duration") ??
                  issueText(allIssues, "durationMs")
                }
              />
              {assetDuration ? (
                <button
                  type="button"
                  className="studio-btn studio-btn--ghost studio-btn--compact"
                  onClick={() => {
                    const input =
                      editor.formRef.current?.querySelector<HTMLInputElement>(
                        'input[name="duration"]',
                      );
                    if (!input) return;
                    input.value = formatDuration(assetDuration) ?? "";
                    input.form?.dispatchEvent(
                      new Event("input", { bubbles: true }),
                    );
                  }}
                >
                  {`使用音訊長度（${formatDuration(assetDuration)}）`}
                </button>
              ) : null}
            </div>
            <div className="studio-music-form__pair">
              <NumberInput
                name="previewStartSeconds"
                label="試聽開始（秒）"
                min={0}
                defaultValue={content.previewStartSeconds}
              />
              <NumberInput
                name="previewEndSeconds"
                label="試聽結束（秒）"
                min={1}
                defaultValue={content.previewEndSeconds}
                error={issueText(allIssues, "previewEndSeconds")}
              />
            </div>
            <MediaField
              name="artworkId"
              label="封面圖片"
              kind="image"
              value={
                content.artworkId
                  ? (data.assets[content.artworkId] ?? null)
                  : null
              }
              error={issueText(allIssues, "artworkId")}
              onChange={touch}
            />
          </EditorSection>

          <EditorSection id="links" label="連結" storageKey={STORAGE_KEY}>
            <TextInput
              name="spotifyUrl"
              label="Spotify"
              inputMode="url"
              placeholder="https://open.spotify.com/track/…"
              defaultValue={content.spotifyUrl ?? ""}
              error={issueText(allIssues, "spotifyUrl")}
            />
            <TextInput
              name="youtubeUrl"
              label="YouTube"
              inputMode="url"
              placeholder="https://www.youtube.com/watch?v=…"
              defaultValue={content.youtubeUrl ?? ""}
              error={issueText(allIssues, "youtubeUrl")}
            />
            <TextInput
              name="soundcloudUrl"
              label="SoundCloud"
              inputMode="url"
              placeholder="https://soundcloud.com/…"
              defaultValue={content.soundcloudUrl ?? ""}
              error={issueText(allIssues, "soundcloudUrl")}
            />
            <ListEditor<LinkItem>
              name="otherLinks"
              label="其他連結"
              items={content.otherLinks}
              max={10}
              addLabel="新增連結"
              itemLabel={(index) => `第 ${index + 1} 個連結`}
              create={() => ({ label: { zh: "", en: "" }, url: "" })}
              renderItem={(item, index, field) => (
                <>
                  <div className="studio-picker__pair">
                    <input
                      className="studio-input"
                      name={field("label.zh")}
                      lang="zh-Hant"
                      aria-label={`第 ${index + 1} 個連結的中文連結文字`}
                      placeholder="中文連結文字"
                      defaultValue={item.label.zh}
                    />
                    <input
                      className="studio-input"
                      name={field("label.en")}
                      lang="en"
                      aria-label={`第 ${index + 1} 個連結的英文連結文字`}
                      placeholder="英文連結文字"
                      defaultValue={item.label.en}
                    />
                  </div>
                  <input
                    className="studio-input"
                    name={field("url")}
                    inputMode="url"
                    aria-label={`第 ${index + 1} 個連結的網址`}
                    placeholder="https://"
                    defaultValue={item.url}
                  />
                </>
              )}
            />
          </EditorSection>

          <EditorSection id="credits" label="製作名單" storageKey={STORAGE_KEY}>
            <ListEditor<CreditItem>
              name="credits"
              label="製作名單"
              items={content.credits}
              max={40}
              addLabel="新增製作人員"
              itemLabel={(index) => `第 ${index + 1} 位製作人員`}
              create={() => ({ role: { zh: "", en: "" }, name: "" })}
              renderItem={(item, index, field) => (
                <>
                  <div className="studio-picker__pair">
                    <input
                      className="studio-input"
                      name={field("role.zh")}
                      lang="zh-Hant"
                      aria-label={`第 ${index + 1} 位製作人員的中文角色`}
                      placeholder="中文角色"
                      defaultValue={item.role.zh}
                    />
                    <input
                      className="studio-input"
                      name={field("role.en")}
                      lang="en"
                      aria-label={`第 ${index + 1} 位製作人員的英文角色`}
                      placeholder="英文角色"
                      defaultValue={item.role.en}
                    />
                  </div>
                  <input
                    className="studio-input"
                    name={field("name")}
                    aria-label={`第 ${index + 1} 位製作人員的姓名`}
                    placeholder="姓名"
                    defaultValue={item.name}
                  />
                </>
              )}
            />
          </EditorSection>

          <EditorSection id="relations" label="關聯" storageKey={STORAGE_KEY}>
            <Select
              name="projectId"
              label="相關作品"
              hint="已發布的曲目會列在該作品頁面上。"
              placeholder="沒有相關作品"
              defaultValue={content.projectId ?? ""}
              options={data.projectOptions.map((option) => ({
                value: option.id,
                label:
                  option.status === "published"
                    ? option.label
                    : `${option.label}（${statusLabel(option.status)}）`,
              }))}
            />
          </EditorSection>

          <EditorSection
            id="publication"
            label="發布"
            storageKey={STORAGE_KEY}
            defaultOpen
          >
            <PublicationPanel
              meta={meta}
              issues={issues}
              previewUrl={data.previewUrl}
              pendingIntent={
                fetcher.state !== "idle" ? pendingIntent.current : null
              }
            />
            <PlacementControls
              meta={meta}
              showreel={data.showreel}
              showreelReady={showreelReady}
            />
          </EditorSection>
        </StudioForm>
      </EditorLayout>
      <LeaveGuard
        blocker={editor.blocker}
        formRef={editor.formRef}
        saveState={editor.state}
      />
    </StudioPage>
  );
}
