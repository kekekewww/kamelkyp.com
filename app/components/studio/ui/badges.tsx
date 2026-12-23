/**
 * Status and flag badges (admin-architecture §5.8) and the save-state
 * indicator (§4.6). Status is never conveyed by colour alone: the word is
 * always present.
 */
import type { EntryStatus } from "../../../lib/cms/types";
import { type SaveState, saveStateLabel } from "./editor-state";

const STATUS_LABEL: Record<EntryStatus, string> = {
  draft: "草稿",
  published: "已發布",
  archived: "已封存",
};

/** The status name the Studio shows; an unknown value is shown as it is. */
export function statusLabel(status: string): string {
  return STATUS_LABEL[status as EntryStatus] ?? status;
}

export function StatusBadge({ status }: { status: EntryStatus }) {
  return (
    <span className={`studio-badge studio-badge--${status}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export type Flag = "CHANGES" | "TODO_CONTENT" | "FEATURED" | "SHOWREEL";

const FLAG_LABEL: Record<Flag, string> = {
  CHANGES: "有變更",
  TODO_CONTENT: "TODO_CONTENT",
  FEATURED: "精選",
  SHOWREEL: "Showreel",
};

const FLAG_TITLE: Record<Flag, string> = {
  CHANGES: "編輯中的版本與已發布的版本不同",
  TODO_CONTENT: "預先填入的示範內容，無法發布",
  FEATURED: "顯示在主頁",
  SHOWREEL: "主頁的 Showreel",
};

export function FlagBadge({ flag }: { flag: Flag }) {
  return (
    <span
      className={`studio-badge studio-flag studio-flag--${flag.toLowerCase().replace("_", "-")}`}
      title={FLAG_TITLE[flag]}
    >
      {FLAG_LABEL[flag]}
    </span>
  );
}

export function SaveStateIndicator({ state }: { state: SaveState }) {
  return (
    <span
      className={`studio-save-state studio-save-state--${state.kind}`}
      role="status"
      aria-live="polite"
    >
      {saveStateLabel(state)}
    </span>
  );
}
