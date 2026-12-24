import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicPlayer } from "../../app/components/deck/music-player";
import {
  type Permit,
  Transport,
  Unavailable,
} from "../../app/components/deck/transport";
import { TrackSchema } from "../../app/lib/deck/schema";
import { FakeAudio, installAudio } from "./deck-audio-fake";

type Side = "before" | "after" | "vocal";

const STEP = 20;
const LOOKAHEAD = 12;

// The simulated connection and browser. Rates are seconds of sound per second.
const world = {
  apple: false,
  rate: 50,
  firstByte: 200,
  metadata: 60,
  seek: 40,
  duration: 600,
  pressedUntil: 0,
  // Measured in Playwright WebKit 26.5: after every start or seek the clock
  // runs 0.35 s without a sound, then stands still until the sound catches up.
  mute: 350,
  freeze: 260,
};

const now = () => Date.now();
const recent = () => now() < world.pressedUntil;

// A media element with its own clock, buffer and per-element permission.
// WebKit grants playback to one element at a time, during a press only.
class SimAudio extends FakeAudio {
  static get list() {
    return FakeAudio.all as SimAudio[];
  }
  granted = false;
  seeking = false;
  playbackRate = 1;
  refusals = 0;
  jumps: number[] = [];
  urls: string[] = [];
  holdPlay = false;
  settle: { ok: () => void; no: (error: unknown) => void }[] = [];
  onseeked?: () => void;
  private at = 0;
  private from = 0;
  private to = 0;
  private dataAt = Infinity;
  private metadataAt = Infinity;
  private seekAt = 0;
  private started = false;
  private startedAt = 0;
  private sinceUpdate = 0;

  constructor() {
    super();
    this.duration = Number.NaN;
    Object.defineProperty(this, "currentTime", {
      get: () => this.at,
      set: (seconds: number) => this.jump(seconds),
    });
    this.load = vi.fn(() => this.reset());
    this.play = vi.fn(() => this.begin());
  }

  get buffered() {
    const some = this.to > this.from;
    return {
      length: some ? 1 : 0,
      start: () => this.from,
      end: () => this.to,
    };
  }

  // Browsers drop sound behind the playhead when they need the room.
  forget() {
    this.from = this.to = this.at;
  }

  private grant() {
    if (recent()) this.granted = true;
  }

  private reset() {
    this.grant();
    this.abortPlay();
    this.paused = true;
    this.started = false;
    this.seeking = false;
    this.readyState = 0;
    this.duration = Number.NaN;
    this.at = this.from = this.to = 0;
    this.dataAt = this.metadataAt = Infinity;
    if (!this.src) return;
    this.urls.push(this.src);
    const slow = this.src.includes("slow=")
      ? Number(this.src.split("slow=")[1].split("&")[0])
      : 0;
    this.metadataAt = now() + world.metadata + slow;
    this.dataAt = this.metadataAt + world.firstByte;
  }

  private abortPlay() {
    if (this.holdPlay) return;
    for (const { no } of this.settle.splice(0))
      no(new DOMException("Interrupted", "AbortError"));
  }

  private jump(seconds: number) {
    this.jumps.push(seconds);
    this.at = seconds;
    this.seeking = true;
    this.seekAt = now() + world.seek;
    if (seconds >= this.from && seconds < this.to) return;
    this.from = this.to = seconds;
    this.readyState = Math.min(this.readyState, 1);
    this.dataAt = now() + world.firstByte;
  }

  private begin() {
    this.grant();
    if (world.apple && !this.granted) {
      this.refusals++;
      return Promise.reject(new DOMException("Blocked", "NotAllowedError"));
    }
    this.paused = false;
    return new Promise<void>((ok, no) => this.settle.push({ ok, no }));
  }

  pause() {
    this.abortPlay();
    this.started = false;
    super.pause();
  }

  tick() {
    if (!this.src) return;
    if (now() >= this.metadataAt) {
      this.metadataAt = Infinity;
      this.duration = world.duration;
      this.readyState = 1;
      this.onloadedmetadata?.();
    }
    if (now() >= this.dataAt)
      this.to = Math.min(world.duration, this.to + (world.rate * STEP) / 1000);
    const enough = this.to - this.at > 0.1 || this.to >= world.duration;
    if (this.readyState) this.readyState = enough ? 4 : 1;
    if (this.seeking && enough && now() >= this.seekAt) {
      this.seeking = false;
      this.onseeked?.();
    }
    if (this.paused || !enough || this.seeking || !this.readyState) {
      this.started = false;
      return;
    }
    if (!this.started) {
      this.started = true;
      this.startedAt = now();
      if (!this.holdPlay) for (const { ok } of this.settle.splice(0)) ok();
      this.onplaying?.();
      return;
    }
    const age = now() - this.startedAt;
    if (world.apple && age >= world.mute && age < world.mute + world.freeze)
      return;
    this.at = Math.min(
      world.duration,
      this.at + (STEP / 1000) * this.playbackRate,
    );
    this.sinceUpdate += STEP;
    if (this.at >= world.duration) {
      this.paused = true;
      this.started = false;
      this.onended?.();
    } else if (this.sinceUpdate >= 240) {
      this.sinceUpdate = 0;
      this.ontimeupdate?.();
    }
  }

  get sounding() {
    const mute = world.apple ? world.mute : 0;
    return this.started && now() - this.startedAt >= mute;
  }

  get heard() {
    return this.sounding && !this.muted && this.gain?.value === 1;
  }
}

