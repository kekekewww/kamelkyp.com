/**
 * The homepage running order: every section in the order the page renders
 * it, a visibility switch each, and the item counts next to the sections
 * that list entries. Used by Homepage control and Site settings (both write
 * `site.homepage`).
 */
import {
  HOMEPAGE_SECTIONS,
  type HomepageSection,
  type SiteSettings,
} from "../../../lib/cms/schemas/site-settings";
import { Switch, TextInput } from "../ui";

type CountKey = "featuredProjectCount" | "writingCount" | "recognitionCount";

/** Section names as the public homepage heads them. */
export const SECTION_INFO: Record<
  HomepageSection,
  {
    label: string;
    count?: { key: CountKey; min: number; max: number; label: string };
  }
> = {
  showreel: { label: "Showreel" },
  selectedWork: {
    label: "精選作品",
    count: {
      key: "featuredProjectCount",
      min: 1,
      max: 12,
      label: "精選作品數量",
    },
  },
  capabilities: { label: "能力範圍" },
  recognition: {
    label: "獲獎與肯定",
    count: {
      key: "recognitionCount",
      min: 0,
      max: 12,
      label: "獲獎與肯定筆數",
    },
  },
  services: { label: "服務" },
  pricing: { label: "價格參考" },
  about: { label: "關於" },
  writing: {
    label: "文章與貼文",
    count: { key: "writingCount", min: 0, max: 12, label: "文章篇數" },
  },
  contact: { label: "聯絡" },
};

export function HomepageSectionsFields({
  homepage,
  errors,
}: {
  homepage: SiteSettings["homepage"];
  errors?: (field: string) => string | null;
}) {
  return (
    <ol className="studio-running-order" aria-label="主頁區塊（依頁面順序）">
      {HOMEPAGE_SECTIONS.map((key, index) => {
        const info = SECTION_INFO[key];
        const count = info.count;
        return (
          <li className="studio-running-order__row" key={key}>
            <span className="studio-running-order__position" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <Switch
              name={`homepage.sections.${key}`}
              label={info.label}
              defaultChecked={homepage.sections[key]}
            />
            {count ? (
              <TextInput
                name={`homepage.${count.key}:number`}
                label={count.label}
                type="number"
                inputMode="numeric"
                min={count.min}
                max={count.max}
                step={1}
                defaultValue={homepage[count.key]}
                className="studio-running-order__count"
                error={errors?.(`homepage.${count.key}`) ?? null}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
