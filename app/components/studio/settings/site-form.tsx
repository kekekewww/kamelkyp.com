/**
 * Site settings (brief §17, content-schema §2.9, admin §4.4 "Site settings").
 * SEO · CONTACT · NAVIGATION · FOOTER · AVAILABILITY · HOMEPAGE · SERVICE
 * PAGES. The contact email lives in Brand settings and is shown here
 * read-only. Save applies to the live site at once.
 */
import { useState } from "react";
import { Link } from "react-router";
import type { MediaSummary } from "../../../lib/cms/media/summary";
import {
  AVAILABILITY_STATUSES,
  formatCopyright,
  type NavKey,
  type SiteSettings,
} from "../../../lib/cms/schemas/site-settings";
import type { SettingsWithMeta } from "../../../lib/cms/settings-write.server";
import { HomepageSectionsFields } from "../homepage/sections-fields";
import {
  EditorSection,
  ListEditor,
  LocalizedTextArea,
  LocalizedTextField,
  MediaField,
  moveItem,
  Select,
  Switch,
  TextInput,
} from "../ui";
import { errorFor } from "./form-kit";
import { localizedErrors, SettingsEditor } from "./settings-editor";

const FORM_ID = "site-settings";
const STORAGE = "studio:sections:site";

const SECTIONS = [
  { id: "seo", label: "SEO" },
  { id: "contact", label: "聯絡" },
  { id: "navigation", label: "導覽" },
  { id: "footer", label: "頁尾" },
  { id: "availability", label: "接案狀態" },
  { id: "homepage", label: "主頁" },
  { id: "service-pages", label: "服務頁面" },
];

const SECTION_FIELDS: Record<string, RegExp> = {
  seo: /^(siteTitle|siteDescription|seoDescription|ogImageId|defaultSocialImageId)\b/,
  navigation: /^navigation\b/,
  footer: /^(footerMessage|copyright)\b/,
  availability: /^availability\b/,
  homepage: /^homepage\b/,
  "service-pages": /^(serviceAreas|servicesPage|softwarePage)\b/,
};

/** The public header's names for the menu items (`copy.ts`). */
const NAV_LABEL: Record<NavKey, string> = {
  work: "作品",
  services: "服務",
  about: "關於",
  writing: "文章",
};

export const AVAILABILITY_LABEL: Record<
  (typeof AVAILABILITY_STATUSES)[number],
  string
> = {
  unspecified: "不顯示",
  available: "可接新案",
  limited: "檔期有限",
  unavailable: "暫不接新案",
};

/** The public footer's names for the service areas. */
const AREA_LABEL: Record<string, string> = {
  mixing: "混音",
  song_transition: "歌曲銜接",
  software: "軟體與互動",
};

const blank = () => ({ zh: "", en: "" });

