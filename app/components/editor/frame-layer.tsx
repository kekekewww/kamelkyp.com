import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { PageName } from "../../lib/deck/site";
import type { Locale } from "../../lib/i18n/locale";
import { useShownBusiness } from "./business-preview";
import { type FromFrame, post } from "./messages";
import { SECTIONS, TEXTS } from "./words";

const NOUN: Record<string, string> = {
  tracks: "這首歌",
  videos: "這支影片",
  projects: "這件作品",
  recognitions: "這一項",
};
/** Buttons on the page, per section: [label, action, main?]. */
const TOOLS: Record<string, [string, string, boolean?][]> = {
  "home:machine": [["選要播的歌", "tracks"]],
  "home:works": [
    ["＋加歌", "add-tracks", true],
    ["全部歌曲、排順序", "tracks"],
  ],
  "home:video": [
    ["＋加影片", "video", true],
    ["全部影片、排順序", "videos"],
  ],
  "home:services": [["改價格和天數", "prices"]],
  "home:process": [
    ["改文字", "texts"],
    ["改天數", "days"],
  ],
  "home:contact": [["改文字", "texts"]],
  "software:hero": [["換主打、排順序", "projects"]],
  "software:works": [
    ["＋加作品", "project", true],
    ["全部作品、排順序", "projects"],
  ],
  "software:asks": [["改文字", "texts"]],
  "software:honors": [
    ["＋加一項", "recognition", true],
    ["全部、排順序", "recognitions"],
  ],
  "software:contact": [["改文字", "texts"]],
};
const send = (message: FromFrame) => post(window.parent, message);
const find = (target: string) =>
  document.querySelector<HTMLElement>(`[data-edit="${CSS.escape(target)}"]`);
type Box = { id: string; style: CSSProperties };

/**
 * Everything the owner sees on top of the real page: section tools, the
 * outline of the current choice, and a text field placed over a heading. It
 * never changes the page's own elements beyond one state attribute.
 */
