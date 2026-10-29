/**
 * Legal documents and their expected clause keys (client-safe). Keys and
 * Studio topics (Chinese labels) only, never legal text: the Studio warns
 * when an expected clause is missing, and the owner's legal reviewer has the
 * last word. Keys follow the commission terms outline (design spec §11-14).
 */
import type { ServiceId } from "../services/service-id";

export const TERM_DOCUMENT_IDS = [
  "common",
  "privacy",
  "full-mix",
  "vocal-mix",
  "simple-transition",
  "edit-transition",
] as const;

export type TermDocumentId = (typeof TERM_DOCUMENT_IDS)[number];

/**
 * Studio names of the documents: the public site's zh titles
 * (`legal-pages.tsx`, `terms.tsx`). A service document is "服務條款"; screens
 * that list several add the service name.
 */
export const TERM_DOCUMENT_LABELS: Record<TermDocumentId, string> = {
  common: "通用委託條款",
  privacy: "隱私說明",
  "full-mix": "服務條款",
  "vocal-mix": "服務條款",
  "simple-transition": "服務條款",
  "edit-transition": "服務條款",
};

export function isTermDocumentId(value: string): value is TermDocumentId {
  return (TERM_DOCUMENT_IDS as readonly string[]).includes(value);
}

/** The service document each commission service needs (plus common + privacy). */
export const SERVICE_TERM_DOCUMENT: Record<ServiceId, TermDocumentId> = {
  full_mix: "full-mix",
  vocal_mix: "vocal-mix",
  simple_transition: "simple-transition",
  edit_transition: "edit-transition",
};

export const TERM_DOCUMENT_SERVICE: Partial<Record<TermDocumentId, ServiceId>> =
  {
    "full-mix": "full_mix",
    "vocal-mix": "vocal_mix",
    "simple-transition": "simple_transition",
    "edit-transition": "edit_transition",
  };

export type OutlineItem = { key: string; topic: string };

const MIXING_SOURCE: OutlineItem = {
  key: "mixing_source",
  topic: "混音素材",
};
const TRANSITION_COMMON: OutlineItem[] = [
  { key: "transition_delivery", topic: "來源與交付" },
  { key: "schedule_adjustment", topic: "排程與急件" },
];

export const TERM_OUTLINE: Record<TermDocumentId, readonly OutlineItem[]> = {
  common: [
    { key: "payment_methods", topic: "付款方式" },
    { key: "deposit", topic: "訂金與開工" },
    { key: "final_payment", topic: "尾款" },
    { key: "minor_revisions", topic: "小幅修改" },
    { key: "major_revisions", topic: "大幅修改" },
    { key: "client_cancellation", topic: "客戶取消" },
    { key: "provider_delay_completed", topic: "製作方延遲但完成" },
    { key: "provider_failure", topic: "製作方無法完成" },
    { key: "client_inactivity", topic: "客戶未回覆" },
    { key: "queue_and_timing", topic: "排程與時程" },
    { key: "delivery_and_retention", topic: "交付與保存" },
    { key: "project_file_purchase", topic: "工程檔" },
    { key: "ownership", topic: "所有權" },
    { key: "confidentiality", topic: "保密" },
    { key: "credit_and_portfolio", topic: "署名與作品集" },
    { key: "progress_contact", topic: "進度聯絡" },
    { key: "purpose_no_price_effect", topic: "用途不影響報價" },
  ],
  privacy: [],
  "full-mix": [{ key: "full_mix", topic: "完整歌曲混音範圍" }, MIXING_SOURCE],
  "vocal-mix": [{ key: "vocal_mix", topic: "Vocal 混音範圍" }, MIXING_SOURCE],
  "simple-transition": [
    { key: "simple_transition", topic: "單純歌曲銜接範圍" },
    ...TRANSITION_COMMON,
  ],
  "edit-transition": [
    { key: "edit_transition", topic: "編輯／剪輯歌曲銜接範圍" },
    ...TRANSITION_COMMON,
  ],
};
