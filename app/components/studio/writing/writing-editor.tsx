/**
 * Writing editor (admin-architecture §4.4 section map): BASIC title, slug,
 * date, platform (+ name for Other), category, excerpt · SOURCE external URL
 * · CONTENT block editor with ZH/EN tabs · MEDIA cover, social image ·
 * PUBLICATION listed, featured, SEO.
 *
 * The SOURCE section states where the entry goes once published: an article
 * page (Internal) or a card that links out (every other platform).
 */
import { useCallback, useState } from "react";
import { studioLabel } from "../../../lib/cms/localized";
import type { MediaSummary } from "../../../lib/cms/media/summary";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type {
  WritingContent,
  WritingPlatform,
} from "../../../lib/cms/schemas/writing";
import type {
  EntityMeta,
  LocalizedBlocks,
  ValidationIssue,
} from "../../../lib/cms/types";
import { BlockEditor } from "../blocks/block-editor";
import { EntryEditorFrame } from "../recognition/kit/editor-frame";
import { TermField } from "../recognition/kit/term-field";
import {
  Checkbox,
  DateInput,
  EditorSection,
  IntentButton,
  LocalizedTextArea,
  LocalizedTextField,
  MediaField,
  PublicationPanel,
  Select,
  SlugField,
  TextInput,
  ValidationChecklist,
} from "../ui";
import {
  PLATFORM_OPTIONS,
  PLATFORM_URL_HINT,
  WRITING_SECTIONS,
  type WritingRoute,
  writingIssues,
  writingRoute,
  writingSectionOf,
} from "./writing-form";

export type WritingEditorData = {
  meta: EntityMeta;
  content: WritingContent;
  issues: ValidationIssue[];
  categories: Term[];
  assets: MediaSummary[];
  previewPath: string;
  liveUrls: { zh: string; en: string } | null;
  outboundUrl: string | null;
};

const BASE = "/studio/writing";

function readForm(form: HTMLFormElement | null) {
  const value = (name: string) => {
    const element = form?.elements.namedItem(name);
    return element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement
      ? element.value
      : "";
  };
  return {
    platform: (value("platform") || "internal") as WritingPlatform,
    slug: value("slug"),
    externalUrl: value("externalUrl"),
  };
}

function RouteLine({ route }: { route: WritingRoute }) {
  return (
    <p className="p3-route" aria-live="polite">
      <span className="p3-route__label">發布後成為</span>
      {route.kind === "article" ? (
        <span className="p3-route__target">
          本站的文章頁面：<code>/zh{route.path}</code> 與{" "}
          <code>/en{route.path}</code>
        </span>
      ) : route.kind === "link" ? (
        <span className="p3-route__target">
          連到 <code>{route.url}</code> 的外部連結卡片（本站不會有頁面）
        </span>
      ) : (
        <span className="p3-route__target p3-route__target--missing">
          外部連結卡片，需要先加入原文連結
        </span>
      )}
    </p>
  );
}

function blocksFrom(
  restored: (name: string) => string | undefined,
  fallback: LocalizedBlocks,
): LocalizedBlocks {
  const read = (locale: "zh" | "en") => {
    const raw = restored(`content.${locale}:json`);
    if (!raw) return fallback[locale];
    try {
      const value = JSON.parse(raw);
      return Array.isArray(value) ? value : fallback[locale];
    } catch {
      return fallback[locale];
    }
  };
  return { zh: read("zh"), en: read("en") };
}