// Let each analyser hear only what its own element really puts out.
function installMeters() {
  const make = AudioContext.prototype.createMediaElementSource;
  vi.spyOn(
    AudioContext.prototype,
    "createMediaElementSource",
  ).mockImplementation(function (this: AudioContext, element) {
    const node = make.call(this, element);
    const connect = node.connect as (to: AudioNode) => AudioNode;
    const audio = element as unknown as SimAudio;
    return Object.assign(node, {
      connect(to: AudioNode) {
        if ("getFloatTimeDomainData" in to)
          Object.assign(to, {
            getFloatTimeDomainData: (samples: Float32Array) =>
              samples.fill(audio.sounding ? 0.5 : 0),
          });
        return connect.call(node, to);
      },
    });
  });
}

const notify = vi.fn();
const ended = vi.fn();
let player: Transport<Side>;
let silent = 0;
let longestSilence = 0;
let clock: ReturnType<typeof setInterval>;

function listen() {
  silent = 0;
  longestSilence = 0;
}

function engine(apple: boolean) {
  world.apple = apple;
  vi.stubGlobal("navigator", {
    vendor: apple ? "Apple Computer, Inc." : "Google Inc.",
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(world, {
    rate: 50,
    firstByte: 200,
    metadata: 60,
    seek: 40,
    duration: 600,
    pressedUntil: 0,
    mute: 350,
    freeze: 260,
  });
  installAudio();
  installMeters();
  vi.stubGlobal("Audio", SimAudio);
  engine(false);
  notify.mockClear();
  ended.mockReset();
  clock = setInterval(() => {
    for (const audio of [...SimAudio.list]) audio.tick();
    if (SimAudio.list.some((a) => a.heard)) silent = 0;
    else silent += STEP;
    longestSilence = Math.max(longestSilence, silent);
  }, STEP);
  player = new Transport<Side>(notify, ended);
});

afterEach(() => {
  player.stop();
  clearInterval(clock);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const run = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

// A transient press, as short lived as the real one.
function press<T>(action: () => T) {
  world.pressedUntil = now() + 1000;
  return action();
}

function source(
  name: string,
  sides: Side[] = ["before", "after"],
  slow: (generation: number) => number = () => 0,
) {
  const calls = new Map<Side, number>();
  const ticket = vi.fn(async (side: Side): Promise<Permit> => {
    const turn = (calls.get(side) ?? 0) + 1;
    calls.set(side, turn);
    await new Promise((resolve) => setTimeout(resolve, 30));
    return {
      url: `/${name}/${turn}?slow=${slow(turn)}&side=${side}`,
      expiresAt: Date.now() + 180000,
    };
  });
  return { sides, ticket };
}

const heard = () => SimAudio.list.filter((a) => a.heard);
const only = () => {
  const list = heard();
  expect(list).toHaveLength(1);
  return list[0];
};
const loaded = (turn: number, name = "song") =>
  SimAudio.list.filter((a) => a.src.startsWith(`/${name}/${turn}?`));
const empty = () => SimAudio.list.every((a) => a.paused && !a.src);
const refusals = () => SimAudio.list.reduce((n, a) => n + a.refusals, 0);
const errors = () =>
  notify.mock.calls.map(([c]) => c).filter((c) => c.status === "error");

async function until(done: () => boolean, limit = 60) {
  for (let i = 0; i < limit * 20 && !done(); i++) await run(0.05);
  expect(done()).toBe(true);
}

async function start(track = source("song"), side: Side = "before") {
  press(() => void player.open(track, side, 0));
  await until(() => heard().length === 1);
  await run(1);
  listen();
  return track;
}

describe("WebKit reserve", () => {
  beforeEach(() => engine(true));

  it("loads an empty second set inside the press, before any ticket arrives", async () => {
    const track = source("song");
    press(() => void player.open(track, "before", 0));
    expect(SimAudio.list).toHaveLength(4);
    for (const audio of SimAudio.list) {
      expect(audio.load).toHaveBeenCalled();
      expect(audio.granted).toBe(true);
      expect(audio.src).toBe("");
      expect(audio.play).not.toHaveBeenCalled();
    }
    await until(() => heard().length === 1);
    expect(SimAudio.list).toHaveLength(4);
    expect(SimAudio.list.filter((a) => !a.src && a.paused)).toHaveLength(2);
  });

  it("renews three times with the same four elements, unheard and without a press", async () => {
    const track = await start();
    const four = [...SimAudio.list];
    expect(four).toHaveLength(4);
    for (let turn = 2; turn <= 4; turn++) {
      const old = loaded(turn - 1);
      expect(old).toHaveLength(2);
      await until(() => loaded(turn).length === 2, 130);
      await until(() => loaded(turn - 1).length === 0);
      expect(track.ticket).toHaveBeenCalledTimes(turn * 2);
      expect(loaded(turn)).toContain(only());
      expect(old.every((a) => a.paused && !a.src)).toBe(true);
      expect(SimAudio.list).toEqual(four);
    }
    expect(now()).toBeGreaterThan(world.pressedUntil + 340_000);
    expect(refusals()).toBe(0);
    expect(longestSilence).toBeLessThanOrEqual(100);
    expect(errors()).toEqual([]);
    expect(notify).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: "paused" }),
    );
  }, 20_000);

  it("learns a late start when the replacement clock runs for 0.1 s then freezes for 0.9 s", async () => {
    await start();
    const lead = only();
    world.mute = 110;
    world.freeze = 900;
    await until(() => loaded(2).length === 2, 130);
    const pair = loaded(2);
    // A scheduled restart falls more than half a second behind. Repeating
    // the same seek before measuring the full delay would never catch up.
    await until(() => pair.some((audio) => audio.heard), 20);
    const next = only();
    expect(lead.paused).toBe(false);
    expect(Math.abs(next.currentTime - lead.currentTime)).toBeLessThanOrEqual(
      0.1,
    );
    await run(5);
    expect(loaded(1)).toHaveLength(0);
    expect(only()).toBe(next);
    expect(longestSilence).toBeLessThanOrEqual(100);
    expect(errors()).toEqual([]);
  }, 20_000);

  it("plays the next track at the end of a song without another press", async () => {
    world.duration = 20;
    const next = source("next");
    ended.mockImplementationOnce(() => void player.open(next, "after", 0));
    await start();
    const four = [...SimAudio.list];
    await until(() => heard().some((a) => a.src.startsWith("/next/")));
    expect(ended).toHaveBeenCalledTimes(1);
    expect(only().src).toContain("side=after");
    expect(SimAudio.list).toEqual(four);
    expect(refusals()).toBe(0);
    expect(loaded(1)).toEqual([]);
    expect(errors()).toEqual([]);
  });

  it("tops the reserve up on the next press after a track with a third side", async () => {
    world.duration = 20;
    const trio = source("trio", ["before", "after", "vocal"]);
    ended.mockImplementationOnce(() => {
      world.duration = 600;
      void player.open(trio, "vocal", 0);
    });
    await start();
    await until(() => heard().some((a) => a.src.startsWith("/trio/")));
    expect(refusals()).toBe(0);
    player.pause();
    await run(1);
    press(() => void player.resume());
    expect(SimAudio.list).toHaveLength(6);
    expect(SimAudio.list.every((a) => a.granted)).toBe(true);
    await until(() => loaded(2, "trio").length === 3, 130);
    await until(() => loaded(1, "trio").length === 0);
    expect(only().src).toContain("side=vocal");
    expect(refusals()).toBe(0);
    expect(SimAudio.list).toHaveLength(6);
  }, 20_000);

  it("drops the reserve on stop and builds a new one on the next press", async () => {
    await start();
    const first = [...SimAudio.list];
    player.stop();
    expect(empty()).toBe(true);
    const loads = first.map((a) => a.load.mock.calls.length);
    await start(source("other"));
    const second = SimAudio.list.slice(first.length);
    expect(second).toHaveLength(4);
    expect(second).toContain(only());
    expect(first.every((a) => a.paused && !a.src)).toBe(true);
    expect(first.map((a) => a.load.mock.calls.length)).toEqual(loads);
  });

  it("empties old, next and reserve elements when stopped during a renewal", async () => {
    await start();
    await until(() => loaded(2).length === 2, 130);
    player.stop();
    expect(empty()).toBe(true);
    notify.mockClear();
    await run(200);
    expect(empty()).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  }, 20_000);

  it("ignores a late refusal from a previous track on a reused element", async () => {
    press(() => void player.open(source("one"), "before", 0));
    const held = SimAudio.list.slice(0, 2);
    for (const audio of held) audio.holdPlay = true;
    await until(() => heard().length === 1);
    const late = held.flatMap((a) => a.settle);
    expect(late.length).toBeGreaterThan(0);
    press(() => void player.open(source("two"), "before", 0));
    await until(() => heard().length === 1);
    for (const audio of held) {
      audio.settle = [];
      audio.holdPlay = false;
    }
    press(() => void player.open(source("three"), "before", 0));
    await until(() => heard().length === 1);
    expect(held).toContain(only());
    notify.mockClear();
    for (const { no } of late) no(new DOMException("Late", "NotAllowedError"));
    await run(1);
    expect(only().src).toContain("/three/");
    expect(errors()).toEqual([]);
  });

  it("detaches every handler from an idle element", async () => {
    await start(source("one"));
    const used = SimAudio.list.filter((a) => a.src);
    press(() => void player.open(source("two"), "before", 0));
    for (const audio of used) {
      expect(audio.onloadedmetadata).toBeNull();
      expect(audio.onpause).toBeNull();
      expect(audio.onerror).toBeNull();
      expect(audio.onended).toBeNull();
      expect(audio.onplaying).toBeNull();
      expect(audio.ontimeupdate).toBeNull();
      expect(audio.gain?.value).toBe(0);
    }
  });
});

