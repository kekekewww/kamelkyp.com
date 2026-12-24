import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MusicPlayer, playable } from "../../app/components/deck/music-player";
import { TrackSchema } from "../../app/lib/deck/schema";
import {
  advancePlayback,
  expectFade,
  FakeAudio,
  installAudio,
} from "./deck-audio-fake";

const tracks = ["a", "b", "c"].map((id) =>
  TrackSchema.parse({
    id,
    title: { zh: "測試", en: "Test" },
    afterId: "second",
    beforeId: "first",
  }),
);
const ticket = vi.fn(async (_url: string, init: RequestInit) => {
  const { id, side } = JSON.parse(String(init.body));
  return Response.json({
    url: `/api/deck/audio?ticket=${id}-${side}`,
    expiresAt: Date.now() + 180000,
  });
});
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

it("requests both tickets on interaction and fades in place", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.setVolume(1);
  expect(ticket).not.toHaveBeenCalled();
  player.toggle();
  expect(ticket).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket).toHaveBeenCalledWith(
    "/api/deck/audio",
    expect.objectContaining({ method: "POST", cache: "no-store" }),
  );
  expect(player.state.status).toBe("playing");
  const before = FakeAudio.side("before");
  const after = FakeAudio.side("after");
  before.currentTime = 17.25;
  after.currentTime = 17.25;
  player.switchSide("after");
  expectFade(before, after);
  vi.advanceTimersByTime(15);
  player.switchSide("before");
  expectFade(after, before);
  vi.advanceTimersByTime(100);
  expect(player.state.side).toBe("before");
  expect(before.currentTime).toBe(17.25);
  expect(after.currentTime).toBe(17.25);
  expect(FakeAudio.side("before")).toBe(before);
  expect(FakeAudio.side("after")).toBe(after);
  expect(ticket).toHaveBeenCalledTimes(2);
  player.dispose();
  for (const audio of [before, after]) {
    expect(audio.paused).toBe(true);
    expect(audio.src).toBe("");
  }
});

it("falls back to muting and keeps both sides aligned through pause and seek", async () => {
  installAudio(false);
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  const before = FakeAudio.side("before");
  const after = FakeAudio.side("after");
  expect(before.muted).toBe(false);
  expect(after.muted).toBe(true);
  player.pause();
  player.seek(24);
  player.switchSide("after");
  await vi.advanceTimersByTimeAsync(0);
  expect(player.state.status).toBe("paused");
  for (const audio of [before, after]) {
    expect(audio.paused).toBe(true);
    expect(audio.currentTime).toBe(24);
  }
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  expect(before.muted).toBe(true);
  expect(after.muted).toBe(false);
  expect(before.paused).toBe(false);
  expect(after.paused).toBe(false);
  expect(ticket).toHaveBeenCalledTimes(2);
  player.dispose();
});

it("renews both tickets at the selected playhead and stops both on refusal", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  player.switchSide("after");
  vi.advanceTimersByTime(175000);
  const active = FakeAudio.side("after");
  active.currentTime = 38;
  active.ontimeupdate?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket).toHaveBeenCalledTimes(4);
  expect(player.state.status).toBe("playing");
  expect(player.state.side).toBe("after");
  expect(active.paused).toBe(false);
  await advancePlayback();
  expect(active.paused).toBe(true);
  expect(active.src).toBe("");
  expect(FakeAudio.side("after")).not.toBe(active);
  for (const audio of [FakeAudio.side("before"), FakeAudio.side("after")]) {
    expect(audio.currentTime).toBeCloseTo(38.1);
    expect(audio.paused).toBe(false);
  }
  ticket.mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.advanceTimersByTime(175000);
  FakeAudio.side("after").ontimeupdate?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(player.state.status).toBe("error");
  for (const audio of FakeAudio.all) {
    expect(audio.paused).toBe(true);
    expect(audio.src).toBe("");
  }
  player.dispose();
});

it("only requests the after ticket for a single file", async () => {
  const player = new MusicPlayer([{ ...tracks[0], beforeId: null }], () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  player.switchSide("before");
  expect(ticket).toHaveBeenCalledTimes(1);
  expect(FakeAudio.side("after").paused).toBe(false);
  player.dispose();
});

it("ignores tickets arriving after disposal", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  player.dispose();
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeAudio.all.every((audio) => audio.paused)).toBe(true);
});

