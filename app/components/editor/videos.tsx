import { type ReactNode, useState, useSyncExternalStore } from "react";
import { acceptAttribute } from "../../lib/cms/media/signatures";
import type { Site, Track } from "../../lib/deck/schema";
import type { Item } from "../../lib/deck/site";
import type { Job } from "../deck/lossless";
import { useEditor } from "./context";
import type { Uploaded } from "./files";
import type { EditorStore } from "./store";
import {
  Bilingual,
  Choice,
  Field,
  FileButton,
  Icon,
  ItemFoot,
  ItemList,
  newId,
  useItem,
} from "./ui";

type Clip = Item<"videos">;
const picture = (id: string) =>
  `/api/studio/deck/picture/${encodeURIComponent(id)}`;

// ---- Work that outlives its panel ----------------------------------------

export class Kept<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private value: T) {}
  get = () => this.value;
  set = (change: Partial<T>) => {
    this.value = { ...this.value, ...change };
    for (const listener of this.listeners) listener();
  };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}
const shelves = new WeakMap<EditorStore, Map<string, unknown>>();
/** State that stays while the drawer shows another panel, e.g. an upload. */
export function useKept<T extends object>(key: string, first: T) {
  const { store } = useEditor();
  const shelf = shelves.get(store) ?? new Map<string, unknown>();
  shelves.set(store, shelf);
  const cell = (shelf.get(key) as Kept<T> | undefined) ?? new Kept(first);
  shelf.set(key, cell);
  return [useSyncExternalStore(cell.subscribe, cell.get, cell.get), cell] as [
    T,
    Kept<T>,
  ];
}

const held = new Set<string>();
const warn = (event: Event) => event.preventDefault();
/** Asks before the tab closes while `key` still has something to lose. */
export function holdPage(key: string, on: boolean) {
  if (on) held.add(key);
  else held.delete(key);
  if (held.size) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
}

/** Takes back the last action and says which one it was. */
export function useUndo(after = "") {
  const { store, toast } = useEditor();
  return () => {
    const label = store.undo();
    if (label) toast(`復原了：${label}。${after}`);
  };
}

/** One file: what is there now, replace, remove, and retry after a failure. */
export const converting = (done: number) =>
  `正在轉成較小的檔… ${Math.floor(done * 100)}%`;
