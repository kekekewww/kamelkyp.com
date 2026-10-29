/**
 * Publish validation (client-safe core, content-schema §4, admin §4.10).
 *
 * Model rules are pure functions over the parsed content. Shared rules need
 * facts the client may not have; the server injects them through
 * {@link PublishContext}: asset summaries, slug availability, brand-guard hits
 * (the deny list lives in `brand-guard.server.ts` and never reaches a client
 * bundle) and the serialized snapshot size. Draft saves never run this.
 */
import { filledLocales, isFilled, LOCALES } from "./localized";
import { isHttpsUrl } from "./schemas/common";
import type { MediaKind } from "./schemas/media-asset";
import { AUDIO_KINDS, IMAGE_KINDS, VIDEO_KINDS } from "./schemas/media-asset";
import { MUSIC_URL_HOSTS, type MusicContent } from "./schemas/music";
import type { ProjectContent, StoryKey } from "./schemas/project";
import { STORY_KEYS } from "./schemas/project";
import type { RecognitionContent } from "./schemas/recognition";
import type { ServiceContent } from "./schemas/service";
import type { WritingContent } from "./schemas/writing";
import { isValidSlug } from "./slug";
import type {
  EntityType,
  LocalizedBlocks,
  LocalizedText,
  ValidationIssue,
} from "./types";

const SNAPSHOT_MAX_BYTES = 1_500_000;

const SLUG_INVALID_MESSAGE = "網址代稱只能使用小寫英文字母、數字和連字號。";

export type AssetSummary = {
  id: string;
  kind: MediaKind;
  state: "pending" | "ready" | "failed";
  alt: LocalizedText;
};

export type BrandHit = { field: string; locale?: "zh" | "en"; term: string };

interface PublishContext {
  todoContent: boolean;
  /** When present, referenced assets are checked (existence, kind, alt). */
  assets?: ReadonlyMap<string, AssetSummary>;
  /** Result of the slug check; undefined = not checked. */
  slugAvailable?: boolean;
  brandViolations?: readonly BrandHit[];
  snapshotBytes?: number;
  isShowreel?: boolean;
  commissionLinked?: boolean;
}

type ContentByType = {
  project: ProjectContent;
  music: MusicContent;
  recognition: RecognitionContent;
  writing: WritingContent;
  service: ServiceContent;
};

const LOCALE_LABEL = { zh: "中文", en: "英文" } as const;

const KIND_LABEL: Record<MediaKind, string> = {
  image: "圖片",
  audio: "音訊",
  video: "影片",
  document: "文件",
  embed: "嵌入內容",
  link: "連結",
};

/** The public case-study section names (`project-meta.tsx`). */
const STORY_LABEL: Record<StoryKey, string> = {
  context: "背景",
  problem: "問題",
  approach: "方法",
  process: "過程",
  architecture: "系統與架構",
  result: "成果",
  reflection: "心得",
};

class Issues {
  readonly list: ValidationIssue[] = [];

  error(
    field: string,
    code: ValidationIssue["code"],
    message: string,
    locale?: "zh" | "en",
  ) {
    this.list.push({
      field,
      code,
      severity: "error",
      message,
      ...(locale ? { locale } : {}),
    });
  }

  warning(
    field: string,
    code: ValidationIssue["code"],
    message: string,
    locale?: "zh" | "en",
  ) {
    this.list.push({
      field,
      code,
      severity: "warning",
      message,
      ...(locale ? { locale } : {}),
    });
  }

  /** Required in both locales: one issue per missing locale. */
  requiredText(field: string, label: string, text: LocalizedText | undefined) {
    for (const locale of LOCALES) {
      if (!isFilled(text, locale)) {
        this.error(
          field,
          "required_locale",
          `${LOCALE_LABEL[locale]}${label}為必填。`,
          locale,
        );
      }
    }
  }

  /** Optional text filled in one locale only renders only there. */
  oneLocale(field: string, label: string, text: LocalizedText | undefined) {
    const filled = filledLocales(text);
    if (filled.length !== 1) return;
    const only = filled[0] as "zh" | "en";
    const other = only === "zh" ? "en" : "zh";
    this.warning(
      field,
      "one_locale_only",
      `${label}只有${LOCALE_LABEL[only]}版本，不會顯示在${LOCALE_LABEL[other]}頁面。`,
      other,
    );
  }

  required(field: string, present: boolean, message: string) {
    if (!present) this.error(field, "required", message);
  }

