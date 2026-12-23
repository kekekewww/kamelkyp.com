/**
 * Brand settings (brief §16, content-schema §2.9, admin §4.4 "Brand settings").
 * IDENTITY · HERO · ABOUT · CAPABILITIES · CONTACT · ASSETS · REVIEW.
 * The public identity is Kamel only: the server refuses personal-name
 * variants in any public text. The contact address is the one exception the
 * guard allows; when it contains a personal name the screen says so and
 * suggests a kamelkyp.com address, but it never changes the value itself.
 */
import { useState } from "react";
import type { MediaSummary } from "../../../lib/cms/media/summary";
import type { BrandSettings } from "../../../lib/cms/schemas/brand-settings";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type { SettingsWithMeta } from "../../../lib/cms/settings-write.server";
import { studioDate } from "../../../lib/time/studio-display";
import {
  EditorSection,
  IntentButton,
  ListEditor,
  LocalizedTextArea,
  LocalizedTextField,
  MediaField,
  Switch,
  TermMultiSelect,
  TextInput,
} from "../ui";
import { errorFor, type FieldErrors } from "./form-kit";
import { localizedErrors, SettingsEditor } from "./settings-editor";

const FORM_ID = "brand-settings";
const STORAGE = "studio:sections:brand";

const SECTIONS = [
  { id: "identity", label: "品牌識別" },
  { id: "hero", label: "主視覺" },
  { id: "about", label: "關於" },
  { id: "capabilities", label: "能力範圍" },
  { id: "contact", label: "聯絡" },
  { id: "assets", label: "素材" },
  { id: "review", label: "審閱" },
] as const;

const SECTION_FIELDS: Record<string, RegExp> = {
  identity: /^(brandName|tagline|roles|locationDisplay)\b/,
  hero: /^(heroStatement|heroSubtext|primaryCta|secondaryCta)\b/,
  about: /^(shortBio|longBio|aboutSections)\b/,
  capabilities: /^capabilities\b/,
  contact: /^contactEmail\b/,
  assets: /^(portraitId|logoId|faviconId|brandAssetIds)\b/,
};

