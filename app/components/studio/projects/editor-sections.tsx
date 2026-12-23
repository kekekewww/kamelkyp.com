/**
 * The seven project editor sections (admin-architecture §4.4): BASIC, MEDIA,
 * CLASSIFICATION, CASE STUDY, LINKS, CREDITS, PUBLICATION. Uncontrolled
 * fields named per `app/lib/cms/forms.ts`; the editor owns state and submit.
 */
import { Link } from "react-router";
import { LOCALE_NAME } from "../../../lib/cms/localized";
import type { MediaSummary } from "../../../lib/cms/media/summary";
import {
  type ProjectContent,
  STORY_KEYS,
  type StoryKey,
} from "../../../lib/cms/schemas/project";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type {
  EntityMeta,
  LocalizedText,
  ValidationIssue,
} from "../../../lib/cms/types";
import { BlockEditor } from "../blocks/block-editor";
import {
  Checkbox,
  EditorSection,
  ListEditor,
  LocalizedTextArea,
  LocalizedTextField,
  MediaField,
  MediaListField,
  NumberInput,
  PublicationPanel,
  SlugField,
  StatusBadge,
  TagInput,
  TermMultiSelect,
  TermSelect,
  TextInput,
  ValidationChecklist,
} from "../ui";
import { FeatureToggle } from "./feature-toggle";
import type { ProjectEditorData } from "./types";

export const SECTION_STORAGE_KEY = "studio:sections:project";

const FORMAT_HINT =
  "純文字。空一行開始新段落；以連字號加空格開頭的行會成為清單。連結請放在「連結」區段。";

const STORY: Record<StoryKey, { label: string; hint: string }> = {
  context: {
    label: "背景",
    hint: "專案的起點：需求、參與的人與限制條件。",
  },
  problem: {
    label: "問題",
    hint: "需要解決的問題，一兩段即可。",
  },
  approach: {
    label: "方法",
    hint: "核心想法，以及形塑它的決定。",
  },
  process: {
    label: "過程",
    hint: "製作過程：迭代、測試與轉折點。",
  },
  architecture: {
    label: "系統與架構",
    hint: "系統、訊號流程或結構。這裡很適合用清單。",
  },
  result: {
    label: "成果",
    hint: "最後交付了什麼，以及因此帶來的改變。",
  },
  reflection: {
    label: "心得",
    hint: "下次會保留或改變的地方。",
  },
};

/** Inline structural errors from the last failed save. */
type FieldErrors = (field: string, locale?: "zh" | "en") => string | undefined;

export function fieldErrorLookup(
  issues: readonly ValidationIssue[] | undefined,
): FieldErrors {
  return (field, locale) =>
    issues?.find(
      (issue) =>
        issue.field === field &&
        (locale ? issue.locale === locale : !issue.locale),
    )?.message;
}

const localeErrors = (errors: FieldErrors, field: string) => ({
  zh: errors(field, "zh"),
  en: errors(field, "en"),
});

function missingAsset(id: string): MediaSummary {
  return {
    id,
    kind: "image",
    filename: "遺失的媒體檔案",
    url: null,
    alt: { zh: "", en: "" },
  };
}

function assetOf(
  assets: Record<string, MediaSummary>,
  id: string | null,
): MediaSummary | null {
  if (!id) return null;
  return assets[id] ?? missingAsset(id);
}

export function BasicSection({
  meta,
  content,
  errors,
}: {
  meta: EntityMeta;
  content: ProjectContent;
  errors: FieldErrors;
}) {
  return (
    <EditorSection
      id="basic"
      label="基本資料"
      storageKey={SECTION_STORAGE_KEY}
      defaultOpen
    >
      <div className="projects-fields">
        <LocalizedTextField
          name="title"
          label="標題"
          required
          maxLength={200}
          defaultValue={content.title}
          errors={localeErrors(errors, "title")}
        />
        <SlugField
          entityType="project"
          prefix="/en/works/"
          defaultValue={content.slug}
          entityId={meta.id}
          titleField="title.en"
          published={Boolean(meta.publishedSlug)}
          publishedSlug={meta.publishedSlug ?? null}
          error={errors("slug")}
        />
        <NumberInput
          name="year"
          label="年份"
          required
          min={1990}
          max={2100}
          defaultValue={content.year}
          className="projects-field--year"
          error={errors("year")}
        />
        <LocalizedTextField
          name="role"
          label="角色"
          maxLength={200}
          defaultValue={content.role}
          hint="你在專案中負責的部分，例如「設計與開發」。"
          errors={localeErrors(errors, "role")}
        />
        <LocalizedTextArea
          name="shortDescription"
          label="簡短說明"
          required
          rows={3}
          maxLength={280}
          defaultValue={content.shortDescription}
          hint="一兩句話，用在卡片與清單。英文在 140 個字元以內最好讀。"
          errors={localeErrors(errors, "shortDescription")}
        />
        <LocalizedTextArea
          name="description"
          label="說明"
          rows={6}
          maxLength={4000}
          defaultValue={content.description}
          hint={FORMAT_HINT}
          errors={localeErrors(errors, "description")}
        />
      </div>
    </EditorSection>
  );
}

