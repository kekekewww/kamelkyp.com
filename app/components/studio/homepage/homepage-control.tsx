/**
 * Homepage control (brief §21, admin-architecture §4.2.1). One page, ruled
 * sections, each saved on its own and live at once: hero text and buttons,
 * availability, the running order of sections with their counts, the
 * showreel, the featured lists per content type and the contact band.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useBlocker, useFetcher } from "react-router";
import type { HomepageModel } from "../../../lib/cms/repositories/homepage.server";
import { AVAILABILITY_STATUSES } from "../../../lib/cms/schemas/site-settings";
import { CtaFields, SecondaryCta } from "../settings/brand-form";
import {
  type ActionData,
  errorFor,
  LeaveGuard,
  useActionToasts,
} from "../settings/form-kit";
import { localizedErrors } from "../settings/settings-editor";
import { AVAILABILITY_LABEL } from "../settings/site-form";
import { StudioPage } from "../shell/studio-page";
import {
  EditorLayout,
  EditorSection,
  ListEditor,
  LocalizedTextArea,
  LocalizedTextField,
  Select,
  StatusBadge,
  useStudioSession,
} from "../ui";
import { statusLabel } from "../ui/badges";
import { FEATURED_INFO, FeaturedList } from "./featured-list";
import { SectionForm } from "./section-form";
import { HomepageSectionsFields } from "./sections-fields";

const STORAGE = "studio:sections:homepage";
const FEATURED_TYPES = [
  "project",
  "music",
  "recognition",
  "writing",
  "service",
] as const;

/** Leave guard over every block, and Mod+S for the block holding focus. */
function usePageGuard() {
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const anyDirty = Object.values(dirty).some(Boolean);
  const onDirtyChange = useCallback((id: string, value: boolean) => {
    setDirty((current) =>
      current[id] === value ? current : { ...current, [id]: value },
    );
  }, []);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      anyDirty && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyDirty]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s")
        return;
      event.preventDefault();
      const active = document.activeElement;
      const focused =
        active instanceof HTMLElement
          ? active.closest<HTMLFormElement>("form[data-section-form]")
          : null;
      const target =
        focused ??
        [
          ...document.querySelectorAll<HTMLFormElement>(
            "form[data-section-form]",
          ),
        ].find((form) => dirty[form.dataset.sectionForm ?? ""]);
      const button =
        target?.querySelector<HTMLButtonElement>("button[data-save]");
      target?.requestSubmit(button ?? undefined);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dirty]);

  return { blocker, onDirtyChange };
}

