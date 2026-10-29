/**
 * Usage references in Studio words (client-safe): where an asset is used,
 * which field, and the link to fix it (content-architecture §4.7).
 */
import { LOCALE_NAME } from "../../../lib/cms/localized";
import type { MediaUsage } from "../../../lib/cms/schemas/media-asset";

const TYPE_LABEL: Record<MediaUsage["entityType"], string> = {
  project: "作品",
  music: "音樂",
  recognition: "獲獎與肯定",
  writing: "文章",
  service: "服務",
  brand_settings: "設定",
  site_settings: "設定",
};

/** The editors' own names for these fields. */
const FIELD_LABEL: Record<string, string> = {
  coverImageId: "封面圖片",
  coverVideoId: "封面影片",
  socialImageId: "社群分享圖片",
  gallery: "圖集",
  artworkId: "封面圖片",
  audioPreviewId: "試聽音訊",
  fullAudioId: "完整音訊",
  imageId: "圖片",
  portraitId: "肖像照",
  logoId: "標誌",
  faviconId: "網站圖示",
  brandAssetIds: "品牌素材",
  ogImageId: "OpenGraph 圖片",
  defaultSocialImageId: "預設社群分享圖片",
};

export function usageTypeLabel(usage: Pick<MediaUsage, "entityType">): string {
  return TYPE_LABEL[usage.entityType] ?? "項目";
}

/** `body.zh` → "內容區塊（中文）", known ids → their field names. */
export function usageFieldLabel(field: string): string {
  const known = FIELD_LABEL[field];
  if (known) return known;
  const locale = /^(?:body|content)\.(zh|en)$/.exec(field)?.[1];
  if (locale === "zh" || locale === "en") {
    return `內容區塊（${LOCALE_NAME[locale]}）`;
  }
  return field;
}

export function usageHref(
  usage: Pick<MediaUsage, "entityType" | "entityId">,
): string {
  switch (usage.entityType) {
    case "project":
      return `/studio/projects/${usage.entityId}`;
    case "music":
      return `/studio/music/${usage.entityId}`;
    case "recognition":
      return `/studio/recognition/${usage.entityId}`;
    case "writing":
      return `/studio/writing/${usage.entityId}`;
    case "service":
      return `/studio/services/${usage.entityId}`;
    case "brand_settings":
      return "/studio/settings/brand";
    case "site_settings":
      return "/studio/settings/site";
  }
}

interface UsageGroup {
  key: string;
  usage: MediaUsage;
  fields: string[];
  /** Used by live content (blocks deletion). */
  live: boolean;
}

/** One row per entry: its fields, and whether any use is live. */
export function groupUsages(usages: readonly MediaUsage[]): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();
  for (const usage of usages) {
    const key = `${usage.entityType}|${usage.entityId}`;
    const group = groups.get(key) ?? {
      key,
      usage,
      fields: [],
      live: false,
    };
    const label = usageFieldLabel(usage.field);
    if (!group.fields.includes(label)) group.fields.push(label);
    if (usage.scope === "published") group.live = true;
    groups.set(key, group);
  }
  return [...groups.values()];
}