export function WritingEditor({
  data,
  onReset,
}: {
  data: WritingEditorData;
  onReset: () => void;
}) {
  const { meta, content } = data;
  const title = studioLabel(content.title, "未命名文章");
  const assets = new Map(data.assets.map((asset) => [asset.id, asset]));
  const [platform, setPlatform] = useState<WritingPlatform>(content.platform);
  const [route, setRoute] = useState<WritingRoute>(() => writingRoute(content));

  const follow = useCallback((form: HTMLFormElement | null) => {
    window.setTimeout(() => {
      const current = readForm(form);
      setPlatform(current.platform);
      setRoute(writingRoute(current));
    }, 0);
  }, []);

  return (
    <EntryEditorFrame
      type="writing"
      typeLabel="文章"
      listHref={BASE}
      meta={meta}
      title={title}
      sections={WRITING_SECTIONS}
      defaultOpen={["basic", "source", "content", "publication"]}
      serverIssues={data.issues}
      computeIssues={writingIssues}
      sectionOf={writingSectionOf}
      previewPath={data.previewPath}
      liveUrls={data.liveUrls}
      onReset={onReset}
      onFieldInput={(event) => follow(event.currentTarget)}
    >
      {(editor) => {
        const media = (name: "coverImageId" | "socialImageId") =>
          assets.get(editor.restored(name) ?? content[name] ?? "") ?? null;
        return (
          <>
            <EditorSection {...editor.section("basic")}>
              <LocalizedTextField
                name="title"
                label="標題"
                required
                maxLength={200}
                defaultValue={content.title}
                errors={{
                  zh: editor.fieldError("title", "zh"),
                  en: editor.fieldError("title", "en"),
                }}
              />
              <SlugField
                entityType="writing"
                prefix="/en/writing/"
                defaultValue={content.slug}
                entityId={meta.id}
                titleField="title.en"
                published={meta.firstPublishedAt !== null}
                publishedSlug={meta.publishedSlug ?? null}
                error={editor.fieldError("slug")}
              />
              <div className="p3-fields-row">
                <DateInput
                  name="date"
                  label="日期"
                  required
                  defaultValue={content.date}
                  hint="網站上依日期由新到舊排列。"
                  error={editor.fieldError("date")}
                />
                <Select
                  name="platform"
                  label="平台"
                  required
                  defaultValue={content.platform}
                  options={PLATFORM_OPTIONS}
                  hint={
                    platform === "internal"
                      ? "在本站撰寫：本站的文章頁面。"
                      : "發表在其他平台：連到原文的卡片。"
                  }
                />
                <div hidden={platform !== "other"}>
                  <TextInput
                    name="platformLabel"
                    label="平台名稱"
                    required={platform === "other"}
                    maxLength={60}
                    defaultValue={content.platformLabel ?? ""}
                    placeholder="例如 Substack"
                    error={editor.fieldError("platformLabel")}
                  />
                </div>
              </div>
              <TermField
                name="categoryTermId"
                label="類別"
                vocabulary="writing_category"
                addLabel="新增類別"
                terms={data.categories}
                defaultValue={content.categoryTermId}
                onChange={editor.notifyChange}
              />
              <LocalizedTextArea
                name="excerpt"
                label="摘要"
                rows={3}
                maxLength={400}
                defaultValue={content.excerpt}
                hint="一兩句話，用在清單和連結卡片（最多 400 個字元）。"
              />
            </EditorSection>

            <EditorSection {...editor.section("source")}>
              <TextInput
                name="externalUrl"
                label="原文連結"
                type="url"
                inputMode="url"
                required={platform !== "internal"}
                placeholder={PLATFORM_URL_HINT[platform]}
                defaultValue={content.externalUrl ?? ""}
                hint={
                  platform === "internal"
                    ? "在本站撰寫的文章可以不填。"
                    : "必填：公開的卡片會在新分頁開啟這個網址。"
                }
                error={editor.fieldError("externalUrl")}
              />
              <RouteLine route={route} />
            </EditorSection>

            <EditorSection {...editor.section("content")}>
              {platform !== "internal" ? (
                <p className="studio-hint p3-note">
                  連結卡片會顯示標題、摘要和封面，並開啟原文。平台不是「本站」時，內容區塊會保留但不顯示。
                </p>
              ) : null}
              <BlockEditor
                key={`content-${editor.restoreEpoch}`}
                name="content"
                defaultValue={blocksFrom(editor.restored, content.content)}
                assets={data.assets}
                onChange={editor.notifyChange}
                errors={{
                  zh: editor.fieldError("content", "zh"),
                  en: editor.fieldError("content", "en"),
                }}
              />
            </EditorSection>

            <EditorSection {...editor.section("media")}>
              <MediaField
                key={`cover-${editor.restoreEpoch}`}
                name="coverImageId"
                label="封面圖片"
                kind="image"
                value={media("coverImageId")}
                hint="顯示在卡片和文章頂端。"
                error={editor.fieldError("coverImageId")}
                onChange={editor.notifyChange}
              />
              <MediaField
                key={`social-${editor.restoreEpoch}`}
                name="socialImageId"
                label="社群分享圖片"
                kind="image"
                value={media("socialImageId")}
                hint="分享文章時使用；未設定時使用封面圖片。"
                error={editor.fieldError("socialImageId")}
                onChange={editor.notifyChange}
              />
            </EditorSection>

            <EditorSection {...editor.section("publication")}>
              <ValidationChecklist issues={editor.issues} />
              <PublicationPanel
                meta={meta}
                issues={editor.issues}
                liveUrls={data.liveUrls}
                previewUrl={`${data.previewPath}?locale=zh`}
                pendingIntent={editor.pendingIntent}
              />
              {data.outboundUrl && meta.status === "published" ? (
                <p className="studio-hint">
                  目前以卡片形式上線，連到{" "}
                  <a
                    href={data.outboundUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {data.outboundUrl}
                  </a>
                  。
                </p>
              ) : null}
              <Checkbox
                name="listed"
                label="顯示在清單與主頁"
                defaultChecked={content.listed}
                hint="不公開列出的文章仍可透過 URL 開啟，但不會出現在清單、主頁與網站地圖，並要求搜尋引擎不要收錄。發布後生效。"
              />
              {meta.status !== "archived" ? (
                <div className="p3-feature">
                  <IntentButton
                    intent={meta.featured ? "unfeature" : "feature"}
                    variant="ghost"
                    compact
                    pending={
                      editor.pendingIntent === "feature" ||
                      editor.pendingIntent === "unfeature"
                    }
                    pendingLabel="更新中…"
                  >
                    {meta.featured ? "從主頁移除" : "設為主頁精選"}
                  </IntentButton>
                  <p className="studio-hint">
                    立即生效。精選文章會排在主頁清單最前面；順序在「主頁」設定。
                  </p>
                </div>
              ) : null}
              <LocalizedTextField
                name="seo.title"
                label="SEO 標題"
                maxLength={300}
                defaultValue={content.seo.title}
                hint="選填。搜尋結果中的頁面標題；未填寫時使用標題。"
              />
              <LocalizedTextArea
                name="seo.description"
                label="SEO 說明"
                rows={2}
                maxLength={400}
                defaultValue={content.seo.description}
                hint="選填。未填寫時使用摘要。"
              />
            </EditorSection>
          </>
        );
      }}
    </EntryEditorFrame>
  );
}
