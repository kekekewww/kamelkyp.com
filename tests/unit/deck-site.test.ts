import { describe, expect, it } from "vitest";
import { type Site, SiteSchema } from "../../app/lib/deck/schema";
import {
  applyUnits,
  changes,
  choose,
  merge,
  savable,
  visible,
  withStops,
} from "../../app/lib/deck/site";

const name = (text: string) => ({ zh: text, en: text });
const track = (id: string, more: object = {}) => ({
  id,
  title: name(id),
  source: "title",
  ...more,
});
const video = (id: string, more: object = {}) => ({
  id,
  title: name(id),
  source: "youtube",
  sourceId: `clip-${id}`,
  placement: "track",
  embed: true,
  ...more,
});
const project = (id: string, more: object = {}) => ({
  id,
  title: name(id),
  description: name("desc"),
  role: name("role"),
  ...more,
});
const site = (home: object = {}, software: object = {}): Site =>
  SiteSchema.parse({ schema_version: 1, home, software });
const songs = (...ids: string[]) => site({ tracks: ids.map((x) => track(x)) });
const order = (value: Site) => value.home.tracks.map((row) => row.id);
const unitIds = (live: Site | null, draft: Site) =>
  changes(live, draft)
    .map((change) => change.id)
    .sort();
const all = (live: Site | null, draft: Site) =>
  applyUnits(live, draft, unitIds(live, draft));

/** What a visitor can tell apart: empty text and "shown" switches are no-ops. */
function meaning(value: Site) {
  const result = visible(value);
  for (const page of [result.home, result.software]) {
    for (const [key, text] of Object.entries(page.text))
      if (!text.zh && !text.en) delete page.text[key];
    for (const [key, shown] of Object.entries(page.sections))
      if (shown) delete page.sections[key];
  }
  return result;
}

