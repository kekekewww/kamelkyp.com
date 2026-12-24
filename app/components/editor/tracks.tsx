import { useEffect, useMemo, useState } from "react";
import { acceptAttribute } from "../../lib/cms/media/signatures";
import type { Site, Track } from "../../lib/deck/schema";
import type { Job } from "../deck/lossless";
import { DeckPlayer, idle, type Side, type Ticket } from "../deck/player";
import {
  CATEGORIES,
  type Category,
  categoryOf,
  PLACES,
  Rights,
  useAdding,
} from "./add-tracks";
import { useEditor } from "./context";
import {
  Bilingual,
  Choice,
  Field,
  Icon,
  ItemFoot,
  ItemList,
  Switch,
  useItem,
} from "./ui";
import {
  FileSlot,
  type Found,
  LinkField,
  linkVideo,
  ownVideo,
  showTime,
  Time,
  useKept,
  useUndo,
  VideoExtras,
} from "./videos";

const labelOf = (category: string) =>
  CATEGORIES.find(([key]) => key === category)?.[1] ?? category;
const titleOf = (track: Track) => `「${track.title.zh.trim() || "沒有名稱"}」`;

/** What visitors can do with a song in the current release. */
type Heard = "playing" | "stopped" | "title" | "absent";
function heardNow(track: Track, live: Site | null): Heard {
  const shown = live?.home.tracks.find((row) => row.id === track.id);
  if (!shown?.listed) return "absent";
  if (shown.source === "title") return "title";
  return shown.playable ? "playing" : "stopped";
}

/**
 * What pages opened before the stop may still do. The server refuses new
 * reads, but it cannot take back loaded sound or reach an embedded video.
 */
function openPages(tracks: Track[], live: Site | null) {
  const shown = (live?.home.tracks ?? []).filter((row) =>
    tracks.some((track) => track.id === row.id),
  );
  const embedded = shown.some((row) =>
    live?.home.videos.some(
      (video) =>
        video.id === row.videoId &&
        video.placement === "track" &&
        video.source !== "file",
    ),
  );
  return [
    shown.some((row) => row.source === "file") &&
      "已經開著的頁面，可能播完已載入的部分。",
    shown.some((row) =>
      live?.home.videos.some(
        (video) =>
          video.id === row.videoId &&
          video.placement !== "track" &&
          video.listed,
      ),
    ) && "影片區的影片要另外下架。",
    embedded && "已經開著的頁面，重新整理後才看不到嵌入的影片。",
  ]
    .filter(Boolean)
    .join("");
}
const AGAIN = "重新打開後要發布，訪客才能播。";
const stops = (tracks: Track[], live: Site | null) =>
  `關掉馬上生效，不用發布：新開或重新整理的頁面不能播，曲名還在。${openPages(tracks, live)}${AGAIN}`;
const UNSAVED = "還沒存好，訪客可能還能播。";

/** What the switch of one song does, or has done. */
export function songNote(track: Track, live: Site | null) {
  const heard = heardNow(track, live);
  if (track.playable)
    return {
      playing: stops([track], live),
      stopped: "訪客現在不能播，發布後才能播。",
      title: "訪客現在只看得到曲名，發布後才能播。",
      absent: track.listed
        ? "還沒上線，發布後訪客才能播。"
        : "沒有上線，放回網頁並發布後，訪客才能播。",
    }[heard];
  return {
    playing: UNSAVED,
    stopped: `已停播，新開或重新整理的頁面不能播，曲名還在。${openPages([track], live)}${AGAIN}`,
    title: "訪客現在只看得到曲名，本來就不能播。",
    absent: "沒有上線，訪客本來就不能播。",
  }[heard];
}

/** The same for a whole list, one line per case that occurs. */
export function listNotes(tracks: Track[], live: Site | null) {
  const those = (on: boolean, ...kinds: Heard[]) =>
    tracks.filter(
      (track) => track.playable === on && kinds.includes(heardNow(track, live)),
    );
  const count = (on: boolean, ...kinds: Heard[]) => those(on, ...kinds).length;
  const playing = those(true, "playing");
  const off = those(false, "stopped");
  const unsaved = count(false, "playing");
  const waiting = count(true, "stopped", "title");
  const absent = count(true, "absent") + count(false, "absent");
  return [
    playing.length > 0 && stops([...playing, ...off], live),
    unsaved && `${unsaved} 首${UNSAVED}`,
    off.length > 0 &&
      `${off.length} 首已停播。${playing.length ? "" : `${openPages(off, live)}${AGAIN}`}`,
    waiting && `${waiting} 首打開了，發布後訪客才能播。`,
    absent && `${absent} 首沒有上線，訪客本來就不能播。`,
  ].filter((line) => typeof line === "string");
}