let keyCounter = 0;
function newKey(prefix: string) {
  keyCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${keyCounter}`;
}

const blank = () => ({ zh: "", en: "" });

export function CtaFields({
  name,
  label,
  value,
  errors,
}: {
  name: "primaryCta" | "secondaryCta";
  /** The button's name, e.g. "主要按鈕"; the fields read "…文字" and "…連結". */
  label: string;
  value: BrandSettings["primaryCta"];
  errors: FieldErrors;
}) {
  return (
    <div className="studio-settings-cta">
      <LocalizedTextField
        name={`${name}.label`}
        label={`${label}文字`}
        maxLength={60}
        defaultValue={value.label}
        errors={localizedErrors(errors, `${name}.label`)}
      />
      <TextInput
        name={`${name}.href`}
        label={`${label}連結`}
        defaultValue={value.href}
        hint="網站路徑（例如 /commission，語言會自動加上）或 https:// 開頭的網址。"
        error={errorFor(errors, `${name}.href`)}
      />
    </div>
  );
}

export function SecondaryCta({
  value,
  errors,
}: {
  value: BrandSettings["secondaryCta"];
  errors: FieldErrors;
}) {
  const [enabled, setEnabled] = useState(value !== null);
  return (
    <div className="studio-settings-group">
      <Switch
        name="secondaryCtaEnabled"
        label="顯示第二個按鈕"
        checked={enabled}
        onChange={(event) => setEnabled(event.currentTarget.checked)}
      />
      {enabled ? (
        <CtaFields
          name="secondaryCta"
          label="第二個按鈕"
          value={value ?? { label: blank(), href: "/works" }}
          errors={errors}
        />
      ) : null}
    </div>
  );
}

export function BrandSettingsForm({
  brand,
  contactNeedsReview,
  assets,
  categories,
}: {
  brand: SettingsWithMeta<BrandSettings>;
  contactNeedsReview: boolean;
  assets: Record<string, MediaSummary>;
  categories: Term[];
}) {
  const value = brand.value;
  const asset = (id: string | null) => (id ? (assets[id] ?? null) : null);

  return (
    <SettingsEditor
      title="品牌"
      formId={FORM_ID}
      backupType="brand-settings"
      revision={brand.revision}
      updatedAt={brand.updatedAt}
      sections={SECTIONS}
      sectionOf={(field) =>
        Object.keys(SECTION_FIELDS).find((section) =>
          SECTION_FIELDS[section]?.test(field),
        ) ?? null
      }
    >
      {({ errors, pendingIntent }) => {
        return (
          <>
            <EditorSection
              id="identity"
              label="品牌識別"
              defaultOpen
              storageKey={STORAGE}
            >
              <TextInput
                name="brandName"
                label="品牌名稱"
                defaultValue={value.brandName}
                maxLength={40}
                hint="網站唯一的公開身分。儲存時會拒絕個人姓名。"
                error={errorFor(errors, "brandName")}
              />
              <LocalizedTextField
                name="tagline"
                label="標語"
                maxLength={200}
                defaultValue={value.tagline}
                errors={localizedErrors(errors, "tagline")}
              />
              <ListEditor
                name="roles"
                label="角色（主視覺）"
                items={value.roles}
                create={blank}
                addLabel="新增角色"
                max={6}
                itemLabel={(index) => `第 ${index + 1} 個角色`}
                renderItem={(item, index) => (
                  <LocalizedTextField
                    name={`roles.${index}`}
                    label={`第 ${index + 1} 個角色`}
                    maxLength={80}
                    defaultValue={item}
                    errors={localizedErrors(errors, `roles.${index}`)}
                  />
                )}
              />
              <LocalizedTextField
                name="locationDisplay"
                label="所在地"
                hint="顯示在頁尾。"
                maxLength={120}
                defaultValue={value.locationDisplay}
                errors={localizedErrors(errors, "locationDisplay")}
              />
            </EditorSection>

            <EditorSection id="hero" label="主視覺" storageKey={STORAGE}>
              <LocalizedTextArea
                name="heroStatement"
                label="主標"
                rows={2}
                maxLength={300}
                defaultValue={value.heroStatement}
                errors={localizedErrors(errors, "heroStatement")}
              />
              <LocalizedTextArea
                name="heroSubtext"
                label="副標"
                rows={2}
                maxLength={600}
                defaultValue={value.heroSubtext}
                errors={localizedErrors(errors, "heroSubtext")}
              />
              <CtaFields
                name="primaryCta"
                label="主要按鈕"
                value={value.primaryCta}
                errors={errors}
              />
              <SecondaryCta value={value.secondaryCta} errors={errors} />
            </EditorSection>

            <EditorSection id="about" label="關於" storageKey={STORAGE}>
              <LocalizedTextArea
                name="shortBio"
                label="簡短自介"
                hint="主頁的「關於」預覽。"
                rows={3}
                maxLength={2000}
                defaultValue={value.shortBio}
                errors={localizedErrors(errors, "shortBio")}
              />
              <LocalizedTextArea
                name="longBio"
                label="完整自介"
                hint="「關於」頁面的開頭段落。"
                rows={5}
                maxLength={4000}
                defaultValue={value.longBio}
                errors={localizedErrors(errors, "longBio")}
              />
              <ListEditor
                name="aboutSections"
                label="「關於」頁面段落"
                items={value.aboutSections}
                create={() => ({
                  key: newKey("about"),
                  heading: blank(),
                  body: blank(),
                })}
                addLabel="新增段落"
                max={8}
                itemLabel={(index) => `第 ${index + 1} 個段落`}
                renderItem={(item, index) => (
                  <>
                    <input
                      type="hidden"
                      name={`aboutSections.${index}.key`}
                      value={item.key}
                    />
                    <LocalizedTextField
                      name={`aboutSections.${index}.heading`}
                      label={`第 ${index + 1} 個段落的標題`}
                      maxLength={120}
                      defaultValue={item.heading}
                    />
                    <LocalizedTextArea
                      name={`aboutSections.${index}.body`}
                      label="內文"
                      hint="以「- 」開頭的行會變成清單。"
                      rows={4}
                      maxLength={6000}
                      defaultValue={item.body}
                    />
                  </>
                )}
              />
            </EditorSection>

            <EditorSection
              id="capabilities"
              label="能力範圍"
              storageKey={STORAGE}
            >
              <p className="studio-hint">
                顯示在主頁與「關於」頁面。每項能力列出 3 到 5 個細項。
              </p>
              <ListEditor
                name="capabilities"
                label="能力範圍"
                items={value.capabilities}
                create={() => ({
                  key: newKey("capability"),
                  index: "",
                  title: blank(),
                  description: blank(),
                  items: [blank(), blank(), blank()],
                  categoryIds: [],
                })}
                addLabel="新增能力"
                max={6}
                itemLabel={(index) => `第 ${index + 1} 項能力`}
                renderItem={(item, index) => (
                  <>
                    <input
                      type="hidden"
                      name={`capabilities.${index}.key`}
                      value={item.key}
                    />
                    <TextInput
                      name={`capabilities.${index}.index`}
                      label="編號"
                      maxLength={4}
                      defaultValue={item.index}
                      className="studio-settings-short"
                    />
                    <LocalizedTextField
                      name={`capabilities.${index}.title`}
                      label={`第 ${index + 1} 項能力`}
                      maxLength={120}
                      defaultValue={item.title}
                    />
                    <LocalizedTextArea
                      name={`capabilities.${index}.description`}
                      label="說明"
                      rows={2}
                      maxLength={600}
                      defaultValue={item.description}
                    />
                    <ListEditor
                      name={`capabilities.${index}.items`}
                      label="細項"
                      items={item.items}
                      create={blank}
                      addLabel="新增細項"
                      max={5}
                      itemLabel={(row) => `第 ${row + 1} 個細項`}
                      renderItem={(entry, row) => (
                        <LocalizedTextField
                          name={`capabilities.${index}.items.${row}`}
                          label={`第 ${row + 1} 個細項`}
                          maxLength={120}
                          defaultValue={entry}
                        />
                      )}
                    />
                    {errorFor(errors, `capabilities.${index}.items`) ? (
                      <p className="studio-field__error" role="alert">
                        {errorFor(errors, `capabilities.${index}.items`)}
                      </p>
                    ) : null}
                    <TermMultiSelect
                      name={`capabilities.${index}.categoryIds`}
                      label="相關作品類別"
                      terms={categories}
                      defaultValue={item.categoryIds}
                    />
                  </>
                )}
              />
            </EditorSection>

            <EditorSection
              id="contact"
              label="聯絡"
              defaultOpen
              storageKey={STORAGE}
            >
              <div id="contact" className="studio-settings-anchor" />
              <TextInput
                name="contactEmail"
                label="聯絡信箱"
                type="email"
                autoComplete="off"
                defaultValue={value.contactEmail}
                hint="顯示在聯絡區塊，也用於洽詢連結。"
                error={errorFor(errors, "contactEmail")}
              />
              {contactNeedsReview ? (
                <div className="studio-settings-note" role="note">
                  <p>
                    這個信箱包含個人姓名，但公開品牌只有 Kamel。建議改用
                    kamelkyp.com 的信箱（例如 hello@kamelkyp.com，可用
                    Cloudflare Email Routing 設定）。
                  </p>
                  <p>這只是建議：除非你在這裡修改，否則信箱會維持原樣。</p>
                </div>
              ) : null}
              {value.contactEmailConfirmedAt ? (
                <p className="studio-settings-stamp">
                  已確認 {studioDate(value.contactEmailConfirmedAt)}
                </p>
              ) : (
                <div className="studio-settings-group">
                  <p className="studio-hint">
                    確認後信箱維持原樣，並清除總覽上的提醒。這個頁面的其他變更也會同時儲存。
                  </p>
                  <IntentButton
                    intent="confirm-contact-email"
                    variant="secondary"
                    compact
                    pending={pendingIntent === "confirm-contact-email"}
                    pendingLabel="確認中…"
                  >
                    確認這個信箱
                  </IntentButton>
                </div>
              )}
            </EditorSection>

            <EditorSection id="assets" label="素材" storageKey={STORAGE}>
              <MediaField
                name="portraitId"
                label="肖像照"
                kind="image"
                value={asset(value.portraitId)}
                error={errorFor(errors, "portraitId")}
              />
              <MediaField
                name="logoId"
                label="標誌"
                kind="image"
                value={asset(value.logoId)}
                error={errorFor(errors, "logoId")}
              />
              <MediaField
                name="faviconId"
                label="網站圖示"
                kind="image"
                hint="正方形的 PNG 圖片。"
                value={asset(value.faviconId)}
                error={errorFor(errors, "faviconId")}
              />
              <ListEditor
                name="brandAssetIds"
                label="其他品牌素材"
                items={value.brandAssetIds
                  .map((id) => asset(id))
                  .filter((item): item is MediaSummary => item !== null)}
                create={() => null as MediaSummary | null}
                addLabel="新增素材"
                max={20}
                itemLabel={(index) => `第 ${index + 1} 個素材`}
                renderItem={(item, index) => (
                  <MediaField
                    name={`brandAssetIds.${index}`}
                    label={`第 ${index + 1} 個素材`}
                    kind="image"
                    value={item}
                  />
                )}
              />
            </EditorSection>

            <EditorSection
              id="review"
              label="審閱"
              defaultOpen
              storageKey={STORAGE}
            >
              <div id="review" className="studio-settings-anchor" />
              {value.redesignCopyAcknowledgedAt ? (
                <p className="studio-settings-stamp">
                  文案已審閱 {studioDate(value.redesignCopyAcknowledgedAt)}
                </p>
              ) : (
                <div className="studio-settings-group">
                  <p>
                    改版時搬過來的文字已照原樣上線：「關於」頁面、能力範圍、主視覺的角色與主標、軟體服務，以及服務領域的簡介。請在正式網站上閱讀，需要時在這裡或「服務」中修改，再標記為已審閱。
                  </p>
                  <p className="studio-settings-links">
                    <a
                      className="studio-link"
                      href="/zh/about"
                      target="_blank"
                      rel="noopener"
                    >
                      關於（中文）
                    </a>
                    <a
                      className="studio-link"
                      href="/en/about"
                      target="_blank"
                      rel="noopener"
                    >
                      關於（英文）
                    </a>
                    <a
                      className="studio-link"
                      href="/en/services/software"
                      target="_blank"
                      rel="noopener"
                    >
                      軟體服務
                    </a>
                  </p>
                  <IntentButton
                    intent="acknowledge-redesign-copy"
                    variant="secondary"
                    compact
                    pending={pendingIntent === "acknowledge-redesign-copy"}
                    pendingLabel="儲存中…"
                  >
                    標記文案為已審閱
                  </IntentButton>
                </div>
              )}
            </EditorSection>
          </>
        );
      }}
    </SettingsEditor>
  );
}
