/**
 * Publication panel and validation checklist (admin-architecture §4.5, §4.9,
 * §4.10). Rendered inside the editor's `StudioForm`: every action is an
 * intent button, so Publish saves the working copy first and then publishes.
 */
import { useState } from "react";
import type { EntityMeta, ValidationIssue } from "../../../lib/cms/types";
import { studioDateTime } from "../../../lib/time/studio-display";
import { FlagBadge, StatusBadge } from "./badges";
import { ConfirmDialog, TypeToConfirm } from "./confirm-dialog";
import { Checkbox } from "./fields";
import { IntentButton } from "./studio-form";

/** Focus the field an issue points to (opening its section). */
export function focusIssueField(issue: ValidationIssue) {
  const candidates = [
    issue.locale ? `${issue.field}.${issue.locale}` : null,
    issue.field,
    `${issue.field}:number`,
    `${issue.field}:bool`,
    `${issue.field}:json`,
  ].filter(Boolean) as string[];
  for (const name of candidates) {
    const element = document.querySelector<HTMLElement>(
      `[name="${CSS.escape(name)}"]:not([type="hidden"])`,
    );
    if (element) {
      const section = element.closest("details");
      if (section && !section.open) section.open = true;
      element.focus();
      element.scrollIntoView({ block: "center" });
      return;
    }
  }
}

/** Identical issues (same field, code, locale and message) are listed once. */
function uniqueIssues(
  issues: readonly ValidationIssue[],
): Array<[string, ValidationIssue]> {
  const byKey = new Map<string, ValidationIssue>();
  for (const issue of issues) {
    const key = [issue.field, issue.code, issue.locale ?? "", issue.message]
      .join("|")
      .toLowerCase();
    if (!byKey.has(key)) byKey.set(key, issue);
  }
  return [...byKey];
}

