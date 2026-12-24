import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Music } from "../../app/components/deck/music";
import type { MusicPlayer } from "../../app/components/deck/music-player";
import { SiteSchema } from "../../app/lib/deck/schema";
import { installAudio } from "./deck-audio-fake";

// No DOM here: keep the effects and the player the page makes, then run its
// own effect by hand. This fails if the page stops saving or taking the song.
const made = vi.hoisted(() => ({
  effects: [] as (() => unknown)[],
  players: [] as unknown[],
}));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useEffect: (effect: () => unknown) => {
      made.effects.push(effect);
    },
  };
});
vi.mock("../../app/components/deck/music-player", async (original) => {
  const real =
    await original<typeof import("../../app/components/deck/music-player")>();
  class Kept extends real.MusicPlayer {
    constructor(...args: ConstructorParameters<typeof real.MusicPlayer>) {
      super(...args);
      made.players.push(this);
    }
  }
  return { ...real, MusicPlayer: Kept };
});

const origin = "https://example.invalid";
const site = (second: object = {}) =>
  SiteSchema.parse({
    schema_version: 1,
    software: {},
    home: {
      tracks: ["a", "b"].map((id) => ({
        id,
        title: { zh: id, en: id },
        afterId: `${id}-after`,
        beforeId: `${id}-before`,
        ...(id === "b" ? second : {}),
      })),
    },
  });
const ticket = vi.fn(async (_url: string, init: RequestInit) => {
  const { id, side } = JSON.parse(String(init.body));
  return Response.json({
    url: `/api/deck/audio?ticket=${id}-${side}`,
    expiresAt: Date.now() + 180000,
  });
});
const flush = () => vi.advanceTimersByTimeAsync(0);
const held = new Map<string, string>();

beforeEach(() => {
  vi.useFakeTimers();
  held.clear();
  ticket.mockClear();
  vi.stubGlobal("fetch", ticket);
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A new document showing the home page, with its effect running. */
function visit(type: string, referrer = "", page = site()) {
  installAudio();
  vi.stubGlobal("performance", {
    now: () => Date.now(),
    getEntriesByType: () => [{ type }],
  });
  vi.stubGlobal("document", { referrer });
  vi.stubGlobal("location", { origin });
  made.effects.length = 0;
  made.players.length = 0;
  renderToStaticMarkup(
    <Music site={page} analysis={{}} lang="zh" order={["machine"]} />,
  );
  const own = made.effects.filter((f) => /pagehide/.test(String(f)));
  expect(own).toHaveLength(1);
  const close = own[0]() as () => void;
  return {
    player: made.players.at(-1) as MusicPlayer,
    hide: () => window.dispatchEvent(new Event("pagehide")),
    close,
  };
}

/** Play the second song to 21 s and leave the page. */
async function playAndLeave() {
  const page = visit("navigate");
  page.player.next();
  await flush();
  page.player.seek(21);
  await flush();
  expect(page.player.state.status).toBe("playing");
  page.hide();
  expect(page.player.state.status).toBe("paused");
  page.close();
  ticket.mockClear();
}

describe("the page keeps the song", () => {
  it("saves nothing when nothing was played", () => {
    const page = visit("navigate");
    page.hide();
    expect(held.size).toBe(0);
    page.close();
  });

  it("saves on pagehide", async () => {
    await playAndLeave();
    expect(held.size).toBe(1);
  });

  it("shows the same song paused on return, without a ticket", async () => {
    await playAndLeave();
    const page = visit("back_forward");
    expect(page.player.state).toMatchObject({
      status: "paused",
      seconds: 21,
      track: { id: "b" },
    });
    expect(ticket).not.toHaveBeenCalled();
    page.close();
  });

  it.each([{ playable: false }, { listed: false }, { source: "title" }])(
    "drops a song changed to %o",
    async (change) => {
      await playAndLeave();
      const page = visit("back_forward", "", site(change));
      expect(page.player.state).toMatchObject({
        status: "idle",
        track: { id: "a" },
      });
      page.close();
    },
  );

  it("starts a replaced file from the beginning", async () => {
    await playAndLeave();
    const page = visit(
      "navigate",
      `${origin}/zh/software`,
      site({ afterId: "new" }),
    );
    expect(page.player.state).toMatchObject({
      status: "paused",
      seconds: 0,
      track: { id: "b" },
    });
    page.close();
  });

  it("starts over after a reload", async () => {
    await playAndLeave();
    const page = visit("reload", `${origin}/zh`);
    expect(page.player.state.status).toBe("idle");
    page.close();
  });
});
