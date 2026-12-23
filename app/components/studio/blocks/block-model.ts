/**
 * Block editor model (client-safe). The Studio edits the existing content
 * blocks (`app/lib/content/block-schema.ts`) through a flat, form-friendly
 * shape: list items are one-per-line text and optional strings are "" while
 * editing. `serializeBlocks` turns the editor state back into blocks: empty
 * blocks are dropped (an added-but-unused block never blocks a save), and
 * blocks that cannot be stored keep their place and get an inline message, so
 * a draft never loses what the owner typed and the server still refuses it.
 */
import { z } from "zod";
import {
  type ContentBlock,
  ContentBlockSchema,
} from "../../../lib/content/block-schema";

export type BlockKind = ContentBlock["type"];

export type EditorBlock =
  | { key: string; type: "heading"; level: 2 | 3; text: string }
  | { key: string; type: "paragraph"; text: string }
  | {
      key: string;
      type: "list";
      style: "unordered" | "ordered";
      itemsText: string;
    }
  | { key: string; type: "quote"; text: string; attribution: string }
  | {
      key: string;
      type: "external_image";
      url: string;
      alt: string;
      caption: string;
    }
  | { key: string; type: "external_link"; url: string; label: string }
  | { key: string; type: "media"; mediaId: string }
  | { key: string; type: "divider" };

export const BLOCK_KINDS: ReadonlyArray<{ type: BlockKind; label: string }> = [
  { type: "paragraph", label: "段落" },
  { type: "heading", label: "標題" },
  { type: "list", label: "清單" },
  { type: "quote", label: "引言" },
  { type: "media", label: "媒體" },
  { type: "external_image", label: "圖片 URL" },
  { type: "external_link", label: "連結" },
  { type: "divider", label: "分隔線" },
];

export const BLOCK_LABEL: Record<BlockKind, string> = Object.fromEntries(
  BLOCK_KINDS.map((kind) => [kind.type, kind.label]),
) as Record<BlockKind, string>;

/**
 * Keys for blocks added or copied while editing. Only browser event handlers
 * make them, after hydration; loaded blocks are keyed by `toEditorBlocks`.
 */
let addedCounter = 0;
function addedBlockKey(): string {
  addedCounter += 1;
  return `block-${addedCounter}`;
}

type KeyMaker = () => string;

export function createEditorBlock(
  type: BlockKind,
  makeKey: KeyMaker = addedBlockKey,
): EditorBlock {
  const key = makeKey();
  switch (type) {
    case "heading":
      return { key, type, level: 2, text: "" };
    case "paragraph":
      return { key, type, text: "" };
    case "list":
      return { key, type, style: "unordered", itemsText: "" };
    case "quote":
      return { key, type, text: "", attribution: "" };
    case "external_image":
      return { key, type, url: "", alt: "", caption: "" };
    case "external_link":
      return { key, type, url: "", label: "" };
    case "media":
      return { key, type, mediaId: "" };
    case "divider":
      return { key, type };
  }
}

function toEditorBlock(block: ContentBlock, key: string): EditorBlock {
  switch (block.type) {
    case "heading":
      return { key, type: "heading", level: block.level, text: block.text };
    case "paragraph":
      return { key, type: "paragraph", text: block.text };
    case "list":
      return {
        key,
        type: "list",
        style: block.style,
        itemsText: block.items.join("\n"),
      };
    case "quote":
      return {
        key,
        type: "quote",
        text: block.text,
        attribution: block.attribution ?? "",
      };
    case "external_image":
      return {
        key,
        type: "external_image",
        url: block.url,
        alt: block.alt,
        caption: block.caption ?? "",
      };
    case "external_link":
      return {
        key,
        type: "external_link",
        url: block.url,
        label: block.label,
      };
    case "media":
      return { key, type: "media", mediaId: block.mediaId };
    case "divider":
      return { key, type: "divider" };
  }
}

/**
 * Every block the editor can show, without the storage limits: what
 * `serializeBlocks` posts while the owner is still writing (an http:// image,
 * a link with only its label, an over-long paragraph) keeps its shape here.
 */
const EditableBlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.union([z.literal(2), z.literal(3)]),
    text: z.string(),
  }),
  z.object({ type: z.literal("paragraph"), text: z.string() }),
  z.object({
    type: z.literal("list"),
    style: z.enum(["unordered", "ordered"]),
    items: z.array(z.string()),
  }),
  z.object({
    type: z.literal("quote"),
    text: z.string(),
    attribution: z.string().nullable(),
  }),
  z.object({
    type: z.literal("external_image"),
    url: z.string(),
    alt: z.string(),
    caption: z.string().nullable(),
  }),
  z.object({
    type: z.literal("external_link"),
    url: z.string(),
    label: z.string(),
  }),
  z.object({ type: z.literal("media"), mediaId: z.string() }),
  z.object({ type: z.literal("divider") }),
]);

/**
 * The blocks of a posted value (e.g. a local backup) the editor can show,
 * including ones the schema still refuses, so a restored draft keeps what
 * the owner typed and the block gets its inline message again. Entries the
 * editor cannot show are dropped.
 */