/** Stops songs at once, or lets them play again after the next release. */
export function usePlayable() {
  const { store, toast } = useEditor();
  const undoOn = useUndo();
  const undoOff = useUndo("復原後仍須發布，訪客才能播。");
  const undoStop = useUndo("存好後，新開或重新整理的頁面就不能播。");
  return async (tracks: Track[], on: boolean) => {
    const chosen = tracks.filter((track) => track.playable !== on);
    if (!chosen.length) return;
    const ids = new Set(chosen.map((track) => track.id));
    const naming = (some: Track[]) =>
      some.length === 1 ? titleOf(some[0]) : `${some.length} 首歌`;
    const who = naming(chosen);
    const among = (...kinds: Heard[]) => {
      const { live } = store.getState();
      return chosen.filter((track) => kinds.includes(heardNow(track, live)));
    };
    const heard = among("playing");
    store.edit(
      `${on ? "打開" : "關掉"}${ids.size === 1 ? who : ` ${who}`}的播放`,
      (site) => {
        for (const track of site.home.tracks)
          if (ids.has(track.id)) track.playable = on;
      },
    );
    if (on) {
      // A stop may still be on its way. Only the saved state tells.
      if (heard.length) await store.flush();
      if (among("playing").length === chosen.length)
        return toast(`${who}打開了，訪客本來就還能播。`, undoStop);
      const absent = among("absent");
      return toast(
        absent.length === chosen.length
          ? absent.some((track) => !track.listed)
            ? `${who}打開了，但沒有上線。放回網頁並發布後，訪客才能播。`
            : `${who}打開了，但還沒上線。發布後訪客才能播。`
          : `${who}打開了，發布後訪客才能播。`,
        undoOn,
      );
    }
    const stored = await store.flush();
    const left = among("playing");
    const stopped = heard.filter((track) => !left.includes(track));
    if (left.length)
      return toast(
        `${stopped.length ? `${naming(stopped)}已停播。` : ""}還沒存好，訪客可能還能播${naming(left)}。請檢查網路、登入，和沒填好的欄位。`,
      );
    if (!heard.length)
      return toast(
        `${who}關掉播放了，訪客本來就不能播。${stored ? "" : "這項修改還沒存好。"}`,
        undoOn,
      );
    const rest = chosen.length - heard.length;
    toast(
      `${naming(heard)}已停播，不用發布。新開或重新整理的頁面不能播，曲名還在。${openPages(heard, store.getState().live)}${rest ? `另外 ${rest} 首本來就不能播。` : ""}重新打開或復原後仍須發布，訪客才能播。`,
      undoOff,
    );
  };
}

// ---- All songs -----------------------------------------------------------

