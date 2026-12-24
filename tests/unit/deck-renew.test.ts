import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Permit, Transport } from "../../app/components/deck/transport";
import {
  advancePlayback,
  expectFade,
  FakeAudio,
  installAudio,
} from "./deck-audio-fake";

type Side = "before" | "after";

// Make the browser wait for the second URL, even after both tickets arrive.
// The fake gain exposes the scheduled endpoint, not a measurement of output.
class DelayedAudio extends FakeAudio {
  duration = 360;
  playbackRate = 1;
  seeking = false;
  buffered = { length: 0, start: () => 0, end: () => 360 };

  constructor() {
    super();
    this.load.mockImplementation(() => {
      this.readyState = 0;
      if (this.src.startsWith("/old/")) this.ready();
    });
  }

  ready() {
    this.readyState = 4;
    this.onloadedmetadata?.();
    this.dispatchEvent(new Event("loadedmetadata"));
    this.dispatchEvent(new Event("canplay"));
  }
}

function permit(side: Side, generation: "old" | "next"): Permit {
  return { url: `/${generation}/${side}`, expiresAt: Date.now() + 180000 };
}

function audible() {
  return FakeAudio.all.filter(
    (a) => !a.paused && !a.muted && a.gain?.value === 1,
  );
}

function elapse(pair: FakeAudio[], seconds: number) {
  for (const audio of pair) audio.currentTime = seconds;
  for (const audio of pair) audio.ontimeupdate?.();
}

const notify = vi.fn();
let player: Transport<Side>;

beforeEach(() => {
  vi.useFakeTimers();
  installAudio();
  vi.stubGlobal("Audio", DelayedAudio);
  notify.mockClear();
  player = new Transport<Side>(notify, vi.fn());
});

afterEach(() => {
  player.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function renewing(
  next = async (side: Side, _signal: AbortSignal) => permit(side, "next"),
) {
  let initial = true;
  const ticket = vi.fn(async (side: Side, signal: AbortSignal) =>
    initial ? permit(side, "old") : next(side, signal),
  );
  await player.open({ sides: ["before", "after"], ticket }, "before", 0);
  initial = false;
  const old = [FakeAudio.side("before"), FakeAudio.side("after")];
  expect(audible()).toEqual([old[0]]);
  notify.mockClear();
  vi.advanceTimersByTime(120000);
  elapse(old, 120);
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket.mock.calls.map(([side]) => side)).toEqual([
    "before",
    "after",
    "before",
    "after",
  ]);
  return { old, ticket };
}

it("keeps playing during a slow renewal, then follows the live playhead and latest A/B choice", async () => {
  const { old, ticket } = await renewing();
  const replacements = FakeAudio.all.filter((a) =>
    a.src.startsWith("/next/"),
  ) as DelayedAudio[];
  expect(replacements).toHaveLength(2);
  expect(audible()).toEqual([old[0]]);
  player.select("after");
  vi.advanceTimersByTime(100);
  expect(audible()).toEqual([old[1]]);
  for (let i = 1; i <= 40; i++) {
    elapse(old, 120 + i);
    vi.advanceTimersByTime(1000);
    expect(audible()).toEqual([old[1]]);
    expect(old[1].src).toBe("/old/after");
    expect(old[1].load).toHaveBeenCalledTimes(1);
  }
  for (const audio of replacements) audio.ready();
  await vi.advanceTimersByTimeAsync(500);
  expect(audible()).toEqual([old[1]]);
  await advancePlayback();
  const after = FakeAudio.side("after");
  const before = FakeAudio.side("before");
  expect(after.src).toBe("/next/after");
  expect(before.src).toBe("/next/before");
  expect(audible()).toEqual([after]);
  for (const audio of replacements)
    expect(Math.abs(audio.currentTime - 160)).toBeLessThanOrEqual(1);
  expect(old.every((a) => a.paused && !a.src)).toBe(true);
  expect(notify).not.toHaveBeenCalledWith(
    expect.objectContaining({ status: "paused" }),
  );
  player.select("before");
  vi.advanceTimersByTime(100);
  expect(audible()).toEqual([before]);
  expect(ticket).toHaveBeenCalledTimes(4);
});

it("never lets buffered media outlive its ticket while replacements are stalled", async () => {
  const { old } = await renewing();
  vi.advanceTimersByTime(59999);
  expect(audible()).toEqual([old[0]]);
  vi.advanceTimersByTime(1);
  expect(old.every((a) => a.paused && !a.src)).toBe(true);
  expect(audible()).toEqual([]);
});

it("silences both sides on a single rejected renewal", async () => {
  await renewing(async (side) => {
    if (side === "after") throw new Error("refused");
    return permit(side, "next");
  });
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ status: "error", error: "ticket" }),
  );
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
});

