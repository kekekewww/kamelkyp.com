import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeckPanel, type DeckTrack } from "../../app/components/deck/panel";
import {
  analyse,
  DeckPlayer,
  idle,
  prepareAudio,
} from "../../app/components/deck/player";

class FakeAudio {
  static latest: FakeAudio;
  currentTime = 0;
  paused = true;
  src = "";
  duration = 60;
  onloadedmetadata?: () => void;
  onplay?: () => void;
  onpause?: () => void;
  ontimeupdate?: () => void;
  constructor() {
    FakeAudio.latest = this;
  }
  load() {
    if (this.src) this.onloadedmetadata?.();
  }
  async play() {
    this.paused = false;
    this.onplay?.();
  }
  pause() {
    this.paused = true;
    this.onpause?.();
  }
  removeAttribute() {
    this.src = "";
  }
}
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
    vi.stubGlobal("Audio", FakeAudio);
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

  it("pairs at the actual playhead and seeks on either side", async () => {
    await player.toggle(track, ticket);
    const first = FakeAudio.latest;
    first.currentTime = 12.375;
    await player.select(track, "before", ticket);
    expect(first.paused).toBe(true);
    expect(first.src).toBe("");
    expect(FakeAudio.latest.currentTime).toBe(12.375);
    expect(FakeAudio.latest.paused).toBe(false);
    expect(state.side).toBe("before");
    player.seek(track, 23.75, ticket);
    await player.toggle(track, ticket);
    await player.select(track, "after", ticket);
    expect(FakeAudio.latest.currentTime).toBe(23.75);
    expect(FakeAudio.latest.paused).toBe(true);
    player.seek(track, 80, ticket);
    expect(state.seconds).toBe(60);
  });

  it("renews during streaming and on a seek from expired pause", async () => {
    await player.toggle(track, ticket);
    FakeAudio.latest.currentTime = 18;
    vi.advanceTimersByTime(117000);
    FakeAudio.latest.ontimeupdate?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(ticket).toHaveBeenCalledTimes(2);
    expect(FakeAudio.latest.currentTime).toBe(18);
    expect(state.playing).toBe(true);
    await player.toggle(track, ticket);
    vi.advanceTimersByTime(121000);
    await player.seek(track, 33, ticket);
    expect(ticket).toHaveBeenCalledTimes(3);
    expect(state.playing).toBe(false);
    expect(FakeAudio.latest.currentTime).toBe(33);
  });

  it("stops pending loads and never requests stopped or absent sources", async () => {
    const pending = player.toggle(track, ticket);
    player.stop();
    await pending;
    await player.toggle({ ...track, playable: false }, ticket);
    await player.select({ ...track, beforeId: null }, "before", ticket);
    expect(ticket).toHaveBeenCalledTimes(1);
    expect(state).toEqual(idle);
  });

  it("discards denied renewals and allows a manual retry", async () => {
    await player.toggle(track, ticket);
    const old = FakeAudio.latest;
    vi.advanceTimersByTime(121000);
    ticket.mockRejectedValueOnce(new Error("denied"));
    await player.seek(track, 13, ticket);
    expect(old.src).toBe("");
    expect(state.message).toContain("試聽已失效");
    expect(state.playing).toBe(false);
    await player.toggle(track, ticket);
    expect(FakeAudio.latest.currentTime).toBe(13);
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
    const file = new File(["RIFFxxxxWAVE"], "sample.wav");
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
    const result = await prepareAudio(file);
    expect(result.file.name).not.toContain("sample");
    expect(result.file.type).toBe("audio/wav");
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