describe("changes and applyUnits", () => {
  const live = site(
    {
      text: { intro: name("old"), outro: name("keep") },
      sections: { video: true },
      order: ["machine", "works"],
      tracks: [track("a"), track("b", { listed: false })],
    },
    { projects: [project("p")] },
  );

  it("publishing one part leaves the rest of the release as it was", () => {
    const draft = structuredClone(live);
    draft.home.text.intro = name("new");
    draft.home.text.outro = name("unfinished");
    draft.home.tracks[0].title = name("renamed");
    draft.software.projects[0].role = name("other");
    const next = applyUnits(live, draft, ["text:home:intro"]);
    const expected = structuredClone(live);
    expected.home.text.intro = name("new");
    expect(next).toEqual(expected);
    const item = applyUnits(live, draft, ["tracks:a"]);
    const expectedItem = structuredClone(live);
    expectedItem.home.tracks[0].title = name("renamed");
    expect(item).toEqual(expectedItem);
  });

  it("publishes text, section and layout units, including removals", () => {
    const draft = structuredClone(live);
    draft.home.sections.video = false;
    draft.home.order = ["works", "machine"];
    draft.home.text.outro = { zh: "", en: "" };
    draft.software.text.hero = name("hi");
    expect(unitIds(live, draft)).toEqual([
      "layout:home",
      "show:home:video",
      "text:home:outro",
      "text:software:hero",
    ]);
    const layout = applyUnits(live, draft, ["layout:home"]);
    expect(layout.home.order).toEqual(["works", "machine"]);
    expect(layout.home.sections.video).toBe(true);
    expect(meaning(all(live, draft))).toEqual(meaning(draft));
    const back = all(draft, live);
    expect(meaning(back)).toEqual(meaning(live));
  });

  it("publishing everything of a first release equals the draft", () => {
    expect(meaning(all(null, live))).toEqual(meaning(live));
  });

  it("reports and publishes an order-only change", () => {
    const before = songs("a", "b", "c");
    const after = songs("c", "a", "b");
    expect(changes(before, after)).toEqual([
      { id: "sort:tracks", page: "home", kind: "changed" },
    ]);
    expect(order(applyUnits(before, after, ["sort:tracks"]))).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("places new rows by draft order without applying a pending reorder", () => {
    const before = songs("a", "b", "c");
    const draft = songs("first", "c", "mid", "a", "b");
    expect(order(applyUnits(before, draft, ["tracks:mid"]))).toEqual([
      "a",
      "b",
      "c",
      "mid",
    ]);
    expect(order(applyUnits(before, draft, ["tracks:first"]))).toEqual([
      "first",
      "a",
      "b",
      "c",
    ]);
    expect(order(all(before, draft))).toEqual(["first", "c", "mid", "a", "b"]);
  });

  it("releases a track and the video it shows together, both directions", () => {
    const before = site({
      videos: [video("v")],
      tracks: [track("t", { source: "youtube", videoId: "v" })],
    });
    const added = structuredClone(before);
    added.home.videos.push(site({ videos: [video("w")] }).home.videos[0]);
    added.home.tracks[0].videoId = "w";
    const byTrack = applyUnits(before, added, ["tracks:t"]);
    expect(byTrack.home.videos.map((v) => v.id)).toContain("w");
    expect(SiteSchema.safeParse(byTrack).success).toBe(true);

    const removed = site({ tracks: [track("t")] });
    const byVideo = applyUnits(before, removed, ["videos:v"]);
    expect(byVideo.home.videos).toEqual([]);
    expect(byVideo.home.tracks[0].videoId).toBeNull();
    expect(byVideo.home.tracks[0].source).toBe("title");
  });

  it("ignores rows visitors never saw, and reports withdrawn ones", () => {
    const draft = structuredClone(live);
    draft.home.tracks[1].title = name("secret");
    draft.home.tracks.push(
      site({ tracks: [track("n", { listed: false })] }).home.tracks[0],
    );
    expect(changes(live, draft)).toEqual([]);
    draft.home.tracks[0].listed = false;
    expect(unitIds(live, draft)).toEqual(["tracks:a"]);
    expect(visible(all(live, draft)).home.tracks).toEqual([]);
  });

  // Applying every change must show visitors exactly the draft.
  it("keeps the draft order when a hidden row is listed and moved up", () => {
    const before = site({
      tracks: [track("a"), track("b", { listed: false })],
    });
    const draft = songs("b", "a");
    expect(order(visible(all(before, draft)))).toEqual(["b", "a"]);
  });

  it("keeps the draft order for a new row that follows a hidden one", () => {
    const hidden = track("u", { listed: false });
    const before = site({ tracks: [hidden, track("a"), track("b")] });
    const draft = site({
      tracks: [track("a"), track("b"), hidden, track("n")],
    });
    expect(order(visible(all(before, draft)))).toEqual(["a", "b", "n"]);
  });

  it("writes stops without touching the input", () => {
    const before = songs("a", "b");
    const stopped = withStops(before, ["b"]);
    expect(stopped.home.tracks.map((t) => t.playable)).toEqual([true, false]);
    expect(before.home.tracks[1].playable).toBe(true);
  });
});

describe("merge and choose", () => {
  const base = site({
    text: { intro: name("old") },
    tracks: [track("a"), track("b")],
  });
  const edit = (change: (value: Site) => void) => {
    const value = structuredClone(base);
    change(value);
    return value;
  };

  it("joins different fields of one item", () => {
    const mine = edit((s) => {
      s.home.tracks[0].title = name("mine");
    });
    const theirs = edit((s) => {
      s.home.tracks[0].category = "original";
    });
    const result = merge(base, mine, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.site.home.tracks[0]).toMatchObject({
      title: name("mine"),
      category: "original",
    });
  });

  it("keeps both sides of a real collision and lets either be chosen", () => {
    const mine = edit((s) => {
      s.home.text.intro = name("mine");
    });
    const theirs = edit((s) => {
      s.home.text.intro = name("theirs");
    });
    const result = merge(base, mine, theirs);
    expect(result.site.home.text.intro).toEqual(name("mine"));
    expect(result.conflicts).toEqual([
      { id: "text:home:intro", mine: name("mine"), theirs: name("theirs") },
    ]);
    const chosen = choose(
      result.site,
      "text:home:intro",
      result.conflicts[0].theirs,
    );
    expect(chosen.home.text.intro).toEqual(name("theirs"));
    expect(result.site.home.text.intro).toEqual(name("mine"));
  });

  it("asks about a deletion against an edit, in both directions", () => {
    const removed = edit((s) => {
      s.home.tracks.shift();
    });
    const edited = edit((s) => {
      s.home.tracks[0].title = name("edited");
    });
    const one = merge(base, removed, edited);
    expect(one.conflicts).toMatchObject([
      { id: "tracks:a", mine: undefined, theirs: { title: name("edited") } },
    ]);
    expect(order(one.site)).toEqual(["b"]);
    expect(
      order(choose(one.site, "tracks:a", one.conflicts[0].theirs)).sort(),
    ).toEqual(["a", "b"]);
    const two = merge(base, edited, removed);
    expect(two.conflicts).toMatchObject([
      { id: "tracks:a", theirs: undefined },
    ]);
    expect(order(two.site)).toContain("a");
    expect(order(choose(two.site, "tracks:a", undefined))).toEqual(["b"]);
  });

  it("joins one tab adding with another reordering", () => {
    const adds = songs("a", "new", "b");
    const sorts = songs("b", "a");
    for (const [mine, theirs] of [
      [adds, sorts],
      [sorts, adds],
    ]) {
      const result = merge(base, mine, theirs);
      expect(result.conflicts).toEqual([]);
      const ids = order(result.site);
      expect([...ids].sort()).toEqual(["a", "b", "new"]);
      expect(ids.indexOf("b")).toBeLessThan(ids.indexOf("a"));
    }
  });

  it("keeps additions from both tabs", () => {
    const result = merge(base, songs("a", "b", "m"), songs("t", "a", "b"));
    expect(order(result.site)).toEqual(["t", "a", "b", "m"]);
  });

  it("reports two different reorders instead of dropping one", () => {
    const three = songs("a", "b", "c");
    const result = merge(three, songs("b", "a", "c"), songs("a", "c", "b"));
    expect(result.conflicts).not.toEqual([]);
  });
});

describe("savable", () => {
  const saved = songs("a", "b");

  it("holds back half-typed items and sends the rest", () => {
    const typed = structuredClone(saved);
    typed.home.tracks[0].title = { zh: "", en: "" };
    typed.home.tracks[1].title = name("done");
    typed.home.tracks.push({
      ...typed.home.tracks[1],
      id: "n",
      title: { zh: "半", en: "" },
    });
    typed.home.text.intro = name("hello");
    const result = savable(typed, saved);
    expect(result.incomplete.sort()).toEqual(["tracks:a", "tracks:n"]);
    expect(order(result.site)).toEqual(["a", "b"]);
    expect(result.site.home.tracks[0].title).toEqual(name("a"));
    expect(result.site.home.tracks[1].title).toEqual(name("done"));
    expect(result.site.home.text.intro).toEqual(name("hello"));
    expect(typed.home.tracks).toHaveLength(3);
  });

  it("holds a half-typed new video and the track pointing at it", () => {
    const typed = structuredClone(saved);
    const clip = site({ videos: [video("v")] }).home.videos[0];
    typed.home.videos.push({ ...clip, sourceId: "" });
    typed.home.tracks[0].videoId = "v";
    typed.home.tracks[1].title = name("done");
    const result = savable(typed, saved);
    expect(result.incomplete.sort()).toEqual(["tracks:a", "videos:v"]);
    expect(result.site.home.tracks[1].title).toEqual(name("done"));
    expect(result.site.home.videos).toEqual([]);
  });
});

describe("random small sites", () => {
  let seed = 20261223;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const coin = (odds = 0.5) => random() < odds;
  const pick = <T>(values: T[]) => values[Math.floor(random() * values.length)];
  const some = (ids: string[]) =>
    ids
      .filter(() => coin(0.65))
      .map((id) => ({ id, key: random() }))
      .sort((a, b) => a.key - b.key)
      .map(({ id }) => id);
  function make(): Site {
    const clips = some(["v1", "v2", "v3"]).map((id) =>
      video(id, {
        listed: coin(0.7),
        source: pick(["youtube", "file"]),
        title: name(pick(["x", "y"])),
      }),
    );
    const { videos } = site({ videos: clips }).home;
    const tracks = some(["t1", "t2", "t3", "t4"]).map((id) => {
      const shown = videos.length && coin() ? pick(videos) : null;
      return track(id, {
        title: name(pick(["x", "y"])),
        listed: coin(0.7) && (!shown || shown.listed),
        videoId: shown?.id ?? null,
        source: shown?.source === "youtube" && coin() ? "youtube" : "title",
      });
    });
    const text = () =>
      Object.fromEntries(
        some(["a", "b"]).map((key) => [key, name(pick(["", "x", "y"]))]),
      );
    return site(
      {
        text: text(),
        sections: Object.fromEntries(some(["video"]).map((k) => [k, coin()])),
        order: some(["machine", "works"]),
        tracks,
        videos,
      },
      { text: text(), projects: some(["p1", "p2"]).map((id) => project(id)) },
    );
  }

  it("any subset stays valid and merge has identities", () => {
    for (let round = 0; round < 400; round++) {
      const base = make();
      const x = make();
      const live = coin(0.9) ? base : null;
      const chosen = unitIds(live, x).filter(() => coin());
      const next = applyUnits(live, x, chosen);
      const parsed = SiteSchema.safeParse(next);
      expect(parsed.success, JSON.stringify({ live, x, chosen })).toBe(true);
      const mine = merge(base, x, base);
      expect(mine.conflicts).toEqual([]);
      expect(meaning(mine.site), JSON.stringify({ base, x })).toEqual(
        meaning(x),
      );
      const theirs = merge(base, base, x);
      expect(theirs.conflicts).toEqual([]);
      expect(theirs.site).toEqual(x);
    }
  }, 3000);
});