it("discards an expired replacement before assigning its URL", async () => {
  await renewing(async (side) => ({
    url: `/expired/${side}`,
    expiresAt: Date.now(),
  }));
  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ status: "error", error: "ticket" }),
  );
  expect(FakeAudio.all).toHaveLength(2);
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
});

it("aborts both requests and ignores late successes after stop", async () => {
  let finish = () => {};
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const { ticket } = await renewing(async (side) => {
    await wait;
    return permit(side, "next");
  });
  player.stop();
  for (const [, signal] of ticket.mock.calls.slice(2))
    expect(signal.aborted).toBe(true);
  notify.mockClear();
  finish();
  await vi.advanceTimersByTimeAsync(61000);
  expect(notify).not.toHaveBeenCalled();
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
});

it("does not restart an intentionally paused player on late metadata", async () => {
  await renewing();
  const late = FakeAudio.all.filter((a) => a.src.startsWith("/next/"));
  expect(late).toHaveLength(2);
  player.pause();
  notify.mockClear();
  for (const audio of late) (audio as DelayedAudio).ready();
  await vi.advanceTimersByTimeAsync(61000);
  expect(FakeAudio.all.every((a) => a.paused)).toBe(true);
  expect(notify).not.toHaveBeenCalledWith(
    expect.objectContaining({ status: "playing" }),
  );
});

it("keeps a lagging replacement silent until it advances in sync and ramps for 60 ms", async () => {
  const { old } = await renewing();
  const pair = FakeAudio.all.slice(2) as DelayedAudio[];
  for (const a of pair) a.ready();
  elapse(old, 123);
  vi.advanceTimersByTime(100);
  expect(pair[0].playbackRate).toBeGreaterThan(1);
  expect(audible()).toEqual([old[0]]);
  expect(old[0].currentTime).toBe(123);
  for (const a of pair) a.buffered.length = 1;
  vi.advanceTimersByTime(100);
  expect(pair[0].currentTime).toBeCloseTo(123.03);
  expect(audible()).toEqual([old[0]]);
  player.seek(151);
  pair[0].seeking = true;
  await advancePlayback();
  expect(audible()).toEqual([old[0]]);
  pair[0].seeking = false;
  vi.advanceTimersByTime(100);
  for (const a of [...old, ...pair]) a.currentTime = 151.2;
  vi.advanceTimersByTime(100);
  expect(audible()).toEqual([pair[0]]);
  expectFade(old[0], pair[0]);
  vi.advanceTimersByTime(90);
  expect(old.every((a) => a.paused && !a.src)).toBe(true);
  expect(pair[0].playbackRate).toBe(1);
});

it("renews a single rendition twice without Web Audio, releasing every old URL", async () => {
  installAudio(false);
  vi.stubGlobal("Audio", DelayedAudio);
  const ticket = vi.fn(async (side: Side) => permit(side, "old"));
  await player.open({ sides: ["after"], ticket }, "after", 0);
  for (let n = 1; n <= 2; n++) {
    const last = FakeAudio.side("after");
    vi.advanceTimersByTime(120000);
    elapse([last], 120 * n);
    await vi.advanceTimersByTimeAsync(0);
    expect(last.muted).toBe(false);
    expect(FakeAudio.all.at(-1)?.muted).toBe(true);
    await advancePlayback();
    expect(last.src).toBe("");
    const current = FakeAudio.side("after");
    expect(current.muted).toBe(false);
    expect(current.currentTime).toBeCloseTo(120 * n + 0.1);
    expect(ticket).toHaveBeenCalledTimes(n + 1);
  }
});

