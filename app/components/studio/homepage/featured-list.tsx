/**
 * Featured list for one content type (admin-architecture §4.2.1 item 4,
 * §4.12): explicit order controls (Move up / Move down, keyboard pick-up,
 * Alt+arrows), remove, and "Add…" from the other entries. Every change
 * saves at once; a failed reorder restores the saved order.
 */
import { useCallback, useMemo, useState } from "react";
import { Link, useFetcher } from "react-router";
import type {
  FeaturedGroup,
  HomepageEntry,
} from "../../../lib/cms/repositories/homepage.server";
import type { EntityType } from "../../../lib/cms/types";
import { type ActionData, useActionToasts } from "../settings/form-kit";
import {
  OrderControls,
  StatusBadge,
  useFailureCount,
  useKeyboardReorder,
  useStudioSession,
} from "../ui";

export const FEATURED_INFO: Record<
  EntityType,
  { title: string; noun: string; base: string; empty: string }
> = {
  project: {
    title: "精選作品",
    noun: "作品",
    base: "/studio/projects",
    empty: "沒有精選作品。至少一件上線前，「精選作品」區塊會保持隱藏。",
  },
  music: {
    title: "精選音樂",
    noun: "音樂",
    base: "/studio/music",
    empty: "沒有精選音樂。",
  },
  recognition: {
    title: "精選獲獎與肯定",
    noun: "獲獎與肯定",
    base: "/studio/recognition",
    empty: "沒有精選的獲獎與肯定。",
  },
  writing: {
    title: "精選文章",
    noun: "文章",
    base: "/studio/writing",
    empty: "沒有精選文章。",
  },
  service: {
    title: "重點服務",
    noun: "服務",
    base: "/studio/services",
    empty: "沒有重點服務。",
  },
};

function OrderedItems({
  type,
  items,
  limit,
  submit,
  resetKey,
}: {
  type: EntityType;
  items: HomepageEntry[];
  limit?: number;
  submit: (fields: Record<string, string>) => void;
  /** Bumps after a failed change: the order goes back to the saved list. */
  resetKey: number;
}) {
  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const byId = useMemo(
    () => new Map(items.map((item) => [item.id, item] as const)),
    [items],
  );
  const labelOf = useCallback(
    (id: string) => byId.get(id)?.label ?? FEATURED_INFO[type].noun,
    [byId, type],
  );
  const onCommit = useCallback(
    (order: string[]) =>
      submit({ intent: "reorder-featured", type, ids: JSON.stringify(order) }),
    [submit, type],
  );
  const reorder = useKeyboardReorder({ ids, labelOf, onCommit, resetKey });

  return (
    <>
      <ol className="studio-featured__list">
        {reorder.order.map((id, index) => {
          const item = byId.get(id);
          if (!item) return null;
          const overLimit = limit !== undefined && index >= limit;
          return (
            <li
              className="studio-featured__row"
              key={id}
              data-over={overLimit ? "" : undefined}
            >
              <OrderControls
                label={item.label}
                index={index}
                total={reorder.order.length}
                picked={reorder.picked === id}
                onMove={(delta) => reorder.move(id, delta)}
                handleProps={reorder.handleProps(id)}
              />
              <span className="studio-featured__label">
                <Link to={`${FEATURED_INFO[type].base}/${id}`}>
                  {item.label}
                </Link>
                {item.secondary ? (
                  <span className="studio-featured__secondary" lang="en">
                    {item.secondary}
                  </span>
                ) : null}
              </span>
              <span className="studio-featured__state">
                <StatusBadge status={item.status} />
                {item.status !== "published" ? (
                  <span className="studio-featured__note">發布後才會上線</span>
                ) : overLimit ? (
                  <span className="studio-featured__note">
                    {`不會顯示：超過上限（${limit} 個）`}
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                className="studio-btn studio-btn--ghost studio-btn--compact"
                onClick={() => submit({ intent: "unfeature", type, id })}
              >
                移除
                <span className="visually-hidden">{`「${item.label}」`}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="visually-hidden" aria-live="assertive">
        {reorder.announcement}
      </p>
    </>
  );
}

export function FeaturedList({
  group,
  limit,
}: {
  group: FeaturedGroup;
  /** Homepage count for this list (projects: featuredProjectCount). */
  limit?: number;
}) {
  const fetcher = useFetcher<ActionData>();
  useActionToasts(fetcher);
  const { csrfToken } = useStudioSession();
  // A failed change (for example a stale order) falls back to the saved list.
  const failures = useFailureCount(fetcher);
  const [choice, setChoice] = useState("");
  const info = FEATURED_INFO[group.type];

  const submit = useCallback(
    (fields: Record<string, string>) =>
      fetcher.submit({ csrfToken, ...fields }, { method: "post" }),
    [fetcher, csrfToken],
  );

  return (
    <div className="studio-featured">
      {limit !== undefined ? (
        <p className="studio-hint">
          {`主頁依這個順序顯示前 ${limit} 個已發布的項目。數量可在「區塊」中修改。`}
        </p>
      ) : null}
      {group.items.length === 0 ? (
        <p className="studio-featured__empty">{info.empty}</p>
      ) : (
        <OrderedItems
          type={group.type}
          items={group.items}
          limit={limit}
          submit={submit}
          resetKey={failures}
        />
      )}
      {group.candidates.length > 0 ? (
        <div className="studio-featured__add">
          <label className="studio-field">
            <span className="studio-field__label">{`加入${info.noun}`}</span>
            <select
              className="studio-input studio-select"
              value={choice}
              onChange={(event) => setChoice(event.currentTarget.value)}
            >
              <option value="">選擇…</option>
              {group.candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.status === "draft"
                    ? `${candidate.label}（草稿，發布後才會上線）`
                    : candidate.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            disabled={!choice}
            onClick={() => {
              submit({ intent: "feature", type: group.type, id: choice });
              setChoice("");
            }}
          >
            加入
          </button>
        </div>
      ) : null}
    </div>
  );
}
