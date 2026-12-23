/**
 * Content Studio error type. Every lifecycle failure carries a stable `code`
 * and the HTTP status a Studio route should answer with (admin §3.5).
 */

export type CmsErrorCode =
  | "not_found"
  | "stale_revision"
  | "confirmation_mismatch"
  | "invalid_state"
  | "invalid_content"
  | "slug_taken"
  | "published_entity_delete_forbidden"
  | "commission_service_delete_forbidden"
  | "commission_service_archive_forbidden"
  | "commission_link_immutable"
  | "term_vocabulary_mismatch"
  | "term_in_use"
  | "media_asset_in_published_use"
  | "unknown_reference"
  | "uploads_not_configured";

const STATUS: Record<CmsErrorCode, number> = {
  not_found: 404,
  stale_revision: 409,
  confirmation_mismatch: 422,
  invalid_state: 409,
  invalid_content: 422,
  slug_taken: 409,
  published_entity_delete_forbidden: 409,
  commission_service_delete_forbidden: 409,
  commission_service_archive_forbidden: 409,
  commission_link_immutable: 409,
  term_vocabulary_mismatch: 422,
  term_in_use: 409,
  media_asset_in_published_use: 409,
  unknown_reference: 422,
  uploads_not_configured: 503,
};

export const CMS_ERROR_MESSAGES: Record<CmsErrorCode, string> = {
  not_found: "這個項目已不存在。",
  stale_revision: "這個項目已在其他地方被修改。",
  confirmation_mismatch: "確認文字不符。",
  invalid_state: "目前的狀態無法執行這個操作。",
  invalid_content: "部分欄位無法儲存。",
  slug_taken: "已有其他項目使用這個網址代稱。",
  published_entity_delete_forbidden:
    "已發布的項目無法刪除。請先取消發布或封存。",
  commission_service_delete_forbidden: "委託服務無法刪除。",
  commission_service_archive_forbidden: "委託服務無法封存，請改為取消發布。",
  commission_link_immutable: "服務的委託連結無法變更。",
  term_vocabulary_mismatch: "這個分類或標籤屬於其他清單。",
  term_in_use: "這個分類或標籤仍在使用中，請改為封存。",
  media_asset_in_published_use:
    "已發布的內容正在使用這個檔案。請先取消發布或替換。",
  unknown_reference: "參照的項目已不存在。",
  uploads_not_configured: "尚未設定上傳功能。",
};

export class CmsError extends Error {
  readonly code: CmsErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: CmsErrorCode, details?: unknown) {
    super(code);
    this.name = "CmsError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export function isCmsError(error: unknown): error is CmsError {
  return error instanceof CmsError;
}

const TRIGGER_CODES: CmsErrorCode[] = [
  "published_entity_delete_forbidden",
  "commission_service_delete_forbidden",
  "commission_service_archive_forbidden",
  "commission_link_immutable",
  "term_vocabulary_mismatch",
  "media_asset_in_published_use",
];

/** Maps D1 trigger / constraint failures to CmsError; rethrows anything else. */
export function mapD1Error(error: unknown): never {
  if (isCmsError(error)) throw error;
  const message = error instanceof Error ? error.message : String(error);
  for (const code of TRIGGER_CODES) {
    if (message.includes(code)) throw new CmsError(code);
  }
  if (/FOREIGN KEY constraint failed/i.test(message)) {
    throw new CmsError("unknown_reference");
  }
  if (/UNIQUE constraint failed: \w+\.(published_)?slug/i.test(message)) {
    throw new CmsError("slug_taken");
  }
  throw error;
}