export function MediaSection({
  content,
  assets,
}: {
  content: ProjectContent;
  assets: Record<string, MediaSummary>;
}) {
  return (
    <EditorSection id="media" label="媒體" storageKey={SECTION_STORAGE_KEY}>
      <div className="projects-fields">
        <MediaField
          name="coverImageId"
          label="封面圖片"
          kind="image"
          value={assetOf(assets, content.coverImageId)}
          hint="用在卡片與作品頁頂端。發布前需要中英文替代文字。"
        />
        <MediaField
          name="coverVideoId"
          label="封面影片"
          value={assetOf(assets, content.coverVideoId)}
          hint="選填。影片檔，或媒體庫中的 YouTube、Google Drive 連結。"
        />
        <MediaListField
          name="gallery"
          label="圖集"
          kind="image"
          value={content.gallery.map((item) => ({
            asset: assetOf(assets, item.assetId) ?? missingAsset(item.assetId),
            caption: item.caption,
          }))}
        />
        <MediaField
          name="socialImageId"
          label="社群分享圖片"
          kind="image"
          value={assetOf(assets, content.socialImageId)}
          hint="用於連結預覽。未設定時使用封面圖片。"
        />
      </div>
    </EditorSection>
  );
}

export function ClassificationSection({
  content,
  terms,
  music,
  errors,
}: {
  content: ProjectContent;
  terms: Term[];
  music: ProjectEditorData["music"];
  errors: FieldErrors;
}) {
  return (
    <EditorSection
      id="classification"
      label="分類"
      storageKey={SECTION_STORAGE_KEY}
    >
      <div className="projects-fields">
        <TermSelect
          name="primaryCategoryId"
          label="主要類別"
          terms={terms}
          required
          placeholder="無"
          defaultValue={content.primaryCategoryId}
          hint="最先顯示，也用於 /works 的類別篩選。"
          error={errors("primaryCategoryId")}
        />
        <TermMultiSelect
          name="categoryIds"
          label="類別"
          terms={terms}
          defaultValue={content.categoryIds}
          vocabulary="project_category"
          addLabel="新增類別"
          hint="一個作品可以屬於多個類別；主要類別一定包含在內。"
        />
        <TagInput
          name="tools"
          label="工具"
          defaultValue={content.tools}
          hint="軟體與樂器，例如 Ableton Live、TouchDesigner。"
        />
        <TagInput
          name="technologies"
          label="技術"
          defaultValue={content.technologies}
          hint="程式語言、框架與平台。"
        />
        {music.length > 0 ? (
          <div className="projects-related">
            <p className="studio-field__label">相關音樂</p>
            <ul className="projects-related__list">
              {music.map((track) => (
                <li key={track.id}>
                  <Link
                    className="studio-link"
                    to={`/studio/music/${track.id}`}
                  >
                    {track.label}
                  </Link>{" "}
                  <StatusBadge status={track.status} />
                </li>
              ))}
            </ul>
            <p className="studio-hint">曲目在音樂編輯器中選擇所屬作品。</p>
          </div>
        ) : null}
      </div>
    </EditorSection>
  );
}

function filledCount(story: ProjectContent["story"], locale: "zh" | "en") {
  return STORY_KEYS.filter((key) => story[key][locale].trim()).length;
}

/** Seven ticks per locale: which case-study parts are written. */
function StoryCoverage({ story }: { story: ProjectContent["story"] }) {
  return (
    <div className="projects-coverage">
      {(["zh", "en"] as const).map((locale) => (
        <p className="projects-coverage__row" key={locale}>
          <span className="projects-coverage__locale">
            {LOCALE_NAME[locale]}
          </span>
          <span className="projects-coverage__ticks" aria-hidden="true">
            {STORY_KEYS.map((key) => (
              <span
                key={key}
                className="projects-coverage__tick"
                data-filled={story[key][locale].trim() ? "" : undefined}
                title={STORY[key].label}
              />
            ))}
          </span>
          <span className="projects-coverage__count">
            {`已填寫 ${filledCount(story, locale)} / 7 項`}
          </span>
        </p>
      ))}
    </div>
  );
}

