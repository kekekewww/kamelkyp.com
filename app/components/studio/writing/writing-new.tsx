/**
 * Quick create for writing: title, platform, the link for external posts and
 * the date, then the full editor. Drafts save with anything missing and are
 * never public.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useActionData, useNavigation } from "react-router";
import type { WritingPlatform } from "../../../lib/cms/schemas/writing";
import type { ValidationIssue } from "../../../lib/cms/types";
import { issueFieldError } from "../recognition/kit/editorial";
import { StudioPage } from "../shell/studio-page";
import {
  DateInput,
  IntentButton,
  LocalizedTextField,
  SegmentedControl,
  StudioForm,
  TextInput,
} from "../ui";
import { PLATFORM_OPTIONS, PLATFORM_URL_HINT } from "./writing-form";

type CreateError = { ok: false; message: string; issues?: ValidationIssue[] };

export function WritingNew() {
  const result = useActionData() as CreateError | undefined;
  const navigation = useNavigation();
  const [platform, setPlatform] = useState<WritingPlatform>("internal");
  const formRef = useRef<HTMLFormElement>(null);

  // Today in the owner's own time zone (the server does not know it).
  useEffect(() => {
    const date = formRef.current?.elements.namedItem("date");
    if (date instanceof HTMLInputElement && !date.value) {
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      date.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }
  }, []);
  const issues = result?.issues ?? [];
  const creating =
    navigation.state !== "idle" &&
    navigation.formData?.get("intent") === "create";

  return (
    <StudioPage
      title="新增文章"
      breadcrumb={<Link to="/studio/writing">文章</Link>}
      width="narrow"
    >
      <StudioForm className="p3-new" noValidate ref={formRef}>
        {result && !result.ok ? (
          <p className="p3-banner p3-banner--error" role="alert">
            {result.message}
          </p>
        ) : null}
        <LocalizedTextField
          name="title"
          label="標題"
          maxLength={200}
          hint="網址代稱會依英文標題產生，可以在編輯器中修改。"
          errors={{
            zh: issueFieldError(issues, "title", "zh"),
            en: issueFieldError(issues, "title", "en"),
          }}
        />
        <div className="studio-field">
          <span className="studio-field__label" aria-hidden="true">
            平台
          </span>
          <SegmentedControl
            name="platform"
            legend="平台"
            value={platform}
            options={PLATFORM_OPTIONS}
            onChange={(value) => setPlatform(value as WritingPlatform)}
          />
          <p className="studio-hint">
            {platform === "internal"
              ? "在本站撰寫：會成為本站的文章頁面。"
              : "發表在其他平台：會成為連到原文的卡片。"}
          </p>
        </div>
        {platform === "other" ? (
          <TextInput
            name="platformLabel"
            label="平台名稱"
            maxLength={60}
            placeholder="例如 Substack"
          />
        ) : null}
        {platform !== "internal" ? (
          <TextInput
            name="externalUrl"
            label="原文連結"
            type="url"
            inputMode="url"
            placeholder={PLATFORM_URL_HINT[platform]}
            error={issueFieldError(issues, "externalUrl")}
          />
        ) : null}
        <DateInput
          name="date"
          label="日期"
          error={issueFieldError(issues, "date")}
        />
        <div className="p3-new__actions">
          <IntentButton
            intent="create"
            variant="primary"
            pending={creating}
            pendingLabel="建立中…"
          >
            建立草稿
          </IntentButton>
          <Link className="studio-link" to="/studio/writing">
            取消
          </Link>
        </div>
      </StudioForm>
    </StudioPage>
  );
}
