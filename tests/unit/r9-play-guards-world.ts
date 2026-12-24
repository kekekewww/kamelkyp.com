import { vi } from "vitest";
import type { Permit } from "../../app/components/deck/transport";

// A simulated browser for the playback guards. It knows nothing about how the
// player decides. It only reports what a listener would hear, and when.
export type Side = "before" | "after";
export type Clip = { turn: number; side: Side };

const STEP = 20;

type World = {
  // Seconds of sound received, by time since the last request (a load or a
  // seek outside the buffer) and since the file was assigned, both in ms.
  received: (clip: Clip, sinceRequest: number, sinceLoad: number) => number;
  // After each start the clock runs for this long without any sound.
  mute: (clip: Clip) => number;
  // Then it stands still for this long.
  freeze: number;
  // The deadline printed on the ticket of each turn.
  expiry: (turn: number, first: number) => number;
};

export const quick = (since: number) =>
  Math.max(0, ((since - 200) / 1000) * 50);

export const world = {} as World;

export class GuardAudio extends EventTarget {
  static all: GuardAudio[] = [];
  src = "";
  preload = "";
  paused = true;
  muted = false;
  ended = false;
  error = null;
  volume = 1;
  playbackRate = 1;
  duration = Number.NaN;
  readyState = 0;
  seeking = false;
  gain?: { value: number };
  // The distance to the audible element at each play() call.
  starts: number[] = [];
  private at = 0;
  private from = 0;
  private to = 0;
  private loadedAt = 0;
  private requestedAt = 0;
  private seekedAt = 0;
  private startedAt?: number;
  private last = 0;
  private updatedAt = 0;
  private waiting: { ok: () => void; no: (error: unknown) => void }[] = [];

  constructor() {
    super();
    GuardAudio.all.push(this);
  }

  get clip(): Clip {
    const [, turn, side] = this.src.split("/");
    return { turn: Number(turn), side: side as Side };
  }

  get currentTime() {
    return this.at;
  }

  set currentTime(seconds: number) {
    this.at = seconds;
    this.seeking = true;
    this.seekedAt = Date.now();
    this.startedAt = undefined;
    if (seconds >= this.from && seconds < this.to) return;
    this.from = this.to = seconds;
    this.requestedAt = Date.now();
  }

  get buffered() {
    return {
      length: this.to > this.from ? 1 : 0,
      start: () => this.from,
      end: () => this.to,
    };
  }

  private emit(name: string) {
    const event = new Event(name);
    const handler = (this as unknown as Record<string, unknown>)[`on${name}`];
    if (typeof handler === "function") handler.call(this, event);
    this.dispatchEvent(event);
  }

  private interrupt() {
    this.startedAt = undefined;
    for (const { no } of this.waiting.splice(0))
      no(new DOMException("Interrupted", "AbortError"));
  }

  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }

  load() {
    this.interrupt();
    this.paused = true;
    this.seeking = false;
    this.readyState = 0;
    this.duration = Number.NaN;
    this.at = this.from = this.to = 0;
    this.loadedAt = this.requestedAt = this.last = Date.now();
  }

  play() {
    const lead = audible()[0];
    if (lead && lead !== this) this.starts.push(this.at - lead.at);
    this.paused = false;
    return new Promise<void>((ok, no) => this.waiting.push({ ok, no }));
  }

  pause() {
    if (this.paused) return;
    this.interrupt();
    this.paused = true;
    this.emit("pause");
  }

  tick() {
    const now = Date.now();
    const elapsed = now - this.last;
    this.last = now;
    if (!this.src) return;
    if (!this.readyState) {
      if (now - this.loadedAt < 60) return;
      this.duration = 600;
      this.readyState = 1;
      this.emit("loadedmetadata");
    }
    const got = world.received(
      this.clip,
      now - this.requestedAt,
      now - this.loadedAt,
    );
    this.to = Math.min(this.duration, Math.max(this.to, this.from + got));
    const enough = this.to - this.at > 0.05;
    this.readyState = enough ? 4 : 1;
    if (this.seeking && enough && now - this.seekedAt >= 40) {
      this.seeking = false;
      this.emit("seeked");
    }
    if (this.paused || this.seeking || !enough) {
      this.startedAt = undefined;
      return;
    }
    if (this.startedAt === undefined) {
      this.startedAt = now;
      for (const { ok } of this.waiting.splice(0)) ok();
      this.emit("playing");
      return;
    }
    const age = now - this.startedAt;
    const mute = world.mute(this.clip);
    if (age >= mute && age < mute + world.freeze) return;
    this.at = Math.min(this.to, this.at + (elapsed / 1000) * this.playbackRate);
    if (now - this.updatedAt < 240) return;
    this.updatedAt = now;
    this.emit("timeupdate");
  }

  // Whether sound leaves the element, before its gain.
  get sounding() {
    return (
      this.startedAt !== undefined &&
      Date.now() - this.startedAt >= world.mute(this.clip)
    );
  }

  get heard() {
    return this.sounding && !this.muted && (this.gain?.value ?? 1) > 0.5;
  }
}

