/**
 * `/studio/commissions` (admin-architecture §2.2, wp1 §4.5): the queues that
 * need a decision, then every case with filters and pagination. The page
 * shows only the permanent case fields; the full request stays in the
 * Google Form, its Sheet and Gmail.
 *
 * The inbox owns the one status fetcher, so a change's toast and its Undo
 * survive the row leaving a filtered list.
 */
import { useCallback, useRef } from "react";
import { useRouteLoaderData } from "react-router";
import {
  CASE_STATUS_LABELS,
  type CaseStatus,
  type CommissionsModel,
  isCaseStatus,
  TERMINAL_CASE_STATUSES,
} from "../../../lib/cms/schemas/commission";
import { StudioPage } from "../shell/studio-page";
import { useToast } from "../ui";
import { CaseList } from "./case-list";
import { formatShortDate } from "./format";
import { NeedsAction } from "./needs-action";
import {
  type CommissionResult,
  type SentFields,
  useCommissionAction,
} from "./use-commission-action";
import { useFocusFallback } from "./use-focus-fallback";

function Summary({ data }: { data: CommissionsModel }) {
  const root = useRouteLoaderData("routes/studio/root") as
    | { pendingCommissions?: number }
    | undefined;
  const parts = [
    `${root?.pendingCommissions ?? 0} 件待審閱`,
    `${data.studentReviews.length} 筆學生價待確認`,
    `${data.cleanupDue.length} 件待清理`,
  ];
  return <span className="commissions-summary">{parts.join(" · ")}</span>;
}

/**
 * Toast text for a finished status change. Entering a terminal status adds
 * the cleanup day (UTC, as on the cleanup badges).
 */
export function statusChangeMessage(
  kind: "unchanged" | "undone" | "changed",
  caseId: string,
  status: CaseStatus,
  cleanupDueAt: string | null,
): string {
  const label = CASE_STATUS_LABELS[status];
  if (kind === "unchanged") return `${caseId} 已經是「${label}」。`;
  const verb = kind === "undone" ? "已改回" : "已改為";
  const due = cleanupDueAt ? `清理日：${formatShortDate(cleanupDueAt)}。` : "";
  return `${caseId} ${verb}「${label}」。${due}`;
}

/** Toasts for a finished status change (and its Undo). */
function useStatusFeedback(
  submitRef: { current: (fields: SentFields) => void },
  /** The Undo submissions, by identity: a change can wait behind another. */
  undoing: { current: Set<SentFields> },
  rescueFocus: (result: CommissionResult) => void,
) {
  const toast = useToast();
  return useCallback(
    (result: CommissionResult, sent: SentFields) => {
      const caseId = sent.caseId ?? "";
      const wasUndo = undoing.current.delete(sent);
      // The row may leave a filtered list, now or with the reload a stale
      // code asks for: never leave focus on <body>.
      rescueFocus(result);
      if (!result.ok) {
        toast.show({ tone: "error", message: result.message });
        return;
      }
      const status = String(result.status);
      const previous = String(result.previousStatus);
      if (!isCaseStatus(status) || !isCaseStatus(previous)) return;
      const due =
        TERMINAL_CASE_STATUSES.has(status) &&
        typeof result.cleanupDueAt === "string"
          ? result.cleanupDueAt
          : null;
      if (result.unchanged) {
        toast.show({
          tone: "info",
          message: statusChangeMessage("unchanged", caseId, status, null),
        });
      } else if (wasUndo) {
        toast.show({
          message: statusChangeMessage("undone", caseId, status, due),
        });
      } else {
        toast.show({
          message: statusChangeMessage("changed", caseId, status, due),
          action: {
            label: "復原",
            onAction: () => {
              const undo = { intent: "set-status", caseId, status: previous };
              undoing.current.add(undo);
              submitRef.current(undo);
            },
          },
        });
      }
    },
    [toast, submitRef, undoing, rescueFocus],
  );
}

export function CommissionsInbox({ data }: { data: CommissionsModel }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const undoing = useRef(new Set<SentFields>());
  // Status changes and their Undo share one fetcher.
  const submitRef = useRef<(fields: SentFields) => void>(() => {});
  const rescueFocus = useFocusFallback(data, heading);
  const feedback = useStatusFeedback(submitRef, undoing, rescueFocus);
  const status = useCommissionAction("/studio/commissions/status", feedback);
  submitRef.current = status.submit;

  const onStatus = (caseId: string, next: CaseStatus) => {
    status.submit({ intent: "set-status", caseId, status: next });
  };

  return (
    <StudioPage title="委託" status={<Summary data={data} />}>
      <p className="commissions-privacy">
        網站只保存案件編號、服務、鎖定價格、日期與狀態。完整需求請到 Google
        Form、對應的 Sheet 或 Gmail
        查看。案件交付、取消或暫停七天後，請刪除那些紀錄，再到這裡確認清理。
      </p>
      <NeedsAction data={data} />
      <CaseList
        data={data}
        busyCaseIds={status.pendingCaseIds}
        onStatus={onStatus}
        headingRef={heading}
      />
    </StudioPage>
  );
}
