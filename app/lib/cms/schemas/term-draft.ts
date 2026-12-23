/**
 * Legal term drafts (client-safe; wp2 §4.5).
 *
 * - `TermDraftSchema` is lenient: a draft saves with empty fields or no
 *   clauses; only structural problems (over a limit, more than 100 clauses,
 *   a malformed key) block a save.
 * - `validateTermClausesForPublish` is the strict pass. A draft that passes
 *   it also passes `parseTermClauses` (the stored-version parser, which the
 *   server runs once more before inserting); the limits are re-declared here
 *   because a `.server` module cannot reach the client bundle.
 */
import { z } from "zod";
import type { TermClause } from "../../commission/terms-repository.server";
import {
  type ActiveAmounts,
  extractTwdAmounts,
  formatTwd,
} from "../../pricing/sample-quotes";
import { formDataToObject } from "../forms";
import type { ValidationIssue } from "../types";

const TERM_KEY_PATTERN = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;

export const TERM_LIMITS = {
  key: 100,
  title: 200,
  text: 8000,
  clauses: 100,
  /** Serialized body, guarding the D1 row size. */
  bodyBytes: 1_000_000,
} as const;

const KEY_FORMAT_MESSAGE =
  "請使用小寫英文字母與數字，中間可用單一的 - 或 _ 連接（例如 deposit_terms）。";

const TOO_MANY_CLAUSES = `最多 ${TERM_LIMITS.clauses} 條條文。`;

const TermDraftClauseSchema = z.object({
  key: z
    .string()
    .trim()
    .max(TERM_LIMITS.key, `最多 ${TERM_LIMITS.key} 個字元。`)
    .refine((value) => value === "" || TERM_KEY_PATTERN.test(value), {
      message: KEY_FORMAT_MESSAGE,
    }),
  title: z
    .string()
    .trim()
    .max(TERM_LIMITS.title, `最多 ${TERM_LIMITS.title} 個字元。`),
  text: z.string().trim().max(TERM_LIMITS.text, "最多 8,000 個字元。"),
});

export type TermDraftClause = z.infer<typeof TermDraftClauseSchema>;

export const TermDraftSchema = z
  .array(TermDraftClauseSchema)
  .max(TERM_LIMITS.clauses, TOO_MANY_CLAUSES);

function textOf(row: Record<string, unknown>, field: string): string {
  const value = row[field];
  return typeof value === "string" ? value : "";
}

/**
 * The clause rows of an editor form (`clauses.<i>.{key,title,text}`, or the
 * empty list's `clauses:json`), in order, every field a string. Empty rows
 * are kept here; `parseDraftClauses` drops them.
 */
export function readDraftClauseRows(formData: FormData): TermDraftClause[] {
  const raw = formDataToObject(formData).clauses;
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const record =
      row && typeof row === "object" ? (row as Record<string, unknown>) : {};
    return {
      key: textOf(record, "key"),
      title: textOf(record, "title"),
      text: textOf(record, "text"),
    };
  });
}

/** UTF-8 size of the stored body. */
function serializedBytes(clauses: readonly TermDraftClause[]): number {
  return new TextEncoder().encode(JSON.stringify(clauses)).length;
}

function isEmptyRow(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return ["key", "title", "text"].every(
    (field) =>
      row[field] === undefined ||
      (typeof row[field] === "string" && row[field].trim() === ""),
  );
}

/** `clauses.<row>.<field>`, with the kept clause index mapped to its row. */
function issueField(
  path: ReadonlyArray<PropertyKey>,
  rows: readonly number[],
): string {
  const [index, ...rest] = path;
  if (typeof index !== "number") {
    return ["clauses", ...path.map(String)].join(".");
  }
  return ["clauses", String(rows[index] ?? index), ...rest.map(String)].join(
    ".",
  );
}

/**
 * Lenient parse of posted clauses (rows with three empty fields dropped),
 * with structural problems as issues on `clauses.<row>.<field>`. `row` and
 * `rows` count the posted rows, empty ones included, so issues land on the
 * row the editor shows.
 */
export function parseDraftClauses(
  raw: unknown,
):
  | { ok: true; clauses: TermDraftClause[]; rows: number[] }
  | { ok: false; issues: ValidationIssue[] } {
  const posted: unknown[] = Array.isArray(raw) ? raw : [];
  const rows = posted.flatMap((row, index) => (isEmptyRow(row) ? [] : [index]));
  const kept = Array.isArray(raw) ? rows.map((index) => posted[index]) : raw;
  const parsed = TermDraftSchema.safeParse(kept ?? []);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        field: issueField(issue.path, rows),
        code: issue.code === "too_big" ? "too_long" : "invalid_value",
        severity: "error",
        message: issue.message,
      })),
    };
  }
  if (serializedBytes(parsed.data) > TERM_LIMITS.bodyBytes) {
    return { ok: false, issues: [tooLarge()] };
  }
  return { ok: true, clauses: parsed.data, rows };
}

function tooLarge(): ValidationIssue {
  return {
    field: "clauses",
    code: "too_long",
    severity: "error",
    message: "內容太大，無法儲存（超過 1,000,000 位元組）。",
  };
}

/** Same clauses in the same order (the "unchanged" rule). */
export function sameClauses(
  a: readonly TermClause[],
  b: readonly TermClause[],
): boolean {
  const plain = (list: readonly TermClause[]) =>
    JSON.stringify(list.map(({ key, title, text }) => ({ key, title, text })));
  return plain(a) === plain(b);
}

