import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Machine } from "../../app/components/deck/music-controls";
import { MusicPlayer } from "../../app/components/deck/music-player";
import { TrackSchema } from "../../app/lib/deck/schema";
import { FakeAudio, installAudio } from "./deck-audio-fake";

// No DOM here: keep the props of the wave and its range as they are rendered,
// then call their handlers. The file under test may not exist before this work,
// so it is imported inside the tests that need it.
type Runtime = Record<string, (...args: unknown[]) => unknown>;
type Seen = { className?: string; id?: string } | null;
const seen = vi.hoisted(() => ({
  wave: undefined as unknown,
  range: undefined as unknown,
  keep(props: { className?: string; id?: string } | null) {
    if (props?.className === "wave") seen.wave = props;
    if (props?.id === "wave") seen.range = props;
  },
}));
vi.mock("react/jsx-dev-runtime", async (original) => {
  const real = await original<Runtime>();
  return {
    ...real,
    jsxDEV: (type: unknown, props: Seen, ...rest: unknown[]) => {
      seen.keep(props);
      return real.jsxDEV(type, props, ...rest);
    },
  };
});
vi.mock("react/jsx-runtime", async (original) => {
  const real = await original<Runtime>();
  const wrap =
    (name: string) => (type: unknown, props: Seen, key?: unknown) => {
      seen.keep(props);
      return real[name](type, props, key);
    };
  return { ...real, jsx: wrap("jsx"), jsxs: wrap("jsxs") };
});

type Saved = { id: string; side: string; seconds: number; file: string | null };
type Resumable = MusicPlayer & {
  snapshot(): Saved | null;
  restore(saved: Saved): void;
};

const make = (id: string, extra: object = {}) =>
  TrackSchema.parse({
    id,
    title: { zh: "測試", en: "Test" },
    afterId: "second",
    beforeId: "first",
    ...extra,
  });
const tracks = [make("a"), make("b"), make("c", { comparison: "none" })];
const create = (pool = tracks) => new MusicPlayer(pool, () => {}) as Resumable;
const ticket = vi.fn(async (_url: string, init: RequestInit) => {
  const { id, side } = JSON.parse(String(init.body));
  return Response.json({
    url: `/api/deck/audio?ticket=${id}-${side}`,
    expiresAt: Date.now() + 180000,
  });
});
const flush = () => vi.advanceTimersByTimeAsync(0);
const saved: Saved = { id: "b", side: "after", seconds: 17, file: "second" };

