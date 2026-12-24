import { useEffect, useRef } from "react";
import { acceptAttribute } from "../../lib/cms/media/signatures";
import { type Track, TrackSchema } from "../../lib/deck/schema";
import type { Job } from "../deck/lossless";
import { useEditor } from "./context";
import type { Uploaded } from "./files";
import { Bilingual, Choice, Field, FileButton, Icon, newId } from "./ui";
import {
  converting,
  type Found,
  holdPage,
  LinkField,
  linkVideo,
  useKept,
  useUndo,
} from "./videos";

export const CATEGORIES = [
  ["original", "原創"],
  ["mix", "混音"],
  ["transition", "歌曲銜接"],
] as const;
export type Category = (typeof CATEGORIES)[number][0];
/** Older drafts hold other names for the same three. */
export function categoryOf({ category }: Pick<Track, "category">): string {
  return (
    { orig: "original", join: "transition", vocal: "mix", "": "mix" }[
      category
    ] ?? category
  );
}
export const PLACES = [
  ["file", "自己的檔案", "只放原創，或已經取得授權的歌"],
  ["title", "只列曲名", "還沒有影片的混音、歌曲銜接"],
  ["youtube", "我的 YouTube 影片", "貼自己頻道的連結，在頁面裡播"],
] as const;
export function Rights() {
  return (
    <p className="k-m-note">
      放上來之前先確認：這首歌的詞曲和錄音，你都有權利公開播放。
    </p>
  );
}

// ---- File names ----------------------------------------------------------

const BEFORE =
  /[\s_\-（([]*(?:處理前|混音前|未混音|未處理|原始人聲|原始|(?<![a-z])(?:before|no[\s_-]?mix|unmixed|raw|dry))[\s)）\]]*$/i;
const ENDING =
  /[\s_\-（([]+(?:完成版?|成品|混音後|處理後|after|final|master(?:ed)?|mix(?:ed)?|v\d+|\d{2,3}k(?:bps)?)[\s)）\]]*$/i;
/** A title from a file name: no number, version words or "name - " in front. */
export function songName(filename: string) {
  const full = filename.replace(/\.[a-z0-9]{2,4}$/i, "").normalize("NFC");
  let text = full.replace(BEFORE, "");
  const before = text !== full && !!text.trim();
  for (let i = 0; i < 4 && ENDING.test(text); i++)
    text = text.replace(ENDING, "");
  text = text.replace(/^\d{1,2}[\s._\-、]+(?=\S)/, "").replaceAll("_", " ");
  const parts = text.split(/\s+[-–—]\s+/);
  if (parts.length > 1) text = parts.slice(1).join(" - ");
  text = text.replace(/\s+/g, " ").trim();
  return { title: (text || full).slice(0, 200), before };
}

export type Row = {
  id: string;
  title: string;
  category: Category | "";
  after: File;
  before?: File;
  /** Named like a before file, without a finished one of the same name. */
  lone?: boolean;
  error?: string;
};
/** Adds picked files, joining `X 處理前` with `X` whichever came first. */
export function pairFiles(rows: readonly Row[], files: readonly File[]): Row[] {
  const next = rows.map((row) => ({ ...row }));
  const named = files.map((file) => ({ file, ...songName(file.name) }));
  const match = (title: string, wanted: (row: Row) => boolean) =>
    next.find(
      (row) =>
        wanted(row) && row.title.trim().toLowerCase() === title.toLowerCase(),
    );
  for (const { file, title, before } of named) {
    if (before) continue;
    const lone = match(title, (row) => !!row.lone && !row.before);
    if (lone) {
      lone.before = lone.after;
      lone.after = file;
      lone.lone = false;
      lone.error = undefined;
    } else next.push({ id: newId(), title, category: "", after: file });
  }
  for (const { file, title, before } of named) {
    if (!before) continue;
    const row = match(title, (r) => !r.before && !r.lone);
    if (row) row.before = file;
    else
      next.push({
        id: newId(),
        title,
        category: "",
        after: file,
        lone: true,
      });
  }
  return next;
}

/** Puts new songs first or last within their own category. */
export function place(tracks: Track[], added: Track[], top: boolean) {
  const mine = new Set(added);
  for (const track of added) {
    const same = (other: Track) => categoryOf(other) === categoryOf(track);
    const at = top
      ? tracks.findIndex((other) => same(other) && !mine.has(other))
      : tracks.map(same).lastIndexOf(true) + 1 || -1;
    tracks.splice(at < 0 ? tracks.length : at, 0, track);
  }
}