it("rejects inactive tracks and plays each eligible item once before repeating", async () => {
  for (const change of [
    { listed: false },
    { playable: false },
    { source: "title" as const },
    { afterId: null },
  ]) {
    expect(playable({ ...tracks[0], ...change })).toBe(false);
  }
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  const first = player.state.track;
  FakeAudio.side("after").onended?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(player.state.track.id).toBe(first.id);
  FakeAudio.side("before").onended?.();
  await vi.advanceTimersByTimeAsync(0);
  const second = player.state.track;
  player.next();
  await vi.advanceTimersByTimeAsync(0);
  expect(new Set([first.id, second.id, player.state.track.id]).size).toBe(3);
  player.previous();
  await vi.advanceTimersByTimeAsync(0);
  expect(player.state.track.id).toBe(second.id);
  player.dispose();
});

it("keeps the current mix until the requested side can play in sync", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  const before = FakeAudio.side("before");
  const after = FakeAudio.side("after");
  before.currentTime = 9;
  after.currentTime = 4;
  after.readyState = 2;
  player.switchSide("after");
  vi.advanceTimersByTime(400);
  expect(before.gain?.value).toBe(1);
  expect(after.gain?.value).toBe(0);
  after.readyState = 4;
  vi.advanceTimersByTime(100);
  expect(before.currentTime).toBe(9);
  expect(after.currentTime).toBeCloseTo(9, 1);
  expect(before.gain?.value).toBe(1);
  vi.advanceTimersByTime(100);
  expectFade(before, after);
  expect(ticket).toHaveBeenCalledTimes(2);
  player.dispose();
});

it("does not play or reset a seek if paused while tickets are pending", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.switchSide("after");
  expect(ticket).not.toHaveBeenCalled();
  player.toggle();
  player.seek(7);
  player.pause();
  player.switchSide("before");
  await vi.advanceTimersByTimeAsync(0);
  expect(player.state.status).toBe("paused");
  expect(player.state.side).toBe("before");
  for (const audio of FakeAudio.all) {
    expect(audio.play).not.toHaveBeenCalled();
    expect(audio.currentTime).toBe(7);
  }
  player.dispose();
});

it("preserves the last seek and side while renewal is pending", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  vi.advanceTimersByTime(176000);
  const before = FakeAudio.side("before");
  before.currentTime = 15;
  before.ontimeupdate?.();
  player.seek(32);
  player.switchSide("after");
  player.seek(36);
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket).toHaveBeenCalledTimes(4);
  expect(player.state.status).toBe("playing");
  await advancePlayback();
  expect(FakeAudio.side("after").gain?.value).toBe(1);
  for (const audio of [FakeAudio.side("before"), FakeAudio.side("after")])
    expect(audio.currentTime).toBeCloseTo(36.1);
  player.dispose();
});

it("preserves the optional processed vocal and the explicit end marker", async () => {
  const player = new MusicPlayer(
    [{ ...tracks[0], comparison: "vocal", vocalId: "third", end: 12 }],
    () => {},
  );
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket).toHaveBeenCalledTimes(3);
  player.switchSide("vocal");
  const vocal = FakeAudio.all.find((a) => a.src.endsWith("vocal"));
  expect(vocal?.gain?.value).toBe(1);
  expect(FakeAudio.side("before").gain?.value).toBe(0);
  expect(FakeAudio.side("after").gain?.value).toBe(0);
  if (!vocal) throw new Error("Missing vocal");
  vocal.currentTime = 12;
  vocal.ontimeupdate?.();
  expect(player.state.status).toBe("paused");
  expect(player.state.seconds).toBe(0);
  expect(FakeAudio.all.every((a) => a.paused)).toBe(true);
});

it("seeks before refreshing a paused ticket without losing a later resume", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  FakeAudio.side("before").currentTime = 13;
  player.pause();
  vi.advanceTimersByTime(181000);
  player.seek(28, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(player.state.seconds).toBe(28);
  expect(player.state.status).toBe("playing");
  expect(ticket).toHaveBeenCalledTimes(4);
  player.dispose();
});

it("stops all channels if a background stream fails before expiry", async () => {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(0);
  FakeAudio.side("after").onerror?.();
  expect(player.state.status).toBe("error");
  expect(FakeAudio.all.every((audio) => audio.paused && !audio.src)).toBe(true);
  expect(ticket).toHaveBeenCalledTimes(2);
  player.dispose();
});

const quiet = () => FakeAudio.all.every((audio) => audio.paused && !audio.src);
const asked = (side: string) =>
  ticket.mock.calls.filter(([, init]) => String(init.body).includes(side));