beforeEach(() => {
  vi.useFakeTimers();
  installAudio();
  vi.stubGlobal("fetch", ticket);
  ticket.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("saving and restoring the song", () => {
  it("has nothing to save before the first press", () => {
    const player = create();
    expect(player.snapshot()).toBeNull();
    player.dispose();
  });

  it("saves the song, side, position and file, playing or paused", async () => {
    const player = create();
    player.choose(tracks[1]);
    await flush();
    player.seek(17);
    await flush();
    expect(player.snapshot()).toEqual(saved);
    player.pause();
    expect(player.snapshot()).toEqual(saved);
    player.dispose();
  });

  it("restores paused without a ticket, then plays from there", async () => {
    const player = create();
    player.restore({ ...saved, side: "before" });
    await flush();
    expect(player.state.status).toBe("paused");
    expect(player.state.track.id).toBe("b");
    expect(player.state.side).toBe("before");
    expect(player.state.seconds).toBe(17);
    expect(ticket).not.toHaveBeenCalled();
    player.toggle();
    await flush();
    expect(player.state.status).toBe("playing");
    expect(player.state.track.id).toBe("b");
    expect(ticket).toHaveBeenCalledTimes(2);
    for (const side of ["before", "after"] as const) {
      expect(FakeAudio.side(side).currentTime).toBe(17);
      expect(FakeAudio.side(side).paused).toBe(false);
    }
    player.dispose();
  });

  it("ignores a song that was stopped or unlisted since", () => {
    const player = create([tracks[0]]);
    const before = player.state;
    player.restore(saved);
    expect(player.state).toEqual(before);
    player.dispose();
    expect(ticket).not.toHaveBeenCalled();
  });

  it.each([
    ["c", "before"],
    ["b", "vocal"],
  ])("uses the finished side when %s has no %s", (id, side) => {
    const player = create();
    player.restore({ ...saved, id, side });
    expect(player.state.track.id).toBe(id);
    expect(player.state.side).toBe("after");
    expect(player.state.status).toBe("paused");
    player.dispose();
  });

  it("starts over when the file was replaced", () => {
    const player = create();
    player.restore({ ...saved, file: "older" });
    expect(player.state.track.id).toBe("b");
    expect(player.state.status).toBe("paused");
    expect(player.state.seconds).toBe(0);
    player.dispose();
  });

  it.each([
    ["past the new end", 12, 0],
    ["exactly at the new end", 17, 0],
    ["still before the new end", 17.5, 17],
    ["in a song without an end", undefined, 17],
  ])("handles a saved position %s", async (_name, end, seconds) => {
    const player = create([tracks[0], make("b", { end }), tracks[2]]);
    player.restore(saved);
    expect(player.state.status).toBe("paused");
    expect(player.state.seconds).toBe(seconds);
    // The press plays this song, not the one after it.
    player.toggle();
    await flush();
    expect(player.state.track.id).toBe("b");
    expect(player.state.status).toBe("playing");
    expect(FakeAudio.side("after").currentTime).toBe(seconds);
    player.dispose();
  });

  it("does not take over a song already in use", async () => {
    const player = create();
    player.choose(tracks[0]);
    await flush();
    player.restore(saved);
    expect(player.state.track.id).toBe("a");
    expect(player.state.status).toBe("playing");
    player.pause();
    player.restore(saved);
    expect(player.state.track.id).toBe("a");
    player.dispose();
  });
});

const origin = "https://example.invalid";
function browser(
  type: string,
  referrer = "",
  storage?: Partial<Storage>,
): Map<string, string> {
  const held = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
    ...storage,
  });
  arrive(type, referrer);
  return held;
}
function arrive(type: string, referrer = "") {
  vi.stubGlobal("performance", {
    now: () => Date.now(),
    getEntriesByType: (name: string) =>
      name === "navigation" ? [{ type }] : [],
  });
  vi.stubGlobal("document", { referrer });
  vi.stubGlobal("location", { origin });
}
async function leave() {
  const { keepSong } = await import("../../app/components/deck/resume");
  const player = create();
  player.choose(tracks[1]);
  await flush();
  player.seek(17);
  await flush();
  player.pause();
  keepSong(player);
  player.dispose();
  ticket.mockClear();
}
async function come() {
  const { takeSong } = await import("../../app/components/deck/resume");
  const player = create();
  takeSong(player);
  player.dispose();
  return player.state;
}

describe("keeping the song between pages", () => {
  it.each([
    ["back_forward", ""],
    ["navigate", `${origin}/zh/software`],
  ])("comes back after %s %s", async (type, referrer) => {
    const held = browser("navigate");
    await leave();
    expect(held.size).toBe(1);
    arrive(type, referrer);
    const state = await come();
    expect(state.status).toBe("paused");
    expect(state.track.id).toBe("b");
    expect(state.seconds).toBe(17);
    expect(ticket).not.toHaveBeenCalled();
    // Read once only.
    expect(held.size).toBe(0);
    expect((await come()).status).toBe("idle");
  });

  it.each([
    ["reload", `${origin}/zh`],
    ["navigate", ""],
    ["navigate", "https://other.invalid/"],
    ["navigate", `${origin}.other.invalid/`],
  ])("starts over after %s from '%s'", async (type, referrer) => {
    const held = browser("navigate");
    await leave();
    arrive(type, referrer);
    expect((await come()).status).toBe("idle");
    expect(held.size).toBe(0);
  });

  it("keeps nothing when nothing was played", async () => {
    const held = browser("back_forward");
    const { keepSong } = await import("../../app/components/deck/resume");
    const player = create();
    keepSong(player);
    expect(held.size).toBe(0);
    player.dispose();
  });

  it("survives blocked storage", async () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    browser("back_forward", "", {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
    });
    await expect(leave()).resolves.toBeUndefined();
    await expect(come()).resolves.toMatchObject({ status: "idle" });
  });
});