function Showreel({ showreel }: { showreel: HomepageModel["showreel"] }) {
  const fetcher = useFetcher<ActionData>();
  useActionToasts(fetcher);
  const { csrfToken } = useStudioSession();
  const [choice, setChoice] = useState("");
  const current = showreel.current;
  const submit = (fields: Record<string, string>) =>
    fetcher.submit({ csrfToken, ...fields }, { method: "post" });

  return (
    <div className="studio-showreel">
      {current ? (
        <div className="studio-showreel__current">
          <p className="studio-showreel__title">
            <Link to={`/studio/music/${current.id}`}>{current.label}</Link>
            <StatusBadge status={current.status} />
          </p>
          {current.status !== "published" ? (
            <p className="studio-kit-warning" role="note">
              這首曲目尚未發布，訪客只會看到空的播放器。請到「音樂」發布。
            </p>
          ) : null}
          <button
            type="button"
            className="studio-btn studio-btn--ghost studio-btn--compact"
            onClick={() => submit({ intent: "clear-showreel" })}
          >
            清除 Showreel
          </button>
        </div>
      ) : (
        <p className="studio-featured__empty">
          尚未選擇 Showreel。這個區塊會顯示空的播放器。
        </p>
      )}
      {showreel.candidates.length > 0 ? (
        <div className="studio-featured__add">
          <label className="studio-field">
            <span className="studio-field__label">
              {current ? "改為" : "選擇曲目"}
            </span>
            <select
              className="studio-input studio-select"
              value={choice}
              onChange={(event) => setChoice(event.currentTarget.value)}
            >
              <option value="">有音訊的曲目…</option>
              {showreel.candidates.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.status === "draft"
                    ? `${track.label}（${statusLabel("draft")}）`
                    : track.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            name="intent"
            value="set-showreel"
            className="studio-btn studio-btn--secondary studio-btn--compact"
            disabled={!choice}
            onClick={() => {
              submit({ intent: "set-showreel", id: choice });
              setChoice("");
            }}
          >
            設為 Showreel
          </button>
        </div>
      ) : (
        <p className="studio-hint">
          還沒有含音訊的音樂。請到
          <Link className="studio-link" to="/studio/music">
            音樂
          </Link>
          加入試聽音訊或完整音訊。
        </p>
      )}
      <p className="studio-hint">Showreel 不會自動播放。</p>
    </div>
  );
}

export function HomepageControl({ model }: { model: HomepageModel }) {
  const { blocker, onDirtyChange } = usePageGuard();
  const brand = model.brand.value;
  const site = model.site.value;

  const sections = [
    { id: "hero", label: "主視覺" },
    { id: "sections", label: "區塊" },
    { id: "showreel", label: "Showreel" },
    ...FEATURED_TYPES.map((type) => ({
      id: `featured-${type}`,
      label: FEATURED_INFO[type].title,
    })),
    { id: "contact", label: "聯絡 CTA" },
  ];

  return (
    <StudioPage
      title="主頁"
      actions={
        <a
          className="studio-btn studio-btn--ghost studio-btn--compact"
          href="/studio/preview/home?drafts=1"
          target="_blank"
          rel="noopener"
        >
          預覽主頁
        </a>
      }
    >
      <p className="studio-hint studio-homepage__intro">
        這裡的所有內容儲存後立即上線：每個區塊各自儲存，精選清單、順序與
        Showreel 的變更會立即生效。
      </p>
      <EditorLayout sections={sections}>
        <div className="studio-homepage">
          <EditorSection
            id="hero"
            label="主視覺"
            defaultOpen
            storageKey={STORAGE}
          >
            <div className="studio-settings-readonly">
              <p className="studio-field__label">品牌名稱</p>
              <p className="studio-settings-readonly__value">
                {brand.brandName}
              </p>
              <Link className="studio-link" to="/studio/settings/brand">
                到品牌設定編輯
              </Link>
            </div>
            <SectionForm
              id="hero"
              intent="save-hero"
              label="主視覺"
              revision={model.brand.revision}
              updatedAt={model.brand.updatedAt}
              onDirtyChange={onDirtyChange}
            >
              {(errors) => (
                <>
                  <ListEditor
                    name="roles"
                    label="角色"
                    items={brand.roles}
                    create={() => ({ zh: "", en: "" })}
                    addLabel="新增角色"
                    max={6}
                    itemLabel={(index) => `第 ${index + 1} 個角色`}
                    renderItem={(item, index) => (
                      <LocalizedTextField
                        name={`roles.${index}`}
                        label={`第 ${index + 1} 個角色`}
                        maxLength={80}
                        defaultValue={item}
                      />
                    )}
                  />
                  <LocalizedTextArea
                    name="heroStatement"
                    label="主標"
                    rows={2}
                    maxLength={300}
                    defaultValue={brand.heroStatement}
                    errors={localizedErrors(errors, "heroStatement")}
                  />
                  <LocalizedTextArea
                    name="heroSubtext"
                    label="副標"
                    rows={2}
                    maxLength={600}
                    defaultValue={brand.heroSubtext}
                    errors={localizedErrors(errors, "heroSubtext")}
                  />
                  <CtaFields
                    name="primaryCta"
                    label="主要按鈕"
                    value={brand.primaryCta}
                    errors={errors}
                  />
                  <SecondaryCta value={brand.secondaryCta} errors={errors} />
                </>
              )}
            </SectionForm>
            <SectionForm
              id="availability"
              intent="save-availability"
              label="接案狀態"
              revision={model.site.revision}
              updatedAt={model.site.updatedAt}
              onDirtyChange={onDirtyChange}
            >
              {(errors) => (
                <>
                  <Select
                    name="availability.status"
                    label="接案狀態"
                    defaultValue={site.availability.status}
                    options={AVAILABILITY_STATUSES.map((status) => ({
                      value: status,
                      label: AVAILABILITY_LABEL[status],
                    }))}
                    hint="「不顯示」表示網站上完全不提接案狀態。"
                  />
                  <LocalizedTextField
                    name="availability.message"
                    label="接案狀態說明"
                    maxLength={200}
                    defaultValue={site.availability.message}
                    errors={localizedErrors(errors, "availability.message")}
                  />
                </>
              )}
            </SectionForm>
          </EditorSection>

          <EditorSection
            id="sections"
            label="區塊"
            defaultOpen
            storageKey={STORAGE}
          >
            <SectionForm
              id="sections"
              intent="save-sections"
              label="區塊"
              revision={model.site.revision}
              updatedAt={model.site.updatedAt}
              onDirtyChange={onDirtyChange}
            >
              {(errors) => (
                <HomepageSectionsFields
                  homepage={site.homepage}
                  errors={(field) => errorFor(errors, field)}
                />
              )}
            </SectionForm>
          </EditorSection>

          <EditorSection
            id="showreel"
            label="Showreel"
            defaultOpen
            storageKey={STORAGE}
          >
            <div id="showreel" className="studio-settings-anchor" />
            <Showreel showreel={model.showreel} />
          </EditorSection>

          {FEATURED_TYPES.map((type) => (
            <EditorSection
              key={type}
              id={`featured-${type}`}
              label={FEATURED_INFO[type].title}
              defaultOpen={type === "project"}
              storageKey={STORAGE}
            >
              <div id={`featured-${type}`} className="studio-settings-anchor" />
              <FeaturedList
                group={model.featured[type]}
                limit={
                  type === "project"
                    ? site.homepage.featuredProjectCount
                    : type === "writing"
                      ? site.homepage.writingCount
                      : type === "recognition"
                        ? site.homepage.recognitionCount
                        : undefined
                }
              />
            </EditorSection>
          ))}

          <EditorSection id="contact" label="聯絡 CTA" storageKey={STORAGE}>
            <SectionForm
              id="contact"
              intent="save-contact"
              label="聯絡區塊"
              revision={model.site.revision}
              updatedAt={model.site.updatedAt}
              onDirtyChange={onDirtyChange}
            >
              {(errors) => (
                <>
                  <LocalizedTextArea
                    name="homepage.contactBandBody"
                    label="主頁聯絡文字"
                    rows={2}
                    maxLength={600}
                    defaultValue={site.homepage.contactBandBody}
                    errors={localizedErrors(errors, "homepage.contactBandBody")}
                  />
                  <LocalizedTextField
                    name="contactBand.default"
                    label="聯絡區塊標題"
                    hint="用於大多數頁面。"
                    maxLength={200}
                    defaultValue={site.contactBand.default}
                  />
                  <LocalizedTextField
                    name="contactBand.project"
                    label="作品頁面的標題"
                    maxLength={200}
                    defaultValue={site.contactBand.project}
                  />
                  <LocalizedTextField
                    name="contactBand.work"
                    label="作品列表頁的標題"
                    maxLength={200}
                    defaultValue={site.contactBand.work}
                  />
                  <p className="studio-hint">
                    按鈕沿用主視覺的主要按鈕；信箱來自
                    <Link
                      className="studio-link"
                      to="/studio/settings/brand#contact"
                    >
                      品牌設定
                    </Link>
                    。
                  </p>
                </>
              )}
            </SectionForm>
          </EditorSection>
        </div>
      </EditorLayout>
      <LeaveGuard blocker={blocker} />
    </StudioPage>
  );
}
