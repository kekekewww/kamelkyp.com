/**
 * `/studio/projects/:id` (admin-architecture §4.4–4.11): grouped sections,
 * Editor | Preview split from 1200 px, the four-state save indicator,
 * publish-time validation with a live checklist, unsaved-changes guard and
 * local backup, keyboard save (Mod+S) and preview (Mod+Shift+Enter).
 *
 * Save and Publish go through one fetcher tracked by `useEditorForm`;
 * placement (feature) and Undo use their own fetchers so they never mark
 * the form as saved.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type FetcherWithComponents,
  Link,
  useFetcher,
  useNavigate,
  useRevalidator,
} from "react-router";
import type { ValidationIssue } from "../../../lib/cms/types";
import { studioTime } from "../../../lib/time/studio-display";
import { StudioPage } from "../shell/studio-page";
import {
  backupKey,
  ConfirmDialog,
  EditorLayout,
  FlagBadge,
  IntentButton,
  PREVIEW_FRAME_NAME,
  PreviewPane,
  previewSrc,
  SaveStateIndicator,
  StatusBadge,
  StudioForm,
  saveStateLabel,
  serializeForm,
  useEditorForm,
  useFetcherSettled,
  useToast,
} from "../ui";
import type { ReloadTarget } from "../ui/editor-reload";
import {
  BasicSection,
  CaseStudySection,
  ClassificationSection,
  CreditsSection,
  fieldErrorLookup,
  LinksSection,
  MediaSection,
  PublicationSection,
  SECTION_STORAGE_KEY,
} from "./editor-sections";
import {
  backupBlocks,
  blockFieldErrors,
  mergeIssues,
  PROJECT_SECTIONS,
  previewFormData,
  projectPublishIssues,
  readProjectForm,
  sectionIssueCounts,
} from "./project-form";
import type { ProjectActionData, ProjectEditorData } from "./types";
import { useFormWatch } from "./use-form-watch";
import { useProjectSubmit } from "./use-project-submit";

const FORM_ID = "project-editor";
const PREVIEW_OPEN_KEY = "studio:projects:preview-open";
const PREVIEW_LIVE_KEY = "studio:projects:preview-live";
const LIVE_PREVIEW_MS = 1200;

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === "1";
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Storage unavailable: the toggle still works for this page.
  }
}

/** A per-browser on/off preference (SSR renders the fallback). */
function useFlag(key: string, fallback: boolean) {
  const [value, setValue] = useState(fallback);
  useEffect(() => setValue(readFlag(key, fallback)), [key, fallback]);
  const update = useCallback(
    (next: boolean) => {
      setValue(next);
      writeFlag(key, next);
    },
    [key],
  );
  return [value, update] as const;
}

function sectionLabel(id: string) {
  return PROJECT_SECTIONS.find((section) => section.id === id)?.label ?? id;
}

const isError = (issue: ValidationIssue) => issue.severity === "error";

/** The preview column exists from 1200 px (admin-architecture §4.4). */
const previewWide = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(min-width: 1200px)").matches;