function NavigationField({
  items,
}: {
  items: SiteSettings["navigation"]["items"];
}) {
  const [order, setOrder] = useState(items.map((item) => item.key));
  const visible = new Map(items.map((item) => [item.key, item.visible]));
  return (
    <ol className="studio-settings-nav" aria-label="導覽項目（依順序）">
      {order.map((key, index) => (
        <li className="studio-settings-nav__row" key={key}>
          <input
            type="hidden"
            name={`navigation.items.${index}.key`}
            value={key}
          />
          <Switch
            name={`navigation.items.${index}.visible`}
            label={NAV_LABEL[key]}
            defaultChecked={visible.get(key) ?? true}
          />
          <div className="studio-settings-nav__moves">
            <button
              type="button"
              className="studio-order__step"
              disabled={index === 0}
              onClick={() => setOrder(moveItem(order, index, index - 1))}
            >
              <span className="visually-hidden">{`將${NAV_LABEL[key]}上移`}</span>
              <span aria-hidden="true">↑</span>
            </button>
            <button
              type="button"
              className="studio-order__step"
              disabled={index === order.length - 1}
              onClick={() => setOrder(moveItem(order, index, index + 1))}
            >
              <span className="visually-hidden">{`將${NAV_LABEL[key]}下移`}</span>
              <span aria-hidden="true">↓</span>
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}

function CopyrightField({
  value,
  brandName,
  error,
}: {
  value: SiteSettings["copyright"];
  brandName: string;
  error?: Partial<Record<"zh" | "en", string>>;
}) {
  const [template, setTemplate] = useState(value.en || value.zh);
  return (
    <div
      className="studio-settings-group"
      onInput={(event) => {
        const target = event.target as HTMLInputElement;
        if (target.name === "copyright.en") setTemplate(target.value);
      }}
    >
      <LocalizedTextField
        name="copyright"
        label="版權聲明"
        hint="{year} 會換成今年年份，{brand} 會換成品牌名稱。"
        maxLength={120}
        sameInBoth
        defaultValue={value}
        errors={error}
      />
      <p className="studio-hint">
        顯示為：
        <span className="studio-settings-sample">
          {formatCopyright(template, {
            year: new Date().getUTCFullYear(),
            brand: brandName,
          })}
        </span>
      </p>
    </div>
  );
}

export function SiteSettingsForm({
  site,
  contactEmail,
  assets,
  brandName = "Kamel",
}: {
  site: SettingsWithMeta<SiteSettings>;
  contactEmail: string;
  assets: Record<string, MediaSummary>;
  brandName?: string;
}) {
  const value = site.value;
  const asset = (id: string | null) => (id ? (assets[id] ?? null) : null);

  return (
    <SettingsEditor
      title="網站設定"
      formId={FORM_ID}
      backupType="site-settings"
      revision={site.revision}
      updatedAt={site.updatedAt}
      sections={SECTIONS}
      sectionOf={(field) =>
        Object.keys(SECTION_FIELDS).find((section) =>
          SECTION_FIELDS[section]?.test(field),
        ) ?? null
      }
    >
      {({ errors }) => (
        <>
          <EditorSection id="seo" label="SEO" defaultOpen storageKey={STORAGE}>
            <LocalizedTextField
              name="siteTitle"
              label="網站標題"
              hint="主頁的標題。其他頁面會顯示「頁面名稱 — Kamel」。"
              maxLength={120}
              defaultValue={value.siteTitle}
              errors={localizedErrors(errors, "siteTitle")}
            />
            <LocalizedTextArea
              name="siteDescription"
              label="網站說明"
              hint="用於社群分享預覽。"
              rows={2}
              maxLength={400}
              defaultValue={value.siteDescription}
              errors={localizedErrors(errors, "siteDescription")}
            />
            <LocalizedTextArea
              name="seoDescription"
              label="搜尋結果說明"
              hint="搜尋結果預設顯示的說明（meta description）。"
              rows={2}
              maxLength={400}
              defaultValue={value.seoDescription}
              errors={localizedErrors(errors, "seoDescription")}
            />
            <MediaField
              name="ogImageId"
              label="OpenGraph 圖片"
              kind="image"
              hint="分享主頁時顯示；沒有設定預設社群分享圖片時，沒有自己圖片的頁面也會使用。建議尺寸 1200 × 630。留空時，主頁會先用預設社群分享圖片，再用內建的 Kamel 圖片。"
              value={asset(value.ogImageId)}
              error={errorFor(errors, "ogImageId")}
            />
            <MediaField
              name="defaultSocialImageId"
              label="預設社群分享圖片"
              kind="image"
              hint="沒有自己圖片的頁面會使用這張。留空時，會先用 OpenGraph 圖片，再用內建的 Kamel 圖片。"
              value={asset(value.defaultSocialImageId)}
              error={errorFor(errors, "defaultSocialImageId")}
            />
          </EditorSection>

          <EditorSection
            id="contact"
            label="聯絡"
            defaultOpen
            storageKey={STORAGE}
          >
            <div className="studio-settings-readonly">
              <p className="studio-field__label">聯絡信箱</p>
              <p className="studio-settings-readonly__value">
                {contactEmail || "尚未設定"}
              </p>
              <Link className="studio-link" to="/studio/settings/brand#contact">
                到品牌設定編輯
              </Link>
            </div>
          </EditorSection>

          <EditorSection id="navigation" label="導覽" storageKey={STORAGE}>
            <p className="studio-hint">
              主選單的順序與顯示。選單名稱屬於網站介面文案。
            </p>
            <NavigationField items={value.navigation.items} />
            {errorFor(errors, "navigation.items") ? (
              <p className="studio-field__error" role="alert">
                {errorFor(errors, "navigation.items")}
              </p>
            ) : null}
          </EditorSection>

          <EditorSection id="footer" label="頁尾" storageKey={STORAGE}>
            <LocalizedTextArea
              name="footerMessage"
              label="頁尾訊息"
              rows={2}
              maxLength={400}
              defaultValue={value.footerMessage}
              errors={localizedErrors(errors, "footerMessage")}
            />
            <CopyrightField
              value={value.copyright}
              brandName={brandName}
              error={localizedErrors(errors, "copyright")}
            />
          </EditorSection>

          <EditorSection
            id="availability"
            label="接案狀態"
            storageKey={STORAGE}
          >
            <Select
              name="availability.status"
              label="狀態"
              defaultValue={value.availability.status}
              options={AVAILABILITY_STATUSES.map((status) => ({
                value: status,
                label: AVAILABILITY_LABEL[status],
              }))}
              hint="「不顯示」表示網站上完全不提接案狀態。"
            />
            <LocalizedTextField
              name="availability.message"
              label="說明"
              maxLength={200}
              defaultValue={value.availability.message}
              errors={localizedErrors(errors, "availability.message")}
            />
          </EditorSection>

          <EditorSection id="homepage" label="主頁" storageKey={STORAGE}>
            <p className="studio-hint">
              依頁面順序排列的區塊。精選項目與 Showreel 在
              <Link className="studio-link" to="/studio/homepage">
                主頁
              </Link>
              頁面選擇。
            </p>
            <HomepageSectionsFields
              homepage={value.homepage}
              errors={(field) => errorFor(errors, field)}
            />
          </EditorSection>

          <EditorSection
            id="service-pages"
            label="服務頁面"
            storageKey={STORAGE}
          >
            {value.serviceAreas.map((area, index) => (
              <fieldset className="studio-settings-group" key={area.key}>
                <legend className="studio-section-label">
                  {`${AREA_LABEL[area.key] ?? area.key}領域`}
                </legend>
                <input
                  type="hidden"
                  name={`serviceAreas.${index}.key`}
                  value={area.key}
                />
                <LocalizedTextField
                  name={`serviceAreas.${index}.name`}
                  label="名稱"
                  maxLength={120}
                  defaultValue={area.name}
                />
                <LocalizedTextArea
                  name={`serviceAreas.${index}.summary`}
                  label="摘要"
                  rows={2}
                  maxLength={400}
                  defaultValue={area.summary}
                />
                <LocalizedTextField
                  name={`serviceAreas.${index}.linkLabel`}
                  label="連結文字"
                  maxLength={120}
                  defaultValue={area.linkLabel}
                />
              </fieldset>
            ))}
            <ListEditor
              name="servicesPage.process"
              label="服務頁面：流程步驟"
              items={value.servicesPage.process}
              create={() => ({ title: blank() })}
              addLabel="新增步驟"
              max={8}
              itemLabel={(index) => `第 ${index + 1} 個步驟`}
              renderItem={(item, index) => (
                <LocalizedTextField
                  name={`servicesPage.process.${index}.title`}
                  label={`第 ${index + 1} 個步驟`}
                  maxLength={120}
                  defaultValue={item.title}
                />
              )}
            />
            <ListEditor
              name="softwarePage.engagementModels"
              label="軟體與互動頁面：合作方式"
              items={value.softwarePage.engagementModels}
              create={() => ({
                key: `model-${Date.now().toString(36)}`,
                label: "",
                title: blank(),
                description: blank(),
                priceNote: blank(),
              })}
              addLabel="新增合作方式"
              max={6}
              itemLabel={(index) => `第 ${index + 1} 種合作方式`}
              renderItem={(item, index) => (
                <>
                  <input
                    type="hidden"
                    name={`softwarePage.engagementModels.${index}.key`}
                    value={item.key}
                  />
                  <TextInput
                    name={`softwarePage.engagementModels.${index}.label`}
                    label="簡稱"
                    maxLength={40}
                    defaultValue={item.label}
                    className="studio-settings-short"
                  />
                  <LocalizedTextField
                    name={`softwarePage.engagementModels.${index}.title`}
                    label="標題"
                    maxLength={120}
                    defaultValue={item.title}
                  />
                  <LocalizedTextArea
                    name={`softwarePage.engagementModels.${index}.description`}
                    label="說明"
                    rows={2}
                    maxLength={600}
                    defaultValue={item.description}
                  />
                  <LocalizedTextField
                    name={`softwarePage.engagementModels.${index}.priceNote`}
                    label="價格說明"
                    hint="只寫文字，例如「依專案報價」。"
                    maxLength={120}
                    defaultValue={item.priceNote}
                  />
                </>
              )}
            />
            <ListEditor
              name="softwarePage.process"
              label="軟體與互動頁面：流程步驟"
              items={value.softwarePage.process}
              create={() => ({ title: blank() })}
              addLabel="新增步驟"
              max={8}
              itemLabel={(index) => `第 ${index + 1} 個步驟`}
              renderItem={(item, index) => (
                <LocalizedTextField
                  name={`softwarePage.process.${index}.title`}
                  label={`第 ${index + 1} 個步驟`}
                  maxLength={120}
                  defaultValue={item.title}
                />
              )}
            />
            <LocalizedTextField
              name="softwarePage.inquiry.subject"
              label="軟體洽詢信件主旨"
              maxLength={200}
              defaultValue={value.softwarePage.inquiry.subject}
            />
            <ListEditor
              name="softwarePage.inquiry.include"
              label="洽詢時需提供的內容"
              items={value.softwarePage.inquiry.include}
              create={blank}
              addLabel="新增要點"
              max={10}
              itemLabel={(index) => `第 ${index + 1} 個要點`}
              renderItem={(item, index) => (
                <LocalizedTextField
                  name={`softwarePage.inquiry.include.${index}`}
                  label={`第 ${index + 1} 個要點`}
                  maxLength={200}
                  defaultValue={item}
                />
              )}
            />
          </EditorSection>
        </>
      )}
    </SettingsEditor>
  );
}