export function FrameLayer({
  page,
  lang,
  shown,
  marks,
  target,
  show,
}: {
  page: PageName;
  lang: Locale;
  /** Changes whenever the page was drawn again. */
  shown: unknown;
  /** Unpublished units and how they are labelled. */
  marks: Record<string, string>;
  target: string | null;
  show: (target: string | null) => void;
}) {
  const business = useShownBusiness();
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [outline, setOutline] = useState<CSSProperties | null>(null);
  const [typing, setTyping] = useState<{
    target: string;
    value: string;
    style: CSSProperties;
  } | null>(null);

  const measure = useCallback(() => {
    const next: Box[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(
      '[data-edit^="section:"]',
    )) {
      const { top, right } = el.getBoundingClientRect();
      next.push({
        id: (el.dataset.edit as string).slice(8),
        style: {
          top: Math.max(0, top + window.scrollY - 58),
          right: Math.max(8, document.documentElement.clientWidth - right),
        },
      });
    }
    setBoxes(next);
    const el = target && find(target);
    const box = el ? el.getBoundingClientRect() : null;
    setOutline(
      box?.width
        ? {
            top: box.top + window.scrollY - 6,
            left: Math.max(2, box.left - 6),
            width: Math.min(
              box.width + 12,
              document.documentElement.clientWidth - 4,
            ),
            height: box.height + 12,
          }
        : null,
    );
  }, [target]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again after each new drawing of the page
  useLayoutEffect(measure, [measure, shown, business]);
  useEffect(() => {
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(later);
    observer.observe(document.body);
    window.addEventListener("resize", later);
    // Tabs and opened forms move sections without a new drawing.
    document.addEventListener("click", later);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", later);
      document.removeEventListener("click", later);
    };
  }, [measure]);

  // Texts can be reached with the keyboard, and changed parts are marked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new elements appear with each drawing of the page
  useEffect(() => {
    const range = document.querySelector<HTMLElement>("#process .days");
    if (range) range.dataset.edit = "link:days";
    for (const el of document.querySelectorAll<HTMLElement>("[data-edit]")) {
      const id = el.dataset.edit as string;
      if (marks[id]) el.dataset.unpublished = marks[id];
      else delete el.dataset.unpublished;
      if (id === "link:days") {
        el.tabIndex = 0;
        el.setAttribute("aria-description", "按 Enter 修改製作天數");
      }
      if (id.startsWith("text:")) {
        el.tabIndex = 0;
        el.setAttribute("aria-description", "按 Enter 修改文字");
      }
    }
  }, [marks, shown, business]);

  const type = useCallback((el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    const font = getComputedStyle(el);
    setTyping({
      target: el.dataset.edit as string,
      value: el.textContent ?? "",
      style: {
        top: box.top + window.scrollY - 6,
        left: Math.max(4, box.left - 10),
        width: Math.min(
          Math.max(box.width + 40, 260),
          document.documentElement.clientWidth - Math.max(4, box.left - 10) - 8,
        ),
        minHeight: box.height + 12,
        font: font.font,
        letterSpacing: font.letterSpacing,
      },
    });
  }, []);

  useEffect(() => {
    const act = (event: MouseEvent | KeyboardEvent) => {
      const from = event.target as HTMLElement;
      if (!(from instanceof Element) || from.closest(".k-over")) return;
      if (event instanceof KeyboardEvent) {
        const mod = event.metaKey || event.ctrlKey;
        const key =
          event.key === "Escape"
            ? "escape"
            : mod && event.key === "z" && !event.shiftKey
              ? "undo"
              : mod && event.key === "k"
                ? "find"
                : null;
        if (key) {
          event.preventDefault();
          send({ type: "key", key });
          return;
        }
        if (
          event.key !== "Enter" ||
          !from.matches('[data-edit^="text:"], [data-edit="link:days"]')
        )
          return;
      }
      const link = from.closest("a[href]");
      if (link) event.preventDefault();
      // These only change what is in view.
      if (from.closest("[role=tab],.menu,.svcs button")) return;
      const el = from.closest<HTMLElement>("[data-edit]");
      const id = el?.dataset.edit ?? "";
      if (!el || id.startsWith("section:") || link?.matches(".kf-go")) {
        const page = link && linkedPage(link as HTMLAnchorElement);
        if (page) send({ type: "goto", page });
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      show(id);
      if (id.startsWith("text:")) type(el);
      else send({ type: "pick", target: id });
    };
    document.addEventListener("click", act, true);
    document.addEventListener("keydown", act, true);
    return () => {
      document.removeEventListener("click", act, true);
      document.removeEventListener("keydown", act, true);
    };
  }, [show, type]);

  const present = new Set(boxes.map((box) => box.id));
  const empty = Object.entries(TOOLS).filter(
    ([id, tools]) =>
      id.startsWith(`${page}:`) && !present.has(id) && tools[0][2],
  );
  const name = (id: string) => SECTIONS[page][id.split(":")[1]] ?? "";
  const kind = target?.split(":") ?? [];
  return (
    <div className="k-over" lang="zh-Hant">
      {empty.length > 0 && (
        <section className="k-empty" aria-label="網頁上還沒有的內容">
          {empty.map(([id, tools]) => (
            <div key={id}>
              <b>{name(id)}</b>
              {tools.map(([label, action, main]) => (
                <button
                  type="button"
                  key={action}
                  className={main ? "main" : undefined}
                  onClick={() => send({ type: "do", action })}
                >
                  {label}
                </button>
              ))}
            </div>
          ))}
        </section>
      )}
      {boxes.map(({ id, style }) => (
        <div
          className="k-tools"
          key={id}
          style={style}
          role="toolbar"
          aria-label={name(id)}
        >
          <b>{name(id)}</b>
          {(TOOLS[id] ?? []).map(([label, action, main]) => (
            <button
              type="button"
              key={action}
              className={main ? "main" : undefined}
              onClick={() => send({ type: "do", action })}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="quiet"
            onClick={() => send({ type: "do", action: `hide:${id}` })}
          >
            關掉
          </button>
        </div>
      ))}
      {outline && !typing && (
        <div className="k-outline" style={outline}>
          <span>
            {kind[0] === "text"
              ? TEXTS[page][kind[2]]?.name
              : (NOUN[kind[0]] ?? name(kind.slice(1).join(":")))}
          </span>
        </div>
      )}
      {typing && (
        <TextField
          key={typing.target}
          {...typing}
          lang={lang}
          name={TEXTS[page][typing.target.split(":")[2]]?.name ?? "文字"}
          onClose={() => {
            const el = find(typing.target);
            setTyping(null);
            el?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}
function linkedPage(link: HTMLAnchorElement): PageName | null {
  if (link.origin !== window.location.origin) return null;
  const path = link.pathname.replace(/\/$/, "");
  return /^\/(zh|en)\/software$/.test(path)
    ? "software"
    : /^\/(zh|en)$/.test(path) && !link.hash
      ? "home"
      : null;
}
function TextField({
  target,
  value: initial,
  style,
  lang,
  name,
  onClose,
}: {
  target: string;
  value: string;
  style: CSSProperties;
  lang: Locale;
  name: string;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the text
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${el.scrollHeight + 4}px`;
  }, [value]);
  function change(next: string) {
    setValue(next);
    send({ type: "text", target, value: next });
  }
  function close(keep: boolean) {
    if (done.current) return;
    done.current = true;
    if (!keep && value !== initial)
      send({ type: "text", target, value: initial });
    onClose();
  }
  return (
    <textarea
      ref={field}
      className="k-type"
      style={style}
      rows={1}
      value={value}
      maxLength={8000}
      lang={lang === "en" ? "en" : "zh-Hant"}
      aria-label={`${name}（${lang === "en" ? "英文" : "中文"}），按 Enter 完成，按 Esc 不改`}
      onChange={(event) => change(event.target.value)}
      onBlur={() => close(true)}
      onKeyDown={(event) => {
        event.stopPropagation();
        // Enter also confirms a Chinese input method's candidate.
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          close(true);
        } else if (event.key === "Escape") close(false);
      }}
    />
  );
}
