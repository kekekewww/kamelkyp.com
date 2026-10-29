/**
 * `/studio/projects/new` (admin-architecture §2.2): title, slug (follows the
 * EN title until edited) and primary category, then straight into the
 * editor. Everything else waits; drafts are never public.
 */
import { Link, useNavigation } from "react-router";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import {
  IntentButton,
  LocalizedTextField,
  SlugField,
  StudioForm,
  TermSelect,
} from "../ui";
import type { ProjectActionData } from "./types";

function issueFor(
  result: ProjectActionData | undefined,
  field: string,
  locale?: "zh" | "en",
): string | undefined {
  return result?.issues?.find(
    (issue) =>
      issue.field === field && (locale ? issue.locale === locale : true),
  )?.message;
}

export function ProjectCreateForm({
  categories,
  result,
}: {
  categories: Term[];
  /** The last failed `create` (structural problems only). */
  result?: ProjectActionData;
}) {
  const navigation = useNavigation();
  const creating =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "create";
  const failed = result && !result.ok ? result : undefined;

  return (
    <StudioForm className="projects-create" noValidate>
      <p className="projects-create__lede">
        先輸入標題。年份、媒體、案例研究和其他內容都在編輯器中填寫；發布之前都不會公開。
      </p>
      <LocalizedTextField
        name="title"
        label="標題"
        required
        maxLength={200}
        errors={{
          zh: issueFor(failed, "title", "zh"),
          en: issueFor(failed, "title", "en"),
        }}
        hint="網址代稱會依英文標題產生。"
      />
      <SlugField
        entityType="project"
        prefix="/en/works/"
        titleField="title.en"
        error={issueFor(failed, "slug")}
      />
      <TermSelect
        name="primaryCategoryId"
        label="主要類別"
        terms={categories}
        placeholder="稍後再選"
        hint="其他類別可以在編輯器中加入。"
        error={issueFor(failed, "primaryCategoryId")}
      />
      {failed && !failed.issues?.length ? (
        <p className="studio-field__error" role="alert">
          {failed.message}
        </p>
      ) : null}
      <div className="projects-create__actions">
        <IntentButton
          intent="create"
          variant="primary"
          pending={creating}
          pendingLabel="建立中…"
        >
          建立草稿
        </IntentButton>
        <Link className="studio-btn studio-btn--ghost" to="/studio/projects">
          取消
        </Link>
      </div>
    </StudioForm>
  );
}