describe("other engines", () => {
  it("creates no reserve and a new set for each renewal", async () => {
    await start();
    expect(SimAudio.list).toHaveLength(2);
    const old = [...SimAudio.list];
    await until(() => loaded(2).length === 2, 130);
    expect(SimAudio.list).toHaveLength(4);
    await until(() => loaded(1).length === 0);
    expect(old).not.toContain(only());
    expect(old.every((a) => a.paused && !a.src)).toBe(true);
    expect(longestSilence).toBe(0);
  }, 20_000);
});

describe.each([false, true])("slow connection (WebKit: %s)", (apple) => {
  beforeEach(() => {
    engine(apple);
    world.rate = 1.1;
    world.firstByte = 300;
  });

  // Run until both replacements wait in silence ahead of the playhead.
  async function parked(track = source("song")) {
    // Build up enough of the first copy for this to be about the second one.
    world.rate = 50;
    await start(track);
    await until(() => track.ticket.mock.calls.length > 2, 130);
    world.rate = 1.1;
    const waiting = () => {
      const pair = loaded(2);
      return (
        pair.length === 2 &&
        pair.every((a) => a.paused && a.currentTime > only().currentTime + 5)
      );
    };
    await until(waiting, 20);
    return { pair: loaded(2), old: loaded(1), track };
  }

  it("waits 12 s ahead, joins when the playhead arrives, then fades over", async () => {
    const { pair, old } = await parked();
    const lead = only();
    expect(old).toContain(lead);
    for (const audio of pair) {
      const ahead = audio.currentTime - lead.currentTime;
      expect(ahead).toBeGreaterThan(LOOKAHEAD - 1);
      expect(ahead).toBeLessThanOrEqual(LOOKAHEAD + 1e-6);
    }
    const target = pair[0].currentTime;
    // WebKit needs a head start of about a third of a second.
    while (lead.currentTime < target - (apple ? 0.6 : 0.3)) {
      await run(0.1);
      expect(only()).toBe(lead);
      expect(pair.every((a) => a.paused)).toBe(true);
    }
    await until(() => pair.includes(only()), 20);
    const next = only();
    expect(next.src).toContain("side=before");
    const end = next.buffered.end();
    expect(end - next.currentTime).toBeGreaterThanOrEqual(3.8);
    const before = next.gain?.linearRampToValueAtTime.mock.calls.at(-1);
    const after = lead.gain?.linearRampToValueAtTime.mock.calls.at(-1);
    expect(before?.[0]).toBe(1);
    expect(after).toEqual([0, before?.[1]]);
    expect(lead.jumps).toEqual([]);
    await run(1);
    expect(old.every((a) => a.paused && !a.src)).toBe(true);
    await run(60);
    expect(only()).toBe(next);
    expect(longestSilence).toBeLessThanOrEqual(100);
    expect(errors()).toEqual([]);
  }, 20_000);

  it("keeps the handoff within 0.1 s of the old playhead", async () => {
    const { pair, old } = await parked();
    const lead = only();
    let last = lead.currentTime;
    for (let i = 0; i < 1500 && !pair.includes(only()); i++) {
      last = lead.currentTime;
      await run(0.02);
    }
    expect(old).toContain(lead);
    expect(Math.abs(only().currentTime - last)).toBeLessThanOrEqual(0.1);
  }, 20_000);

  it("copes with a device that starts more slowly than expected", async () => {
    world.mute = 700;
    world.freeze = 500;
    const { pair } = await parked();
    listen();
    await until(() => pair.includes(only()), 30);
    const next = only();
    await run(5);
    expect(only()).toBe(next);
    expect(longestSilence).toBeLessThanOrEqual(100);
    expect(errors()).toEqual([]);
  }, 20_000);

  it("hands over at once, without waiting ahead, when enough sound is ready", async () => {
    world.rate = 1000;
    const track = await start();
    await until(() => track.ticket.mock.calls.length > 2, 130);
    const asked = now();
    await until(() => loaded(1).length === 0, 20);
    expect(now() - asked).toBeLessThan(8000);
    const next = loaded(2);
    for (const audio of next)
      for (const seconds of audio.jumps)
        expect(seconds).toBeLessThan(only().currentTime + 2);
    expect(longestSilence).toBeLessThanOrEqual(100);
  }, 20_000);

  it.each([
    { late: 52_000, rate: 1.3, name: "under 12 s" },
    { late: 40_000, rate: 1.1, name: "12 to 24 s" },
  ])(
    "stops waiting for sound close to expiry ($name left)",
    async ({ late, rate }) => {
      const track = source("song", ["before", "after"], (n) =>
        n === 2 ? late : 0,
      );
      world.rate = 50;
      await start(track);
      await until(() => track.ticket.mock.calls.length > 2, 130);
      const asked = now();
      // Under four seconds in hand either way. WebKit needs a little spare
      // sound to correct its position, and at 1.1 it gains too little in 8 s.
      world.rate = rate;
      await until(() => loaded(1).length === 0, 62);
      expect(now() - asked).toBeLessThan(60_000);
      expect(now() - asked).toBeGreaterThan(47_000);
      expect(
        loaded(2)[0].buffered.end() - loaded(2)[0].currentTime,
      ).toBeLessThan(4);
      const latest = Math.max(...loaded(2).map((a) => a.currentTime));
      for (const seconds of loaded(2).flatMap((a) => a.jumps))
        expect(seconds).toBeLessThan(latest + 2);
      // A thin replacement may run dry for a moment, but it outlives the
      // expiry of the first ticket, where playback would otherwise stop.
      await run(15);
      await until(() => loaded(2).includes(heard()[0]), 5);
      expect(errors()).toEqual([]);
    },
    20_000,
  );

  it("still stops at expiry when the replacement never arrives", async () => {
    const track = source("song", ["before", "after"], (n) =>
      n === 2 ? 500_000 : 0,
    );
    world.rate = 50;
    await start(track);
    await until(() => track.ticket.mock.calls.length > 2, 130);
    await run(55);
    expect(loaded(1)).toContain(only());
    await run(6);
    expect(empty()).toBe(true);
    expect(errors()).toEqual([
      expect.objectContaining({ status: "error", error: "ticket" }),
    ]);
  }, 20_000);

  it("still stops at expiry while the replacement waits ahead", async () => {
    const { pair } = await parked();
    world.rate = 0;
    await run(62);
    expect(pair.every((a) => a.paused && !a.src)).toBe(true);
    expect(empty()).toBe(true);
    expect(errors()).toHaveLength(1);
  }, 20_000);

  it("follows a seek made while the replacement waits ahead", async () => {
    const { pair, old, track } = await parked();
    player.seek(30);
    await run(0.5);
    expect(old).toContain(only());
    expect(Math.abs(only().currentTime - 30.5)).toBeLessThan(0.6);
    await until(() => pair.includes(only()), 50);
    expect(only().currentTime).toBeGreaterThan(30);
    expect(only().currentTime).toBeLessThan(90);
    expect(track.ticket).toHaveBeenCalledTimes(4);
    expect(errors()).toEqual([]);
  }, 20_000);

  it("drops the waiting replacement on pause and renews after resume", async () => {
    const { pair, track } = await parked();
    player.pause();
    const position = notify.mock.calls.at(-1)?.[0].seconds;
    expect(pair.every((a) => a.paused && !a.src)).toBe(true);
    await run(15);
    expect(heard()).toEqual([]);
    expect(track.ticket).toHaveBeenCalledTimes(4);
    press(() => void player.resume());
    await run(0.4);
    expect(only().currentTime - position).toBeLessThan(0.6);
    await until(() => loaded(3).includes(heard()[0]), 50);
    await run(0.2);
    expect(loaded(1)).toEqual([]);
    expect(track.ticket).toHaveBeenCalledTimes(6);
    expect(refusals()).toBe(0);
    expect(errors()).toEqual([]);
  }, 20_000);

  it("hands over the side chosen while the replacement waits ahead", async () => {
    const { pair, old } = await parked();
    player.select("after");
    await run(0.3);
    expect(only()).toBe(old[1]);
    await until(() => pair.includes(only()), 30);
    expect(only()).toBe(pair[1]);
    player.select("before");
    await until(() => only() === pair[0], 10);
    expect(longestSilence).toBeLessThanOrEqual(100);
  }, 20_000);

  it("stops everything when a waiting replacement is refused by the server", async () => {
    const { pair } = await parked();
    pair[1].onerror?.();
    expect(empty()).toBe(true);
    expect(errors()).toEqual([{ status: "error", error: "media" }]);
    await run(90);
    expect(empty()).toBe(true);
  }, 20_000);

  it("stops everything when the following ticket is refused", async () => {
    const { pair, track } = await parked();
    await until(() => pair.includes(only()), 30);
    track.ticket.mockRejectedValueOnce(new Error("refused"));
    world.rate = 50;
    await until(() => track.ticket.mock.calls.length > 4, 130);
    await run(1);
    expect(empty()).toBe(true);
    expect(errors()).toEqual([{ status: "error", error: "ticket" }]);
  }, 20_000);

  it("unloads the waiting replacement on stop", async () => {
    await parked();
    player.stop();
    expect(empty()).toBe(true);
    notify.mockClear();
    await run(90);
    expect(empty()).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  }, 20_000);

  it("never jumps past the end of a track that finishes first", async () => {
    world.duration = 132;
    const track = source("song");
    world.rate = 50;
    await start(track);
    await until(() => track.ticket.mock.calls.length > 2, 130);
    world.rate = 1.1;
    await until(() => ended.mock.calls.length > 0, 30);
    for (const audio of SimAudio.list)
      for (const seconds of audio.jumps)
        expect(seconds).toBeLessThan(world.duration);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({ seconds: 132 });
    expect(longestSilence).toBeLessThanOrEqual(100);
    expect(errors()).toEqual([]);
  }, 20_000);
});

