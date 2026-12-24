import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Transport } from "../../app/components/deck/transport";
import {
  audible,
  block,
  engine,
  files,
  heard,
  installWorld,
  quick,
  removeWorld,
  run,
  type Side,
  song,
  until,
  world,
} from "./r9-play-guards-world";

// The longest silence and the largest jump a renewal may cause.
const SILENCE_MS = 100;
const JUMP_S = 0.05;

let player: Transport<Side>;

beforeEach(() => {
  installWorld();
  player = new Transport<Side>(vi.fn(), vi.fn());
});

afterEach(() => {
  player.stop();
  removeWorld();
});

async function play() {
  const track = song();
  void player.open(track, "before", 0);
  await until("the first sound", () => audible().length > 0, 10);
  return track;
}

const renewing = (track: ReturnType<typeof song>) =>
  until("a second ticket", () => track.turn() > 1, 180);
const takeover = () =>
  until("the renewed file being heard", () => heard.turns.has(2), 60);

describe("Chrome renewal", () => {
  it("takes over at the same position, not where a late load left off", async () => {
    const track = await play();
    await renewing(track);
    await takeover();
    expect(heard.jumps, "one takeover").toHaveLength(1);
    expect(heard.jumps[0], "position jump in seconds").toBeLessThanOrEqual(
      JUMP_S,
    );
    expect(heard.silence, "silence in ms").toBeLessThanOrEqual(SILENCE_MS);
  });

  it("keeps the other version playable while its renewed file is still short of sound", async () => {
    // It can start, but gets no more than a second of sound for a while.
    world.received = ({ turn, side }, sinceRequest, sinceLoad) =>
      turn === 2 && side === "after" && sinceLoad < 20_000
        ? Math.min(1, quick(sinceRequest))
        : quick(sinceRequest);
    const track = await play();
    await renewing(track);
    await run(8);
    player.select("after");
    await run(3);
    expect(heard.silence, "silence in ms").toBeLessThanOrEqual(SILENCE_MS);
    expect(
      audible().map((audio) => audio.clip.side),
      "the chosen version is the one heard",
    ).toEqual(["after"]);
    // Once its sound has arrived, the renewal completes.
    await takeover();
    await run(1);
    expect(audible().map((audio) => audio.clip)).toEqual([
      { turn: 2, side: "after" },
    ]);
    expect(heard.silence, "silence in ms").toBeLessThanOrEqual(SILENCE_MS);
  });

  it.each([
    ["the same deadline", 0],
    ["an earlier deadline", 20_000],
  ])("never plays a renewed file with %s", async (_name, earlier) => {
    world.expiry = (turn, first) =>
      turn === 1 ? Date.now() + 180_000 : first - earlier;
    const track = await play();
    await renewing(track);
    await run(70);
    expect([...heard.turns], "ticket turns heard").toEqual([1]);
    expect(heard.lastAt, "last sound").toBeLessThanOrEqual(track.deadline());
    expect(audible()).toEqual([]);
  });
});

describe("WebKit", () => {
  beforeEach(() => engine("webkit"));

  it("holds the first note until the sound will not run dry", async () => {
    // Half a second of sound, a pause, then the rest.
    world.received = (_clip, sinceRequest) => {
      if (sinceRequest < 200) return 0;
      return sinceRequest < 1500 ? 0.5 : 0.5 + quick(sinceRequest - 1300);
    };
    await play();
    await run(10);
    expect(heard.silence, "silence in ms").toBeLessThanOrEqual(SILENCE_MS);
    expect(audible()).toHaveLength(1);
  });

  it("waits for real sound when only the renewed clock is running", async () => {
    // The clock of a renewed file runs on time but is mute for four seconds.
    world.freeze = 0;
    world.mute = ({ turn }) => (turn === 2 ? 4000 : 0);
    const track = await play();
    await renewing(track);
    await until("the old files being unloaded", () => !files(1).length, 60);
    await run(5);
    expect(heard.silence, "silence in ms").toBeLessThanOrEqual(SILENCE_MS);
    expect(audible().map((audio) => audio.clip.turn)).toEqual([2]);
  });

  it("does not start a renewed file whose moment has passed", async () => {
    const track = await play();
    await renewing(track);
    const lead = audible()[0];
    const waiting = () => {
      const next = files(2);
      return (
        next.length === 2 &&
        next.every((a) => a.paused && a.currentTime > lead.currentTime)
      );
    };
    await until("a renewed pair waiting for its moment", waiting, 20);
    const next = files(2);
    for (const audio of next) audio.starts = [];
    block(1000);
    expect(
      next.every((a) => a.paused && a.currentTime < lead.currentTime),
      "the moment has passed",
    ).toBe(true);
    await takeover();
    for (const audio of next) {
      expect(audio.starts.length, "starts after the delay").toBeGreaterThan(0);
      expect(
        Math.min(...audio.starts),
        "start relative to the playhead in seconds",
      ).toBeGreaterThanOrEqual(-JUMP_S);
    }
    expect(heard.silence, "silence in ms").toBeLessThanOrEqual(SILENCE_MS);
  });
});