// ---- Panel ---------------------------------------------------------------

type Form = {
  how: Track["source"];
  /** Empty until chosen. "each" lets every file have its own. */
  category: Category | "each" | "";
  top: boolean;
  names: string;
  link: Found | null;
  title: { zh: string; en: string };
  rows: Row[];
  /** The file row being sent, while uploading. */
  sending: string | null;
  /** How much of that row's current file is converted, while it is. */
  converted: number | null;
};
const BLANK: Form = {
  how: "file",
  category: "",
  top: false,
  names: "",
  link: null,
  title: { zh: "", en: "" },
  rows: [],
  sending: null,
  converted: null,
};
/** Stops the file being converted; the rows stay for another try. */
let stopping: AbortController | null = null;
const HOLD = "add-tracks";
const MOST = 500;
/** Files the server already has, so a retry never sends one twice. */
const sent = new WeakMap<File, Uploaded & { pair: File[] }>();
const versions = (row: Row) =>
  row.before ? [row.after, row.before] : [row.after];
/** Not one that was turned down for a version that is no longer with it. */
function usable(file: File, pair: File[]) {
  const done = sent.get(file);
  const same =
    done?.pair.length === pair.length &&
    pair.every((other) => done.pair.includes(other));
  return done && (!done.held || same) ? done : undefined;
}
const ready = (row: Row) =>
  versions(row).every((file) => usable(file, versions(row)));

/** The unfinished form. It stays when the drawer shows something else. */
export function useAdding() {
  return useKept<Form>("add-tracks", BLANK);
}
const lines = (names: string) =>
  names
    .split("\n")
    .map((line) => line.trim().slice(0, 200))
    .filter(Boolean);
/** The category each new song gets. */
function chosen({ how, category }: Form, row?: Row): Category | "" {
  if (category === "each") {
    if (row) return row.category;
  } else if (category) return category;
  return how === "title" ? "mix" : how === "youtube" ? "original" : "";
}
function problem(form: Form, present: number): string {
  const { how, names, link, title, rows } = form;
  const count =
    how === "title" ? lines(names).length : how === "file" ? rows.length : 1;
  if (present + count > MOST) return `最多放 ${MOST} 首`;
  if (how === "title") return count ? "" : "還沒有曲名";
  if (how === "youtube")
    return !link ? "還沒有影片連結" : title.zh.trim() ? "" : "還沒有曲名";
  if (!count) return "還沒有檔案";
  const unnamed = rows.filter((row) => !row.title.trim()).length;
  if (unnamed) return `${unnamed} 首沒有曲名`;
  const unsorted = rows.filter((row) => !chosen(form, row)).length;
  return unsorted ? `${unsorted} 首沒選分類` : "";
}