type Failure = Error | undefined;

// Tickets as the real server issues them, on a clock of its own. "ahead" is
// how far this device's clock runs ahead of it. A failure takes no permit.
function server({
  ahead = 0,
  slow = () => 0,
  fail = () => undefined,
}: {
  ahead?: number;
  slow?: (turn: number) => number;
  fail?: (side: Side, turn: number) => Failure | Promise<Failure>;
} = {}) {
  const sides: Side[] = ["before", "after"];
  const asked: Record<Side, number[]> = { before: [], after: [], vocal: [] };
  const expiry = new Map<string, number>();
  const ticket = vi.fn(async (side: Side): Promise<Permit> => {
    const turn = asked[side].push(now());
    await new Promise((resolve) => setTimeout(resolve, 30));
    const error = await fail(side, turn);
    if (error) throw error;
    const clock = now() - ahead;
    const expiresAt = Math.floor(clock / 1000) * 1000 + 180_000;
    const url = `/song/${turn}?slow=${slow(turn)}&side=${side}`;
    expiry.set(url, expiresAt + ahead);
    return { url, expiresAt, validFor: expiresAt - clock };
  });
  return { sides, ticket, asked, expiry };
}

// Look at every step for sound past a real expiry and for the distance
// between the old and the new playhead at each handoff.
function watch(expiry = new Map<string, number>()) {
  const seen = { late: 0, gaps: [] as number[] };
  let lead: { url: string; at: number } | undefined;
  const tick = SimAudio.prototype.tick;
  const step = function (this: SimAudio) {
    tick.call(this);
    if (!this.heard) return;
    if (now() > (expiry.get(this.src) ?? Infinity)) seen.late++;
    if (lead && lead.url !== this.src)
      seen.gaps.push(Math.abs(this.currentTime - lead.at));
    lead = { url: this.src, at: this.currentTime };
  };
  vi.spyOn(SimAudio.prototype, "tick").mockImplementation(step);
  return seen;
}