export function ValidationChecklist({
  issues,
}: {
  issues: readonly ValidationIssue[];
}) {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  if (issues.length === 0) {
    return <p className="studio-checklist__ok">可以發布：沒有缺漏。</p>;
  }
  return (
    <div className="studio-checklist">
      <p className="studio-checklist__summary">
        {errors.length === 0
          ? "沒有阻擋發布的問題"
          : `${errors.length} 個問題阻擋發布`}
        {warnings.length > 0 ? ` · ${warnings.length} 個警告` : ""}
      </p>
      <ul className="studio-checklist__list">
        {uniqueIssues([...errors, ...warnings]).map(([key, issue]) => (
          <li
            className={`studio-checklist__item studio-checklist__item--${issue.severity}`}
            key={key}
          >
            <button
              type="button"
              className="studio-checklist__link"
              onClick={() => focusIssueField(issue)}
            >
              <span className="studio-checklist__severity">
                {issue.severity === "error" ? "阻擋" : "警告"}
              </span>
              {issue.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PublicationPanel({
  meta,
  issues = [],
  liveUrls,
  previewUrl,
  pendingIntent,
}: {
  meta: EntityMeta;
  issues?: readonly ValidationIssue[];
  /** Public URLs when live: `{ zh, en }`. */
  liveUrls?: { zh: string; en: string } | null;
  previewUrl?: string;
  /** The intent currently submitting (button shows "Publishing…"). */
  pendingIntent?: string | null;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const commission = Boolean(meta.commissionServiceId);
  const blocking = issues.filter((issue) => issue.severity === "error").length;
  const publishLabel = meta.status === "published" ? "發布變更" : "發布";
  const deletable = !commission && meta.status !== "published";
  const confirmation = meta.slug ?? "DELETE";

  return (
    <section className="studio-publication" aria-label="發布狀態">
      <div className="studio-publication__status">
        <StatusBadge status={meta.status} />
        {meta.status === "published" && meta.publishedAt ? (
          <span className="studio-publication__stamp">
            {studioDateTime(meta.publishedAt)}
          </span>
        ) : null}
        {meta.hasUnpublishedChanges ? <FlagBadge flag="CHANGES" /> : null}
        {meta.todoContent ? <FlagBadge flag="TODO_CONTENT" /> : null}
        {meta.featured ? <FlagBadge flag="FEATURED" /> : null}
        {meta.isShowreel ? <FlagBadge flag="SHOWREEL" /> : null}
      </div>

      {liveUrls && meta.status === "published" ? (
        <p className="studio-publication__links">
          查看正式網站：
          <a href={liveUrls.zh} target="_blank" rel="noopener">
            中文
          </a>{" "}
          <a href={liveUrls.en} target="_blank" rel="noopener">
            英文
          </a>
          {previewUrl ? (
            <>
              {" · "}
              <a href={previewUrl} target="_blank" rel="noopener">
                預覽
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      {meta.todoContent ? (
        <div className="studio-publication__todo">
          <p>這是預先填入的示範內容。請替換文字，再清除 TODO_CONTENT 標記。</p>
          <Checkbox
            name="clearTodoContent"
            label="這是正式內容"
            hint="儲存時會清除 TODO_CONTENT 標記。"
          />
        </div>
      ) : null}

      <div className="studio-publication__actions">
        {meta.status !== "archived" &&
        (meta.status === "draft" || meta.hasUnpublishedChanges) ? (
          <IntentButton
            intent="publish"
            variant="primary"
            disabled={meta.todoContent}
            pending={pendingIntent === "publish"}
            pendingLabel="發布中…"
            aria-describedby={blocking ? "studio-publish-issues" : undefined}
          >
            {publishLabel}
          </IntentButton>
        ) : null}
        {blocking > 0 && !meta.todoContent ? (
          <span
            className="studio-publication__count"
            id="studio-publish-issues"
          >
            {blocking} 個問題
          </span>
        ) : null}
        {meta.status === "published" && meta.hasUnpublishedChanges ? (
          <IntentButton intent="revert" variant="ghost" compact>
            還原為已發布版本
          </IntentButton>
        ) : null}
        {meta.status === "published" ? (
          <IntentButton intent="unpublish" variant="secondary" compact>
            取消發布
          </IntentButton>
        ) : null}
        {meta.status === "archived" ? (
          <IntentButton intent="restore" variant="secondary" compact>
            還原為草稿
          </IntentButton>
        ) : null}
        {meta.status !== "archived" && !commission ? (
          <IntentButton intent="archive" variant="ghost" compact>
            封存
          </IntentButton>
        ) : null}
        {meta.status !== "archived" ? (
          <IntentButton intent="duplicate" variant="ghost" compact>
            建立副本
          </IntentButton>
        ) : null}
      </div>

      {commission ? (
        <p className="studio-hint">
          這項服務已連結委託流程，無法封存或刪除；取消發布後，也會從委託選項中移除。它的價格在「價格」頁設定。
        </p>
      ) : null}

      {deletable ? (
        <details className="studio-danger">
          <summary className="studio-danger__summary">危險操作</summary>
          <p className="studio-hint">
            永久刪除會移除這個項目、它的網址代稱轉址、主頁版位與媒體使用紀錄，而且無法復原；封存則可以再還原。
          </p>
          <button
            type="button"
            className="studio-btn studio-btn--danger studio-btn--compact"
            onClick={() => setConfirmDelete(true)}
          >
            永久刪除…
          </button>
          <ConfirmDialog
            open={confirmDelete}
            tone="danger"
            title="要永久刪除嗎？"
            onClose={() => setConfirmDelete(false)}
            actions={
              <button
                type="button"
                className="studio-btn studio-btn--ghost studio-btn--compact"
                onClick={() => setConfirmDelete(false)}
              >
                取消
              </button>
            }
          >
            <TypeToConfirm
              expected={confirmation}
              label={meta.slug ? "輸入網址代稱以確認" : "輸入 DELETE 以確認"}
              confirmLabel="永久刪除"
              submit
            />
          </ConfirmDialog>
        </details>
      ) : null}
    </section>
  );
}
