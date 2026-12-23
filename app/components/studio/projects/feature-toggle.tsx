/**
 * Homepage placement from the editor. Placement is live on click (not part
 * of Save or Publish), so it posts through its own fetcher and never marks
 * the form as saved.
 */
import type { EntityMeta } from "../../../lib/cms/types";
import { useToast } from "../ui";
import { useProjectSubmit } from "./use-project-submit";

export function FeatureToggle({
  meta,
  limit,
}: {
  meta: EntityMeta;
  limit: number;
}) {
  const toast = useToast();
  const action = useProjectSubmit((result, sent) => {
    if (!result.ok) {
      toast.show({
        tone: "error",
        message: result.message ?? "主頁沒有更新。",
      });
      return;
    }
    const featured = sent.intent === "feature";
    toast.show({
      message: featured ? "已設為主頁精選" : "已從主頁移除",
      action: {
        label: "復原",
        onAction: () =>
          action.submit({ intent: featured ? "unfeature" : "feature" }),
      },
    });
  });

  if (meta.status === "archived") {
    return (
      <div className="projects-feature">
        <p className="studio-field__label">主頁</p>
        <p className="studio-hint">已封存的作品無法設為精選，請先還原。</p>
      </div>
    );
  }

  const state = meta.featured
    ? meta.status === "published"
      ? "已列入「精選作品」。順序請在「作品」清單調整。"
      : "已設為精選，但要發布後才會出現在主頁。"
    : `未設為精選。主頁最多顯示 ${limit} 個精選作品。`;

  return (
    <div className="projects-feature">
      <div className="projects-feature__text">
        <p className="studio-field__label">主頁</p>
        <p className="studio-hint">{state}</p>
      </div>
      <button
        type="button"
        className="studio-btn studio-btn--secondary studio-btn--compact"
        aria-busy={action.busy || undefined}
        disabled={action.busy}
        onClick={() =>
          action.submit({ intent: meta.featured ? "unfeature" : "feature" })
        }
      >
        {meta.featured ? "從主頁移除" : "設為主頁精選"}
      </button>
      <p className="projects-feature__live">立即生效</p>
    </div>
  );
}