describe("queue without a second press", () => {
  const pick = { 1: "none", 2: "mix", 3: "vocal" } as const;
  const song = (id: string, count: 1 | 2 | 3) =>
    TrackSchema.parse({
      id,
      title: { zh: id, en: id },
      afterId: `${id}-after`,
      beforeId: count > 1 ? `${id}-before` : null,
      vocalId: count > 2 ? `${id}-vocal` : null,
      comparison: pick[count],
    });

  it.each([
    [1, 2, 4],
    [1, 3, 6],
    [2, 3, 6],
    [2, 2, 4],
  ] as const)(
    "goes from %s to %s renditions and past the first expiry with %s elements",
    async (first, second, elements) => {
      engine(true);
      let turn = 0;
      const fetch = vi.fn(async (_url: string, init: RequestInit) => {
        const { id, side } = JSON.parse(String(init.body));
        return Response.json({
          url: `/api/deck/audio?ticket=${id}.${++turn}&side=${side}`,
          expiresAt: now() + 180_000,
          validFor: 180_000,
        });
      });
      vi.stubGlobal("fetch", fetch);
      const songs = [song("one", first), song("two", second)];
      const states: string[] = [];
      world.duration = 20;
      const music = new MusicPlayer(songs, ({ track, status }) => {
        if (track.id === "two") world.duration = 600;
        states.push(status);
      });
      press(() => music.choose(songs[0]));
      expect(SimAudio.list).toHaveLength(elements);
      expect(SimAudio.list.every((a) => a.granted)).toBe(true);
      await until(() => heard().some((a) => a.src.includes("ticket=two.")));
      listen();
      states.length = 0;
      await run(200);
      expect(music.state).toMatchObject({ status: "playing" });
      expect(music.state.track.id).toBe("two");
      expect(states).not.toContain("error");
      expect(states).not.toContain("paused");
      expect(only().src).toContain("ticket=two.");
      expect(only().currentTime).toBeGreaterThan(195);
      expect(fetch).toHaveBeenCalledTimes(first + second * 2);
      expect(refusals()).toBe(0);
      expect(longestSilence).toBeLessThanOrEqual(100);
      expect(SimAudio.list).toHaveLength(elements);
      music.dispose();
    },
    20_000,
  );
});

