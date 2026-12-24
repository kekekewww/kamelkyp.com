import type { Side, Track } from "../../lib/deck/schema";

import { source, ticketRequest } from "./edit";
import { type Permit, Transport, Unavailable } from "./transport";

export function playable(track: Track) {
  return (
    track.listed && track.playable && track.source === "file" && !!track.afterId
  );
}

export function comparable(track: Track) {
  return playable(track) && track.comparison !== "none" && !!track.beforeId;
}

export type Saved = {
  id: string;
  side: Side;
  seconds: number;
  file: string | null;
};

type State = {
  track: Track;
  side: Side;
  seconds: number;
  duration: number;
  status: "idle" | "loading" | "playing" | "paused" | "error";
  volume: number;
};

async function ticket(id: string, side: Side, signal: AbortSignal) {
  const response = await fetch(source.audio, {
    ...ticketRequest({ id, side }),
    cache: "no-store",
    signal,
  });
  // Only a server fault is worth another try. A refusal is final.
  if (response.status >= 500) throw new Unavailable();
  if (!response.ok) throw new Error();
  const permit = (await response.json()) as Permit | null;
  if (!permit?.url?.startsWith?.(`${source.audio}?ticket=`)) throw new Error();
  return permit;
}

function sides(track: Track): Side[] {
  if (!comparable(track)) return ["after"];
  return track.comparison === "vocal" && track.vocalId
    ? ["before", "after", "vocal"]
    : ["before", "after"];
}

export class MusicPlayer {
  state: State;
  private transport = new Transport<Side>(
    ({ error: _error, ...change }) => this.update(change),
    () => this.finish(),
  );
  private history: Track[];
  private cursor = 0;
  private remaining: Track[];

  constructor(
    private pool: Track[],
    private notify: (state: State) => void,
  ) {
    const track = pool.find(comparable) ?? pool[0];
    this.history = [track];
    this.transport.setVolume(0.9);
    this.remaining = pool.filter((t) => t !== track);
    this.state = {
      track,
      side: comparable(track) ? "before" : "after",
      seconds: 0,
      duration: 0,
      status: "idle",
      volume: 0.9,
    };
  }

  private update(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.notify(this.state);
  }

  dispose() {
    this.transport.stop();
  }

  pause() {
    if (this.state.status === "playing" || this.state.status === "loading")
      this.transport.pause();
  }

  setVolume(volume: number) {
    this.transport.setVolume(volume);
    this.update({ volume });
  }

  private finish() {
    if (this.pool.length > 1) this.next();
    else {
      this.dispose();
      this.update({ status: "paused", seconds: 0 });
    }
  }

  private load(track: Track, side: Side, seconds: number) {
    if (!playable(track)) return;
    window.dispatchEvent(new Event("deck-audio"));
    this.update({ track, side });
    return this.transport.open(
      {
        sides: sides(track),
        ticket: (variant, signal) => ticket(track.id, variant, signal),
        end: track.end,
        most: Math.max(
          ...this.pool.filter(playable).map((t) => sides(t).length),
        ),
      },
      side,
      seconds,
    );
  }

  toggle() {
    const { status, track, side, seconds } = this.state;
    if (status === "playing" || status === "loading") this.pause();
    else if (this.transport.available) {
      window.dispatchEvent(new Event("deck-audio"));
      void this.transport.resume();
    } else void this.load(track, side, seconds);
  }

  seek(seconds: number, play = false) {
    const { status } = this.state;
    if (this.transport.available) void this.transport.seek(seconds);
    else this.update({ seconds });
    if (play && status !== "playing" && status !== "loading") this.toggle();
  }

  switchSide(side: Side) {
    if (!sides(this.state.track).includes(side) || side === this.state.side)
      return;
    this.update({ side });
    this.transport.select(side);
  }

  choose(track: Track) {
    if (!this.pool.includes(track)) return;
    this.remaining = this.remaining.filter((t) => t !== track);
    this.history = [...this.history.slice(0, this.cursor + 1), track].slice(
      -200,
    );
    this.cursor = this.history.length - 1;
    void this.load(track, "after", 0);
  }

  previous() {
    this.cursor = Math.max(0, this.cursor - 1);
    void this.load(this.history[this.cursor], "after", 0);
  }

  next() {
    if (this.cursor < this.history.length - 1) {
      void this.load(this.history[++this.cursor], "after", 0);
      return;
    }
    if (!this.remaining.length)
      this.remaining = this.pool.filter((t) => t !== this.state.track);
    if (this.remaining.length)
      this.choose(
        this.remaining[Math.floor(Math.random() * this.remaining.length)],
      );
  }

  /** What a later visit to this page needs to go on with the same song. */
  snapshot(): Saved | null {
    const { status, track, side, seconds } = this.state;
    if (status === "idle") return null;
    return { id: track.id, side, seconds, file: track.afterId };
  }

  /** Shows the saved song paused. It reads nothing until the next press. */
  restore({ id, side, seconds, file }: Saved) {
    // A stopped or removed song is not in the pool and stays away.
    const track = this.pool.find((t) => t.id === id);
    if (!track || !playable(track) || this.state.status !== "idle") return;
    // A replaced file makes the old position meaningless, and a song may have
    // been cut short since. At its end it would go straight to the next one.
    const valid =
      file === track.afterId &&
      seconds > 0 &&
      seconds < (track.end ?? Infinity);
    this.history = [track];
    this.cursor = 0;
    this.remaining = this.pool.filter((t) => t !== track);
    this.update({
      track,
      side: sides(track).includes(side) ? side : "after",
      seconds: valid ? seconds : 0,
      status: "paused",
    });
  }
}