// Play to the moment of the first renewal, whose first reply is given here.
async function renewWith(reply: () => Promise<Response>) {
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(125_000);
  ticket.mockImplementationOnce(reply);
  const before = FakeAudio.side("before");
  before.currentTime = 15;
  before.ontimeupdate?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(asked("before")).toHaveLength(2);
  expect(asked("after")).toHaveLength(2);
  return { player, before };
}

it.each([
  ["a 500 reply", async () => new Response(null, { status: 500 })],
  ["a 503 reply", async () => new Response(null, { status: 503 })],
  [
    "a dropped connection",
    async () => {
      throw new TypeError("Failed to fetch");
    },
  ],
] as [string, () => Promise<Response>][])(
  "plays on and asks once more after %s during renewal",
  async (_name, reply) => {
    const { player, before } = await renewWith(reply);
    expect(player.state.status).toBe("playing");
    expect(before.paused).toBe(false);
    await vi.advanceTimersByTimeAsync(1100);
    expect(asked("before")).toHaveLength(3);
    expect(asked("after")).toHaveLength(2);
    await advancePlayback();
    expect(before.src).toBe("");
    expect(FakeAudio.side("before").paused).toBe(false);
    // Past the end of the first tickets.
    await vi.advanceTimersByTimeAsync(65_000);
    expect(player.state.status).toBe("playing");
    expect(FakeAudio.side("before").paused).toBe(false);
    expect(ticket).toHaveBeenCalledTimes(5);
    player.dispose();
  },
);

it.each([
  ["403", () => new Response(null, { status: 403 })],
  ["404", () => new Response(null, { status: 404 })],
  ["429", () => new Response(null, { status: 429 })],
  ["no url", () => Response.json({ expiresAt: Date.now() + 180_000 })],
  ["an empty body", () => Response.json(null)],
  ["a page instead of a ticket", () => new Response("<html>")],
] as [string, () => Response][])(
  "stops at once and for good when a renewal gets %s",
  async (_name, reply) => {
    const { player } = await renewWith(async () => reply());
    expect(player.state.status).toBe("error");
    expect(quiet()).toBe(true);
    const made = FakeAudio.all.length;
    await vi.advanceTimersByTimeAsync(200_000);
    expect(player.state.status).toBe("error");
    expect(quiet()).toBe(true);
    expect(FakeAudio.all).toHaveLength(made);
    expect(ticket).toHaveBeenCalledTimes(4);
    player.dispose();
  },
);

it("keeps to the time left when the device clock is set back", async () => {
  let calls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (...args: Parameters<typeof ticket>) => {
      // No renewal ever answers.
      if (++calls > 2) return new Promise<Response>(() => {});
      const permit = (await (await ticket(...args)).json()) as object;
      return Response.json({ ...permit, validFor: 180_000 });
    }),
  );
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(30_000);
  vi.setSystemTime(Date.now() - 3_600_000);
  await vi.advanceTimersByTimeAsync(1000);
  FakeAudio.side("before").ontimeupdate?.();
  await vi.advanceTimersByTimeAsync(148_000);
  expect(player.state.status).toBe("playing");
  expect(FakeAudio.side("before").paused).toBe(false);
  await vi.advanceTimersByTimeAsync(1100);
  expect(player.state.status).toBe("error");
  expect(quiet()).toBe(true);
  player.dispose();
});

it("still renews in time after the device clock is set back", async () => {
  const issue = vi.fn(async (_url: string, init: RequestInit) => {
    const { id, side } = JSON.parse(String(init.body));
    return Response.json({
      url: `/api/deck/audio?ticket=${id}-${side}`,
      // The server's own clock, which nobody touches.
      expiresAt: 1_800_000_000_000 + performance.now() + 180_000,
      validFor: 180_000,
    });
  });
  vi.stubGlobal("fetch", issue);
  const player = new MusicPlayer(tracks, () => {});
  player.toggle();
  await vi.advanceTimersByTimeAsync(30_000);
  vi.setSystemTime(Date.now() - 3_600_000);
  await vi.advanceTimersByTimeAsync(95_000);
  const old = FakeAudio.side("before");
  old.currentTime = 15;
  old.ontimeupdate?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(issue).toHaveBeenCalledTimes(4);
  await advancePlayback();
  expect(old.src).toBe("");
  await vi.advanceTimersByTimeAsync(65_000);
  expect(player.state.status).toBe("playing");
  expect(FakeAudio.side("before").paused).toBe(false);
  player.dispose();
});