describe.each([false, true])("device clock (WebKit: %s)", (apple) => {
  beforeEach(() => engine(apple));

  it.each([0, 130, 3600, -130, -3600])(
    "renews on time when it runs %s s ahead of the server",
    async (ahead) => {
      const track = server({ ahead: ahead * 1000 });
      const seen = watch(track.expiry);
      await start(track);
      await run(200);
      expect(errors()).toEqual([]);
      expect(only().src).toContain("/song/2?");
      expect(track.asked.before).toHaveLength(2);
      expect(track.asked.after).toHaveLength(2);
      expect(seen.late).toBe(0);
      expect(longestSilence).toBeLessThanOrEqual(100);
    },
    20_000,
  );

  it.each([-130, -3600])(
    "stops by the real expiry when it runs %s s ahead and nothing arrives",
    async (ahead) => {
      const track = server({
        ahead: ahead * 1000,
        slow: (turn) => (turn > 1 ? 500_000 : 0),
      });
      const seen = watch(track.expiry);
      await start(track);
      const end = Math.min(...track.expiry.values());
      await run((end - now()) / 1000 - 1);
      only();
      await run(1.1);
      expect(empty()).toBe(true);
      expect(errors()).toEqual([
        expect.objectContaining({ status: "error", error: "ticket" }),
      ]);
      await run(60);
      expect(empty()).toBe(true);
      expect(seen.late).toBe(0);
    },
    20_000,
  );

  it("counts a slow reply against the time left", async () => {
    const { sides, ticket, expiry } = server({
      slow: (turn) => (turn > 1 ? 500_000 : 0),
    });
    // The server decides at once, but its answer takes ten seconds.
    const slowly = vi.fn(async (side: Side) => {
      const permit = await ticket(side);
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      return permit;
    });
    const seen = watch(expiry);
    await start({ sides, ticket: slowly });
    const end = Math.min(...expiry.values());
    await run((end - now()) / 1000 - 1);
    only();
    await run(1.1);
    expect(empty()).toBe(true);
    expect(seen.late).toBe(0);
  }, 20_000);

  it.each([[["before", "after"]], [["after"]]] as Side[][][])(
    "refuses a renewal of %s that claims fresh time for the same expiry",
    async (stale) => {
      const { sides, ticket } = server();
      const first = new Map<Side, number>();
      const repeat = vi.fn(async (side: Side): Promise<Permit> => {
        const permit = await ticket(side);
        const expiresAt = first.get(side) ?? permit.expiresAt;
        first.set(side, expiresAt);
        return stale.includes(side)
          ? { ...permit, expiresAt, validFor: 180_000 }
          : permit;
      });
      await start({ sides, ticket: repeat });
      await until(() => repeat.mock.calls.length === 4, 130);
      expect(longestSilence).toBeLessThanOrEqual(100);
      await run(0.1);
      expect(empty()).toBe(true);
      expect(errors()).toEqual([{ status: "error", error: "ticket" }]);
      await run(60);
      expect(empty()).toBe(true);
      expect(repeat).toHaveBeenCalledTimes(4);
    },
    20_000,
  );
});