export type TermPublishContext = {
  /** Clauses of the live version (null when nothing is published). */
  live: readonly TermClause[] | null;
  /** Expected clause keys of the document (term-outline.ts). */
  expected: ReadonlyArray<{ key: string; topic: string }>;
  /** Service documents only: the amounts of the service's active rule. */
  activePrice: ActiveAmounts | null;
  /** Set when the draft started from an older version than the live one. */
  baseOutdated: {
    baseVersionNumber: number | null;
    liveVersionNumber: number;
  } | null;
};

/** The publish check's warning, also the editor's banner. */
export function baseOutdatedMessage(
  outdated: NonNullable<TermPublishContext["baseOutdated"]>,
): string {
  const base =
    outdated.baseVersionNumber === null
      ? "是在任何版本發布之前建立的"
      : `是從 v${outdated.baseVersionNumber} 開始的`;
  return `這份草稿${base}；之後已發布 v${outdated.liveVersionNumber}。發布前請先比較。`;
}

/** The draft equals the live version (blocking). */
export const NOTHING_TO_PUBLISH = "沒有可發布的內容：這與已上線的版本相同。";

/** Publishing without the legal-review box checked (editor and server). */
export const LEGAL_REVIEW_MESSAGE = "請確認此版本已由合格的法律專業人士審閱。";

/**
 * Strict publish validation: errors block publishing, warnings never do.
 * `rows` (from `parseDraftClauses`) names and links each clause by its
 * editor row when empty rows were dropped; by default clause i is row i.
 */
export function validateTermClausesForPublish(
  clauses: readonly TermDraftClause[],
  context: TermPublishContext,
  rows?: readonly number[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const error = (
    field: string,
    code: ValidationIssue["code"],
    message: string,
  ) => issues.push({ field, code, severity: "error", message });
  const warning = (
    field: string,
    code: ValidationIssue["code"],
    message: string,
  ) => issues.push({ field, code, severity: "warning", message });

  if (clauses.length === 0) {
    error("clauses", "required", "發布前請至少新增一條條文。");
  }
  if (clauses.length > TERM_LIMITS.clauses) {
    error("clauses", "too_long", TOO_MANY_CLAUSES);
  }

  const seen = new Map<string, number>();
  clauses.forEach((clause, index) => {
    const row = rows?.[index] ?? index;
    const n = row + 1;
    const at = (field: string) => `clauses.${row}.${field}`;
    const clauseNo = `第 ${n} 條：`;
    if (!clause.key) {
      error(at("key"), "required", `${clauseNo}請填寫代號。`);
    } else if (clause.key.length > TERM_LIMITS.key) {
      error(at("key"), "too_long", `${clauseNo}代號太長。`);
    } else if (!TERM_KEY_PATTERN.test(clause.key)) {
      error(at("key"), "invalid_value", `${clauseNo}${KEY_FORMAT_MESSAGE}`);
    } else if (seen.has(clause.key)) {
      error(
        at("key"),
        "duplicate_key",
        `${clauseNo}代號「${clause.key}」已被第 ${seen.get(clause.key)} 條使用。`,
      );
    } else {
      seen.set(clause.key, n);
    }
    if (!clause.title) {
      error(at("title"), "required", `${clauseNo}請填寫標題。`);
    } else if (clause.title.length > TERM_LIMITS.title) {
      error(at("title"), "too_long", `${clauseNo}標題太長。`);
    }
    if (!clause.text) {
      error(at("text"), "required", `${clauseNo}請填寫內文。`);
    } else if (clause.text.length > TERM_LIMITS.text) {
      error(at("text"), "too_long", `${clauseNo}內文太長。`);
    }
  });

  if (serializedBytes(clauses) > TERM_LIMITS.bodyBytes) issues.push(tooLarge());

  if (
    context.live &&
    clauses.length > 0 &&
    sameClauses(clauses, context.live)
  ) {
    error("clauses", "unchanged", NOTHING_TO_PUBLISH);
  }

  const keys = new Set(clauses.map((clause) => clause.key));
  for (const item of context.expected) {
    if (keys.has(item.key)) continue;
    warning(
      "clauses",
      "expected_clause",
      `缺少應有的條文「${item.key}」（${item.topic}）。`,
    );
  }

  if (context.activePrice) {
    const known = new Set(context.activePrice.amounts);
    const mentioned = extractTwdAmounts(
      clauses.map((clause) => `${clause.title}\n${clause.text}`).join("\n"),
    ).filter((amount) => !known.has(amount));
    if (mentioned.length > 0) {
      warning(
        "clauses",
        "price_mention",
        `提到 ${mentioned.map(formatTwd).join("、")}；${context.activePrice.text}。`,
      );
    }
  }

  if (context.baseOutdated) {
    warning(
      "clauses",
      "base_outdated",
      baseOutdatedMessage(context.baseOutdated),
    );
  }
  return issues;
}

export type ClauseDiff = {
  added: string[];
  removed: string[];
  changed: string[];
  unchanged: number;
};

/** Live → draft by clause key. */
export function diffClauses(
  live: readonly TermClause[] | null,
  draft: readonly TermDraftClause[],
): ClauseDiff {
  const before = new Map<string, TermClause>();
  for (const clause of live ?? []) {
    if (!before.has(clause.key)) before.set(clause.key, clause);
  }
  const after = new Map<string, TermDraftClause>();
  for (const clause of draft) {
    if (clause.key && !after.has(clause.key)) after.set(clause.key, clause);
  }
  const diff: ClauseDiff = {
    added: [],
    removed: [],
    changed: [],
    unchanged: 0,
  };
  for (const [key, clause] of after) {
    const old = before.get(key);
    if (!old) diff.added.push(key);
    else if (old.title !== clause.title || old.text !== clause.text) {
      diff.changed.push(key);
    } else diff.unchanged += 1;
  }
  for (const key of before.keys()) {
    if (!after.has(key)) diff.removed.push(key);
  }
  return diff;
}