export function AddTracksPanel() {
  const { state, store, files, go, toast } = useEditor();
  const undo = useUndo();
  const [form, cell] = useAdding();
  const { how, category, top, names, link, title, rows, sending, converted } =
    form;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  function setRows(next: Row[]) {
    cell.set({ rows: next });
    holdPage(HOLD, next.length > 0);
  }
  function patch(id: string, change: Partial<Row>) {
    setRows(
      cell
        .get()
        .rows.map((row) => (row.id === id ? { ...row, ...change } : row)),
    );
  }
  function split(row: Row) {
    if (!row.before) return;
    const own: Row = {
      id: newId(),
      title: row.title,
      category: row.category,
      after: row.before,
      lone: true,
    };
    setRows(
      cell
        .get()
        .rows.flatMap((r) =>
          r.id === row.id ? [{ ...r, before: undefined }, own] : [r],
        ),
    );
  }

  /** Everything in one step. `found` makes it a song with a video. */
  function commit(tracks: Track[], found?: Found) {
    const label =
      tracks.length === 1
        ? `「${tracks[0].title.zh}」`
        : ` ${tracks.length} 首歌`;
    store.edit(`加入${label}`, (site) => {
      place(site.home.tracks, tracks, cell.get().top);
      if (found) for (const track of tracks) linkVideo(site, track, found);
    });
    // Whoever moved on to another panel stays there.
    if (here.current)
      go(
        tracks.length === 1
          ? { name: "track", id: tracks[0].id }
          : { name: "tracks" },
      );
    toast(`${label.trim()}加好了，只有你看得到。`, undo);
  }
  function commitRows(list: Row[]) {
    const now = cell.get();
    const tracks = list.map((row) => {
      const zh = row.title.trim();
      const kind = chosen(now, row) || "mix";
      return TrackSchema.parse({
        id: row.id,
        title: { zh, en: zh },
        category: kind,
        source: "file",
        afterId: sent.get(row.after)?.id,
        beforeId: (row.before && sent.get(row.before)?.id) ?? null,
        comparison: !row.before
          ? "none"
          : kind === "transition"
            ? "transition"
            : "mix",
      });
    });
    commit(tracks);
    setRows(now.rows.filter((row) => !list.includes(row)));
  }
  async function upload() {
    if (cell.get().sending) return;
    setRows(cell.get().rows.map((row) => ({ ...row, error: undefined })));
    let failed = 0;
    const controller = new AbortController();
    stopping = controller;
    for (const { id } of cell.get().rows) {
      if (controller.signal.aborted) break;
      cell.set({ sending: id });
      const row = cell.get().rows.find((r) => r.id === id);
      const pair = row ? versions(row) : [];
      const role = (file: File) => (file === row?.after ? "完成版" : "處理前");
      let ceiling: Job["ceiling"];
      for (const file of pair) {
        if (usable(file, pair)) continue;
        try {
          // Both versions have to end up equally loud: agree on it first.
          // One at a time, as each decodes a whole song into memory.
          if (pair.length > 1 && !ceiling)
            for (const other of pair) {
              const lufs = await files.room(other);
              if (!ceiling || lufs < ceiling.lufs)
                ceiling = { name: role(other), lufs };
            }
          sent.set(file, {
            ...(await files.audio(file, {
              signal: controller.signal,
              progress: (done) => cell.set({ converted: done }),
              ceiling,
              partners: async () =>
                pair.flatMap((other) => {
                  const done = other !== file && usable(other, pair);
                  return done
                    ? [{ name: role(other), lufs: done.lufs ?? null }]
                    : [];
                }),
            })),
            pair,
          });
        } catch (error) {
          failed++;
          patch(id, {
            error: error instanceof Error ? error.message : "請再試一次。",
          });
          break;
        }
      }
    }
    cell.set({ sending: null });
    stopping = null;
    if (controller.signal.aborted) return toast("已取消，還沒加進草稿。");
    const now = cell.get();
    const left = problem(now, store.getState().site.home.tracks.length);
    if (failed)
      toast(
        `${failed} 首沒有傳上去，${now.rows.length - failed} 首傳好了。都還在「加歌」裡，還沒加進草稿。`,
      );
    else if (left) toast(`檔案傳好了，還沒加進草稿：${left}。`);
    else commitRows(now.rows);
  }
  function add() {
    if (how === "file") return void upload();
    const kind = chosen(form) || "mix";
    const make = (zh: string, en = "") =>
      TrackSchema.parse({
        id: newId(),
        title: { zh, en: en || zh },
        category: kind,
        source: "title",
        comparison: "none",
      });
    if (how === "title") {
      commit(lines(names).map((name) => make(name)));
      cell.set({ names: "" });
    } else if (link) {
      const track = make(title.zh.trim(), title.en.trim());
      track.source = "youtube";
      commit([track], link);
      cell.set({ link: null, title: BLANK.title });
    }
  }

  const missing = problem(form, state.site.home.tracks.length);
  const count =
    how === "title" ? lines(names).length : how === "youtube" ? 1 : rows.length;
  const done = rows.filter(ready);
  const failed = rows.some((row) => row.error);
  const busy = sending !== null;
  const accept = acceptAttribute("audio");
  const pick = (picked: File[]) => setRows(pairFiles(cell.get().rows, picked));
  return (
    <>
      <div className="k-body">
        <Choice
          label="怎麼放"
          value={how}
          options={PLACES}
          onChange={(to) => cell.set({ how: to })}
        />
        {how === "title" && (
          <Field label="曲名，一行一首" hint="不要寫歌手或客戶的名字。">
            <textarea
              rows={5}
              value={names}
              onChange={(event) => cell.set({ names: event.target.value })}
            />
          </Field>
        )}
        {how === "youtube" && (
          <>
            <LinkField
              youtubeOnly
              value={link}
              onFound={(found) => cell.set({ link: found })}
            />
            <Bilingual
              label="曲名"
              hint="不要寫歌手或客戶的名字。英文空著就用中文。"
              value={title}
              onChange={(next) => cell.set({ title: next })}
            />
          </>
        )}
        {how === "file" && (
          <>
            <Rights />
            {!rows.length && (
              <FileButton
                className="k-m-zone"
                accept={accept}
                multiple
                onFiles={pick}
              >
                <Icon name="music" />
                <b>挑音檔，或拖進來</b>
                <span>一次可以放很多首，每個檔案最大 95 MB。</span>
                <span>結尾寫「處理前」的，會和同名的歌配成一組。</span>
              </FileButton>
            )}
          </>
        )}
        {(how !== "file" || rows.length > 0) && (
          <Choice<Category | "each" | "">
            label="分類"
            value={how === "file" ? category : chosen(form)}
            options={
              how === "file" ? [...CATEGORIES, ["each", "分開選"]] : CATEGORIES
            }
            onChange={(to) => cell.set({ category: to })}
          />
        )}
        {how === "file" && rows.length > 0 && (
          <>
            <p className="k-hint">
              網站只顯示曲名。檔名裡有歌手或客戶的名字時，記得刪掉。
            </p>
            <ul className="k-m-batch">
              {rows.map((row) => {
                const about = row.title.trim() || "沒有曲名";
                return (
                  <li key={row.id}>
                    <input
                      aria-label="曲名"
                      autoComplete="off"
                      maxLength={200}
                      value={row.title}
                      aria-invalid={!row.title.trim() || undefined}
                      onChange={(event) =>
                        patch(row.id, { title: event.target.value })
                      }
                    />
                    <button
                      type="button"
                      className="k-ib"
                      aria-label={`不要加「${about}」`}
                      disabled={busy}
                      onClick={() =>
                        setRows(rows.filter((other) => other !== row))
                      }
                    >
                      <Icon name="x" />
                    </button>
                    <div>
                      <small>{row.after.name}</small>
                      {row.before && <small>處理前：{row.before.name}</small>}
                      {row.lone && (
                        <small className="k-warn">
                          像是處理前的檔案，但沒有同名的完成版。
                        </small>
                      )}
                      <span role="status">
                        {sending !== row.id
                          ? ready(row) && "傳好了"
                          : converted === null
                            ? "正在傳…"
                            : converting(converted)}
                      </span>
                      {row.error && <span className="k-warn">{row.error}</span>}
                    </div>
                    {category === "each" && (
                      <select
                        aria-label={`「${about}」的分類`}
                        value={row.category}
                        onChange={(event) =>
                          patch(row.id, {
                            category: event.target.value as Category,
                          })
                        }
                      >
                        <option value="" disabled>
                          選分類
                        </option>
                        {CATEGORIES.map(([key, name]) => (
                          <option key={key} value={key}>
                            {name}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="k-m-acts">
                      <FileButton
                        accept={accept}
                        disabled={busy}
                        onFiles={([before]) =>
                          patch(row.id, { before, error: undefined })
                        }
                      >
                        {row.before ? "換處理前" : "加處理前"}
                        <span className="k-sr">：{about}</span>
                      </FileButton>
                      {row.before && (
                        <button
                          type="button"
                          className="k-btn"
                          disabled={busy}
                          onClick={() => split(row)}
                        >
                          拆開<span className="k-sr">：{about}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <FileButton accept={accept} multiple disabled={busy} onFiles={pick}>
              <Icon name="plus" />
              再加幾首
            </FileButton>
          </>
        )}
        {(how !== "file" || rows.length > 0) && (
          <Choice
            label="排在這一類的"
            value={top ? "top" : "end"}
            options={[
              ["top", "最前面"],
              ["end", "最後面"],
            ]}
            onChange={(to) => cell.set({ top: to === "top" })}
          />
        )}
      </div>
      <footer className="k-foot">
        <div role="status">
          {busy
            ? `正在傳第 ${rows.findIndex((row) => row.id === sending) + 1} 首，共 ${rows.length} 首`
            : missing}
          {converted !== null && (
            <button
              type="button"
              className="k-btn"
              onClick={() => stopping?.abort()}
            >
              取消轉檔
            </button>
          )}
        </div>
        {how === "file" && !busy && failed && done.length > 0 && (
          <button
            type="button"
            className="k-btn"
            disabled={!!missing}
            onClick={() => commitRows(done)}
          >
            先加傳好的 {done.length} 首
          </button>
        )}
        <button
          type="button"
          className="k-btn add"
          disabled={!!missing || busy}
          onClick={add}
        >
          {how === "file" && failed ? "再試一次" : `加入 ${count} 首`}
        </button>
      </footer>
    </>
  );
}