it("stops the old and next generation if a replacement Range fails", async () => {
  await renewing();
  FakeAudio.all.at(-1)?.onerror?.();
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
  expect(notify).toHaveBeenCalledWith({ status: "error", error: "media" });
});

it.each(["aligned", "delayed"])(
  "corrects a buffered WebKit seek on silent channels without changing playback rate (%s start)",
  async (start) => {
    vi.stubGlobal("navigator", { vendor: "Apple Computer, Inc." });
    const { old } = await renewing();
    const pair = FakeAudio.all.slice(2) as DelayedAudio[];
    for (const a of pair) a.ready();
    elapse(old, 123);
    vi.advanceTimersByTime(100);
    expect(pair[0].currentTime).toBe(120);
    for (const a of pair) a.buffered.length = 1;
    vi.advanceTimersByTime(100);
    expect(pair[0].currentTime).toBeCloseTo(123.41);
    expect(pair[0].playbackRate).toBe(1);
    expect(audible()).toEqual([old[0]]);
    if (start === "delayed") {
      // Restart 70 ms later with a 340 ms head start. The old track
      // catches up while WebKit holds the replacement clock still.
      elapse(old, 123.07);
      await vi.advanceTimersByTimeAsync(70);
      expect(pair[0].paused).toBe(false);
      elapse(old, 123.41);
      for (let tick = 1; tick <= 9; tick++) {
        elapse(old, 123.41 + tick / 10);
        elapse(pair, 123.41 + tick / 10);
        await vi.advanceTimersByTimeAsync(100);
        expect(audible()).toEqual([old[0]]);
      }
      await vi.advanceTimersByTimeAsync(99);
      expect(audible()).toEqual([old[0]]);
    } else {
      elapse(old, 123.41);
    }
    await advancePlayback();
    expect(audible()).toEqual([pair[0]]);
    expect(old[0].src).toBe("");
  },
);

it("does not restart a nearly expired URL after pause", async () => {
  const { old, ticket } = await renewing();
  player.pause();
  vi.advanceTimersByTime(58000);
  await player.resume();
  expect(ticket).toHaveBeenCalledTimes(6);
  expect(old.every((a) => a.paused && !a.src)).toBe(true);
  for (const a of FakeAudio.all.slice(-2) as DelayedAudio[]) a.ready();
  expect(audible()).toEqual([FakeAudio.side("before")]);
  expect(FakeAudio.side("before").currentTime).toBe(120);
});

function startStandby(side: Side, play: () => Promise<void>) {
  const pair = FakeAudio.all.slice(2) as DelayedAudio[];
  expect(pair).toHaveLength(2);
  const denied = pair[side === "before" ? 0 : 1];
  denied.play.mockImplementation(play);
  for (const audio of pair) audio.ready();
  expect(denied.play).toHaveBeenCalledTimes(1);
  return pair;
}

it.each([
  { side: "before", sync: true },
  { side: "after", sync: true },
  { side: "before", sync: false },
  { side: "after", sync: false },
] as const)(
  "keeps the original pair until expiry when standby $side is denied (sync=$sync)",
  async ({ side, sync }) => {
    const { old, ticket } = await renewing();
    const error = new DOMException("Blocked", "NotAllowedError");
    const pair = startStandby(side, () => {
      if (sync) throw error;
      return Promise.reject(error);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(pair.every((a) => a.paused && !a.src)).toBe(true);
    expect(audible()).toEqual([old[0]]);
    player.select("after");
    expectFade(old[0], old[1]);
    for (let seconds = 121; seconds <= 179; seconds++) {
      vi.advanceTimersByTime(1000);
      elapse(old, seconds);
    }
    await vi.advanceTimersByTimeAsync(999);
    expect(audible()).toEqual([old[1]]);
    expect(ticket).toHaveBeenCalledTimes(4);
    expect(notify).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "paused" }),
    );
    expect(notify).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "error" }),
    );
    vi.advanceTimersByTime(1);
    expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
    expect(notify).toHaveBeenLastCalledWith({
      status: "error",
      error: "ticket",
      seconds: 179,
    });
  },
);

function pendingStandby() {
  let deny!: () => void;
  const pair = startStandby(
    "after",
    () =>
      new Promise<void>((_, reject) => {
        deny = () => reject(new DOMException("Blocked", "NotAllowedError"));
      }),
  );
  return { pair, deny };
}

