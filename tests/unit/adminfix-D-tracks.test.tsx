import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddTracksPanel, PLACES } from "../../app/components/editor/add-tracks";
import {
  type Editor,
  EditorContext,
} from "../../app/components/editor/context";
import {
  EditorStore,
  Offline,
  type Send,
} from "../../app/components/editor/store";
import {
  listNotes,
  songNote,
  TrackPanel,
  TracksPanel,
  usePlayable,
} from "../../app/components/editor/tracks";
import { type Site, SiteSchema, type Track } from "../../app/lib/deck/schema";

type Part = Partial<Track> & { id: string };
const site = (...tracks: Part[]): Site =>
  SiteSchema.parse({
    schema_version: 1,
    home: {
      tracks: tracks.map((track) => ({
        title: { zh: track.id, en: track.id },
        category: "mix",
        source: "file",
        afterId: `${track.id}-after`,
        ...track,
      })),
    },
    software: {},
  });

function setup(draft: Site, live: Site | null) {
  const net = { offline: false, ops: [] as string[] };
  let revision = 1;
  const send: Send = async (_path, init) => {
    if (net.offline) throw new Offline();
    net.ops.push(JSON.parse(String(init?.body)).op);
    return Response.json({ revision: ++revision });
  };
  const store = new EditorStore(
    {
      site: draft,
      live,
      revision,
      publishedId: "v1",
      analysis: {},
      versions: [],
    },
    send,
  );
  const toasts: { text: string; undo?: () => void }[] = [];
  const show = (panel: React.ReactNode) =>
    renderToStaticMarkup(
      <EditorContext
        value={
          {
            store,
            state: store.getState(),
            files: { audio: vi.fn(), ticket: vi.fn() },
            page: "home",
            lang: "zh",
            go: vi.fn(),
            ask: vi.fn(),
            review: vi.fn(),
            toast: (text: string, undo?: () => void) =>
              toasts.push({ text, undo }),
          } as unknown as Editor
        }
      >
        {panel}
      </EditorContext>,
    );
  let set!: ReturnType<typeof usePlayable>;
  function Grab() {
    set = usePlayable();
    return null;
  }
  show(<Grab />);
  const tracks = () => store.getState().site.home.tracks;
  return { net, store, toasts, show, tracks, set };
}

vi.useFakeTimers();
afterEach(() => {
  vi.clearAllTimers();
});