describe.each([false, true])("unreachable server (WebKit: %s)", (apple) => {
  beforeEach(() => engine(apple));

  const lost = () => new TypeError("Failed to fetch");
  const refused = () => new Error("refused");

  // Run until the second ticket of the "after" side was asked for and lost.
  async function waiting(track: ReturnType<typeof server>) {
    await start(track);
    await until(() => track.asked.after.length === 2, 130);
    await run(0.1);
    only();
  }

  async function silentForGood(track: ReturnType<typeof server>) {
    expect(empty()).toBe(true);
    expect(errors()).toEqual([{ status: "error", error: "ticket" }]);
    const calls = track.ticket.mock.calls.length;
    listen();
    await run(200);
    expect(silent).toBeGreaterThanOrEqual(199_000);
    expect(longestSilence).toBe(silent);
    expect(empty()).toBe(true);
    expect(track.ticket).toHaveBeenCalledTimes(calls);
    expect(errors()).toHaveLength(1);
  }

  it.each([
    { name: "one lost request", failures: 1, error: lost },
    {
      name: "two unavailable replies",
      failures: 2,
      error: () => new Unavailable(),
    },
  ])(
    "plays on past the first expiry after $name",
    async ({ failures, error }) => {
      const track = server({
        fail: (side, turn) =>
          side === "after" && turn > 1 && turn < 2 + failures
            ? error()
            : undefined,
      });
      const seen = watch(track.expiry);
      await start(track);
      await run(200);
      expect(errors()).toEqual([]);
      expect(only().src).toContain("/song/2?");
      expect(longestSilence).toBeLessThanOrEqual(100);
      expect(seen.late).toBe(0);
      // Only the side that failed asks again, and not at once.
      expect(track.asked.before).toHaveLength(2);
      expect(track.asked.after).toHaveLength(2 + failures);
      const [, second, third] = track.asked.after;
      expect(third - second).toBeGreaterThanOrEqual(1000);
      expect(third - second).toBeLessThan(1500);
    },
    20_000,
  );

  it("asks three more times, then plays out the old ticket and no more", async () => {
    const track = server({
      fail: (side, turn) =>
        side === "after" && turn > 1 ? new Unavailable() : undefined,
    });
    const seen = watch(track.expiry);
    await start(track);
    const end = Math.min(...track.expiry.values());
    await run((end - now()) / 1000 - 1);
    expect(only().src).toContain("/song/1?");
    expect(longestSilence).toBeLessThanOrEqual(100);
    expect(errors()).toEqual([]);
    expect(track.asked.after).toHaveLength(1 + 1 + 3);
    await run(1.1);
    expect(empty()).toBe(true);
    await run(200);
    expect(empty()).toBe(true);
    expect(seen.late).toBe(0);
    expect(errors()).toEqual([
      expect.objectContaining({ status: "error", error: "ticket" }),
    ]);
    expect(track.asked.after).toHaveLength(5);
    expect(track.asked.before).toHaveLength(2);
  }, 20_000);

  it("falls silent at once when one side is refused while the other waits", async () => {
    let refuse = (_error: Error) => {};
    const answer = new Promise<Error>((resolve) => {
      refuse = resolve;
    });
    const track = server({
      fail: (side, turn) => {
        if (turn !== 2) return;
        return side === "after" ? lost() : answer;
      },
    });
    await waiting(track);
    refuse(refused());
    await run(0);
    await silentForGood(track);
    expect(track.asked.after).toHaveLength(2);
  }, 20_000);

  it("falls silent at once when the retry itself is refused", async () => {
    const track = server({
      fail: (side, turn) => {
        if (side === "before" || turn === 1) return;
        return turn === 2 ? lost() : refused();
      },
    });
    await waiting(track);
    await until(() => track.asked.after.length === 3, 5);
    await run(0.05);
    await silentForGood(track);
    expect(track.asked.after).toHaveLength(3);
  }, 20_000);

  it.each(["pause", "stop", "open"] as const)(
    "drops the retry on %s",
    async (action) => {
      const track = server({
        fail: (side, turn) =>
          side === "after" && turn === 2 ? lost() : undefined,
      });
      await waiting(track);
      const other = source("other");
      if (action === "open") press(() => void player.open(other, "before", 0));
      else player[action]();
      await run(30);
      expect(track.ticket).toHaveBeenCalledTimes(4);
      expect(errors()).toEqual([]);
      if (action === "open") expect(only().src).toContain("/other/1?");
      else expect(heard()).toEqual([]);
      if (action !== "pause") return;
      // A later press starts a renewal of its own.
      press(() => void player.resume());
      await run(60);
      expect(track.ticket).toHaveBeenCalledTimes(6);
      expect(only().src).toContain("/song/3?");
      expect(errors()).toEqual([]);
    },
    20_000,
  );

  it("does not retry a first ticket", async () => {
    const track = server({
      fail: (side) => (side === "after" ? lost() : undefined),
    });
    press(() => void player.open(track, "before", 0));
    await run(0.1);
    await silentForGood(track);
    expect(track.ticket).toHaveBeenCalledTimes(2);
  }, 20_000);
});

