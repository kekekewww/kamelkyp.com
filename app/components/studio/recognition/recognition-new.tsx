/**
 * Quick create for recognition: the event, its type and year, then the full
 * editor. Everything is optional for a draft; drafts are never public.
 */
import { Link, useActionData, useNavigation } from "react-router";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type { ValidationIssue } from "../../../lib/cms/types";
import { StudioPage } from "../shell/studio-page";
import {
  IntentButton,
  LocalizedTextField,
  NumberInput,
  StudioForm,
} from "../ui";
import { issueFieldError } from "./kit/editorial";
import { TermField } from "./kit/term-field";

type CreateError = { ok: false; message: string; issues?: ValidationIssue[] };

export function RecognitionNew({ types }: { types: Term[] }) {
  const result = useActionData() as CreateError | undefined;
  const navigation = useNavigation();
  const issues = result?.issues ?? [];
  const creating =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "create";

  return (
    <StudioPage
      title="新增獲獎與肯定"
      breadcrumb={<Link to="/studio/recognition">獲獎與肯定</Link>}
      width="narrow"
    >
      <StudioForm className="p3-new" noValidate>
        {result && !result.ok ? (
          <p className="p3-banner p3-banner--error" role="alert">
            {result.message}
          </p>
        ) : null}
        <LocalizedTextField
          name="event"
          label="活動名稱"
          maxLength={200}
          hint="另一種語言和其他欄位都可以在編輯器中填寫。"
          errors={{
            zh: issueFieldError(issues, "event", "zh"),
            en: issueFieldError(issues, "event", "en"),
          }}
        />
        <div className="p3-fields-row">
          <TermField
            name="typeTermId"
            label="類型"
            vocabulary="recognition_type"
            addLabel="新增類型"
            terms={types}
            placeholder="稍後再選"
          />
          <NumberInput
            name="year"
            label="年份"
            min={1990}
            max={2100}
            error={issueFieldError(issues, "year")}
          />
        </div>
        <div className="p3-new__actions">
          <IntentButton
            intent="create"
            variant="primary"
            pending={creating}
            pendingLabel="建立中…"
          >
            建立草稿
          </IntentButton>
          <Link className="studio-link" to="/studio/recognition">
            取消
          </Link>
        </div>
      </StudioForm>
    </StudioPage>
  );
}