export function TracksPanel({ cat }: { cat?: string }) {
  const { state, go } = useEditor();
  const setPlayable = usePlayable();
  const [{ filter, query }, list] = useKept("tracks", {
    filter: "",
    query: "",
  });
  const [adding, form] = useAdding();
  useEffect(() => {
    const key = cat && categoryOf({ category: cat });
    if (key && CATEGORIES.some(([known]) => known === key))
      list.set({ filter: key, query: "" });
  }, [cat, list]);
  const tracks = state.site.home.tracks;
  const find = query.trim().toLowerCase();
  const inside = filter
    ? tracks.filter((track) => categoryOf(track) === filter)
    : tracks;
  const items = find
    ? inside.filter(({ title }) =>
        `${title.zh}\n${title.en}`.toLowerCase().includes(find),
      )
    : inside;
  const media = inside.filter((track) => track.source !== "title");
  const on = media.filter((track) => track.playable).length;
  const notes = listNotes(
    items.filter((track) => track.source !== "title"),
    state.live,
  );
  return (
    <div className="k-body">
      <div className="k-m-tools">
        <input
          type="search"
          aria-label="找歌名"
          placeholder="找歌名"
          value={query}
          onChange={(event) => list.set({ query: event.target.value })}
        />
        <button
          type="button"
          className="k-btn add"
          onClick={() => {
            if (filter && !adding.category)
              form.set({ category: filter as Category });
            go({ name: "add-tracks" });
          }}
        >
          <Icon name="plus" />
          加歌
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset needs a legend */}
      <div className="k-m-filters" role="group" aria-label="依分類看">
        {[["", "全部"] as const, ...CATEGORIES].map(([key, name]) => (
          <button
            type="button"
            key={key}
            aria-pressed={filter === key}
            onClick={() => list.set({ filter: key })}
          >
            {name}{" "}
            <b>
              {key
                ? tracks.filter((track) => categoryOf(track) === key).length
                : tracks.length}
            </b>
          </button>
        ))}
      </div>
      {adding.rows.length > 0 && (
        <p className="k-m-note">
          <span>
            {adding.sending
              ? "正在傳新的歌。"
              : `還有 ${adding.rows.length} 首沒加完。`}
          </span>
          <button
            type="button"
            className="k-btn"
            onClick={() => {
              form.set({ how: "file" });
              go({ name: "add-tracks" });
            }}
          >
            繼續
          </button>
        </p>
      )}
      {!find && media.length > 0 && (
        <div className="k-m-bulk">
          <b>
            {filter && `${labelOf(filter)}：`}
            {on}／{media.length} 首可以播放
          </b>
          <button
            type="button"
            className="k-btn"
            disabled={on === media.length}
            onClick={() => setPlayable(media, true)}
          >
            全部打開
          </button>
          <button
            type="button"
            className="k-btn"
            disabled={!on}
            onClick={() => setPlayable(media, false)}
          >
            全部關掉
          </button>
        </div>
      )}
      {notes.length > 0 && (
        <div className="k-hint k-m-state">
          {notes.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {items.length ? (
        <ItemList
          collection="tracks"
          items={items}
          detail={(track) => {
            const stopped =
              track.source !== "title" &&
              heardNow(track, state.live) === "stopped";
            return (
              <>
                {[
                  !filter && labelOf(categoryOf(track)),
                  track.source === "youtube"
                    ? "YouTube 影片"
                    : track.source === "title"
                      ? "只列曲名"
                      : track.beforeId &&
                        track.comparison !== "none" &&
                        "可以比較前後",
                  stopped && track.playable && "發布後才能播",
                ]
                  .filter(Boolean)
                  .join("，")}
                {stopped && !track.playable && (
                  <span className="k-chip withdrawn k-m-stopped">
                    <Icon name="hidden" />
                    已停播
                  </span>
                )}
              </>
            );
          }}
          end={(track) =>
            track.source !== "title" && (
              <span className="k-m-play">
                <Switch
                  checked={track.playable}
                  onChange={(to) => setPlayable([track], to)}
                >
                  <span className="k-sr">{titleOf(track)}</span>播放
                </Switch>
              </span>
            )
          }
        />
      ) : (
        <p className="k-hint">
          {find
            ? `找不到「${query.trim()}」。`
            : filter
              ? "這一類還沒有歌。"
              : "還沒有歌。"}
        </p>
      )}
    </div>
  );
}

// ---- One song ------------------------------------------------------------

export function TrackPanel({ id }: { id: string }) {
  return <Song key={id} id={id} />;
}

/** Drops the song's own video when the song stops using it. */
function dropOwn(site: Site, track: Track) {
  const own = ownVideo(site, track);
  if (own) site.home.videos = site.home.videos.filter((v) => v !== own);
}

function Song({ id }: { id: string }) {
  const { state, store, files, go, toast } = useEditor();
  const undo = useUndo();
  const setPlayable = usePlayable();
  const { item, name, edit } = useItem("tracks", id);
  // A choice that still needs a file or a link is not in the draft yet.
  const [wanted, setWanted] = useState<Track["source"] | null>(null);
  if (!item)
    return (
      <div className="k-body">
        <p>找不到這首歌，可能已經刪除。</p>
        <button
          type="button"
          className="k-btn"
          onClick={() => go({ name: "tracks" })}
        >
          回到全部歌曲
        </button>
      </div>
    );
  const how = wanted ?? item.source;
  const own = ownVideo(state.site, item);
  const film = state.site.home.videos.find((v) => v.id === item.videoId);
  const category = categoryOf(item);

  /** Changes the song and its video list in one step. */
  function change(
    label: string,
    run: (site: Site, track: Track) => void,
    key?: string,
  ) {
    store.edit(
      label,
      (site) => {
        const track = site.home.tracks.find((row) => row.id === id);
        if (track) run(site, track);
      },
      key && `tracks:${id}:${key}`,
    );
  }
  function choose(next: Track["source"]) {
    const complete =
      next === "title" ||
      next === item?.source ||
      (next === "file" ? !!item?.afterId : own?.source === "youtube");
    setWanted(complete ? null : next);
    if (complete)
      edit(`改${name}怎麼放`, (track) => {
        track.source = next;
      });
  }
  function link(found: Found, asSong: boolean) {
    change(`換${name}的影片`, (site, track) => {
      linkVideo(site, track, found);
      if (asSong) track.source = "youtube";
    });
    setWanted(null);
    toast("影片放好了，只有你看得到。", undo);
  }
  /** Stores one upload. It can finish after the song was deleted. */
  function put(what: string, run: (track: Track) => string | undefined) {
    if (!store.getState().site.home.tracks.some((row) => row.id === id)) return;
    let more: string | undefined;
    edit(`換${name}的${what}`, (track) => {
      more = run(track);
    });
    toast(`${name}的${what}放好了，只有你看得到。${more ?? ""}`, undo);
  }
  const seconds = (file: string | null) => {
    const ms = file && state.analysis[file]?.durationMs;
    return ms ? ms / 1000 : undefined;
  };
  const note = (file: string | null, empty: string) => {
    if (!file) return empty;
    const length = seconds(file);
    return length ? showTime(Math.floor(length)) : "已經有檔案";
  };
  const accept = acceptAttribute("audio");
  /** Uploads one version at the level of the others this song already has. */
  const version =
    (side: "after" | "before" | "vocal") => (file: File, job: Job) =>
      inTurn(id, () =>
        files.audio(file, {
          ...job,
          partners: async () => {
            await store.flush();
            // The song as it is now, not as it was when the file was picked.
            const now = store
              .getState()
              .site.home.tracks.find((track) => track.id === id);
            if (!now) return [];
            const others = [
              ["after", "完成版", now.afterId],
              ["before", "處理前", now.beforeId],
              ["vocal", "處理後人聲", now.vocalId],
            ] as const;
            return Promise.all(
              others
                .filter(([other, , asset]) => other !== side && asset)
                .map(async ([other, name, asset]) => {
                  const lufs = await files.loudness(id, other, asset as string);
                  return { name, lufs, off: lufs === null && !now.playable };
                }),
            );
          },
        }),
      );
  const [after, before] = [seconds(item.afterId), seconds(item.beforeId)];
  const gap =
    after && before ? Math.round(Math.abs(after - before)) : undefined;

  return (
    <>
      <div className="k-body">
        <Bilingual
          label="曲名"
          required
          hint="不要寫歌手或客戶的名字。"
          value={item.title}
          onChange={(title) =>
            change(
              `改${name}的曲名`,
              (site, track) => {
                track.title = title;
                const video = ownVideo(site, track);
                if (video) video.title = { ...title };
              },
              "title",
            )
          }
        />
        <Bilingual
          label="小字"
          hint="選填，顯示在曲名旁邊或下面，空著就不顯示。不要寫歌手或客戶的名字。"
          value={item.subtitle ?? { zh: "", en: "" }}
          onChange={(subtitle) =>
            change(
              `改${name}的小字`,
              (_site, track) => {
                if (subtitle.zh || subtitle.en) track.subtitle = subtitle;
                else delete track.subtitle;
              },
              "subtitle",
            )
          }
        />
        <Choice
          label="分類"
          value={category}
          options={CATEGORIES}
          onChange={(to) =>
            edit(`改${name}的分類`, (track) => {
              track.category = to;
            })
          }
        />
        <Choice label="怎麼放" value={how} options={PLACES} onChange={choose} />
        {wanted && (
          <p className="k-hint" role="status">
            {wanted === "file" ? "放好完成版後才會換。" : "貼好連結後才會換。"}
          </p>
        )}
        {item.source !== "title" && !wanted && (
          <div className="k-m-state">
            <Switch
              checked={item.playable}
              onChange={(to) => setPlayable([item], to)}
            >
              可以播放
            </Switch>
            <p className="k-hint">{songNote(item, state.live)}</p>
          </div>
        )}

        {how === "youtube" && (
          <>
            <LinkField
              youtubeOnly
              value={
                film?.source === "youtube" && !wanted
                  ? { source: "youtube", sourceId: film.sourceId }
                  : null
              }
              onFound={(found) => link(found, true)}
            />
            {!wanted && own && <OwnExtras id={own.id} song={name} />}
          </>
        )}

        {how === "file" && (
          <>
            <Rights />
            <FileSlot
              slot={`${id}:after`}
              title="完成版"
              note={note(item.afterId, "還沒有檔案")}
              has={!!item.afterId}
              accept={accept}
              send={version("after")}
              done={(file) => {
                put("完成版", (track) => {
                  track.afterId = file.id;
                  track.source = "file";
                  // Marks past the end of a shorter file cannot be reached.
                  const last = file.durationMs / 1000;
                  let cut = false;
                  for (const key of ["highlight", "cue", "end"] as const) {
                    const at = track[key];
                    if (at === undefined || at < last) continue;
                    if (key === "end" && at === last) continue;
                    delete track[key];
                    cut = true;
                  }
                  return cut ? "超過長度的標記拿掉了。" : undefined;
                });
                setWanted(null);
              }}
            />
            {item.afterId && (
              <FileSlot
                slot={`${id}:before`}
                title="處理前"
                note={note(item.beforeId, "選填，放了訪客就能比較前後")}
                has={!!item.beforeId}
                accept={accept}
                send={version("before")}
                done={(file) => {
                  put("處理前", (track) => {
                    // Replacing the file keeps the way it is compared.
                    if (!track.beforeId || track.comparison === "none")
                      track.comparison =
                        categoryOf(track) === "transition"
                          ? "transition"
                          : "mix";
                    track.beforeId = file.id;
                    return undefined;
                  });
                }}
                remove={() => {
                  edit(`拿掉${name}的處理前`, (track) => {
                    track.beforeId = null;
                    track.comparison = "none";
                  });
                  toast("處理前拿掉了。", undo);
                }}
              />
            )}
            {item.beforeId && (
              <Choice
                label="比較方式"
                value={item.comparison}
                options={[
                  ["mix", "混音前後"],
                  ["vocal", "人聲"],
                  ["transition", "銜接"],
                  ["none", "不比較"],
                ]}
                onChange={(to) =>
                  edit(`改${name}的比較方式`, (track) => {
                    track.comparison = to;
                  })
                }
              />
            )}
            {(item.vocalId ||
              (item.beforeId && item.comparison === "vocal")) && (
              <FileSlot
                slot={`${id}:vocal`}
                title="處理後人聲"
                note={note(item.vocalId, "還沒有檔案，先比較混音前後")}
                has={!!item.vocalId}
                accept={accept}
                send={version("vocal")}
                done={(file) => {
                  put("處理後人聲", (track) => {
                    track.vocalId = file.id;
                    return undefined;
                  });
                }}
                remove={() => {
                  edit(`拿掉${name}的處理後人聲`, (track) => {
                    track.vocalId = null;
                  });
                  toast("處理後人聲拿掉了。", undo);
                }}
              />
            )}
            {gap !== undefined && gap > 1 && (
              <p className="k-warn">
                完成版和處理前的長度差了 {gap} 秒。請聽聽看有沒有對上。
              </p>
            )}
            {!wanted && item.afterId && (
              <>
                <Tester
                  key={`${item.afterId}:${item.beforeId}:${item.vocalId}:${item.playable}`}
                  track={item}
                />
                <BehindTheScenes track={item} onLink={link} change={change} />
              </>
            )}
          </>
        )}
      </div>
      <ItemFoot collection="tracks" id={id} />
    </>
  );
}

/** Cover, length and place of the video that belongs to a song. */
function OwnExtras({ id, song }: { id: string; song: string }) {
  const { item, edit } = useItem("videos", id);
  if (!item) return null;
  return (
    <VideoExtras
      slot={`video:${id}`}
      video={item}
      onChange={(what, change, key) =>
        edit(
          `改${song}的${what}`,
          (video) => {
            Object.assign(video, change);
          },
          key,
        )
      }
    />
  );
}

function BehindTheScenes({
  track,
  onLink,
  change,
}: {
  track: Track;
  onLink: (found: Found, asSong: boolean) => void;
  change: (label: string, run: (site: Site, track: Track) => void) => void;
}) {
  const { state } = useEditor();
  const [pasting, setPasting] = useState(false);
  const name = titleOf(track);
  const own = ownVideo(state.site, track);
  // A released song may only show a released video.
  const others = state.site.home.videos.filter(
    (video) =>
      video !== own &&
      (video.id === track.videoId ||
        (video.placement === "home" && video.listed)),
  );
  return (
    <>
      <Field label="幕後影片">
        <select
          value={pasting || own ? "own" : (track.videoId ?? "")}
          onChange={(event) => {
            const to = event.target.value;
            setPasting(to === "own");
            if (to !== "own")
              change(`改${name}的幕後影片`, (site, row) => {
                dropOwn(site, row);
                row.videoId = to || null;
              });
          }}
        >
          <option value="">沒有</option>
          {others.map((video) => (
            <option key={video.id} value={video.id}>
              {video.title.zh}
            </option>
          ))}
          <option value="own">貼連結</option>
        </select>
      </Field>
      {(pasting || own) && (
        <LinkField
          value={
            own && own.source !== "file"
              ? { source: own.source, sourceId: own.sourceId }
              : null
          }
          onFound={(found) => {
            onLink(found, false);
            setPasting(false);
          }}
        />
      )}
      {own && <OwnExtras id={own.id} song={name} />}
    </>
  );
}

// ---- Listening and marks -------------------------------------------------

const SIDES = [
  ["before", "處理前"],
  ["after", "完成版"],
  ["vocal", "處理後人聲"],
] as const satisfies [Side, string][];

/** One upload at a time per song, so each version can match the ones before. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(song: string, run: () => Promise<T>): Promise<T> {
  const result = (turns.get(song) ?? Promise.resolve()).then(run);
  // The next one starts only after the caller has put this one in the draft.
  turns.set(
    song,
    result.catch(() => {}).then(() => new Promise((next) => setTimeout(next))),
  );
  return result;
}

/** Plays the saved draft. Remount it when a file changes. */
function Tester({ track }: { track: Track }) {
  const { state, store, files } = useEditor();
  const { edit, name } = useItem("tracks", track.id);
  const [now, setNow] = useState(idle);
  const [player] = useState(() => new DeckPlayer(setNow));
  useEffect(() => () => player.stop(), [player]);
  const { id, beforeId, vocalId, highlight, cue, end } = track;
  const afterId = track.afterId as string;
  const fileIds = { before: beforeId, after: afterId, vocal: vocalId };
  const deck = {
    id,
    title: track.title.zh,
    playable: true,
    beforeId,
    afterId,
    vocalId,
  };
  const ticket: Ticket = async (song, side, signal) => {
    const saved = await store.flush();
    const { status, incomplete } = store.getState();
    // Another half-typed item does not matter. This song has to be stored.
    if (
      !saved &&
      (!["dirty", "saved"].includes(status) ||
        incomplete.includes(`tracks:${song}`))
    )
      throw new Error("not_saved");
    return files.ticket(song, side, signal);
  };
  const sound = state.analysis[fileIds[now.side] ?? afterId];
  const length =
    now.duration || (state.analysis[afterId]?.durationMs ?? 0) / 1000;
  const loaded = now.duration > 0 && !now.loading;
  const at = loaded ? Math.round(now.seconds * 10) / 10 : undefined;
  /** A new ticket each time, so it also starts after a long pause. */
  function listen(from: number) {
    const { side } = now;
    player.stop();
    void player.select(deck, side, ticket, from);
  }
  const mark =
    (key: "highlight" | "cue" | "end", what: string) =>
    (value: number | undefined) =>
      edit(
        `改${name}${what}`,
        (row) => {
          if (value === undefined) delete row[key];
          else row[key] = value;
        },
        key,
      );
  const start = (seconds: number) =>
    seconds >= (length || 3600)
      ? "超過這首歌的長度了。"
      : end !== undefined && seconds >= end
        ? "要比結束的地方早。"
        : undefined;
  const stop = (seconds: number) =>
    seconds > (length ? Math.ceil(length * 10) / 10 : 3600)
      ? "超過這首歌的長度了。"
      : seconds <= Math.max(highlight ?? 0, cue ?? 0)
        ? "要比前面的時間晚。"
        : undefined;
  const from = (label: string, value: number | undefined) =>
    value !== undefined &&
    track.playable && (
      <button type="button" className="k-btn" onClick={() => listen(value)}>
        從這裡聽<span className="k-sr">：{label}</span>
      </button>
    );
  return (
    <section className="k-m-test" aria-label="試聽">
      {track.playable ? (
        <>
          <div className="k-m-deck">
            <button
              type="button"
              className="k-btn add"
              aria-busy={now.loading}
              onClick={() => void player.toggle(deck, ticket)}
            >
              {now.loading ? "載入中" : now.playing ? "暫停" : "試聽"}
            </button>
            {(beforeId || vocalId) &&
              SIDES.filter(([side]) => fileIds[side]).map(([side, label]) => (
                <button
                  type="button"
                  key={side}
                  className="k-btn"
                  aria-pressed={now.side === side}
                  onClick={() => {
                    if (now.side !== side || !now.id)
                      void player.select(deck, side, ticket);
                  }}
                >
                  {label}
                </button>
              ))}
            <span>
              {showTime(Math.floor(now.seconds))} /{" "}
              {showTime(Math.floor(length))}
            </span>
          </div>
          <Wave
            samples={sound?.waveform}
            length={length}
            seconds={now.seconds}
            mark={highlight ?? cue}
            end={end}
            disabled={!loaded}
            onSeek={(to) => void player.seek(deck, to, ticket)}
          />
          <p className="k-warn" role="status">
            {now.message}
          </p>
        </>
      ) : (
        <p className="k-hint">打開「可以播放」才能試聽。</p>
      )}
      {(beforeId || highlight !== undefined) && (
        <Time
          label="差別明顯的地方"
          hint="訪客按波形上的標記，會從這裡播"
          value={highlight}
          now={at}
          check={start}
          onChange={mark("highlight", "差別明顯的地方")}
        >
          {from("差別明顯的地方", highlight)}
        </Time>
      )}
      <Time
        label="開始的地方"
        hint={
          highlight === undefined
            ? "選填，訪客按標記會從這裡播"
            : "選填，會先用差別明顯的地方"
        }
        value={cue}
        now={at}
        check={start}
        onChange={mark("cue", "開始的地方")}
      >
        {from("開始的地方", cue)}
      </Time>
      <Time
        label="結束的地方"
        hint="選填，空著就播完整首"
        value={end}
        now={at}
        check={stop}
        onChange={mark("end", "結束的地方")}
      />
    </section>
  );
}

const BARS = 120;
function Wave({
  samples = [],
  length,
  seconds,
  mark,
  end,
  disabled,
  onSeek,
}: {
  samples?: number[];
  length: number;
  seconds: number;
  mark?: number;
  end?: number;
  disabled: boolean;
  onSeek: (seconds: number) => void;
}) {
  const bars = useMemo(() => {
    const peaks = Array.from({ length: BARS }, (_, i) => {
      const from = Math.floor((i * samples.length) / BARS);
      const to = Math.ceil(((i + 1) * samples.length) / BARS);
      return Math.max(0, ...samples.slice(from, to));
    });
    const top = Math.max(0.01, ...peaks);
    return peaks
      .map((peak, i) => {
        const half = Math.max(1, (peak / top) * 28);
        return `M${i * 3 + 1.5} ${30 - half}v${2 * half}`;
      })
      .join("");
  }, [samples]);
  const x = (at: number) => (length ? Math.min(1, at / length) * BARS * 3 : 0);
  return (
    <div className="k-m-wave" data-disabled={disabled || undefined}>
      <svg
        viewBox={`0 0 ${BARS * 3} 60`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {mark !== undefined && (
          <rect
            className="mark"
            x={x(mark)}
            width={Math.max(2, x(Math.min(mark + 8, end ?? length)) - x(mark))}
            height="60"
          />
        )}
        <path className="bars" d={bars} />
        {end !== undefined && <path className="end" d={`M${x(end)} 0v60`} />}
        <path className="now" d={`M${x(seconds)} 0v60`} />
      </svg>
      <input
        type="range"
        min={0}
        max={length || 1}
        step={0.1}
        value={Math.min(seconds, length)}
        disabled={disabled}
        aria-label="播放位置"
        aria-valuetext={`${showTime(Math.floor(seconds))}，全長 ${showTime(Math.floor(length))}`}
        onChange={(event) => onSeek(event.target.valueAsNumber)}
        onKeyDown={(event) => {
          const by = {
            ArrowRight: 1,
            ArrowUp: 1,
            ArrowLeft: -1,
            ArrowDown: -1,
          }[event.key];
          if (!by) return;
          event.preventDefault();
          onSeek(seconds + by * (event.shiftKey ? 5 : 1));
        }}
      />
    </div>
  );
}