  httpsUrl(field: string, value: string | null | undefined, label: string) {
    if (value && !isHttpsUrl(value)) {
      this.error(field, "invalid_url", `${label}必須是 https:// 開頭的網址。`);
    }
  }

  slug(slug: string) {
    if (!slug) {
      this.error("slug", "required", "網址代稱為必填。");
    } else if (!isValidSlug(slug)) {
      this.error("slug", "slug_invalid", SLUG_INVALID_MESSAGE);
    }
  }

  links(field: string, links: { label: LocalizedText; url: string }[]) {
    links.forEach((link, index) => {
      this.requiredText(`${field}.${index}.label`, "連結文字", link.label);
      if (!isHttpsUrl(link.url)) {
        this.error(
          `${field}.${index}.url`,
          "invalid_url",
          "連結必須是 https:// 開頭的網址。",
        );
      }
    });
  }

  /** `person`: the public page's word, 參與人員 (projects) or 製作人員 (music). */
  credits(
    field: string,
    credits: { role: LocalizedText; name: string }[],
    person = "參與人員",
  ) {
    credits.forEach((credit, index) => {
      if (!credit.name.trim()) {
        this.error(
          `${field}.${index}.name`,
          "required",
          `${person}姓名為必填。`,
        );
      }
    });
  }
}

function checkAsset(
  issues: Issues,
  context: PublishContext,
  field: string,
  assetId: string | null | undefined,
  kinds: readonly MediaKind[] | null,
) {
  if (!assetId || !context.assets) return;
  const asset = context.assets.get(assetId);
  if (asset?.state !== "ready") {
    issues.error(field, "missing_asset", "這個媒體檔案已不存在。");
    return;
  }
  if (kinds && !kinds.includes(asset.kind)) {
    issues.error(
      field,
      "wrong_asset_kind",
      `請在這裡選擇${kinds.map((kind) => KIND_LABEL[kind]).join("或")}。`,
    );
    return;
  }
  if (asset.kind === "image") {
    for (const locale of LOCALES) {
      if (!isFilled(asset.alt, locale)) {
        issues.error(
          field,
          "alt_required",
          `發布前請為這張圖片加上${LOCALE_LABEL[locale]}替代文字。`,
          locale,
        );
      }
    }
  }
}

function checkBlockAssets(
  issues: Issues,
  context: PublishContext,
  field: string,
  blocks: LocalizedBlocks,
) {
  for (const locale of LOCALES) {
    for (const block of blocks[locale]) {
      if (block.type === "media") {
        checkAsset(issues, context, `${field}.${locale}`, block.mediaId, null);
      }
    }
  }
}

function validateProjectForPublish(
  content: ProjectContent,
  context: PublishContext,
): ValidationIssue[] {
  const issues = new Issues();
  issues.requiredText("title", "標題", content.title);
  issues.slug(content.slug);
  issues.required("year", content.year !== null, "年份為必填。");
  issues.required(
    "primaryCategoryId",
    Boolean(content.primaryCategoryId),
    "請選擇主要類別。",
  );
  issues.requiredText("shortDescription", "簡短說明", content.shortDescription);
  if (content.shortDescription.en.trim().length > 140) {
    issues.warning(
      "shortDescription",
      "too_long",
      "英文簡短說明在 140 個字元以內最好讀。",
      "en",
    );
  }
  issues.oneLocale("role", "角色", content.role);
  issues.oneLocale("description", "說明", content.description);
  for (const key of STORY_KEYS) {
    issues.oneLocale(`story.${key}`, STORY_LABEL[key], content.story[key]);
  }
  issues.links("links", content.links);
  issues.credits("credits", content.credits);
  checkAsset(
    issues,
    context,
    "coverImageId",
    content.coverImageId,
    IMAGE_KINDS,
  );
  checkAsset(
    issues,
    context,
    "coverVideoId",
    content.coverVideoId,
    VIDEO_KINDS,
  );
  checkAsset(
    issues,
    context,
    "socialImageId",
    content.socialImageId,
    IMAGE_KINDS,
  );
  content.gallery.forEach((item, index) => {
    checkAsset(
      issues,
      context,
      `gallery.${index}.assetId`,
      item.assetId,
      IMAGE_KINDS,
    );
  });
  checkBlockAssets(issues, context, "body", content.body);
  return issues.list;
}

