/**
 * One clause row of the term editor (wp2 §4.5): a stable key used for
 * anchors, a title and plain text. Inputs carry the document's language.
 */
import type { TermDraftClause } from "../../../lib/cms/schemas/term-draft";
import { TERM_LIMITS } from "../../../lib/cms/schemas/term-draft";
import type { Locale } from "../../../lib/cms/types";
import { errorFor, type FieldErrors } from "../settings/form-kit";
import { TextArea, TextInput } from "../ui";

export function ClauseFields({
  clause,
  index,
  locale,
  field,
  errors,
}: {
  clause: TermDraftClause;
  index: number;
  locale: Locale;
  field: (key: string) => string;
  errors: FieldErrors;
}) {
  const lang = locale === "zh" ? "zh-Hant" : "en";
  return (
    <fieldset className="studio-clause">
      <legend className="studio-clause__legend">{`第 ${index + 1} 條`}</legend>
      <TextInput
        name={field("key")}
        label="代號"
        className="studio-clause__key"
        defaultValue={clause.key}
        maxLength={TERM_LIMITS.key}
        autoComplete="off"
        spellCheck={false}
        hint="連結用的固定代號，例如 deposit。中文版與英文版請使用相同的代號。"
        error={errorFor(errors, `clauses.${index}.key`)}
      />
      <TextInput
        name={field("title")}
        label="標題"
        lang={lang}
        defaultValue={clause.title}
        maxLength={TERM_LIMITS.title}
        error={errorFor(errors, `clauses.${index}.title`)}
      />
      <TextArea
        name={field("text")}
        label="內文"
        lang={lang}
        rows={5}
        defaultValue={clause.text}
        maxLength={TERM_LIMITS.text}
        hint="純文字：頁面上每條條文會顯示為一個段落，因此不會保留換行。"
        error={errorFor(errors, `clauses.${index}.text`)}
      />
    </fieldset>
  );
}
