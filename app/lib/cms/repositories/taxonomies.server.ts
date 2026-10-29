/**
 * Studio → Settings → Taxonomies (content-architecture §3.10, admin §2.2,
 * §4.9). Vocabulary values are rows: categories, recognition types, service
 * groups and writing categories are added, renamed, reordered and archived
 * here. Save is live (terms have no draft state); delete only when unused,
 * otherwise archive (hidden from pickers and public filters).
 */
import { formDataToObject, readString } from "../forms";
import { studioLabel } from "../localized";
import {
  isVocabulary,
  type Term,
  VOCABULARIES,
  type Vocabulary,
} from "../schemas/taxonomy";
import {
  actionError,
  actionOk,
  cmsErrorResult,
  unknownIntent,
} from "../studio/responses";
import {
  archiveTerm,
  countTermUsage,
  createTerm,
  deleteTerm,
  listTerms,
  reorderTerms,
  restoreTerm,
  updateTerm,
} from "../taxonomy.server";
import type { LocalizedText } from "../types";

export type TaxonomyTermRow = Term & { usage: number };

const VOCABULARY_LABELS: Record<Vocabulary, string> = {
  project_category: "作品類別",
  recognition_type: "獲獎與肯定類型",
  service_group: "服務群組",
  writing_category: "文章類別",
};

function parseVocabulary(value: string | null | undefined): Vocabulary {
  return value && isVocabulary(value) ? value : VOCABULARIES[0];
}

export async function loadTaxonomyScreen(
  db: D1Database,
  vocabularyParam: string | null | undefined,
) {
  const vocabulary = parseVocabulary(vocabularyParam);
  const terms = await listTerms(db, vocabulary, { includeArchived: true });
  const usage = await Promise.all(
    terms.map((term) => countTermUsage(db, term.id)),
  );
  return {
    vocabulary,
    vocabularies: VOCABULARIES.map((key) => ({
      key,
      label: VOCABULARY_LABELS[key],
    })),
    terms: terms.map(
      (term, index): TaxonomyTermRow => ({ ...term, usage: usage[index] ?? 0 }),
    ),
  };
}

function readLabel(formData: FormData): LocalizedText {
  return {
    zh: (readString(formData, "label.zh") ?? "").trim(),
    en: (readString(formData, "label.en") ?? "").trim(),
  };
}

function readData(formData: FormData): object | undefined {
  const tree = formDataToObject(formData);
  return tree.data && typeof tree.data === "object"
    ? (tree.data as object)
    : undefined;
}

function readIds(formData: FormData): string[] | null {
  try {
    const parsed = JSON.parse(readString(formData, "ids") ?? "");
    return Array.isArray(parsed) &&
      parsed.every((item) => typeof item === "string")
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export async function handleTaxonomyAction({
  db,
  formData,
  intent,
  now,
}: {
  db: D1Database;
  formData: FormData | null;
  intent: string | null;
  now: Date;
}) {
  const data = formData ?? new FormData();
  const id = (readString(data, "id") ?? "").trim();
  try {
    switch (intent) {
      case "create": {
        const vocabulary = parseVocabulary(readString(data, "vocabulary"));
        const term = await createTerm(
          db,
          vocabulary,
          {
            label: readLabel(data),
            slug: (readString(data, "slug") ?? "").trim() || undefined,
            data: readData(data),
          },
          now,
        );
        return actionOk({
          term,
          message: `已新增「${studioLabel(term.label, term.slug)}」`,
        });
      }
      case "update": {
        const slug = readString(data, "slug");
        const term = await updateTerm(
          db,
          id,
          {
            label: readLabel(data),
            ...(slug !== null ? { slug } : {}),
            ...(readData(data) ? { data: readData(data) } : {}),
          },
          now,
        );
        return actionOk({ term, message: "已儲存" });
      }
      case "archive":
        await archiveTerm(db, id, now);
        return actionOk({ message: "已封存：不會出現在選單與篩選中" });
      case "restore":
        await restoreTerm(db, id);
        return actionOk({ message: "已還原" });
      case "delete":
        await deleteTerm(db, id);
        return actionOk({ message: "已刪除" });
      case "reorder": {
        const ids = readIds(data);
        if (!ids) {
          return actionError("invalid_content", {
            status: 422,
            message: "無法讀取新的順序。",
          });
        }
        await reorderTerms(
          db,
          parseVocabulary(readString(data, "vocabulary")),
          ids,
        );
        return actionOk({ message: "已儲存順序" });
      }
      default:
        return unknownIntent(intent);
    }
  } catch (error) {
    return cmsErrorResult(error);
  }
}