function hostAllowed(value: string, hosts: readonly string[]): boolean {
  try {
    return hosts.includes(new URL(value).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function validateMusicForPublish(
  content: MusicContent,
  context: PublishContext,
): ValidationIssue[] {
  const issues = new Issues();
  issues.requiredText("title", "標題", content.title);
  issues.requiredText("artist", "藝人", content.artist);
  for (const field of ["spotifyUrl", "youtubeUrl", "soundcloudUrl"] as const) {
    const value = content[field];
    if (
      value &&
      (!isHttpsUrl(value) || !hostAllowed(value, MUSIC_URL_HOSTS[field]))
    ) {
      issues.error(
        field,
        "invalid_url",
        `請使用 ${MUSIC_URL_HOSTS[field][0]} 上的 https:// 連結。`,
      );
    }
  }
  const playable = Boolean(
    content.audioPreviewId ||
      content.fullAudioId ||
      content.youtubeUrl ||
      content.spotifyUrl ||
      content.soundcloudUrl,
  );
  issues.required(
    "audioPreviewId",
    playable,
    "請加入試聽音訊、完整音訊，或 Spotify、YouTube、SoundCloud 連結。",
  );
  if (
    context.isShowreel &&
    !(content.audioPreviewId || content.fullAudioId || content.youtubeUrl)
  ) {
    issues.error(
      "audioPreviewId",
      "required",
      "主頁 Showreel 需要試聽音訊、完整音訊或 YouTube 連結。",
    );
  }
  issues.oneLocale("role", "角色", content.role);
  issues.oneLocale("genre", "曲風", content.genre);
  issues.oneLocale("description", "說明", content.description);
  issues.links("otherLinks", content.otherLinks);
  issues.credits("credits", content.credits, "製作人員");
  checkAsset(issues, context, "artworkId", content.artworkId, IMAGE_KINDS);
  checkAsset(
    issues,
    context,
    "audioPreviewId",
    content.audioPreviewId,
    AUDIO_KINDS,
  );
  checkAsset(issues, context, "fullAudioId", content.fullAudioId, AUDIO_KINDS);
  return issues.list;
}

export function validateRecognitionForPublish(
  content: RecognitionContent,
  context: PublishContext,
): ValidationIssue[] {
  const issues = new Issues();
  issues.required("year", content.year !== null, "年份為必填。");
  issues.required("typeTermId", Boolean(content.typeTermId), "請選擇類型。");
  issues.requiredText("event", "活動名稱", content.event);
  issues.oneLocale("organization", "主辦單位", content.organization);
  issues.oneLocale("result", "結果", content.result);
  issues.oneLocale("description", "說明", content.description);
  issues.httpsUrl("url", content.url, "連結");
  checkAsset(issues, context, "imageId", content.imageId, IMAGE_KINDS);
  return issues.list;
}

function blocksComplete(blocks: LocalizedBlocks, locale: "zh" | "en") {
  return blocks[locale].length > 0;
}

export function validateWritingForPublish(
  content: WritingContent,
  context: PublishContext,
): ValidationIssue[] {
  const issues = new Issues();
  issues.requiredText("title", "標題", content.title);
  issues.required("date", Boolean(content.date), "日期為必填。");
  const internal = content.platform === "internal";
  if (!internal) {
    if (!content.externalUrl) {
      issues.error("externalUrl", "required", "外部文章需要原文連結。");
    } else {
      issues.httpsUrl("externalUrl", content.externalUrl, "外部連結");
    }
  } else {
    issues.httpsUrl("externalUrl", content.externalUrl, "外部連結");
  }
  if (content.platform === "other") {
    issues.required(
      "platformLabel",
      Boolean(content.platformLabel?.trim()),
      "請填寫平台名稱。",
    );
  }
  const needsContent = internal || !content.externalUrl;
  if (needsContent) {
    for (const locale of LOCALES) {
      if (!blocksComplete(content.content, locale)) {
        issues.error(
          "content",
          "required_locale",
          `${LOCALE_LABEL[locale]}內容為必填。`,
          locale,
        );
      }
    }
    issues.slug(content.slug);
  } else if (content.slug && !isValidSlug(content.slug)) {
    issues.slug(content.slug);
  }
  issues.oneLocale("excerpt", "摘要", content.excerpt);
  checkAsset(
    issues,
    context,
    "coverImageId",
    content.coverImageId,
    IMAGE_KINDS,
  );
  checkAsset(
    issues,
    context,
    "socialImageId",
    content.socialImageId,
    IMAGE_KINDS,
  );
  checkBlockAssets(issues, context, "content", content.content);
  return issues.list;
}

function validateServiceForPublish(
  content: ServiceContent,
  context: PublishContext,
): ValidationIssue[] {
  const issues = new Issues();
  const linked =
    context.commissionLinked ?? content.commissionServiceId !== null;
  issues.requiredText("name", "名稱", content.name);
  issues.slug(content.slug);
  issues.required("groupTermId", Boolean(content.groupTermId), "請選擇群組。");
  issues.requiredText("description", "說明", content.description);
  if (linked) {
    if (content.priceAmount !== null || content.currency !== null) {
      issues.error(
        "priceAmount",
        "price_forbidden",
        "委託服務的價格來自「價格」頁，這項服務不能自訂價格。",
      );
    }
  } else if (
    content.priceMode === "fixed" ||
    content.priceMode === "starting_from"
  ) {
    if (content.priceAmount === null) {
      issues.error("priceAmount", "price_required", "請輸入價格。");
    }
    if (content.currency === null) {
      issues.error("currency", "price_required", "請選擇幣別。");
    }
  } else if (content.priceAmount !== null) {
    issues.error(
      "priceAmount",
      "price_forbidden",
      "客製報價與聯絡洽詢的服務不顯示價格，請清除金額。",
    );
  }
  content.faq.forEach((item, index) => {
    issues.requiredText(`faq.${index}.question`, "問題", item.question);
    issues.requiredText(`faq.${index}.answer`, "回答", item.answer);
  });
  issues.oneLocale("shortDescription", "簡短說明", content.shortDescription);
  issues.oneLocale("turnaround", "交件時間", content.turnaround);
  issues.oneLocale("revisions", "修改次數", content.revisions);
  return issues.list;
}

const MODEL_VALIDATORS: {
  [T in EntityType]: (
    content: ContentByType[T],
    context: PublishContext,
  ) => ValidationIssue[];
} = {
  project: validateProjectForPublish,
  music: validateMusicForPublish,
  recognition: validateRecognitionForPublish,
  writing: validateWritingForPublish,
  service: validateServiceForPublish,
};

/** Model rules plus the shared rules (TODO flag, slug, brand, size). */
export function validateForPublish<T extends EntityType>(
  type: T,
  content: ContentByType[T],
  context: PublishContext,
): ValidationIssue[] {
  const head = new Issues();
  if (context.todoContent) {
    head.error(
      "todoContent",
      "todo_content",
      "這是預先填入的示範內容。請替換文字，再清除 TODO_CONTENT 標記。",
    );
  }
  const model = MODEL_VALIDATORS[type](content, context);
  const issues = new Issues();
  if (context.slugAvailable === false) {
    issues.error("slug", "slug_taken", "已有其他項目使用這個網址代稱。");
  }
  for (const hit of context.brandViolations ?? []) {
    issues.error(
      hit.field,
      "brand_name",
      `公開文字只能使用 Kamel 品牌，請移除「${hit.term}」。`,
      hit.locale,
    );
  }
  if (
    context.snapshotBytes !== undefined &&
    context.snapshotBytes > SNAPSHOT_MAX_BYTES
  ) {
    issues.error(
      "snapshot",
      "snapshot_too_large",
      "這個項目太大，無法發布。請縮短文字或拆成多個項目。",
    );
  }
  return [...head.list, ...model, ...issues.list];
}

export function hasBlockingIssues(issues: readonly ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}

/** Zod draft-schema failures → inline structural issues (save blockers). */
export function structuralIssues(error: {
  issues: ReadonlyArray<{ path: PropertyKey[]; code: string; message: string }>;
}): ValidationIssue[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String);
    const last = path[path.length - 1];
    const locale = last === "zh" || last === "en" ? last : undefined;
    const field = (locale ? path.slice(0, -1) : path).join(".");
    const code: ValidationIssue["code"] =
      issue.code === "too_big"
        ? "too_long"
        : issue.message === "slug_invalid"
          ? "slug_invalid"
          : "invalid_value";
    const message =
      code === "too_long"
        ? "這段文字太長。"
        : code === "slug_invalid"
          ? SLUG_INVALID_MESSAGE
          : "這個值無法儲存。";
    return {
      field,
      code,
      severity: "error",
      message,
      ...(locale ? { locale } : {}),
    };
  });
}