// Away means locked, on the home screen or in another tab. Playing on there is
// not promised, but one press after coming back has to be enough.
describe.each([false, true])("coming back (WebKit: %s)", (apple) => {
  beforeEach(() => engine(apple));

  it.each([
    ["the browser paused it for a minute", "pause", 60],
    ["the browser paused it for ten minutes", "pause", 600],
    ["the page was frozen for ten minutes", "freeze", 600],
    ["a read failed meanwhile", "failure", 60],
  ] as const)(
    "plays on from the same place after one press when %s",
    async (_name, kind, seconds) => {
      let turn = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          const { side } = JSON.parse(String(init.body));
          return Response.json({
            url: `/api/deck/audio?ticket=${++turn}&side=${side}`,
            expiresAt: now() + 180_000,
            validFor: 180_000,
          });
        }),
      );
      const track = TrackSchema.parse({
        id: "one",
        title: { zh: "one", en: "one" },
        afterId: "a",
        beforeId: "b",
      });
      const music = new MusicPlayer([track], () => {});
      press(() => music.toggle());
      await until(() => heard().length === 1);
      await run(30);
      const lead = only();
      const place = lead.currentTime;
      if (kind === "pause") lead.pause();
      if (kind === "failure") lead.onerror?.();
      if (kind === "freeze") vi.setSystemTime(now() + seconds * 1000);
      else await run(seconds);
      await run(1);
      expect(heard()).toEqual([]);
      expect(["paused", "error"]).toContain(music.state.status);
      press(() => music.toggle());
      await until(() => heard().length === 1, 5);
      expect(music.state.status).toBe("playing");
      expect(Math.abs(only().currentTime - place)).toBeLessThan(1.5);
      // It also renews again from here.
      await run(200);
      only();
      expect(music.state.status).toBe("playing");
      expect(refusals()).toBe(0);
      music.dispose();
    },
    20_000,
  );
});

// WebKit may report under a second of sound until it plays. Its record of
// downloads then tells whether the first part of the song came quickly.
describe("the first note on WebKit", () => {
  const PATIENCE = 2500;
  type Part = { size: number; took: number; at?: number };
  let record: (url: string) => Part[];
  beforeEach(() => {
    engine(true);
    world.rate = 0.2;
    record = () => [{ size: 128 * 1024, took: 1500 }];
    vi.spyOn(performance, "getEntriesByName").mockImplementation((name) =>
      record(name).map(
        ({ size, took, at = performance.now() }) =>
          ({
            encodedBodySize: size,
            startTime: at,
            responseEnd: at + took,
          }) as PerformanceResourceTiming,
      ),
    );
  });
  // How long the loaded song waited before it was told to play.
  async function wait(seconds = 0) {
    const track = source("song");
    press(() => void player.open(track, "before", seconds));
    await until(() => loaded(1).filter((a) => a.readyState).length === 2);
    const from = now();
    await until(() => loaded(1).every((a) => !a.paused));
    return now() - from;
  }

  it("starts as soon as a whole first part came quickly", async () => {
    expect(await wait()).toBeLessThan(1200);
  });

  it.each<[string, typeof record]>([
    ["nothing is on record", () => []],
    ["the part came slowly", () => [{ size: 128 * 1024, took: 1501 }]],
    [
      "only probes and short parts came",
      () => [
        { size: 2, took: 300 },
        { size: 64 * 1024, took: 300 },
      ],
    ],
    [
      "one of the two sides is slow",
      (url) => [
        { size: 128 * 1024, took: url.includes("before") ? 300 : 4000 },
      ],
    ],
  ])("keeps the full wait when %s", async (_name, entries) => {
    record = entries;
    expect(await wait()).toBeGreaterThanOrEqual(PATIENCE - 100);
  });

  it("tells the server about a start further on, and only then", async () => {
    const song = (name: string) => ({
      sides: ["after"] as Side[],
      ticket: async () => ({
        url: `/api/deck/audio?ticket=${name}`,
        expiresAt: Date.now() + 180000,
      }),
    });
    press(() => void player.open(song("one"), "after", 0));
    await run(0.1);
    expect(SimAudio.list.map((a) => a.src).filter(Boolean)).toEqual([
      "/api/deck/audio?ticket=one",
    ]);
    press(() => void player.open(song("two"), "after", 5));
    await run(0.1);
    expect(SimAudio.list.map((a) => a.src).filter(Boolean)).toEqual([
      "/api/deck/audio?jump=1&ticket=two",
    ]);
  });

  // The connection was quick once and is slow now. WebKit has let go of the
  // opening, so a replay has to fetch it again.
  it("does not trust an old download when the song is played again", async () => {
    world.rate = 50;
    const track = source("song");
    const first = performance.now() + 60;
    record = () => [{ size: 128 * 1024, took: 300, at: first }];
    press(() => void player.open(track, "before", 0));
    await until(() => heard().length === 1);
    await run(30);
    press(() => player.pause());
    world.rate = 0.2;
    for (const audio of loaded(1)) audio.forget();
    player.seek(0);
    await run(1);
    const from = now();
    press(() => void player.resume());
    await until(() => loaded(1).every((a) => !a.paused));
    expect(now() - from).toBeGreaterThanOrEqual(PATIENCE - 100);
  });

  it("starts as soon as the part after a jump came quickly", async () => {
    expect(await wait(90)).toBeLessThan(1200);
  });

  it("keeps the full wait away from the opening of the song", async () => {
    // Only the opening is on record. It was asked for before the jump.
    const before = performance.now();
    record = () => [{ size: 128 * 1024, took: 1500, at: before }];
    expect(await wait(90)).toBeGreaterThanOrEqual(PATIENCE - 100);
  });
});
