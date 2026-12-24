import {
  canonicalMimeType,
  checkUploadDeclaration,
  matchesSignature,
  SIGNATURE_BYTES,
} from "../../lib/cms/media/signatures";

import { balance } from "./level";
import type { Job } from "./lossless";
import { type Permit, Transport } from "./transport";

export interface DeckTrack {
  id: string;
  title: string;
  playable: boolean;
  beforeId: string | null;
  vocalId?: string | null;
  afterId: string;
  waveform?: number[];
  beforeWaveform?: number[];
}

export type Side = "before" | "after" | "vocal";
export type Ticket = (
  id: string,
  side: Side,
  signal?: AbortSignal,
) => Promise<Permit>;

// Peaks per tenth of a second and RMS across all channels, both linear.
export function analyse(
  buffer: Pick<
    AudioBuffer,
    "duration" | "length" | "numberOfChannels" | "sampleRate" | "getChannelData"
  >,
) {
  const durationMs = Math.round(buffer.duration * 1000);
  if (durationMs < 1 || durationMs > 3600000)
    throw new Error("音檔長度須在一小時內。");
  const waveform = new Array<number>(Math.ceil(durationMs / 100)).fill(0);
  let squares = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) {
      const magnitude = Math.min(1, Math.abs(samples[i]));
      const bin = Math.min(
        waveform.length - 1,
        Math.floor((i * 10) / buffer.sampleRate),
      );
      waveform[bin] = Math.max(waveform[bin], magnitude);
      squares += magnitude * magnitude;
    }
  }
  const volume = Math.sqrt(squares / (buffer.length * buffer.numberOfChannels));
  return {
    durationMs,
    volume,
    waveform: waveform.map((value) => Math.round(value * 1000) / 1000),
  };
}

export async function prepareAudio(file: File, job: Job = {}) {
  const mimeType = canonicalMimeType(file.type, file.name);
  if (
    !checkUploadDeclaration({ mimeType, sizeBytes: file.size }, "audio").ok ||
    !matchesSignature(
      mimeType,
      new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer()),
    )
  ) {
    throw new Error("請選擇支援的音檔，每檔最多 95 MB。");
  }
  // A lossless file is many times larger to fetch, so it is sent as AAC at the
  // common level, and never as it is when that cannot be done.
  const { file: ready, lossless, pcm, lufs, held } = await balance(file, job);
  return {
    file: new File([ready], crypto.randomUUID(), {
      type: lossless ? ready.type : mimeType,
    }),
    metadata: analyse(pcm),
    lufs,
    held,
  };
}

export interface Playback {
  id: string;
  side: Side;
  seconds: number;
  duration: number;
  playing: boolean;
  loading: boolean;
  message: string;
}

export const idle: Playback = {
  id: "",
  side: "after",
  seconds: 0,
  duration: 0,
  playing: false,
  loading: false,
  message: "",
};

function sides(track: DeckTrack): Side[] {
  return [
    "after",
    ...(track.beforeId ? (["before"] as const) : []),
    ...(track.vocalId ? (["vocal"] as const) : []),
  ];
}

export class DeckPlayer {
  private state = idle;
  private transport = new Transport<Side>(
    ({ status, error, ...position }) => {
      const message =
        error === "ticket"
          ? "試聽已失效，請確認播放權限後重試。"
          : error === "media"
            ? "無法播放，請重試。"
            : error === "play"
              ? "請再按一次播放。"
              : "";
      this.update({
        ...position,
        ...(status && {
          loading: status === "loading",
          playing: status === "playing" || status === "loading",
          message,
        }),
      });
    },
    () => {},
  );

  constructor(private readonly notify: (value: Playback) => void) {}

  private update(change: Partial<Playback>) {
    this.state = { ...this.state, ...change };
    this.notify(this.state);
  }

  stop() {
    this.transport.stop();
    this.update(idle);
  }

  private open(track: DeckTrack, side: Side, ticket: Ticket, seconds: number) {
    this.update({ id: track.id, side });
    return this.transport.open(
      {
        sides: sides(track),
        ticket: (variant, signal) => ticket(track.id, variant, signal),
      },
      side,
      seconds,
    );
  }

  select(track: DeckTrack, side: Side, ticket: Ticket, seconds?: number) {
    if (!track.playable || !sides(track).includes(side)) return;
    if (this.state.id !== track.id)
      return this.open(track, side, ticket, seconds ?? 0);
    this.update({ side });
    this.transport.select(side);
    if (seconds !== undefined) return this.transport.seek(seconds);
  }

  toggle(track: DeckTrack, ticket: Ticket) {
    if (!track.playable) {
      if (track.id === this.state.id) this.stop();
      return;
    }
    if (this.state.id !== track.id) return this.open(track, "after", ticket, 0);
    if (this.state.playing) return this.transport.pause();
    if (this.state.message && !this.transport.available)
      return this.open(track, this.state.side, ticket, this.state.seconds);
    return this.transport.resume();
  }

  seek(track: DeckTrack, seconds: number, _ticket: Ticket) {
    if (!track.playable || this.state.id !== track.id) return;
    return this.transport.seek(
      Math.max(0, Math.min(seconds, this.state.duration)),
    );
  }
}