export function ProjectEditor({
  data,
  onReload,
}: {
  data: ProjectEditorData;
  /**
   * Remount with the latest server copy: once the loader data reaches
   * `target` (after a revert), or now (after a conflict's revalidation).
   */
  onReload?: (target?: ReloadTarget) => void;
}) {
  const { meta, content } = data;
  const fetcher = useFetcher<ProjectActionData>();
  const editor = useEditorForm({
    type: "project",
    id: meta.id,
    updatedAt: meta.updatedAt,
    fetcher: fetcher as FetcherWithComponents<unknown>,
  });
  const toast = useToast();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const checklistRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLFormElement>(null);
  const blockerRef = useRef(editor.blocker);
  blockerRef.current = editor.blocker;

  const [clientIssues, setClientIssues] = useState<ValidationIssue[] | null>(
    null,
  );
  const [story, setStory] = useState(content.story);
  // Restoring a backup writes only the visible controls back; the block
  // editor (hidden fields) remounts with the backup's blocks instead.
  const [bodyRestore, setBodyRestore] = useState({
    epoch: 0,
    body: content.body,
  });
  const [failure, setFailure] = useState<ProjectActionData | null>(null);
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  const [leaveAfterSave, setLeaveAfterSave] = useState(false);
  const [previewOpen, setPreviewOpen] = useFlag(PREVIEW_OPEN_KEY, true);
  const [livePreview, setLivePreview] = useFlag(PREVIEW_LIVE_KEY, true);
  const lastLivePost = useRef<string | null>(null);
  const liveTimer = useRef(0);

  const title = content.title.zh.trim() || content.title.en.trim();
  const displayTitle = title || "未命名作品";
  const pendingIntent =
    fetcher.state !== "idle"
      ? ((fetcher.formData?.get("intent") as string | null) ?? null)
      : null;

  // ---- Live checklist ------------------------------------------------------

  const clientCheck = useCallback(
    (form: HTMLFormElement): ValidationIssue[] => {
      const formData = new FormData(form);
      const parsed = readProjectForm(formData);
      if (!parsed.ok) {
        // A body block still being written: the save refuses the form, but
        // the story coverage keeps following the typing.
        const readable = readProjectForm(previewFormData(formData));
        if (readable.ok) setStory(readable.content.story);
        return parsed.issues;
      }
      setStory(parsed.content.story);
      return projectPublishIssues(parsed.content, {
        todoContent: meta.todoContent && !parsed.clearTodoContent,
      });
    },
    [meta.todoContent],
  );

  const issues = mergeIssues(
    clientIssues ?? data.issues,
    data.issues,
    editor.dirty && clientIssues !== null,
  );
  const blocking = issues.filter(isError).length;
  const counts = sectionIssueCounts(issues);

  // ---- Preview -------------------------------------------------------------

  /** Posts the unsaved form to the preview route (nothing is stored). */
  const postPreview = useCallback(
    (target: string) => {
      const form = editor.formRef.current;
      const poster = posterRef.current;
      if (!form || !poster) return;
      const frame = document.querySelector<HTMLIFrameElement>(
        `iframe[name="${PREVIEW_FRAME_NAME}"]`,
      );
      const current = frame?.getAttribute("src") ?? "";
      const locale = current.includes("locale=en") ? "en" : "zh";
      poster.action = previewSrc(data.urls.preview, locale);
      poster.target = target;
      const inputs = [...previewFormData(new FormData(form)).entries()].flatMap(
        ([name, value]) => {
          if (typeof value !== "string" || name === "intent") return [];
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = name;
          input.value = value;
          return [input];
        },
      );
      poster.replaceChildren(...inputs);
      poster.submit();
      poster.replaceChildren();
    },
    [editor.formRef, data.urls.preview],
  );

  const previewChanges = useCallback(() => {
    postPreview(previewOpen && previewWide() ? PREVIEW_FRAME_NAME : "_blank");
  }, [postPreview, previewOpen]);

  const { dirtySections, onInput: onFormInput } = useFormWatch({
    formRef: editor.formRef,
    dirty: editor.dirty,
    resetKey: meta.revision,
    onChange: editor.onInput,
    onSettled: (form) => {
      setClientIssues(clientCheck(form));
      if (!livePreview || !previewOpen || !previewWide()) return;
      window.clearTimeout(liveTimer.current);
      liveTimer.current = window.setTimeout(() => {
        const snapshot = serializeForm(previewFormData(new FormData(form)));
        if (snapshot === lastLivePost.current) return;
        lastLivePost.current = snapshot;
        postPreview(PREVIEW_FRAME_NAME);
      }, LIVE_PREVIEW_MS);
    },
  });
  useEffect(() => () => window.clearTimeout(liveTimer.current), []);

  // ---- Keyboard: Mod+Shift+Enter previews the unsaved form ----------------

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key === "Enter"
      ) {
        event.preventDefault();
        previewChanges();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewChanges]);

  // Phones: only BASIC starts open (unless the owner opened others before).
  useEffect(() => {
    if (!window.matchMedia("(max-width: 767px)").matches) return;
    let stored: Record<string, boolean> = {};
    try {
      stored = JSON.parse(localStorage.getItem(SECTION_STORAGE_KEY) ?? "{}");
    } catch {
      stored = {};
    }
    for (const section of PROJECT_SECTIONS) {
      if (section.id === "basic" || typeof stored[section.id] === "boolean") {
        continue;
      }
      const details = document.getElementById(`section-${section.id}`);
      if (details instanceof HTMLDetailsElement) details.open = false;
    }
  }, []);

  // ---- Checklist focus -----------------------------------------------------

  const openChecklist = useCallback(() => {
    const section = document.getElementById("section-publication");
    if (section instanceof HTMLDetailsElement) section.open = true;
    const first = checklistRef.current?.querySelector<HTMLButtonElement>(
      ".studio-checklist__item--error .studio-checklist__link",
    );
    checklistRef.current?.scrollIntoView({ block: "center" });
    first?.focus();
  }, []);

  /** Publish with blocking issues does not submit (admin §4.10). */
  const guardPublish = (event: React.FormEvent<HTMLFormElement>) => {
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    if (!(submitter instanceof HTMLButtonElement)) return;
    if (submitter.value !== "publish") return;
    const current = clientCheck(event.currentTarget);
    setClientIssues(current);
    if (current.some(isError)) {
      event.preventDefault();
      window.requestAnimationFrame(openChecklist);
    }
  };

  // ---- Results -------------------------------------------------------------

  const undo = useProjectSubmit((result) => {
    if (!result.ok) {
      toast.show({
        tone: "error",
        message: result.message ?? "復原失敗。",
      });
    }
  });

  // Runs once per finished submission, also when React skipped the busy
  // renders; the handler always sees the latest state (leaveAfterSave, …).
  useFetcherSettled(fetcher, {
    onSettled: (result) => {
      if (!result) return;
      handleResult(result);
    },
  });

  function handleResult(result: ProjectActionData) {
    if (!result.ok) {
      setFailure(result);
      if (leaveAfterSave) {
        setLeaveAfterSave(false);
        if (blockerRef.current.state === "blocked") blockerRef.current.reset();
      }
      return;
    }
    setFailure(null);

    switch (result.intent) {
      case "save":
        if (leaveAfterSave) {
          setLeaveAfterSave(false);
          if (blockerRef.current.state === "blocked") {
            blockerRef.current.proceed();
          }
        }
        break;
      case "publish":
        if (result.published) {
          const slug = result.meta?.publishedSlug;
          toast.show({
            message: "已發布",
            action: slug
              ? { label: "查看正式網站", href: `/en/works/${slug}` }
              : undefined,
          });
        } else {
          const count = (result.issues ?? []).filter(isError).length;
          toast.show({
            tone: "info",
            message: `已儲存為草稿。還有 ${count} 個問題需要修正才能發布。`,
          });
          window.requestAnimationFrame(openChecklist);
        }
        break;
      case "unpublish":
        toast.show({
          message: "已取消發布，公開網站上不會再顯示。",
        });
        break;
      case "archive":
        toast.show({
          message: "已封存",
          action: {
            label: "復原",
            onAction: () =>
              undo.submit({
                intent: "restore",
                republish: result.wasPublished ? "1" : "0",
              }),
          },
        });
        break;
      case "restore":
        toast.show({
          message:
            result.status === "published" ? "已還原並發布" : "已還原為草稿",
        });
        break;
      case "revert":
        toast.show({ message: "已還原為已發布版本" });
        // Remount on the revision the revert produced, not now: this can
        // run before the revalidated loader data commits (fetcher-settle.ts).
        onReload?.(result.meta);
        break;
      case "duplicate":
        toast.show({ message: "已複製，現在編輯的是副本。" });
        setPendingNav(result.redirectTo ?? null);
        break;
      case "delete":
        toast.show({ message: "已永久刪除" });
        setPendingNav(result.redirectTo ?? "/studio/projects");
        break;
      default:
        break;
    }
  }

  // Navigate once the guard knows the form is clean.
  useEffect(() => {
    if (pendingNav && !editor.dirty) navigate(pendingNav);
  }, [pendingNav, editor.dirty, navigate]);

  const reloadLatest = async () => {
    const form = editor.formRef.current;
    if (form) {
      try {
        sessionStorage.setItem(
          backupKey("project", meta.id),
          JSON.stringify({
            savedAt: new Date().toISOString(),
            fields: serializeForm(new FormData(form)),
          }),
        );
      } catch {
        // Storage blocked: reloading still shows the latest copy.
      }
    }
    await revalidator.revalidate();
    onReload?.();
  };

  const restoreBackup = () => {
    const backup = editor.backup;
    if (backup) {
      setBodyRestore((current) => ({
        epoch: current.epoch + 1,
        body: backupBlocks(backup.fields, "body", content.body),
      }));
    }
    editor.restoreBackup();
  };

  const saveAndLeave = () => {
    setLeaveAfterSave(true);
    const form = editor.formRef.current;
    const save = form?.querySelector<HTMLButtonElement>(
      'button[name="intent"][value="save"]',
    );
    form?.requestSubmit(save ?? undefined);
  };

  // ---- Render --------------------------------------------------------------

  const errors = fieldErrorLookup(
    failure?.code === "slug_taken"
      ? [
          {
            field: "slug",
            code: "slug_taken",
            severity: "error",
            message: failure.message ?? "已有其他項目使用這個網址代稱。",
          },
        ]
      : failure?.issues,
  );
  // The block editor marks the locale a finding names: a block a save
  // refused, or a media block the checklist blocks (asset missing, wrong
  // kind, alt text missing), so the owner sees which locale to fix.
  const bodyErrors = blockFieldErrors(
    [...(failure?.issues ?? []), ...issues],
    "body",
  );
  const archived = meta.status === "archived";
  const canPublish =
    !archived &&
    (meta.status === "draft" || meta.hasUnpublishedChanges || editor.dirty);
  const publishBase = meta.status === "published" ? "發布變更" : "發布";
  const publishLabel = blocking
    ? `${publishBase} · ${blocking} 個問題`
    : publishBase;
  const previewUrl = previewSrc(data.urls.preview, "zh");
  const sections = PROJECT_SECTIONS.map((section) => ({
    id: section.id,
    label: section.label,
    dirty: dirtySections.has(section.id),
    issues: counts[section.id],
  }));

  return (
    <StudioPage
      title={displayTitle}
      breadcrumb={
        <Link className="studio-link" to="/studio/projects">
          作品
        </Link>
      }
      status={
        <>
          <StatusBadge status={meta.status} />
          {meta.hasUnpublishedChanges ? <FlagBadge flag="CHANGES" /> : null}
          {meta.todoContent ? <FlagBadge flag="TODO_CONTENT" /> : null}
          {meta.featured ? <FlagBadge flag="FEATURED" /> : null}
          <SaveStateIndicator state={editor.state} />
        </>
      }
      actions={
        <div className="projects-editor__actions">
          <button
            type="button"
            className="studio-btn studio-btn--ghost studio-btn--compact"
            onClick={previewChanges}
            aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
          >
            預覽變更
          </button>
          {!previewOpen ? (
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact projects-editor__show-preview"
              onClick={() => setPreviewOpen(true)}
            >
              顯示預覽
            </button>
          ) : null}
          <IntentButton
            form={FORM_ID}
            intent="save"
            variant="secondary"
            pending={pendingIntent === "save"}
            pendingLabel="儲存中…"
            aria-keyshortcuts="Control+S Meta+S"
          >
            儲存
          </IntentButton>
          {canPublish ? (
            <IntentButton
              form={FORM_ID}
              intent="publish"
              variant="primary"
              disabled={meta.todoContent}
              pending={pendingIntent === "publish"}
              pendingLabel="發布中…"
            >
              {publishLabel}
            </IntentButton>
          ) : null}
        </div>
      }
    >
      {editor.state.kind === "error" ? (
        <div className="projects-banner projects-banner--error" role="alert">
          <p className="projects-banner__text">
            {failure?.code === "invalid_content"
              ? "有些欄位無法儲存，已在下方標示。"
              : editor.state.message}
          </p>
          {failure?.code === "stale_revision" ? (
            <button
              type="button"
              className="studio-btn studio-btn--secondary studio-btn--compact"
              onClick={() => void reloadLatest()}
            >
              載入最新版本
            </button>
          ) : (
            <IntentButton form={FORM_ID} intent="save" compact>
              重試
            </IntentButton>
          )}
        </div>
      ) : null}

      {editor.backup ? (
        <div className="projects-banner" role="status">
          <p className="projects-banner__text">
            在這個分頁找到 {studioTime(editor.backup.savedAt)} 尚未儲存的變更。
          </p>
          <button
            type="button"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            onClick={restoreBackup}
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

      {meta.hasUnpublishedChanges && data.changedSections.length > 0 ? (
        <p className="projects-changes">
          <span className="projects-changes__mark" aria-hidden="true" />
          {`尚未發布的變更：${data.changedSections.map(sectionLabel).join("、")}。正式網站仍顯示已發布的版本。`}
        </p>
      ) : null}

      <EditorLayout
        sections={sections}
        preview={
          previewOpen ? (
            <div className="projects-preview">
              <PreviewPane
                src={data.urls.preview}
                title={displayTitle}
                reloadKey={meta.revision}
                onHide={() => setPreviewOpen(false)}
              />
              <label className="projects-preview__live">
                <input
                  type="checkbox"
                  checked={livePreview}
                  onChange={(event) =>
                    setLivePreview(event.currentTarget.checked)
                  }
                />
                輸入時即時更新
              </label>
            </div>
          ) : undefined
        }
      >
        <StudioForm
          id={FORM_ID}
          fetcher={fetcher as FetcherWithComponents<unknown>}
          ref={editor.formRef}
          onInput={onFormInput}
          onSubmit={guardPublish}
          noValidate
          className="projects-editor-form"
          aria-label={`編輯「${displayTitle}」`}
        >
          <input type="hidden" name="expectedRevision" value={meta.revision} />
          <BasicSection meta={meta} content={content} errors={errors} />
          <MediaSection content={content} assets={data.assets} />
          <ClassificationSection
            content={content}
            terms={data.terms}
            music={data.music}
            errors={errors}
          />
          <CaseStudySection
            content={content}
            story={story}
            errors={errors}
            assets={data.assets}
            body={bodyRestore.body}
            bodyKey={bodyRestore.epoch}
            bodyErrors={bodyErrors}
            onBlocksChange={onFormInput}
          />
          <LinksSection content={content} />
          <CreditsSection content={content} />
          <PublicationSection
            data={data}
            issues={issues}
            pendingIntent={pendingIntent}
            previewUrl={previewUrl}
            checklistRef={checklistRef}
          />

          <div className="projects-editor__mobilebar">
            <span className="projects-editor__mobile-state" aria-hidden="true">
              {saveStateLabel(editor.state)}
            </span>
            <IntentButton
              intent="save"
              variant="primary"
              pending={pendingIntent === "save"}
              pendingLabel="儲存中…"
            >
              儲存
            </IntentButton>
            <details className="projects-editor__more">
              <summary className="studio-btn studio-btn--secondary">
                更多
              </summary>
              <div className="projects-editor__more-panel">
                {canPublish ? (
                  <IntentButton
                    intent="publish"
                    variant="secondary"
                    disabled={meta.todoContent}
                  >
                    {publishLabel}
                  </IntentButton>
                ) : null}
                {meta.status === "published" ? (
                  <IntentButton intent="unpublish">取消發布</IntentButton>
                ) : null}
                {archived ? (
                  <IntentButton intent="restore">還原為草稿</IntentButton>
                ) : (
                  <IntentButton intent="archive">封存</IntentButton>
                )}
                <a
                  className="studio-btn studio-btn--ghost"
                  href={previewUrl}
                  target="_blank"
                  rel="noopener"
                >
                  預覽
                </a>
              </div>
            </details>
          </div>
        </StudioForm>
      </EditorLayout>

      {/* Native form for "Preview changes": posts into the preview frame. */}
      <form
        ref={posterRef}
        method="post"
        hidden
        aria-hidden="true"
        className="projects-poster"
      />

      <ConfirmDialog
        open={editor.blocker.state === "blocked"}
        title="不儲存就離開嗎？"
        onClose={() => {
          if (blockerRef.current.state === "blocked")
            blockerRef.current.reset();
        }}
        actions={
          <>
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact"
              onClick={() => blockerRef.current.reset?.()}
            >
              繼續編輯
            </button>
            <button
              type="button"
              className="studio-btn studio-btn--secondary studio-btn--compact"
              aria-busy={leaveAfterSave || undefined}
              onClick={saveAndLeave}
            >
              {leaveAfterSave ? "儲存中…" : "儲存後離開"}
            </button>
            <button
              type="button"
              className="studio-btn studio-btn--danger studio-btn--compact"
              onClick={() => {
                editor.discardBackup();
                blockerRef.current.proceed?.();
              }}
            >
              捨棄變更
            </button>
          </>
        }
      >
        <p>「{displayTitle}」的變更尚未儲存。</p>
      </ConfirmDialog>
    </StudioPage>
  );
}
