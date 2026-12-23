/**
 * Recognition editor (admin-architecture §4.4 section map): BASIC event,
 * organization, result, type, year, date · DETAILS description, URL, image,
 * discipline, related project · PUBLICATION.
 */
import { studioLabel } from "../../../lib/cms/localized";
import type { MediaSummary } from "../../../lib/cms/media/summary";
import type { RecognitionContent } from "../../../lib/cms/schemas/recognition";
import type { Term } from "../../../lib/cms/schemas/taxonomy";
import type {
  EntityMeta,
  EntryStatus,
  ValidationIssue,
} from "../../../lib/cms/types";
import {
  DateInput,
  EditorSection,
  IntentButton,
  LocalizedTextArea,
  LocalizedTextField,
  MediaField,
  NumberInput,
  PublicationPanel,
  Select,
  TermSelect,
  TextInput,
  ValidationChecklist,
} from "../ui";
import { statusLabel } from "../ui/badges";
import { EntryEditorFrame } from "./kit/editor-frame";
import { TermField } from "./kit/term-field";
import {
  RECOGNITION_SECTIONS,
  recognitionIssues,
  recognitionSectionOf,
  yearFromDate,
} from "./recognition-form";

export type RecognitionEditorData = {
  meta: EntityMeta;
  content: RecognitionContent;
  issues: ValidationIssue[];
  types: Term[];
  disciplines: Term[];
  projects: Array<{ id: string; label: string; status: EntryStatus }>;
  assets: MediaSummary[];
  previewPath: string;
};

const BASE = "/studio/recognition";

export function RecognitionEditor({
  data,
  onReset,
}: {
  data: RecognitionEditorData;
  onReset: () => void;
}) {
  const { meta, content } = data;
  const title = studioLabel(content.event, "未命名項目");
  const assets = new Map(data.assets.map((asset) => [asset.id, asset]));

  return (
    <EntryEditorFrame
      type="recognition"
      typeLabel="獲獎與肯定"
      listHref={BASE}
      meta={meta}
      title={title}
      sections={RECOGNITION_SECTIONS}
      defaultOpen={["basic", "details", "publication"]}
      serverIssues={data.issues}
      computeIssues={recognitionIssues}
      sectionOf={recognitionSectionOf}
      previewPath={data.previewPath}
      onReset={onReset}
      onFieldInput={(event) => {
        // A date fills an empty year (the year groups the public list).
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || target.name !== "date") {
          return;
        }
        const year = target.form?.elements.namedItem("year:number");
        const value = yearFromDate(target.value);
        if (year instanceof HTMLInputElement && !year.value && value) {
          year.value = String(value);
        }
      }}
    >
      {(editor) => (
        <>
          <EditorSection {...editor.section("basic")}>
            <LocalizedTextField
              name="event"
              label="活動名稱"
              required
              maxLength={200}
              defaultValue={content.event}
              hint="獎項、刊物、演講或活動，例如「金點設計獎」。"
              errors={{
                zh: editor.fieldError("event", "zh"),
                en: editor.fieldError("event", "en"),
              }}
            />
            <LocalizedTextField
              name="organization"
              label="主辦單位"
              sameInBoth
              maxLength={200}
              defaultValue={content.organization}
              hint="頒發或主辦的單位。"
            />
            <LocalizedTextField
              name="result"
              label="結果"
              maxLength={200}
              defaultValue={content.result}
              hint="例如：金獎、入圍、講者、已刊登。"
            />
            <div className="p3-fields-row">
              <TermField
                name="typeTermId"
                label="類型"
                required
                vocabulary="recognition_type"
                addLabel="新增類型"
                terms={data.types}
                defaultValue={content.typeTermId}
                placeholder="選擇類型"
                error={editor.fieldError("typeTermId")}
                onChange={editor.notifyChange}
              />
              <NumberInput
                name="year"
                label="年份"
                required
                min={1990}
                max={2100}
                defaultValue={content.year}
                error={editor.fieldError("year")}
              />
              <DateInput
                name="date"
                label="日期"
                defaultValue={content.date}
                hint="選填。用來排列同一年內的項目。"
                error={editor.fieldError("date")}
              />
            </div>
          </EditorSection>

          <EditorSection {...editor.section("details")}>
            <LocalizedTextArea
              name="description"
              label="說明"
              rows={5}
              maxLength={4000}
              defaultValue={content.description}
              hint="以段落書寫；行首加上「- 」會成為清單。"
            />
            <TextInput
              name="url"
              label="連結"
              type="url"
              inputMode="url"
              placeholder="https://"
              defaultValue={content.url ?? ""}
              hint="介紹這項紀錄的頁面（限 https）。"
              error={editor.fieldError("url")}
            />
            <MediaField
              key={`image-${editor.restoreEpoch}`}
              name="imageId"
              label="圖片"
              kind="image"
              value={
                assets.get(
                  editor.restored("imageId") ?? content.imageId ?? "",
                ) ?? null
              }
              hint="選填。發布前圖片需要中英文替代文字。"
              error={editor.fieldError("imageId")}
              onChange={editor.notifyChange}
            />
            <div className="p3-fields-row">
              <TermSelect
                name="disciplineTermId"
                label="領域"
                terms={data.disciplines}
                defaultValue={content.disciplineTermId}
                hint="所屬的專業領域。"
              />
              <Select
                name="projectId"
                label="相關作品"
                placeholder="無"
                defaultValue={content.projectId ?? ""}
                options={data.projects.map((project) => ({
                  value: project.id,
                  label:
                    project.status === "published"
                      ? project.label
                      : `${project.label}（${statusLabel(project.status)}）`,
                }))}
              />
            </div>
          </EditorSection>

          <EditorSection {...editor.section("publication")}>
            <ValidationChecklist issues={editor.issues} />
            <PublicationPanel
              meta={meta}
              issues={editor.issues}
              previewUrl={`${data.previewPath}?locale=zh`}
              pendingIntent={editor.pendingIntent}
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
                  立即生效。精選的獲獎與肯定會排在主頁清單最前面；順序在「主頁」設定。
                </p>
              </div>
            ) : null}
          </EditorSection>
        </>
      )}
    </EntryEditorFrame>
  );
}