export function editableBlocks(value: unknown): ContentBlock[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((block): ContentBlock[] => {
    const parsed = EditableBlockSchema.safeParse(block);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * The loaded blocks, keyed by `seed` (the locale) and position: `zh-0`,
 * `zh-1`, … The server render and the hydrating render must agree, because
 * React does not patch a mismatched `data-block-key` while hydrating, and a
 * module counter keeps counting across requests in a Worker isolate. Added
 * blocks get `block-<n>` keys, so they never meet these.
 */
export function toEditorBlocks(
  blocks: readonly ContentBlock[],
  seed: string,
): EditorBlock[] {
  return blocks.map((block, index) => toEditorBlock(block, `${seed}-${index}`));
}

/** Copies blocks (e.g. ZH → EN to translate) with fresh keys. */
export function copyEditorBlocks(
  items: readonly EditorBlock[],
  makeKey: KeyMaker = addedBlockKey,
): EditorBlock[] {
  return items.map((item) => ({ ...item, key: makeKey() }));
}

function isHttps(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

function listItems(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** A block the owner added but left empty (dropped on save). */
function isEmpty(item: EditorBlock): boolean {
  switch (item.type) {
    case "heading":
    case "paragraph":
      return !item.text.trim();
    case "list":
      return listItems(item.itemsText).length === 0;
    case "quote":
      return !item.text.trim() && !item.attribution.trim();
    case "external_image":
      return !item.url.trim() && !item.alt.trim() && !item.caption.trim();
    case "external_link":
      return !item.url.trim() && !item.label.trim();
    case "media":
      return !item.mediaId;
    case "divider":
      return false;
  }
}

function toBlock(item: EditorBlock): ContentBlock {
  switch (item.type) {
    case "heading":
      return { type: "heading", level: item.level, text: item.text.trim() };
    case "paragraph":
      return { type: "paragraph", text: item.text.trim() };
    case "list":
      return {
        type: "list",
        style: item.style,
        items: listItems(item.itemsText),
      };
    case "quote":
      return {
        type: "quote",
        text: item.text.trim(),
        attribution: item.attribution.trim() || null,
      };
    case "external_image":
      return {
        type: "external_image",
        url: item.url.trim(),
        alt: item.alt.trim(),
        caption: item.caption.trim() || null,
      };
    case "external_link":
      return {
        type: "external_link",
        url: item.url.trim(),
        label: item.label.trim(),
      };
    case "media":
      return { type: "media", mediaId: item.mediaId };
    case "divider":
      return { type: "divider" };
  }
}

/** Plain-language problems with one block (empty list = storable). */
function blockProblems(block: ContentBlock): string[] {
  const problems: string[] = [];
  switch (block.type) {
    case "heading":
      if (block.text.length > 180) {
        problems.push("標題最多 180 個字元。");
      }
      break;
    case "paragraph":
      if (block.text.length > 8000) {
        problems.push("段落最多 8,000 個字元，請拆成多段。");
      }
      break;
    case "list":
      if (block.items.length > 100) {
        problems.push("清單最多 100 個項目。");
      }
      if (block.items.some((entry) => entry.length > 1000)) {
        problems.push("每個清單項目最多 1,000 個字元。");
      }
      if (new Set(block.items).size !== block.items.length) {
        problems.push("清單項目不能重複。");
      }
      break;
    case "quote":
      if (!block.text) problems.push("請輸入引言內容。");
      if (block.text.length > 2000) {
        problems.push("引言最多 2,000 個字元。");
      }
      if ((block.attribution ?? "").length > 200) {
        problems.push("出處最多 200 個字元。");
      }
      break;
    case "external_image":
      if (!isHttps(block.url)) {
        problems.push("請使用 https:// 開頭的圖片 URL。");
      }
      if (!block.alt) problems.push("請加上描述圖片的替代文字。");
      if (block.alt.length > 300) {
        problems.push("替代文字最多 300 個字元。");
      }
      if ((block.caption ?? "").length > 500) {
        problems.push("圖說最多 500 個字元。");
      }
      break;
    case "external_link":
      if (!isHttps(block.url)) problems.push("請使用 https:// 開頭的連結。");
      if (!block.label) problems.push("請輸入連結文字。");
      if (block.label.length > 200) {
        problems.push("連結文字最多 200 個字元。");
      }
      break;
    case "media":
    case "divider":
      break;
  }
  if (problems.length === 0 && !ContentBlockSchema.safeParse(block).success) {
    problems.push("這個區塊無法儲存，請檢查欄位。");
  }
  return problems;
}

export function serializeBlocks(items: readonly EditorBlock[]): {
  blocks: ContentBlock[];
  /** Messages by block key (the block is still sent; the server refuses it). */
  errors: Record<string, string>;
} {
  const blocks: ContentBlock[] = [];
  const errors: Record<string, string> = {};
  for (const item of items) {
    if (isEmpty(item)) continue;
    const block = toBlock(item);
    const problems = blockProblems(block);
    if (problems.length > 0) errors[item.key] = problems.join("");
    blocks.push(block);
  }
  return { blocks, errors };
}

export function moveEditorBlock(
  items: readonly EditorBlock[],
  key: string,
  delta: number,
): EditorBlock[] {
  const index = items.findIndex((item) => item.key === key);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item as EditorBlock);
  return next;
}
