/**
 * Content block editor for internal articles (admin-architecture §4.4:
 * "CONTENT block editor with ZH/EN tabs"). Ported from the retired /admin
 * block editor and extended to every block type of `block-schema.ts`. Each
 * locale posts one hidden `<name>.<locale>:json` field; the block fields
 * themselves have no `name`.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { MediaSummary } from "../../../lib/cms/media/summary";
import type { LocalizedBlocks } from "../../../lib/cms/types";
import { MediaPicker, MediaThumb } from "../ui";
import {
  BLOCK_KINDS,
  BLOCK_LABEL,
  type BlockKind,
  copyEditorBlocks,
  createEditorBlock,
  type EditorBlock,
  moveEditorBlock,
  serializeBlocks,
  toEditorBlocks,
} from "./block-model";

type Locale = "zh" | "en";

const LOCALES: ReadonlyArray<{ key: Locale; label: string; lang: string }> = [
  { key: "zh", label: "中文", lang: "zh-Hant" },
  { key: "en", label: "英文", lang: "en" },
];

type Patch = Partial<Omit<EditorBlock, "key" | "type">>;

function BlockFields({
  item,
  lang,
  idPrefix,
  asset,
  onPatch,
  onPickAsset,
}: {
  item: EditorBlock;
  lang: string;
  idPrefix: string;
  asset: MediaSummary | null;
  onPatch: (patch: Patch) => void;
  onPickAsset: (asset: MediaSummary) => void;
}) {
  const [picking, setPicking] = useState(false);
  const id = (field: string) => `${idPrefix}-${field}`;
  const input = (
    field: string,
    label: string,
    value: string,
    options: { type?: string; placeholder?: string; hint?: string } = {},
  ) => (
    <div className="studio-block__field">
      <label className="studio-field__label" htmlFor={id(field)}>
        {label}
      </label>
      <input
        id={id(field)}
        className="studio-input"
        type={options.type ?? "text"}
        lang={options.type === "url" ? undefined : lang}
        value={value}
        placeholder={options.placeholder}
        spellCheck={options.type !== "url"}
        onChange={(event) => onPatch({ [field]: event.currentTarget.value })}
      />
      {options.hint ? <p className="studio-hint">{options.hint}</p> : null}
    </div>
  );
  const textarea = (
    field: string,
    label: string,
    value: string,
    hint?: string,
  ) => (
    <div className="studio-block__field">
      <label className="studio-field__label" htmlFor={id(field)}>
        {label}
      </label>
      <textarea
        id={id(field)}
        className="studio-input studio-textarea"
        lang={lang}
        rows={field === "itemsText" ? 4 : 5}
        value={value}
        onChange={(event) => onPatch({ [field]: event.currentTarget.value })}
      />
      {hint ? <p className="studio-hint">{hint}</p> : null}
    </div>
  );

  switch (item.type) {
    case "heading":
      return (
        <div className="studio-block__grid studio-block__grid--heading">
          <div className="studio-block__field">
            <label className="studio-field__label" htmlFor={id("level")}>
              層級
            </label>
            <select
              id={id("level")}
              className="studio-input studio-select"
              value={item.level}
              onChange={(event) =>
                onPatch({
                  level: Number(event.currentTarget.value) === 3 ? 3 : 2,
                })
              }
            >
              <option value={2}>H2 章節</option>
              <option value={3}>H3 小節</option>
            </select>
          </div>
          {input("text", "標題文字", item.text)}
        </div>
      );
    case "paragraph":
      return textarea("text", "段落", item.text);
    case "list":
      return (
        <div className="studio-block__grid">
          <div className="studio-block__field">
            <label className="studio-field__label" htmlFor={id("style")}>
              樣式
            </label>
            <select
              id={id("style")}
              className="studio-input studio-select"
              value={item.style}
              onChange={(event) =>
                onPatch({
                  style:
                    event.currentTarget.value === "ordered"
                      ? "ordered"
                      : "unordered",
                })
              }
            >
              <option value="unordered">項目符號</option>
              <option value="ordered">編號</option>
            </select>
          </div>
          {textarea("itemsText", "項目", item.itemsText, "每行一個項目。")}
        </div>
      );
    case "quote":
      return (
        <div className="studio-block__grid">
          {textarea("text", "引言", item.text)}
          {input("attribution", "出處（選填）", item.attribution)}
        </div>
      );
    case "external_image":
      return (
        <div className="studio-block__grid">
          {input("url", "圖片 URL", item.url, {
            type: "url",
            placeholder: "https://",
          })}
          {input("alt", "替代文字", item.alt, {
            hint: "為看不到圖片的人描述圖片內容。",
          })}
          {input("caption", "圖說（選填）", item.caption)}
        </div>
      );
    case "external_link":
      return (
        <div className="studio-block__grid">
          {input("url", "連結網址", item.url, {
            type: "url",
            placeholder: "https://",
          })}
          {input("label", "連結文字", item.label)}
        </div>
      );
    case "media":
      return (
        <div className="studio-block__media">
          <div className="studio-block__media-summary">
            <MediaThumb asset={asset} />
            <span>
              {asset ? (
                <span className="studio-block__media-name">
                  {asset.filename}
                </span>
              ) : item.mediaId ? (
                <span className="studio-hint">找不到媒體檔案</span>
              ) : (
                <span className="studio-hint">尚未選擇媒體</span>
              )}
            </span>
            <button
              type="button"
              className="studio-btn studio-btn--ghost studio-btn--compact"
              aria-expanded={picking}
              onClick={() => setPicking((open) => !open)}
            >
              {item.mediaId ? "更換…" : "選擇…"}
            </button>
          </div>
          {picking ? (
            <MediaPicker
              onSelect={(selected) => {
                onPickAsset(selected);
                onPatch({ mediaId: selected.id });
                setPicking(false);
              }}
              onClose={() => setPicking(false)}
            />
          ) : null}
        </div>
      );
    case "divider":
      return (
        <p className="studio-block__divider">
          <span aria-hidden="true" className="studio-block__rule" />
          段落之間的一條細線。
        </p>
      );
  }
}

function LocalePanel({
  locale,
  items,
  assets,
  errors,
  focusKey,
  onChange,
  onPickAsset,
  otherCount,
  onCopyOther,
  hidden,
  panelId,
  tabId,
}: {
  locale: (typeof LOCALES)[number];
  items: EditorBlock[];
  assets: ReadonlyMap<string, MediaSummary>;
  errors: Record<string, string>;
  focusKey: string | null;
  onChange: (next: EditorBlock[], focus?: string) => void;
  onPickAsset: (asset: MediaSummary) => void;
  otherCount: number;
  onCopyOther: () => void;
  hidden: boolean;
  panelId: string;
  tabId: string;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const otherLabel =
    LOCALES.find((entry) => entry.key !== locale.key)?.label ?? "";

  useEffect(() => {
    if (!focusKey) return;
    const block = listRef.current?.querySelector<HTMLElement>(
      `[data-block-key="${CSS.escape(focusKey)}"]`,
    );
    block
      ?.querySelector<HTMLElement>(
        ".studio-block__body input, .studio-block__body textarea, .studio-block__body select, .studio-block__body button",
      )
      ?.focus();
  }, [focusKey]);

  const patch = (key: string, value: Patch) =>
    onChange(
      items.map((item) =>
        item.key === key ? ({ ...item, ...value } as EditorBlock) : item,
      ),
    );

  const add = (type: BlockKind) => {
    const block = createEditorBlock(type);
    onChange([...items, block], block.key);
  };

  return (
    <div
      className="studio-blocks__panel"
      role="tabpanel"
      id={panelId}
      aria-labelledby={tabId}
      hidden={hidden}
    >
      {items.length === 0 ? (
        <div className="studio-blocks__empty">
          <p className="studio-hint">
            還沒有{locale.label}區塊。新增一個段落開始撰寫文章。
          </p>
          {otherCount > 0 ? (
            <button
              type="button"
              className="studio-btn studio-btn--secondary studio-btn--compact"
              onClick={onCopyOther}
            >
              複製 {otherCount} 個{otherLabel}區塊來翻譯
            </button>
          ) : null}
        </div>
      ) : (
        <ol className="studio-blocks__list" ref={listRef}>
          {items.map((item, index) => {
            const error = errors[item.key];
            const idPrefix = `${panelId}-${item.key}`;
            return (
              <li
                className="studio-block"
                key={item.key}
                data-block-key={item.key}
                data-invalid={error ? "" : undefined}
              >
                <div className="studio-block__head">
                  <span className="studio-block__index" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="studio-block__type">
                    {BLOCK_LABEL[item.type]}
                  </span>
                  <div className="studio-block__controls">
                    <button
                      type="button"
                      className="studio-order__step"
                      disabled={index === 0}
                      onClick={() =>
                        onChange(moveEditorBlock(items, item.key, -1))
                      }
                    >
                      <span className="visually-hidden">
                        將第 {index + 1} 個區塊上移
                      </span>
                      <span aria-hidden="true">↑</span>
                    </button>
                    <button
                      type="button"
                      className="studio-order__step"
                      disabled={index === items.length - 1}
                      onClick={() =>
                        onChange(moveEditorBlock(items, item.key, 1))
                      }
                    >
                      <span className="visually-hidden">
                        將第 {index + 1} 個區塊下移
                      </span>
                      <span aria-hidden="true">↓</span>
                    </button>
                    <button
                      type="button"
                      className="studio-btn studio-btn--ghost studio-btn--compact"
                      onClick={() =>
                        onChange(
                          items.filter((entry) => entry.key !== item.key),
                        )
                      }
                    >
                      移除
                      <span className="visually-hidden">
                        {`第 ${index + 1} 個區塊`}
                      </span>
                    </button>
                  </div>
                </div>
                <div className="studio-block__body">
                  <BlockFields
                    item={item}
                    lang={locale.lang}
                    idPrefix={idPrefix}
                    asset={
                      item.type === "media"
                        ? (assets.get(item.mediaId) ?? null)
                        : null
                    }
                    onPatch={(value) => patch(item.key, value)}
                    onPickAsset={onPickAsset}
                  />
                  {error ? (
                    <p className="studio-field__error" role="alert">
                      {error}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <fieldset className="studio-blocks__add">
        <legend className="studio-section-label">新增區塊</legend>
        {BLOCK_KINDS.map((kind) => (
          <button
            key={kind.type}
            type="button"
            className="studio-btn studio-btn--ghost studio-btn--compact"
            onClick={() => add(kind.type)}
          >
            {kind.label}
            <span className="visually-hidden">{`（${locale.label}）`}</span>
          </button>
        ))}
      </fieldset>
    </div>
  );
}

export function BlockEditor({
  name,
  defaultValue,
  assets,
  onChange,
  label = "文章內容",
  hint,
  errors: serverErrors,
}: {
  name: string;
  defaultValue: LocalizedBlocks;
  /** Summaries of media referenced by the blocks. */
  assets: readonly MediaSummary[];
  /** Called after the posted value changed (dirty tracking, checklist). */
  onChange?: () => void;
  label?: string;
  /** One line under the label (the fieldset is described by it). */
  hint?: string;
  /** Server messages for this field per locale. */
  errors?: Partial<Record<Locale, string>>;
}) {
  const baseId = useId();
  const [blocks, setBlocks] = useState(() => ({
    zh: toEditorBlocks(defaultValue.zh),
    en: toEditorBlocks(defaultValue.en),
  }));
  const [active, setActive] = useState<Locale>("zh");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [known, setKnown] = useState<ReadonlyMap<string, MediaSummary>>(
    () => new Map(assets.map((asset) => [asset.id, asset])),
  );
  const tabRefs = useRef<Record<Locale, HTMLButtonElement | null>>({
    zh: null,
    en: null,
  });

  const serialized = useMemo(
    () => ({ zh: serializeBlocks(blocks.zh), en: serializeBlocks(blocks.en) }),
    [blocks],
  );

  const first = useRef(true);
  const zhJson = JSON.stringify(serialized.zh.blocks);
  const enJson = JSON.stringify(serialized.en.blocks);
  // biome-ignore lint/correctness/useExhaustiveDependencies: notify only when the posted value changes
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    onChange?.();
  }, [zhJson, enJson]);

  const update = (locale: Locale, next: EditorBlock[], focus?: string) => {
    setBlocks((current) => ({ ...current, [locale]: next }));
    setFocusKey(focus ?? null);
  };

  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (
      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    const next: Locale =
      event.key === "Home"
        ? "zh"
        : event.key === "End"
          ? "en"
          : active === "zh"
            ? "en"
            : "zh";
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <fieldset
      className="studio-blocks"
      aria-describedby={hint ? `${baseId}-hint` : undefined}
    >
      <legend className="studio-field__label">{label}</legend>
      {hint ? (
        <p className="studio-hint" id={`${baseId}-hint`}>
          {hint}
        </p>
      ) : null}
      {LOCALES.map((locale) => (
        <input
          key={locale.key}
          type="hidden"
          name={`${name}.${locale.key}:json`}
          value={locale.key === "zh" ? zhJson : enJson}
        />
      ))}
      <div className="studio-blocks__tabs" role="tablist" aria-label={label}>
        {LOCALES.map((locale) => {
          const count = serialized[locale.key].blocks.length;
          const invalid =
            Object.keys(serialized[locale.key].errors).length > 0 ||
            Boolean(serverErrors?.[locale.key]);
          return (
            <button
              key={locale.key}
              aria-selected={active === locale.key}
              ref={(element) => {
                tabRefs.current[locale.key] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${locale.key}`}
              aria-controls={`${baseId}-panel-${locale.key}`}
              tabIndex={active === locale.key ? 0 : -1}
              className="studio-blocks__tab"
              data-invalid={invalid ? "" : undefined}
              onClick={() => setActive(locale.key)}
              onKeyDown={onTabKey}
            >
              {locale.label}
              <span className="studio-blocks__count">
                {count === 0 ? " · 空白" : ` · ${count} 個區塊`}
              </span>
            </button>
          );
        })}
      </div>
      {LOCALES.map((locale) => {
        const other: Locale = locale.key === "zh" ? "en" : "zh";
        return (
          <div key={locale.key}>
            {serverErrors?.[locale.key] && active === locale.key ? (
              <p className="studio-field__error" role="alert">
                {serverErrors[locale.key]}
              </p>
            ) : null}
            <LocalePanel
              locale={locale}
              items={blocks[locale.key]}
              assets={known}
              errors={serialized[locale.key].errors}
              focusKey={active === locale.key ? focusKey : null}
              onChange={(next, focus) => update(locale.key, next, focus)}
              onPickAsset={(asset) =>
                setKnown((current) => new Map(current).set(asset.id, asset))
              }
              otherCount={serialized[other].blocks.length}
              onCopyOther={() =>
                update(locale.key, copyEditorBlocks(blocks[other]))
              }
              hidden={active !== locale.key}
              panelId={`${baseId}-panel-${locale.key}`}
              tabId={`${baseId}-tab-${locale.key}`}
            />
          </div>
        );
      })}
    </fieldset>
  );
}