export function FileSlot<R>({
  slot,
  title,
  note,
  has,
  accept,
  send,
  done,
  remove,
  children,
}: {
  /** Unique per place, so the upload is found again after leaving. */
  slot: string;
  title: string;
  note?: ReactNode;
  has: boolean;
  accept: string;
  send: (file: File, job: Job) => Promise<R>;
  /** May run after the panel closed. */
  done: (result: R) => void;
  remove?: () => void;
  children?: ReactNode;
}) {
  const { toast } = useEditor();
  const [job, cell] = useKept<{
    busy: boolean;
    error: string;
    file: File | null;
    /** How much of a conversion is done, while there is one. */
    converted: number | null;
    stop: (() => void) | null;
  }>(`upload:${slot}`, {
    busy: false,
    error: "",
    file: null,
    converted: null,
    stop: null,
  });
  async function run(file: File) {
    if (cell.get().busy) return;
    const controller = new AbortController();
    const stop = () => controller.abort();
    cell.set({ busy: true, error: "", file, stop });
    holdPage(slot, true);
    let result: R;
    try {
      result = await send(file, {
        signal: controller.signal,
        progress: (converted) => cell.set({ converted }),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "請再試一次。";
      cell.set({ busy: false, error: reason });
      toast(`${title}沒有換。${reason}`);
      return;
    } finally {
      holdPage(slot, false);
    }
    cell.set({ busy: false, file: null });
    done(result);
  }
  const { busy, error, file, converted, stop } = job;
  const which = <span className="k-sr">：{title}</span>;
  return (
    <div className="k-m-file">
      {children}
      <div>
        <b>{title}</b>
        <span role="status">
          {converted !== null ? converting(converted) : busy ? "正在傳…" : note}
        </span>
        {error && <span className="k-warn">{error}</span>}
      </div>
      {converted !== null && stop && (
        <button type="button" className="k-btn" onClick={stop}>
          取消轉檔{which}
        </button>
      )}
      {error && file && (
        <button type="button" className="k-btn" onClick={() => run(file)}>
          再試一次{which}
        </button>
      )}
      {has && remove && (
        <button
          type="button"
          className="k-btn"
          disabled={busy}
          onClick={remove}
        >
          拿掉{which}
        </button>
      )}
      <FileButton
        accept={accept}
        disabled={busy}
        onFiles={([picked]) => run(picked)}
      >
        {has ? "換檔案" : "選檔案"}
        {which}
      </FileButton>
    </div>
  );
}

// ---- Time ----------------------------------------------------------------

/** `1:05`, `1:05.5`. */
export function showTime(seconds: number) {
  const tenths = Math.round(seconds * 10);
  const rest = (tenths % 600) / 10;
  return `${Math.floor(tenths / 600)}:${rest < 10 ? "0" : ""}${rest}`;
}
/** Seconds, undefined for an empty field, null for something else. */
export function readTime(text: string): number | undefined | null {
  const clean = text.trim().replaceAll("：", ":");
  if (!clean) return undefined;
  if (!/^\d{1,5}(:[0-5]?\d){0,2}(\.\d+)?$/.test(clean)) return null;
  return clean.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
/** A time to type or, with `now`, to take from the player. */
export function Time({
  label,
  hint,
  value,
  check,
  now,
  onChange,
  children,
}: {
  label: string;
  hint?: string;
  value: number | undefined;
  /** Says why a time cannot be used. Such a time is not stored. */
  check?: (seconds: number) => string | undefined;
  now?: number;
  onChange: (seconds: number | undefined) => void;
  children?: ReactNode;
}) {
  const [text, setText] = useState<string | null>(null);
  const problem = (input: string) => {
    const seconds = readTime(input);
    if (seconds === null) return "請填像 1:05 這樣的時間。";
    return seconds === undefined ? undefined : check?.(seconds);
  };
  const wrong = text === null ? undefined : problem(text);
  function type(input: string, keep: boolean) {
    const bad = problem(input);
    setText(keep || bad ? input : null);
    if (!bad) onChange(readTime(input) ?? undefined);
  }
  return (
    <div className="k-m-time">
      <Field label={label} hint={hint} warn={wrong}>
        <input
          value={text ?? (value === undefined ? "" : showTime(value))}
          placeholder="0:00"
          autoComplete="off"
          aria-invalid={!!wrong || undefined}
          onChange={(event) => type(event.target.value, true)}
          onBlur={() => !wrong && setText(null)}
        />
      </Field>
      {now !== undefined && (
        <button
          type="button"
          className="k-btn"
          onClick={() => type(showTime(now), false)}
        >
          用現在的位置<span className="k-sr">：{label}</span>
        </button>
      )}
      {children}
    </div>
  );
}

// ---- Links ---------------------------------------------------------------

export type Found = { source: "youtube" | "instagram"; sourceId: string };
const SITES = {
  youtube: "YouTube",
  instagram: "Instagram",
  file: "自己的檔案",
} as const;
const OTHERS: [RegExp, string][] = [
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)(facebook\.com|fb\.watch)$/, "Facebook"],
  [/(^|\.)vimeo\.com$/, "Vimeo"],
  [/(^|\.)(bilibili\.com|b23\.tv)$/, "Bilibili"],
  [/^(drive|docs)\.google\.com$/, "Google 雲端硬碟"],
  [/(^|\.)(x|twitter)\.com$/, "X"],
  [/(^|\.)threads\.(net|com)$/, "Threads"],
  [/(^|\.)dropbox\.com$/, "Dropbox"],
];
const COPY = "點進那支影片，再複製連結。";
/** Keeps only the platform and its video id. Null for an empty field. */
export function readLink(
  raw: string,
  youtubeOnly = false,
): Found | { problem: string } | null {
  const text = (raw.match(/src="([^"]+)"/)?.[1] ?? raw).trim();
  if (!text) return null;
  let url: URL | null = null;
  try {
    url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
  } catch {}
  if (!url?.hostname.includes(".") || /\s/.test(text))
    return {
      problem: "這不是網址。到影片頁面按「分享」，再按「複製連結」。",
    };
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
    const id =
      host === "youtu.be"
        ? parts[0]
        : parts[0] === "watch"
          ? url.searchParams.get("v")
          : /^(shorts|embed|live|v)$/.test(parts[0] ?? "")
            ? parts[1]
            : null;
    if (id && /^[\w-]{11}$/.test(id))
      return { source: "youtube", sourceId: id };
    if (parts[0] === "playlist") return { problem: `這是播放清單。請${COPY}` };
    if (/^(@.*|c|channel|user)$/.test(parts[0] ?? ""))
      return { problem: `這是頻道頁。請${COPY}` };
    return { problem: "連結裡找不到影片，可能沒有複製完整。" };
  }
  if (host === "instagram.com" || host === "instagr.am") {
    if (youtubeOnly)
      return { problem: "這是 Instagram 的影片。這裡只能放 YouTube 影片。" };
    const at = parts.findIndex((part) => /^(p|reels?|tv)$/.test(part));
    const id = at < 0 ? null : parts[at + 1];
    if (id && /^[\w-]{5,96}$/.test(id))
      return { source: "instagram", sourceId: id };
    return {
      problem:
        parts[0] === "stories"
          ? "限時動態一天後就會消失。請先發成貼文或 Reels。"
          : `這是 Instagram 的個人頁。請${COPY}`,
    };
  }
  const other = OTHERS.find(([pattern]) => pattern.test(url.hostname))?.[1];
  return {
    problem: `${other ? `${other} 的` : "這個網站的"}影片不能放。請傳到 YouTube${youtubeOnly ? "" : " 或 Instagram"}，再貼那邊的連結。`,
  };
}
const address = ({ source, sourceId }: Found) =>
  source === "youtube"
    ? `https://www.youtube.com/watch?v=${sourceId}`
    : `https://www.instagram.com/p/${sourceId}/`;