describe("what the playback switch says before and after", () => {
  it("warns before a stop, and tells the cases apart", () => {
    const [on, off] = [site({ id: "a" }), site({ id: "a", playable: false })];
    const name = site({ id: "a", source: "title" });
    const note = (draft: Site, live: Site | null) =>
      songNote(draft.home.tracks[0], live);
    for (const part of [
      "馬上生效，不用發布",
      "新開或重新整理的頁面不能播",
      "可能播完已載入的部分",
      "重新打開後要發布，訪客才能播",
    ])
      expect(note(on, on)).toContain(part);
    expect(note(off, off)).toContain("已停播");
    expect(note(off, off)).toContain("可能播完已載入的部分");
    expect(note(off, off)).toContain("重新打開後要發布，訪客才能播");
    expect(note(on, off)).toBe("訪客現在不能播，發布後才能播。");
    // The switch moved, but the server has not confirmed the stop.
    expect(note(off, on)).toContain("訪客可能還能播");
    expect(note(on, null)).toContain("還沒上線");
    expect(note(site({ id: "a", listed: false }), null)).toContain("放回網頁");
    expect(note(on, name)).toContain("只看得到曲名");
    expect(note(off, null)).toContain("本來就不能播");
  });

  it("says that an embedded video stays until the page is loaded again", () => {
    const song = site();
    song.home = SiteSchema.parse({
      schema_version: 1,
      home: {
        videos: [
          {
            id: "film",
            title: { zh: "片", en: "Film" },
            source: "youtube",
            sourceId: "dQw4w9WgXcQ",
            placement: "track",
            embed: true,
          },
        ],
        tracks: [
          {
            id: "a",
            title: { zh: "a", en: "a" },
            source: "youtube",
            videoId: "film",
            comparison: "none",
          },
        ],
      },
      software: {},
    }).home;
    const note = songNote(song.home.tracks[0], song);
    expect(note).toContain("重新整理後才看不到嵌入的影片");
    song.home.videos[0].placement = "home";
    song.home.videos[0].listed = true;
    const shared = songNote(song.home.tracks[0], song);
    expect(shared).toContain("影片區的影片要另外下架");
    expect(shared).not.toContain("重新整理後才看不到");
    expect(note).not.toContain("已載入的部分");
  });

  it("distinguishes a separately listed video from a song-only video", () => {
    const live = site({ id: "a" });
    const track = live.home.tracks[0];
    live.home.videos.push({
      id: "film",
      title: { zh: "影片", en: "Film" },
      listed: true,
      source: "file",
      sourceId: "fixture",
      placement: "home",
      embed: true,
      coverId: null,
    });
    track.videoId = "film";
    SiteSchema.parse(live);
    expect(songNote(track, live)).toContain("影片區的影片要另外下架");
    live.home.videos[0].placement = "track";
    expect(songNote(track, live)).not.toContain("另外下架");
  });

  it("sums up a category", () => {
    const live = site(
      { id: "on" },
      { id: "off", playable: false },
      { id: "again", playable: false },
    );
    const draft = site(
      { id: "on" },
      { id: "off", playable: false },
      { id: "again" },
      { id: "new" },
    );
    const text = listNotes(draft.home.tracks, live);
    expect(text).toHaveLength(4);
    expect(text[0]).toContain("馬上生效");
    expect(text[1]).toContain("1 首已停播");
    expect(text[2]).toContain("1 首打開了，發布後");
    expect(text[3]).toContain("1 首沒有上線");
    expect(listNotes([], live)).toEqual([]);
  });

  it("shows it in the list and in the song", () => {
    const draft = site({ id: "a" }, { id: "b", playable: false });
    const { show } = setup(draft, structuredClone(draft));
    const list = show(<TracksPanel />);
    expect(list.indexOf("馬上生效")).toBeGreaterThan(list.indexOf("全部關掉"));
    expect(list).toContain("1 首已停播");
    expect(show(<TrackPanel id="a" />)).toContain("馬上生效");
    expect(show(<TrackPanel id="b" />)).toContain("已停播，新開或重新整理");
  });
});

describe("stopping and starting", () => {
  it("stops one released song without a release", async () => {
    const { set, tracks, toasts, net, store } = setup(
      site({ id: "a" }),
      site({ id: "a" }),
    );
    await set(tracks(), false);
    expect(net.ops).toEqual(["save"]);
    expect(store.getState().live?.home.tracks[0].playable).toBe(false);
    expect(toasts[0].text).toContain("「a」已停播，不用發布");
    expect(toasts[0].text).toContain("可能播完已載入的部分");
    expect(toasts[0].text).toContain("復原後仍須發布，訪客才能播");
    toasts[0].undo?.();
    expect(toasts[1].text).toContain("復原後仍須發布，訪客才能播");
    expect(tracks()[0].playable).toBe(true);
    // Taking the stop back never restarts it for visitors.
    expect(store.getState().live?.home.tracks[0].playable).toBe(false);
  });

  it("stops a category and counts what was never live apart", async () => {
    const { set, tracks, toasts } = setup(
      site({ id: "a" }, { id: "b" }, { id: "new" }),
      site({ id: "a" }, { id: "b" }),
    );
    await set(tracks(), false);
    expect(tracks().map((track) => track.playable)).toEqual([
      false,
      false,
      false,
    ]);
    expect(toasts[0].text).toContain("2 首歌已停播");
    expect(toasts[0].text).toContain("另外 1 首本來就不能播");
  });

  it("does not claim a stop for a song that is not live", async () => {
    const { set, tracks, toasts } = setup(site({ id: "a" }), null);
    await set(tracks(), false);
    expect(toasts[0].text).toBe("「a」關掉播放了，訪客本來就不能播。");
  });

  it("does not claim a stop that was not saved", async () => {
    const { set, tracks, toasts, net } = setup(
      site({ id: "a" }),
      site({ id: "a" }),
    );
    net.offline = true;
    await set(tracks(), false);
    expect(toasts[0].text).toContain("還沒存好，訪客可能還能播「a」");
    expect(toasts[0].text).not.toContain("已停播");
    // Nothing was stopped, so opening it again needs no release.
    await set(tracks(), true);
    expect(toasts[1].text).toContain("本來就還能播");
  });

  it("says a stop worked although another song is incomplete", async () => {
    const { set, tracks, toasts, store } = setup(
      site({ id: "a" }, { id: "b" }),
      site({ id: "a" }, { id: "b" }),
    );
    store.edit("改曲名", (draft) => {
      draft.home.tracks[1].title.zh = "";
    });
    await set([tracks()[0]], false);
    expect(toasts[0].text).toContain("「a」已停播");
  });

  it("asks for a release when a song is opened again", async () => {
    const off = site({ id: "a", playable: false });
    const { set, tracks, toasts, store } = setup(off, structuredClone(off));
    await set(tracks(), true);
    expect(toasts[0].text).toBe("「a」打開了，發布後訪客才能播。");
    await store.flush();
    expect(store.getState().live?.home.tracks[0].playable).toBe(false);
    expect(store.getState().changes.map((change) => change.id)).toEqual([
      "tracks:a",
    ]);
  });
});