function wave() {
  const player = create();
  const seek = vi.spyOn(player, "seek").mockImplementation(() => {});
  const data = { waveform: [0.5], durationMs: 60_000, volume: 1 };
  seen.wave = seen.range = undefined;
  renderToStaticMarkup(
    <Machine
      player={player}
      only={false}
      lang="zh"
      analysis={{ first: data, second: data }}
      heading="h"
      works={false}
    />,
  );
  const box = seen.wave as Record<string, ((e: unknown) => void) | undefined>;
  const range = seen.range as { onKeyDown(e: unknown): void };
  expect(box).toBeDefined();
  expect(range).toBeDefined();
  // The wave spans x 100 to 300 for the 60 seconds.
  const currentTarget = {
    getBoundingClientRect: () => ({ left: 100, top: 0, width: 200 }),
    setPointerCapture: vi.fn(),
    hasPointerCapture: () => false,
    releasePointerCapture: vi.fn(),
  };
  const send = (
    name: "Down" | "Move" | "Up" | "Cancel",
    x: number,
    y = 50,
    pointerType = "touch",
    tagName = "path",
  ) =>
    box[`onPointer${name}`]?.({
      pointerType,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: x,
      clientY: y,
      target: { tagName },
      currentTarget,
      preventDefault() {},
    });
  return { player, seek, send, range };
}
const sought = (seek: { mock: { calls: unknown[][] } }) =>
  seek.mock.calls.map((call) => call[0]);

describe("touching the wave", () => {
  it.each(["touch", "pen"])("follows a sideways drag: %s", (kind) => {
    const { player, seek, send } = wave();
    send("Down", 150, 50, kind);
    send("Move", 155, 51, kind);
    expect(seek).not.toHaveBeenCalled();
    send("Move", 200, 55, kind);
    expect(sought(seek)).toEqual([30]);
    send("Move", 250, 90, kind);
    expect(sought(seek)).toEqual([30, 45]);
    send("Move", 900, 90, kind);
    expect(sought(seek).at(-1)).toBeCloseTo(59.95);
    send("Move", 0, 90, kind);
    expect(sought(seek).at(-1)).toBe(0);
    send("Up", 0, 90, kind);
    seek.mockClear();
    send("Move", 200, 90, kind);
    expect(seek).not.toHaveBeenCalled();
    player.dispose();
  });

  it("seeks to a single tap when it is lifted", () => {
    const { player, seek, send } = wave();
    send("Down", 250);
    expect(seek).not.toHaveBeenCalled();
    send("Up", 250);
    expect(sought(seek)).toEqual([45]);
    player.dispose();
  });

  it("leaves a vertical swipe alone", () => {
    const { player, seek, send } = wave();
    send("Down", 150, 50);
    send("Move", 152, 80);
    send("Move", 250, 90);
    send("Up", 250, 90);
    expect(seek).not.toHaveBeenCalled();
    send("Down", 150, 50);
    send("Cancel", 150, 53);
    send("Up", 150, 53);
    expect(seek).not.toHaveBeenCalled();
    player.dispose();
  });

  it("leaves a press on the range to the range", () => {
    const { player, seek, send } = wave();
    send("Down", 150, 50, "mouse", "INPUT");
    send("Move", 250, 50, "mouse", "INPUT");
    send("Up", 250, 50, "mouse", "INPUT");
    expect(seek).not.toHaveBeenCalled();
    player.dispose();
  });

  // Passes before this work too: guards the keys.
  it("still moves five seconds with the arrow keys", () => {
    const { player, seek, range } = wave();
    for (const key of ["ArrowRight", "ArrowLeft"])
      range.onKeyDown({ key, preventDefault() {} });
    expect(sought(seek)).toEqual([5, 0]);
    player.dispose();
  });

  it("lets touches fall through the range to the wave", () => {
    const css = readFileSync(
      new URL("../../app/components/deck/music.css", import.meta.url),
      "utf8",
    );
    expect(css).toMatch(
      /@media \(pointer: coarse\) \{\s*\.machine \.wave input \{\s*pointer-events: none;/,
    );
  });
});