it("stops and unloads the original pair after a standby policy denial", async () => {
  const { ticket } = await renewing();
  const { deny } = pendingStandby();
  deny();
  await vi.advanceTimersByTimeAsync(0);
  expect(audible()).toHaveLength(1);
  player.stop();
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
  notify.mockClear();
  await vi.advanceTimersByTimeAsync(181000);
  expect(ticket).toHaveBeenCalledTimes(4);
  expect(notify).not.toHaveBeenCalled();
});

it("never masks an existing media error with a policy refusal", async () => {
  await renewing();
  const { pair, deny } = pendingStandby();
  Object.assign(pair[0], { error: { code: 2 } });
  deny();
  await vi.advanceTimersByTimeAsync(0);
  expect(notify).toHaveBeenLastCalledWith({ status: "error", error: "media" });
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
});

it.each(["pause", "stop", "expiry", "media"])(
  "ignores a late standby denial after %s and fresh playback",
  async (action) => {
    const { old } = await renewing();
    const { pair, deny } = pendingStandby();
    if (action === "pause") player.pause();
    else if (action === "stop") player.stop();
    else if (action === "expiry") vi.advanceTimersByTime(60000);
    else {
      old[0].onerror?.();
      expect(notify).toHaveBeenLastCalledWith({
        status: "error",
        error: "media",
      });
    }
    expect(pair.every((a) => a.paused && !a.src)).toBe(true);
    expect(old.every((a) => a.paused && (action === "pause" || !a.src))).toBe(
      true,
    );
    if (action === "pause") await player.resume();
    else
      await player.open(
        { sides: ["before"], ticket: async (side) => permit(side, "old") },
        "before",
        0,
      );
    const active = FakeAudio.side("before");
    notify.mockClear();
    deny();
    await vi.advanceTimersByTimeAsync(100);
    expect(audible()).toEqual([active]);
    expect(notify).not.toHaveBeenCalled();
  },
);

it("waits for the other standby play result before handing off the audible side", async () => {
  const { old } = await renewing();
  const { pair, deny } = pendingStandby();
  await advancePlayback();
  expect(audible()).toEqual([old[0]]);
  deny();
  await vi.advanceTimersByTimeAsync(100);
  expect(pair.every((a) => a.paused && !a.src)).toBe(true);
  expect(audible()).toEqual([old[0]]);
  old[1].onerror?.();
  expect(notify).toHaveBeenLastCalledWith({ status: "error", error: "media" });
  expect(old.every((a) => a.paused && !a.src)).toBe(true);
});

it("does not treat a media failure as a standby playback policy decision", async () => {
  await renewing();
  startStandby("before", () =>
    Promise.reject(new DOMException("Decode failed", "NotSupportedError")),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(notify).toHaveBeenLastCalledWith({ status: "error", error: "media" });
  expect(FakeAudio.all.every((a) => a.paused && !a.src)).toBe(true);
});

it("handles denial during a standby seek and only renews again after explicit resume", async () => {
  const { old, ticket } = await renewing();
  const pair = FakeAudio.all.slice(2) as DelayedAudio[];
  for (const a of pair) a.ready();
  pair[1].pause();
  pair[1].play.mockRejectedValueOnce(
    new DOMException("Blocked", "NotAllowedError"),
  );
  player.seek(145);
  await vi.advanceTimersByTimeAsync(0);
  expect(audible()).toEqual([old[0]]);
  expect(old[0].currentTime).toBe(145);
  expect(pair.every((a) => !a.src)).toBe(true);
  player.pause();
  await vi.advanceTimersByTimeAsync(1000);
  expect(audible()).toEqual([]);
  expect(ticket).toHaveBeenCalledTimes(4);
  await player.resume();
  elapse(old, 146);
  await vi.advanceTimersByTimeAsync(0);
  expect(ticket).toHaveBeenCalledTimes(6);
  for (const a of FakeAudio.all.slice(-2) as DelayedAudio[]) a.ready();
  await advancePlayback();
  expect(audible()).toEqual([FakeAudio.side("before")]);
  expect(old.every((a) => !a.src)).toBe(true);
});
