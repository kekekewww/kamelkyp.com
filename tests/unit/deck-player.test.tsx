import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeckPanel, type DeckTrack } from "../../app/components/deck/panel";
import {
  analyse,
  DeckPlayer,
  idle,
  prepareAudio,
} from "../../app/components/deck/player";
import {
  advancePlayback,
  expectFade,
  FakeAudio,
  installAudio,
} from "./deck-audio-fake";

const track: DeckTrack = {
  id: "sample",
  title: "測試音",
  playable: true,
  beforeId: "first",
  afterId: "second",
};
const ticket = vi.fn(async (id: string, side: string) => ({
  url: `/preview/${id}/${side}`,
  expiresAt: Date.now() + 120000,
}));

describe("Studio deck", () => {
  let state = idle;
  let player: DeckPlayer;
  beforeEach(() => {
    vi.useFakeTimers();
    installAudio();
    ticket.mockClear();
    player = new DeckPlayer((value) => {
      state = value;
    });
    state = idle;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("plays both previews together and crossfades without reloading", async () => {
    const pending = player.toggle(track, ticket);
    expect(ticket).toHaveBeenCalledTimes(2);
    await pending;
    const before = FakeAudio.side("before");
    const after = FakeAudio.side("after");
    before.currentTime = 12.375;
    after.currentTime = 12.375;
    await player.select(track, "before", ticket);
    expectFade(after, before);
    vi.advanceTimersByTime(20);
    await player.select(track, "after", ticket);
    expectFade(before, after);
    vi.advanceTimersByTime(100);
    expect(state.side).toBe("after");
    expect(before.currentTime).toBe(12.375);
    expect(after.currentTime).toBe(12.375);
    expect(ticket).toHaveBeenCalledTimes(2);
    expect(FakeAudio.side("before")).toBe(before);
    expect(FakeAudio.side("after")).toBe(after);
    player.stop();
    expect(state).toEqual(idle);
    for (const audio of [before, after]) {
      expect(audio.paused).toBe(true);
      expect(audio.src).toBe("");
    }
  });

  it("seeks both sides, ignores an inactive end and stays paused on selection", async () => {
    await player.toggle(track, ticket);
    const before = FakeAudio.side("before");
    const after = FakeAudio.side("after");
    before.onended?.();
    expect(state.playing).toBe(true);
    await player.seek(track, 23.75, ticket);
    await player.toggle(track, ticket);
    await player.select(track, "before", ticket);
    for (const audio of [before, after]) {
      expect(audio.currentTime).toBe(23.75);
      expect(audio.paused).toBe(true);
    }
    expect(ticket).toHaveBeenCalledTimes(2);
    await player.seek(track, 80, ticket);
    expect(state.seconds).toBe(60);
  });

  it("renews both previews one minute early and seeks from expired pause", async () => {
    await player.toggle(track, ticket);
    const active = FakeAudio.side("after");
    active.currentTime = 18;
    vi.advanceTimersByTime(59999);
    active.ontimeupdate?.();
    expect(ticket).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    active.ontimeupdate?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(ticket).toHaveBeenCalledTimes(4);
    expect(active.paused).toBe(false);
    await advancePlayback();
    expect(active.src).toBe("");
    expect(state.playing).toBe(true);
    for (const audio of [FakeAudio.side("before"), FakeAudio.side("after")]) {
      expect(audio.currentTime).toBeCloseTo(18.1);
      expect(audio.paused).toBe(false);
    }
    await player.toggle(track, ticket);
    vi.advanceTimersByTime(121000);
    await player.seek(track, 33, ticket);
    expect(ticket).toHaveBeenCalledTimes(6);
    expect(state.playing).toBe(false);
    for (const audio of [FakeAudio.side("before"), FakeAudio.side("after")]) {
      expect(audio.currentTime).toBe(33);
      expect(audio.paused).toBe(true);
    }
  });

  it("stops pending loads and never requests stopped or absent sources", async () => {
    const pending = player.toggle(track, ticket);
    player.stop();
    await pending;
    await player.toggle({ ...track, playable: false }, ticket);
    await player.select({ ...track, beforeId: null }, "before", ticket);
    expect(ticket).toHaveBeenCalledTimes(2);
    expect(state).toEqual(idle);
    expect(FakeAudio.all.every((audio) => audio.paused)).toBe(true);
  });

  it("uses mute to switch when Web Audio is unavailable", async () => {
    installAudio(false);
    await player.toggle(track, ticket);
    const before = FakeAudio.side("before");
    const after = FakeAudio.side("after");
    expect(before.muted).toBe(true);
    expect(after.muted).toBe(false);
    await player.select(track, "before", ticket);
    expect(before.muted).toBe(false);
    expect(after.muted).toBe(true);
    expect(ticket).toHaveBeenCalledTimes(2);
  });

  it("switches to the processed vocal on the same clock, one ticket each", async () => {
    const song = { ...track, vocalId: "third" };
    await player.toggle(song, ticket);
    expect(ticket.mock.calls.map(([id, side]) => [id, side])).toEqual([
      ["sample", "after"],
      ["sample", "before"],
      ["sample", "vocal"],
    ]);
    const after = FakeAudio.side("after");
    const vocal = FakeAudio.side("vocal");
    after.currentTime = 7.5;
    vocal.currentTime = 7.5;
    await player.select(song, "vocal", ticket);
    expectFade(after, vocal);
    expect(state.side).toBe("vocal");
    expect(FakeAudio.side("before").gain?.value).toBe(0);
    expect(ticket).toHaveBeenCalledTimes(3);
    // A stopped song is refused, whichever rendition was playing.
    ticket.mockRejectedValueOnce(new Error("denied"));
    vi.advanceTimersByTime(121000);
    await player.seek(song, 9, ticket);
    expect(FakeAudio.all.every((audio) => audio.paused && !audio.src)).toBe(
      true,
    );
    expect(state.message).toContain("試聽已失效");
  });

  it("never asks for a processed vocal that a song does not have", async () => {
    await player.select(track, "vocal", ticket);
    expect(ticket).not.toHaveBeenCalled();
    await player.toggle(track, ticket);
    await player.select(track, "vocal", ticket);
    expect(state.side).toBe("after");
    expect(ticket.mock.calls.map(([, side]) => side)).toEqual([
      "after",
      "before",
    ]);
  });

  it("plays a single preview with only its own ticket", async () => {
    await player.toggle({ ...track, beforeId: null }, ticket);
    expect(ticket).toHaveBeenCalledTimes(1);
    expect(FakeAudio.side("after").paused).toBe(false);
  });

  it("discards denied renewals and allows a manual retry", async () => {
    await player.toggle(track, ticket);
    vi.advanceTimersByTime(121000);
    ticket.mockRejectedValueOnce(new Error("denied"));
    await player.seek(track, 13, ticket);
    for (const audio of FakeAudio.all) {
      expect(audio.paused).toBe(true);
      expect(audio.src).toBe("");
    }
    expect(state.message).toContain("試聽已失效");
    expect(state.playing).toBe(false);
    await player.toggle(track, ticket);
    expect(FakeAudio.side("after").currentTime).toBe(13);
    expect(FakeAudio.side("before").currentTime).toBe(13);
    expect(state.playing).toBe(true);
  });

  it("computes peaks and RMS across channels without cancellation", () => {
    const audio = {
      length: 4,
      numberOfChannels: 2,
      sampleRate: 20,
      duration: 0.2,
      getChannelData: (channel: number) =>
        new Float32Array([channel === 1 ? -1 : 1, 0, 0.5, 0]),
    };
    const result = analyse(audio);
    expect(result.waveform).toEqual([1, 0.5]);
    expect(result.durationMs).toBe(200);
    expect(result.volume).toBeCloseTo(Math.sqrt(1.25 / 4));
    expect(() => analyse({ ...audio, duration: 3601 })).toThrow();
  });

  it("rejects mislabeled files and replaces local names before upload", async () => {
    // A lossless file would be converted; an MP3 is stored as picked.
    // Measuring its loudness waits on real timers between steps.
    vi.useRealTimers();
    const file = new File(["ID3xxxxxxxxx"], "sample.mp3");
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData() {
          return {
            length: 2,
            sampleRate: 20,
            duration: 0.1,
            numberOfChannels: 1,
            getChannelData: () => new Float32Array([0, 0.25]),
          };
        }
      },
    );
    const result = await prepareAudio(file, { confirm: () => true });
    expect(result.file.name).not.toContain("sample");
    expect(result.file.type).toBe("audio/mpeg");
    expect(result.metadata.waveform).toEqual([0.25]);
    await expect(
      prepareAudio(new File(["xxxx"], "sample.wav")),
    ).rejects.toThrow();
  });

  it("renders a multiple file chooser without media or playback links on first load", () => {
    const html = renderToStaticMarkup(
      <DeckPanel
        tracks={[track, { ...track, id: "other", playable: false }]}
        upload={vi.fn()}
        saveMany={vi.fn()}
        ticket={ticket}
      />,
    );
    expect(html).toContain("multiple");
    expect(html).toContain("已停播");
    expect(html).not.toMatch(/<audio|download|\/preview\//);
    expect(ticket).not.toHaveBeenCalled();
  });
});
