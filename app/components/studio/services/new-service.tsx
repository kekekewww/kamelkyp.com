/**
 * Quick create for a service: a name (either language) and a group. The
 * draft opens in the editor; price mode starts as Contact, so no number is
 * ever needed to begin.
 */
import { Link } from "react-router";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import { StudioPage } from "../shell/studio-page";
import {
  IntentButton,
  LocalizedTextField,
  StudioForm,
  TermSelect,
} from "../ui";

export function NewServiceForm({
  groups,
  defaultGroup,
  error,
  pending,
}: {
  groups: Term[];
  defaultGroup?: string;
  error?: string | null;
  pending?: boolean;
}) {
  return (
    <StudioPage
      title="新增服務"
      breadcrumb={<Link to="/studio/services">服務</Link>}
      width="narrow"
    >
      <StudioForm className="studio-new-service" aria-label="新增服務">
        <LocalizedTextField
          name="name"
          label="名稱"
          sameInBoth
          maxLength={200}
          hint="先填一種語言即可；發布前需要中英文。"
          errors={error ? { zh: error } : undefined}
        />
        <TermSelect
          name="groupTermId"
          label="群組"
          terms={groups}
          defaultValue={defaultGroup || null}
          placeholder="稍後再選"
          hint="混音、音樂製作、軟體開發等群組在「設定 → 分類與標籤」管理。"
        />
        <p className="studio-hint">
          草稿的定價方式預設為「聯絡洽詢」：要等你選擇「固定價格」或「起價」並輸入確定的價格後，才會顯示數字。發布之前都不會上線。
        </p>
        <div className="studio-new-service__actions">
          <IntentButton
            intent="create"
            variant="primary"
            pending={pending}
            pendingLabel="建立中…"
          >
            建立草稿
          </IntentButton>
          <Link className="studio-link" to="/studio/services">
            取消
          </Link>
        </div>
      </StudioForm>
    </StudioPage>
  );
}
