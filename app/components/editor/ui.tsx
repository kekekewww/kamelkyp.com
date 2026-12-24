import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { Site, Track } from "../../lib/deck/schema";
import {
  COLLECTIONS,
  type Collection,
  choose,
  type Item,
  rows,
  unitValue,
} from "../../lib/deck/site";
import { useEditor } from "./context";

const PATHS = {
  back: "M15 5l-7 7 7 7",
  check: "M5 12.5l4.5 4.5L19 7.5",
  clock: "M12 7v5l3.5 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17",
  dots: "M5.5 12h.01M12 12h.01M18.5 12h.01",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6",
  find: "M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12M15 15l5 5",
  grip: "M4 8h16M4 12h16M4 16h16",
  hidden:
    "M3 10c2.4 3 5.4 4.5 9 4.5s6.6-1.5 9-4.5M6 13l-1.6 2.4M12 14.5v3M18 13l1.6 2.4",
  layers: "M12 4l8.5 4.5L12 13 3.5 8.5zM4 13l8 4.2L20 13",
  music:
    "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
  pc: "M3.5 5h17v11h-17zM9 20h6",
  phone: "M8 3h8v18H8zM11 18h2",
  picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  play: "M8 5.5v13l10.5-6.5z",
  plus: "M12 5v14M5 12h14",
  text: "M5 6h14M12 6v13",
  undo: "M9 6L4.5 10.5 9 15M5 10.5h9a5 5 0 0 1 0 10h-3",
  x: "M6 6l12 12M18 6L6 18",
} as const;
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="k-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} strokeWidth={name === "dots" ? 4 : undefined} />
    </svg>
  );
}

