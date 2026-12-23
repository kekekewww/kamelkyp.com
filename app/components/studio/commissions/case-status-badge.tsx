/**
 * Case status and marker badges (admin-architecture §5.8 badge geometry).
 * The word is always present: status is never shown by colour alone.
 */
import {
  CASE_STATUS_LABELS,
  type CaseStatus,
} from "../../../lib/cms/schemas/commission";
import type { CaseMarker } from "./format";

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  return (
    <span
      className={`studio-badge commissions-status commissions-status--${status.replaceAll("_", "-")}`}
    >
      {CASE_STATUS_LABELS[status]}
    </span>
  );
}

const MARKER_TITLE: Record<CaseMarker["kind"], string> = {
  student: "學生價等你決定",
  "cleanup-due": "請刪除 Google 與 Gmail 中的紀錄，再確認清理",
  "cleanup-scheduled": "可以清理暫存紀錄的日期（UTC）",
  cleaned: "暫存紀錄已移除，永久紀錄仍保留",
};

export function CaseMarkerBadge({ marker }: { marker: CaseMarker }) {
  return (
    <span
      className={`studio-badge commissions-marker commissions-marker--${marker.kind}`}
      title={MARKER_TITLE[marker.kind]}
    >
      {marker.label}
    </span>
  );
}