class Node {
  connect(to: unknown) {
    return to;
  }
  disconnect() {}
}

class Param {
  value = 1;
  cancelScheduledValues() {}
  setValueAtTime(value: number) {
    this.value = value;
  }
  linearRampToValueAtTime(value: number) {
    this.value = value;
  }
}

class Gain extends Node {
  gain = new Param();
}

class Analyser extends Node {
  fftSize = 32;
  input?: GuardAudio;
  getFloatTimeDomainData(samples: Float32Array) {
    samples.fill(this.input?.sounding ? 0.5 : 0);
  }
}

class ElementSource extends Node {
  constructor(private audio: GuardAudio) {
    super();
  }
  connect(to: unknown) {
    if (to instanceof Gain) this.audio.gain = to.gain;
    if (to instanceof Analyser) to.input = this.audio;
    return to;
  }
}

class Context {
  state = "running";
  destination = new Node();
  get currentTime() {
    return Date.now() / 1000;
  }
  async resume() {}
  async close() {}
  createGain() {
    return new Gain();
  }
  createAnalyser() {
    return new Analyser();
  }
  createMediaElementSource(audio: GuardAudio) {
    return new ElementSource(audio);
  }
}

export const audible = () => GuardAudio.all.filter((audio) => audio.heard);

// What the listener noticed since the first sound.
export const heard = {
  // The longest time without sound, in ms.
  silence: 0,
  // Every ticket turn that was ever audible.
  turns: new Set<number>(),
  lastAt: 0,
  // Position jumps in seconds, whenever a new ticket's file takes over.
  jumps: [] as number[],
};

let previous: GuardAudio | undefined;
let previousTurn = 0;
let clock: ReturnType<typeof setInterval>;

function observe() {
  for (const audio of [...GuardAudio.all]) audio.tick();
  const now = Date.now();
  const audio = audible()[0];
  if (!audio) {
    if (heard.lastAt)
      heard.silence = Math.max(heard.silence, now - heard.lastAt);
    return;
  }
  const { turn } = audio.clip;
  if (previous && turn !== previousTurn)
    heard.jumps.push(
      previous.src
        ? Math.abs(audio.currentTime - previous.currentTime)
        : Infinity,
    );
  previous = audio;
  previousTurn = turn;
  heard.lastAt = now;
  heard.turns.add(turn);
}

export function installWorld() {
  vi.useFakeTimers();
  Object.assign(world, {
    received: (_clip, sinceRequest) => quick(sinceRequest),
    mute: () => 0,
    freeze: 0,
    expiry: () => Date.now() + 180_000,
  } satisfies World);
  GuardAudio.all = [];
  Object.assign(heard, { silence: 0, turns: new Set(), lastAt: 0, jumps: [] });
  previous = undefined;
  previousTurn = 0;
  vi.stubGlobal("Audio", GuardAudio);
  vi.stubGlobal("AudioContext", Context);
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { AudioContext: Context }),
  );
  engine("chrome");
  clock = setInterval(observe, STEP);
}

export function removeWorld() {
  clearInterval(clock);
  vi.unstubAllGlobals();
  vi.useRealTimers();
}

export function engine(name: "chrome" | "webkit") {
  vi.stubGlobal("navigator", {
    vendor: name === "webkit" ? "Apple Computer, Inc." : "Google Inc.",
  });
  if (name !== "webkit") return;
  // Measured in WebKit by the authors of the player.
  world.mute = () => 350;
  world.freeze = 260;
}

export const run = (seconds: number) =>
  vi.advanceTimersByTimeAsync(seconds * 1000);

export async function until(what: string, done: () => boolean, limit: number) {
  for (let i = 0; i < limit * 50 && !done(); i++) await run(STEP / 1000);
  if (!done()) throw new Error(`The simulation never reached: ${what}`);
}

// The page cannot run its timers for a while, but the sound plays on.
export function block(ms: number) {
  vi.setSystemTime(Date.now() + ms);
  observe();
}

// The one place that builds tickets, should their shape change.
export function song() {
  const turns = new Map<Side, number>();
  let first = 0;
  const ticket = vi.fn(async (side: Side): Promise<Permit> => {
    const turn = (turns.get(side) ?? 0) + 1;
    turns.set(side, turn);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const expiresAt = world.expiry(turn, first);
    first ||= expiresAt;
    return { url: `/${turn}/${side}`, expiresAt };
  });
  return {
    sides: ["before", "after"] as Side[],
    ticket,
    turn: () => Math.max(0, ...turns.values()),
    deadline: () => first,
  };
}

export const files = (turn: number) =>
  GuardAudio.all.filter((audio) => audio.src && audio.clip.turn === turn);