export function CaseStudySection({
  content,
  story,
  errors,
  assets,
  body = content.body,
  bodyKey = 0,
  bodyErrors,
  onBlocksChange,
}: {
  content: ProjectContent;
  /** Live story values (coverage follows typing). */
  story: ProjectContent["story"];
  errors: FieldErrors;
  /** Summaries of the assets the working copy references, by id. */
  assets: Record<string, MediaSummary>;
  /** The blocks the editor starts from: the working copy or a restored backup. */
  body?: ProjectContent["body"];
  /** A new key remounts the block editor with `body` (backup restored). */
  bodyKey?: number;
  /** Server messages on the blocks, per locale (`blockFieldErrors`). */
  bodyErrors?: Partial<Record<"zh" | "en", string>>;
  /** The editor's change notification (dirty state, checklist, preview). */
  onBlocksChange?: () => void;
}) {
  return (
    <EditorSection
      id="case-study"
      label="案例研究"
      storageKey={SECTION_STORAGE_KEY}
    >
      <div className="projects-fields">
        <StoryCoverage story={story} />
        <p className="studio-hint projects-fields__intro">{FORMAT_HINT}</p>
        {STORY_KEYS.map((key) => (
          <LocalizedTextArea
            key={key}
            name={`story.${key}`}
            label={STORY[key].label}
            rows={5}
            maxLength={12000}
            defaultValue={content.story[key]}
            hint={STORY[key].hint}
            errors={localeErrors(errors, `story.${key}`)}
          />
        ))}
        <BlockEditor
          key={`body-${bodyKey}`}
          name="body"
          label="其他內容區塊"
          hint="在公開頁面上顯示於案例研究之後。"
          defaultValue={body}
          assets={Object.values(assets)}
          onChange={onBlocksChange}
          errors={bodyErrors}
        />
      </div>
    </EditorSection>
  );
}

const emptyText = (): LocalizedText => ({ zh: "", en: "" });

export function LinksSection({ content }: { content: ProjectContent }) {
  return (
    <EditorSection id="links" label="連結" storageKey={SECTION_STORAGE_KEY}>
      <ListEditor
        name="links"
        label="連結"
        items={content.links}
        max={20}
        addLabel="新增連結"
        itemLabel={(index) => `第 ${index + 1} 個連結`}
        create={() => ({ label: emptyText(), url: "" })}
        renderItem={(item, _index, field) => (
          <>
            <LocalizedTextField
              name={field("label")}
              label="連結文字"
              maxLength={200}
              defaultValue={item.label}
            />
            <TextInput
              name={field("url")}
              label="網址"
              type="url"
              inputMode="url"
              placeholder="https://"
              maxLength={2048}
              defaultValue={item.url}
            />
          </>
        )}
      />
      <p className="studio-hint">
        原始碼、線上展示、論文或媒體報導。每個連結都需要中英文連結文字和
        https:// 網址。
      </p>
    </EditorSection>
  );
}

export function CreditsSection({ content }: { content: ProjectContent }) {
  return (
    <EditorSection
      id="credits"
      label="參與人員"
      storageKey={SECTION_STORAGE_KEY}
    >
      <ListEditor
        name="credits"
        label="參與人員"
        items={content.credits}
        max={40}
        addLabel="新增參與人員"
        itemLabel={(index) => `第 ${index + 1} 位參與人員`}
        create={() => ({ role: emptyText(), name: "" })}
        renderItem={(item, _index, field) => (
          <>
            <LocalizedTextField
              name={field("role")}
              label="角色"
              maxLength={200}
              defaultValue={item.role}
            />
            <TextInput
              name={field("name")}
              label="姓名"
              maxLength={200}
              defaultValue={item.name}
            />
          </>
        )}
      />
      <p className="studio-hint">
        合作者與他們負責的工作。姓名在中英文頁面都照原樣顯示。
      </p>
    </EditorSection>
  );
}

export function PublicationSection({
  data,
  issues,
  pendingIntent,
  previewUrl,
  checklistRef,
}: {
  data: ProjectEditorData;
  issues: ValidationIssue[];
  pendingIntent: string | null;
  previewUrl: string;
  checklistRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { meta, content } = data;
  return (
    <EditorSection
      id="publication"
      label="發布"
      storageKey={SECTION_STORAGE_KEY}
      defaultOpen
    >
      <div className="projects-fields">
        <div className="projects-checklist" ref={checklistRef}>
          <ValidationChecklist issues={issues} />
        </div>
        <FeatureToggle meta={meta} limit={data.featuredLimit} />
        <Checkbox
          name="listed"
          label="顯示在清單中"
          defaultChecked={content.listed}
          hint="不公開列出的作品仍可透過 URL 開啟，但不會出現在 /works、主頁與網站地圖，並要求搜尋引擎不要收錄。發布後生效。"
        />
        <LocalizedTextField
          name="seo.title"
          label="SEO 標題"
          maxLength={300}
          defaultValue={content.seo.title}
          hint="選填。未填寫時使用標題。"
        />
        <LocalizedTextArea
          name="seo.description"
          label="SEO 說明"
          rows={3}
          maxLength={400}
          defaultValue={content.seo.description}
          hint="選填。未填寫時使用簡短說明。"
        />
        {data.redirects.length > 0 ? (
          <div className="projects-redirects">
            <p className="studio-field__label">舊網址</p>
            <ul className="projects-redirects__list">
              {data.redirects.map((redirect) => (
                <li key={redirect.fromSlug}>
                  <code>/en/works/{redirect.fromSlug}</code>
                </li>
              ))}
            </ul>
            <p className="studio-hint">
              作品發布期間，這些網址在中英文版都會轉址（301）到這裡。
            </p>
          </div>
        ) : null}
        <PublicationPanel
          meta={meta}
          issues={issues}
          liveUrls={data.urls.live}
          previewUrl={previewUrl}
          pendingIntent={pendingIntent}
        />
      </div>
    </EditorSection>
  );
}