type Text = { zh: string; en: string };
/** One line or more of text in both languages. */
export function Bilingual({
  label,
  value,
  onChange,
  long = false,
  required = false,
  hint,
}: {
  label: string;
  value: Text;
  onChange: (value: Text) => void;
  long?: boolean;
  required?: boolean;
  hint?: ReactNode;
}) {
  const id = useId();
  const field = (lang: "zh" | "en", name: string) => {
    const props = {
      id: id + lang,
      value: value[lang],
      lang: lang === "zh" ? "zh-Hant" : "en",
      autoComplete: "off",
      "aria-invalid": (required && !value[lang].trim()) || undefined,
      onChange: (
        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => onChange({ ...value, [lang]: event.target.value }),
    };
    return (
      <label htmlFor={id + lang}>
        <span>{name}</span>
        {long ? <textarea rows={3} {...props} /> : <input {...props} />}
      </label>
    );
  };
  return (
    <fieldset className="k-pair">
      <legend>{label}</legend>
      {field("zh", "中文")}
      {field("en", "英文")}
      {required && (!value.zh.trim() || !value.en.trim()) && (
        <p className="k-warn">中文和英文都要填，才會存起來。</p>
      )}
      {hint && <p className="k-hint">{hint}</p>}
    </fieldset>
  );
}
export function Field({
  label,
  hint,
  warn,
  children,
}: {
  label: string;
  hint?: ReactNode;
  warn?: ReactNode;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="k-field">
      <span>{label}</span>
      {children}
      {warn ? (
        <span className="k-warn">{warn}</span>
      ) : (
        hint && <span className="k-hint">{hint}</span>
      )}
    </label>
  );
}
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string, string?])[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  const tall = options.some((option) => option[2]);
  return (
    <fieldset className={tall ? "k-choice tall" : "k-choice"}>
      <legend>{label}</legend>
      <div>
        {options.map(([key, title, detail]) => (
          <label key={key}>
            <input
              type="radio"
              name={name}
              checked={value === key}
              onChange={() => onChange(key)}
            />
            <span>
              <b>{title}</b>
              {detail && <small>{detail}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
/** Two or three views to switch between. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, ReactNode])[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <fieldset className={`k-seg ${className}`}>
      <legend className="k-sr">{label}</legend>
      {options.map(([key, name]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {name}
        </button>
      ))}
    </fieldset>
  );
}
export function Switch({
  checked,
  onChange,
  children,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="k-switch"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <i aria-hidden="true" />
      <span>{children}</span>
    </button>
  );
}
/** A button that opens the file picker. */
export function FileButton({
  children,
  accept,
  multiple = false,
  disabled = false,
  className = "k-btn",
  onFiles,
}: {
  children: ReactNode;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  className?: string;
  onFiles: (files: File[]) => void;
}) {
  return (
    <label className={className} data-disabled={disabled || undefined}>
      {children}
      <input
        className="k-sr"
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

export type MenuItem =
  | { label: string; run: () => void; danger?: boolean; disabled?: string }
  | "-";
export function Menu({
  label,
  items,
  children = <Icon name="dots" />,
  className = "k-ib",
}: {
  label: string;
  items: MenuItem[];
  children?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    // The page frame swallows clicks, so losing focus closes it as well.
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("blur", away);
    };
  }, [open]);
  function keys(event: KeyboardEvent) {
    const list = [
      ...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []),
    ];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: (at + 1) % list.length,
      ArrowUp: (at - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
    }[event.key];
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.stopPropagation();
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    } else if (to !== undefined) {
      event.preventDefault();
      list[to]?.focus();
    }
  }
  return (
    <div className="k-menu" ref={root}>
      <button
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {children}
      </button>
      {open && (
        <div
          role="menu"
          id={id}
          aria-label={label}
          onKeyDown={keys}
          tabIndex={-1}
        >
          {items.map((item, i) =>
            item === "-" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed separators
              <hr key={i} />
            ) : (
              <button
                type="button"
                role="menuitem"
                key={item.label}
                className={item.danger ? "danger" : undefined}
                aria-disabled={item.disabled ? true : undefined}
                onClick={() => {
                  if (item.disabled) return;
                  setOpen(false);
                  root.current?.querySelector("button")?.focus();
                  item.run();
                }}
              >
                {item.label}
                {item.disabled && <small>{item.disabled}</small>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

// ---- Items of the four lists --------------------------------------------

/** Undo changes the draft synchronously. A stop only takes effect on save. */
export function playbackUndoNote(
  before: Track[],
  after: Track[],
  live: Site | null,
): string {
  const previous = new Map(before.map((track) => [track.id, track.playable]));
  const released = new Map(live?.home.tracks.map((track) => [track.id, track]));
  const notes = new Set<string>();
  for (const track of after) {
    const wasOn = previous.get(track.id);
    if (
      wasOn === undefined ||
      wasOn === track.playable ||
      track.source === "title"
    )
      continue;
    const shown = released.get(track.id);
    const playing = shown?.listed && shown.source !== "title" && shown.playable;
    if (track.playable) {
      if (playing)
        notes.add("訪客可能仍能播。若關閉已存好，復原後仍須發布，訪客才能播。");
      else if (!track.listed) notes.add("須放回網頁並發布，訪客才能播。");
      else notes.add("復原後仍須發布，訪客才能播。");
    } else if (playing) {
      notes.add(
        "還沒存好，訪客可能還能播。存好後立即阻擋新的播放請求，不用發布。已載入的部分可能繼續播。",
      );
    }
  }
  return [...notes].join("");
}

function playbackStatus(item: Item | undefined, live: Item | undefined) {
  if (
    !item ||
    !("playable" in item) ||
    item.source === "title" ||
    !live?.listed ||
    !("playable" in live) ||
    live.source === "title"
  )
    return null;
  if (!live.playable)
    return { text: item.playable ? "發布後才能播" : "已停播", inDetail: true };
  return item.playable ? null : { text: "未存好，可能仍可播", inDetail: false };
}

export type Seen = "live" | "draft" | "changed" | "withdrawn";
export const SEEN: Record<Seen, string> = {
  live: "訪客看得到",
  draft: "只有我看得到",
  changed: "訪客看到舊版",
  withdrawn: "下架了",
};
export function Chip({ seen }: { seen: Seen }) {
  return (
    <span className={`k-chip ${seen}`}>
      <Icon name={seen === "live" || seen === "changed" ? "eye" : "hidden"} />
      {SEEN[seen]}
    </span>
  );
}
const NOUN: Record<Collection, string> = {
  tracks: "這首歌",
  videos: "這支影片",
  projects: "這件作品",
  recognitions: "這一項",
};

/** State and actions of one row. All of them can be undone or are asked first. */
export function useItem<C extends Collection>(collection: C, id: string) {
  const { store, state, toast, ask, go } = useEditor();
  const unit = `${collection}:${id}`;
  const item = rows(state.site, collection).find((row) => row.id === id) as
    | Item<C>
    | undefined;
  const live = state.live
    ? (rows(state.live, collection).find((row) => row.id === id) as
        | Item<C>
        | undefined)
    : undefined;
  // A song's or project's own film is edited, released and removed with it.
  const units = [unit, ...films(item, live)];
  const changed = state.changes.some((change) => units.includes(change.id));
  const shown = !!live?.listed;
  const seen: Seen = shown
    ? changed
      ? "changed"
      : "live"
    : item?.listed
      ? "draft"
      : "withdrawn";
  const name = `「${item?.title.zh.trim() || "沒有名稱"}」`;
  const undo = () => {
    const label = store.undo();
    if (label) toast(`復原了：${label}。`);
  };
  /** Changes this item. Give typing in one field the same `key`. */
  const edit = (label: string, change: (item: Item<C>) => void, key?: string) =>
    store.edit(
      label,
      (site) => {
        const row = rows(site, collection).find((x) => x.id === id) as
          | Item<C>
          | undefined;
        if (row) change(row);
      },
      key && `${unit}:${key}`,
    );
  // Moving counts within what the page shows as one list.
  const group = (row: Item) =>
    "kind" in row ? row.kind : "placement" in row ? row.placement : "";
  const order = (rows(state.site, collection) as Item[])
    .filter((row) => item && group(row) === group(item))
    .map((row) => row.id);
  const uses =
    collection === "videos"
      ? state.site.home.tracks.filter((track) => track.videoId === id)
      : [];
  const api = {
    item,
    live,
    seen,
    playback: playbackStatus(item, live),
    changed,
    name,
    edit,
    /** Immediate: visitors stop seeing it now. The content stays in the draft. */
    async withdraw() {
      const back = state.publishedId;
      const error = await store.withdraw(collection, id);
      if (error) return toast(error);
      toast(`${name}下架了，訪客看不到。內容還在草稿裡。`, async () => {
        if (!back) return;
        const failed = await store.rollback(back);
        if (failed) return toast(failed);
        edit(`把${name}放回網頁`, (row) => {
          row.listed = true;
        });
        await store.flush();
        toast(`${name}放回去了，訪客看得到。`);
      });
    },
    relist() {
      edit(`把${name}放回網頁`, (row) => {
        row.listed = true;
      });
      toast(`${name}放回草稿了，發布後訪客才看得到。`, undo);
    },
    /** Drops the unpublished edits of this item. */
    revert() {
      store.edit(`把${name}改回訪客看到的`, (site) => {
        for (const id of units)
          Object.assign(
            site,
            choose(site, id, state.live && unitValue(state.live, id)),
          );
      });
      toast("改回來了，和訪客看到的一樣。", undo);
    },
    remove() {
      const run = () => {
        go({ name: collection });
        store.edit(`刪除${name}`, (site) => {
          Object.assign(site, choose(site, unit, undefined));
          // Its film has no other place to be found or removed.
          const used = new Set([
            ...site.software.projects.flatMap((row) => row.screenIds),
            ...site.home.tracks.map((row) => row.videoId),
          ]);
          site.home.videos = site.home.videos.filter(
            (row) =>
              row.placement === "home" ||
              !units.includes(`videos:${row.id}`) ||
              used.has(row.id),
          );
        });
        toast(`${name}刪掉了。`, undo);
      };
      ask({
        title: `要刪除${name}嗎？`,
        text: "只是暫時不想給人看，用下架就好。之前發布過的版本還找得回來。",
        yes: "刪除",
        run,
      });
    },
    async publish() {
      const back = state.publishedId;
      const error = await store.publish([unit]);
      if (error) return toast(error);
      toast(
        `${name}發布了，訪客看得到。`,
        back
          ? async () => {
              const failed = await store.rollback(back);
              toast(failed ?? "退回了，訪客看到的是上一版。修改還在草稿裡。");
            }
          : undefined,
      );
    },
    menu(options: { inside?: boolean } = {}): MenuItem[] {
      const at = order.indexOf(id);
      const move = (to: number, text: string): MenuItem => ({
        label: text,
        disabled:
          to < 0 || to >= order.length || to === at
            ? "已經在這裡了"
            : undefined,
        run: () => moveItem(to),
      });
      const items: MenuItem[] = options.inside
        ? []
        : [
            {
              label: "修改",
              run: () => go({ name: PANEL_OF[collection], id }),
            },
            move(at - 1, "往前一個"),
            move(at + 1, "往後一個"),
            move(0, "移到最前面"),
            move(order.length - 1, "移到最後面"),
            "-",
          ];
      if (changed && item?.listed)
        items.push({ label: `只發布${NOUN[collection]}`, run: api.publish });
      if (changed && live)
        items.push({ label: "不要這些修改", run: api.revert });
      if (shown)
        items.push({
          label: "下架，訪客馬上看不到",
          disabled: uses.length ? "有歌正在用這支影片" : undefined,
          run: api.withdraw,
        });
      else if (item && !item.listed)
        items.push({ label: "放回網頁", run: api.relist });
      if (!shown) items.push({ label: "刪除", danger: true, run: api.remove });
      return items;
    },
  };
  return api;
  function moveItem(to: number) {
    const next = order.filter((x) => x !== id);
    next.splice(to, 0, id);
    reorder(store, collection, refill(state.site, collection, next), name);
    toast(`${name}移到第 ${to + 1} 個，只有你看得到。`, undo);
  }
}
/** Units of the videos an item shows, in any of its versions. */
function films(...versions: (Item | undefined)[]) {
  return versions.flatMap((item) =>
    item
      ? "videoId" in item
        ? item.videoId
          ? [`videos:${item.videoId}`]
          : []
        : "screenIds" in item
          ? (item.screenIds as string[]).map((id) => `videos:${id}`)
          : []
      : [],
  );
}
export const PANEL_OF = {
  tracks: "track",
  videos: "video",
  projects: "project",
  recognitions: "recognition",
} as const;

/** The whole list with only the slots of these rows filled anew. */
function refill(site: Site, collection: Collection, order: string[]) {
  const queue = [...order];
  const moved = new Set(order);
  return (rows(site, collection) as Item[]).map((row) =>
    moved.has(row.id) ? (queue.shift() as string) : row.id,
  );
}
function reorder(
  store: ReturnType<typeof useEditor>["store"],
  collection: Collection,
  order: string[],
  name: string,
) {
  store.edit(`移動${name}`, (site) => {
    const place = new Map(order.map((id, i) => [id, i]));
    (rows(site, collection) as Item[]).sort(
      (a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0),
    );
  });
}

/**
 * A list that sorts by dragging the handle with a mouse or finger, by arrow
 * keys on the handle, and from each row's menu. `items` may be a filtered
 * part: the others keep their places.
 */
export function ItemList<C extends Collection>({
  collection,
  items,
  current,
  lead,
  detail,
  end,
}: {
  collection: C;
  items: Item<C>[];
  current?: string;
  lead?: (item: Item<C>) => ReactNode;
  detail?: (item: Item<C>) => ReactNode;
  end?: (item: Item<C>) => ReactNode;
}) {
  const { store, state, toast } = useEditor();
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(
    null,
  );
  const ids = drag?.order ?? items.map((item) => item.id);
  const byId = new Map(items.map((item) => [item.id, item]));

  function commit(id: string, order: string[]) {
    const all = refill(state.site, collection, order);
    const name = `「${byId.get(id)?.title.zh ?? ""}」`;
    reorder(store, collection, all, name);
    toast(`${name}移到第 ${order.indexOf(id) + 1} 個，只有你看得到。`, () => {
      const label = store.undo();
      if (label) toast(`復原了：${label}。`);
    });
  }
  function shift(id: string, to: number) {
    const order = ids.filter((x) => x !== id);
    order.splice(Math.max(0, Math.min(to, order.length)), 0, id);
    return order;
  }
  function start(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.focus();
    handle.setPointerCapture(event.pointerId);
    let order = items.map((item) => item.id);
    const first = order;
    setDrag({ id, order });
    const move = (e: globalThis.PointerEvent) => {
      const others = [
        ...(list.current?.querySelectorAll<HTMLElement>("li[data-id]") ?? []),
      ].filter((li) => li.dataset.id !== id);
      const box = list.current?.closest(".k-body");
      if (box) {
        const { top, bottom } = box.getBoundingClientRect();
        if (e.clientY < top + 48) box.scrollBy(0, -14);
        else if (e.clientY > bottom - 48) box.scrollBy(0, 14);
      }
      const to = others.filter((li) => {
        const { top, height } = li.getBoundingClientRect();
        return e.clientY > top + height / 2;
      }).length;
      const next = order.filter((x) => x !== id);
      next.splice(to, 0, id);
      if (next.some((x, i) => x !== order[i])) {
        order = next;
        setDrag({ id, order });
      }
    };
    const stop = (e: globalThis.PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      setDrag(null);
      if (e.type === "pointerup" && order.some((x, i) => x !== first[i]))
        commit(id, order);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }
  return (
    <ul className="k-rows" ref={list}>
      {ids.map((id, i) => {
        const item = byId.get(id);
        return item ? (
          <Row
            key={id}
            collection={collection}
            item={item}
            current={current === id}
            lifted={drag?.id === id}
            place={`第 ${i + 1} 個，共 ${ids.length} 個`}
            onGrab={(event) => start(event, id)}
            onShift={(by) => {
              const to = i + by;
              if (to >= 0 && to < ids.length) commit(id, shift(id, to));
            }}
            lead={lead?.(item)}
            detail={detail?.(item)}
            end={end?.(item)}
          />
        ) : null;
      })}
    </ul>
  );
}
function Row<C extends Collection>({
  collection,
  item,
  current,
  lifted,
  place,
  onGrab,
  onShift,
  lead,
  detail,
  end,
}: {
  collection: C;
  item: Item<C>;
  current: boolean;
  lifted: boolean;
  place: string;
  onGrab: (event: PointerEvent<HTMLButtonElement>) => void;
  onShift: (by: number) => void;
  lead: ReactNode;
  detail: ReactNode;
  end: ReactNode;
}) {
  const { go } = useEditor();
  const { seen, playback, menu } = useItem(collection, item.id);
  const title = item.title.zh || "沒有名稱";
  return (
    <li
      data-id={item.id}
      className={[current && "current", lifted && "lift"]
        .filter(Boolean)
        .join(" ")}
    >
      <button
        type="button"
        className="k-ib handle"
        aria-label={`移動「${title}」，${place}。按上下鍵移動`}
        onPointerDown={onGrab}
        onKeyDown={(event) => {
          const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
          if (by) {
            event.preventDefault();
            onShift(by);
          }
        }}
      >
        <Icon name="grip" />
      </button>
      {lead}
      <button
        type="button"
        className="k-row"
        aria-current={current || undefined}
        onClick={() => go({ name: PANEL_OF[collection], id: item.id })}
      >
        <b>{title}</b>
        <small>
          {detail && <span>{detail}</span>}
          {/* TracksPanel already labels stopped and reopened songs. */}
          {!playback ? (
            <Chip seen={seen} />
          ) : (
            !playback.inDetail && <span>{playback.text}</span>
          )}
        </small>
      </button>
      {end}
      <Menu label={`「${title}」的更多動作`} items={menu()} />
    </li>
  );
}
/** Foot of an item panel: who sees it, more actions, publish this one. */
export function ItemFoot({
  collection,
  id,
}: {
  collection: Collection;
  id: string;
}) {
  const { state } = useEditor();
  const { item, seen, playback, changed, menu, publish } = useItem(
    collection,
    id,
  );
  if (!item) return null;
  const missing = state.incomplete.includes(`${collection}:${id}`);
  return (
    <footer className="k-foot">
      <div>
        {playback ? (
          <small className="k-warn">{playback.text}</small>
        ) : (
          <Chip seen={seen} />
        )}
        {missing && (
          <small className="k-warn">還有欄位沒填好，先不會存。</small>
        )}
      </div>
      <Menu label="更多動作" items={menu({ inside: true })} />
      <button
        type="button"
        className="k-btn main"
        disabled={!changed || !item.listed || missing || state.busy}
        onClick={publish}
      >
        發布
      </button>
    </footer>
  );
}
export const newId = () => crypto.randomUUID();
export const pageOf = (collection: Collection) => COLLECTIONS[collection];