export function LinkField({
  value,
  youtubeOnly = false,
  onFound,
}: {
  value: Found | null;
  youtubeOnly?: boolean;
  onFound: (found: Found) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const read = text === null ? null : readLink(text, youtubeOnly);
  const problem = read && "problem" in read ? read.problem : "";
  return (
    <div className="k-m-link">
      <Field
        label="影片連結"
        hint={
          value
            ? `${SITES[value.source]} 影片`
            : "到影片頁面按「分享」，再按「複製連結」。"
        }
        warn={problem && value ? `${problem}現在還是原本那支。` : problem}
      >
        <input
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder={
            youtubeOnly
              ? "貼上 YouTube 的連結"
              : "貼上 YouTube 或 Instagram 的連結"
          }
          value={text ?? (value ? address(value) : "")}
          aria-invalid={!!problem || undefined}
          onChange={(event) => {
            setText(event.target.value);
            const found = readLink(event.target.value, youtubeOnly);
            if (
              found &&
              "source" in found &&
              (found.source !== value?.source ||
                found.sourceId !== value.sourceId)
            )
              onFound(found);
          }}
          onBlur={() => !problem && setText(null)}
        />
      </Field>
      {value && (
        <a
          className="k-btn"
          href={address(value)}
          target="_blank"
          rel="noreferrer"
        >
          在新分頁看 ↗
        </a>
      )}
      <p className="k-hint">只放自己頻道的影片。</p>
    </div>
  );
}

// ---- One video -----------------------------------------------------------

type Extra = Pick<Clip, "source" | "coverId" | "embed" | "durationMs">;
/** Cover, length and where it plays. */
export function VideoExtras({
  slot,
  video,
  onChange,
}: {
  slot: string;
  video: Extra;
  /** `what` names the field for Undo. */
  onChange: (what: string, change: Partial<Extra>, key?: string) => void;
}) {
  const { files } = useEditor();
  const { source, coverId, embed, durationMs } = video;
  return (
    <>
      <FileSlot
        slot={`${slot}:cover`}
        title="封面"
        note={coverId ? "" : "沒有封面"}
        has={!!coverId}
        accept={acceptAttribute("image")}
        send={files.picture}
        done={({ id }) => onChange("封面", { coverId: id })}
        remove={() => onChange("封面", { coverId: null })}
      >
        {coverId && (
          <img className="k-m-thumb" src={picture(coverId)} alt="目前的封面" />
        )}
      </FileSlot>
      {source !== "file" && (
        <>
          <Time
            label="影片長度"
            hint="選填，例如 3:27"
            value={durationMs && durationMs / 1000}
            check={(seconds) => (seconds > 0 ? undefined : "長度要大於 0。")}
            onChange={(seconds) =>
              onChange(
                "影片長度",
                { durationMs: seconds && Math.round(seconds * 1000) },
                "length",
              )
            }
          />
          <Choice
            label="訪客點了之後"
            value={embed ? "in" : "out"}
            options={[
              ["in", "在網頁裡播", "訪客同意後才播"],
              ["out", "到原本的網站看", `打開 ${SITES[source]}`],
            ]}
            onChange={(to) => onChange("播放方式", { embed: to === "in" })}
          />
        </>
      )}
    </>
  );
}

/** The platform video that belongs to this song alone, if it has one. */
export function ownVideo(site: Site, track: Track): Clip | undefined {
  return site.home.videos.find(
    (video) =>
      video.id === track.videoId &&
      video.placement === "track" &&
      site.home.tracks.every((t) => t === track || t.videoId !== video.id),
  );
}
/** Points a song at a video of its own. Call inside `store.edit`. */
export function linkVideo(site: Site, track: Track, found: Found) {
  const own = ownVideo(site, track);
  // A cover or length of another video would be wrong.
  const fresh = {
    ...found,
    title: { ...track.title },
    listed: true,
    embed: true,
    coverId: null,
    durationMs: undefined,
  };
  if (own) Object.assign(own, fresh);
  else {
    const video: Clip = { id: newId(), placement: "track", ...fresh };
    site.home.videos.push(video);
    track.videoId = video.id;
  }
}

// ---- Panels --------------------------------------------------------------

function about(video: Clip) {
  return [
    SITES[video.source],
    video.durationMs && showTime(Math.floor(video.durationMs / 1000)),
    !video.embed && "另開網站",
  ]
    .filter(Boolean)
    .join("，");
}
export function VideosPanel() {
  const { state, go } = useEditor();
  const items = state.site.home.videos.filter((v) => v.placement === "home");
  return (
    <div className="k-body">
      <div className="k-m-tools">
        <button
          type="button"
          className="k-btn add"
          onClick={() => go({ name: "video" })}
        >
          <Icon name="plus" />
          加影片
        </button>
      </div>
      {items.length ? (
        <ItemList
          collection="videos"
          items={items}
          lead={(video) => (
            <span className="k-m-thumb" aria-hidden="true">
              {video.coverId ? (
                <img src={picture(video.coverId)} alt="" loading="lazy" />
              ) : (
                <Icon name="play" />
              )}
            </span>
          )}
          detail={about}
        />
      ) : (
        <p className="k-hint">還沒有影片。</p>
      )}
    </div>
  );
}
export function VideoPanel({ id }: { id?: string }) {
  return id ? <EditVideo key={id} id={id} /> : <AddVideo />;
}

type How = "link" | "file";
function Source({ how, onChange }: { how: How; onChange: (how: How) => void }) {
  return (
    <Choice
      label="影片來源"
      value={how}
      options={[
        ["link", "貼連結"],
        ["file", "自己的影片檔"],
      ]}
      onChange={onChange}
    />
  );
}
const length = (durationMs?: number) =>
  durationMs
    ? showTime(Math.floor(durationMs / 1000))
    : "MP4 或 WebM，最大 95 MB";
const isLink = (video: Clip): Found | null =>
  video.source === "file"
    ? null
    : { source: video.source, sourceId: video.sourceId };

/** The same video, if the list already has it. */
function Twin({ found, id }: { found: Found | null; id?: string }) {
  const { state, go } = useEditor();
  const twin = findTwin(state.site, found, id);
  if (!twin) return null;
  return (
    <p className="k-m-note" role="status">
      <span>這支已經在清單裡了。</span>
      <button
        type="button"
        className="k-btn"
        onClick={() => go({ name: "video", id: twin.id })}
      >
        看那一支
      </button>
    </p>
  );
}
function findTwin(site: Site, found: Found | null, id?: string) {
  return (
    found &&
    site.home.videos.find(
      (video) =>
        video.id !== id &&
        video.placement === "home" &&
        video.source === found.source &&
        video.sourceId === found.sourceId,
    )
  );
}

function EditVideo({ id }: { id: string }) {
  const { state, store, files, go, toast } = useEditor();
  const undo = useUndo();
  const { item, name, edit } = useItem("videos", id);
  const [how, setHow] = useState<How>(
    item?.source === "file" ? "file" : "link",
  );
  if (!item)
    return (
      <div className="k-body">
        <p>找不到這支影片，可能已經刪除。</p>
        <button
          type="button"
          className="k-btn"
          onClick={() => go({ name: "videos" })}
        >
          回到影片清單
        </button>
      </div>
    );
  const song =
    item.placement === "track" &&
    state.site.home.tracks.find((track) => track.videoId === id);
  if (song)
    return (
      <div className="k-body">
        <p>這支影片在「{song.title.zh}」裡修改。</p>
        <button
          type="button"
          className="k-btn"
          onClick={() => go({ name: "track", id: song.id })}
        >
          打開那首歌
        </button>
      </div>
    );
  const link = isLink(item);
  function swap(change: Partial<Clip>, lost: boolean) {
    // An upload can finish after the video was deleted.
    if (!store.getState().site.home.videos.some((video) => video.id === id))
      return;
    edit(`換${name}的影片`, (video) => {
      Object.assign(video, change);
    });
    toast(`換好了，只有你看得到。${lost ? "封面要重新放。" : ""}`, undo);
  }
  return (
    <>
      <div className="k-body">
        <Bilingual
          label="標題"
          required
          value={item.title}
          onChange={(title) =>
            edit(
              `改${name}的標題`,
              (video) => {
                video.title = title;
              },
              "title",
            )
          }
        />
        <Source how={how} onChange={setHow} />
        {how === "link" ? (
          <>
            <LinkField
              value={link}
              onFound={(found) =>
                swap(
                  {
                    ...found,
                    embed: true,
                    coverId: null,
                    durationMs: undefined,
                  },
                  !!item.coverId,
                )
              }
            />
            <Twin found={link} id={id} />
          </>
        ) : (
          <FileSlot
            slot={`video:${id}`}
            title="影片檔"
            note={length(link ? undefined : item.durationMs)}
            has={!link}
            accept={acceptAttribute("video")}
            send={files.video}
            done={(file) =>
              swap(
                {
                  source: "file",
                  sourceId: file.id,
                  durationMs: file.durationMs,
                  embed: true,
                },
                false,
              )
            }
          />
        )}
        {(how === "file") === !link && (
          <VideoExtras
            slot={`video:${id}`}
            video={item}
            onChange={(what, change, key) =>
              edit(
                `改${name}的${what}`,
                (video) => {
                  Object.assign(video, change);
                },
                key,
              )
            }
          />
        )}
      </div>
      <ItemFoot collection="videos" id={id} />
    </>
  );
}

const BLANK = {
  how: "link" as How,
  link: null as Found | null,
  file: null as Uploaded | null,
  title: { zh: "", en: "" },
  coverId: null as string | null,
  embed: true,
  durationMs: undefined as number | undefined,
  top: true,
};
function AddVideo() {
  const { state, store, files, go, toast } = useEditor();
  const undo = useUndo();
  const [form, cell] = useKept("add-video", BLANK);
  const { how, link, file, title, coverId, embed, durationMs, top } = form;
  const chosen = how === "file" ? file : link;
  const missing = !chosen
    ? "還沒有影片"
    : how === "link" && findTwin(state.site, link)
      ? "這支已經在清單裡了"
      : title.zh.trim()
        ? ""
        : "還沒有標題";
  function add() {
    if (missing) return;
    const zh = title.zh.trim();
    const base = {
      id: newId(),
      title: { zh, en: title.en.trim() || zh },
      listed: true,
      placement: "home" as const,
      coverId,
    };
    let video: Clip;
    if (how === "file" && file)
      video = {
        ...base,
        source: "file",
        sourceId: file.id,
        embed: true,
        durationMs: file.durationMs,
      };
    else if (link) video = { ...base, ...link, embed, durationMs };
    else return;
    store.edit(`加入影片「${zh}」`, ({ home: { videos } }) => {
      const first = videos.findIndex((v) => v.placement === "home");
      videos.splice(top && first >= 0 ? first : videos.length, 0, video);
    });
    cell.set(BLANK);
    go({ name: "video", id: video.id });
    toast(`「${zh}」加好了，只有你看得到。`, undo);
  }
  return (
    <>
      <div className="k-body">
        <Source how={how} onChange={(to) => cell.set({ how: to })} />
        {how === "link" ? (
          <>
            <LinkField
              value={link}
              onFound={(found) => cell.set({ link: found })}
            />
            <Twin found={link} />
          </>
        ) : (
          <FileSlot
            slot="add-video"
            title="影片檔"
            note={length(file?.durationMs)}
            has={!!file}
            accept={acceptAttribute("video")}
            send={files.video}
            done={(uploaded) => {
              cell.set({ file: uploaded });
              toast("影片傳好了，還沒加進清單。");
            }}
          />
        )}
        {chosen && (
          <>
            <Bilingual
              label="標題"
              hint="英文空著就用中文。"
              value={title}
              onChange={(next) => cell.set({ title: next })}
            />
            <VideoExtras
              slot="add-video"
              video={{
                source: how === "file" ? "file" : (link?.source ?? "youtube"),
                coverId,
                embed,
                durationMs,
              }}
              onChange={(_, change) => cell.set(change)}
            />
            <Choice
              label="排在"
              value={top ? "top" : "end"}
              options={[
                ["top", "第一個"],
                ["end", "最後一個"],
              ]}
              onChange={(to) => cell.set({ top: to === "top" })}
            />
          </>
        )}
      </div>
      <footer className="k-foot">
        <div role="status">{missing}</div>
        <button
          type="button"
          className="k-btn add"
          disabled={!!missing}
          onClick={add}
        >
          加進草稿
        </button>
      </footer>
    </>
  );
}