describe("state in each row", () => {
  const row = (html: string, id: string) =>
    html.match(new RegExp(`<li data-id="${id}".*?</li>`))?.[0] ?? "";

  it("says stopped on every row of a stopped category", async () => {
    const { set, tracks, show } = setup(
      site({ id: "a" }, { id: "b" }, { id: "new" }),
      site({ id: "a" }, { id: "b" }),
    );
    expect(show(<TracksPanel />)).not.toContain("k-m-stopped");
    await set(tracks(), false);
    const html = show(<TracksPanel />);
    for (const id of ["a", "b"]) {
      expect(row(html, id)).toContain("已停播");
      expect(row(html, id)).toContain("k-m-stopped");
    }
    expect(row(html, "new")).not.toContain("已停播");
    expect(row(html, "new")).toContain("只有我看得到");
    // Opened again: not stopped in the draft, not playable for visitors.
    await set([tracks()[0]], true);
    const again = row(show(<TracksPanel />), "a");
    expect(again).toContain("發布後才能播");
    expect(again).not.toContain("已停播");
  });

  it("hides the usual state only where the row says stopped", () => {
    const css = readFileSync(
      new URL("../../app/components/editor/music-panels.css", import.meta.url),
      "utf8",
    );
    expect(css).toMatch(
      /\.k-row small:has\(\.k-m-stopped\) > \.k-chip\.live \{\s*display: none;/,
    );
  });
});

describe("adding songs", () => {
  it("offers own files first, chosen, with the rights reminder", () => {
    expect(PLACES.map(([key]) => key)).toEqual(["file", "title", "youtube"]);
    const { show } = setup(site(), null);
    const html = show(<AddTracksPanel />);
    expect(html.match(/<input type="radio"[^>]*>/g)?.[0]).toContain("checked");
    expect(html).toContain("你都有權利公開播放");
    expect(html).toContain("挑音檔，或拖進來");
  });

  it("keeps the padding of the reminder over the editor's reset", () => {
    const css = (name: string) =>
      readFileSync(
        new URL(`../../app/components/editor/${name}`, import.meta.url),
        "utf8",
      );
    // The reset is one class and one element, so one class alone loses.
    expect(css("editor.css")).toMatch(/\.k-editor :is\([^)]*\bp\b[^)]*\) \{/);
    expect(css("music-panels.css")).toMatch(
      /^\.k-editor \.k-m-note \{[^}]*padding: 0\.625rem 0\.75rem;/m,
    );
  });
});
