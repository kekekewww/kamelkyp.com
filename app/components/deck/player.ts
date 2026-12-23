import {
  canonicalMimeType,
  checkUploadDeclaration,
  matchesSignature,
  SIGNATURE_BYTES,
} from "../../lib/cms/media/signatures";

export interface DeckTrack {
  id: string;
  title: string;
  playable: boolean;
  beforeId: string | null;
  afterId: string;
  waveform?: number[];
  beforeWaveform?: number[];
}

export type Side = "before" | "after";
export type Ticket = (
  id: string,
  side: Side,
) => Promise<{ url: string; expiresAt: number }>;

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

export async function prepareAudio(file: File) {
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
  // Decode sequentially at reduced rate for metering only. Upload original samples.
  const context = new OfflineAudioContext(1, 1, 12000);
  const metadata = analyse(
    await context.decodeAudioData(await file.arrayBuffer()),
  );
  return {
    file: new File([file], crypto.randomUUID(), { type: mimeType }),
    metadata,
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

export class DeckPlayer {
  private audio: HTMLAudioElement | null = null;
  private revision = 0;
  private expiresAt = 0;
  private state = idle;

  constructor(private readonly notify: (value: Playback) => void) {}

  private update(change: Partial<Playback>) {
    this.state = { ...this.state, ...change };
    this.notify(this.state);
  }

  private detach() {
    this.revision++;
    const old = this.audio;
    this.audio = null;
    if (old) {
      old.pause();
      old.removeAttribute("src");
      old.load();
    }
  }

  stop() {
    this.detach();
    this.update(idle);
  }

  private async play(audio: HTMLAudioElement) {
    try {
      await audio.play();
    } catch {
      if (this.audio === audio && !audio.error)
        this.update({ playing: false, message: "請再按一次播放。" });
    }
  }

  private fresh() {
    return this.expiresAt > Date.now() + 5000;
  }

  async select(track: DeckTrack, side: Side, ticket: Ticket, seconds?: number) {
    if (!track.playable || (side === "before" && !track.beforeId)) return;
    const same = this.state.id === track.id;
    const position =
      seconds ?? (same ? (this.audio?.currentTime ?? this.state.seconds) : 0);
    const playOnLoad = !same || this.state.playing;
    this.detach();
    const revision = this.revision;
    this.update({
      id: track.id,
      side,
      loading: true,
      playing: playOnLoad,
      seconds: position,
      duration: same ? this.state.duration : 0,
      message: "",
    });
    try {
      const token = await ticket(track.id, side);
      if (this.revision !== revision) return;
      if (token.expiresAt <= Date.now()) throw new Error();
      this.expiresAt = token.expiresAt;
      const audio = new Audio();
      this.audio = audio;
      audio.onloadedmetadata = () => {
        if (this.audio !== audio) return;
        const duration = audio.duration;
        if (!Number.isFinite(duration) || duration <= 0) {
          this.detach();
          this.update({
            loading: false,
            playing: false,
            message: "無法讀取音檔長度。",
          });
          return;
        }
        audio.currentTime = Math.max(0, Math.min(position, duration));
        this.update({ loading: false, duration, seconds: audio.currentTime });
        if (playOnLoad && audio.currentTime < duration) void this.play(audio);
        else this.update({ playing: false });
      };
      audio.onplay = () => {
        if (this.audio === audio) this.update({ playing: true, message: "" });
      };
      audio.onpause = () => {
        if (this.audio === audio) this.update({ playing: false });
      };
      audio.onended = () => {
        if (this.audio === audio)
          this.update({ playing: false, seconds: audio.duration });
      };
      audio.ontimeupdate = () => {
        if (this.audio !== audio || this.state.loading) return;
        this.update({ seconds: audio.currentTime });
        if (!audio.paused && !this.fresh())
          void this.select(track, side, ticket);
      };
      audio.onerror = () => {
        if (this.audio !== audio) return;
        if (Date.now() >= this.expiresAt) {
          void this.select(track, side, ticket, this.state.seconds);
          return;
        }
        this.detach();
        this.update({
          loading: false,
          playing: false,
          message: "無法播放，請重試。",
        });
      };
      audio.preload = "auto";
      audio.src = token.url;
      audio.load();
    } catch {
      if (this.revision === revision) {
        this.detach();
        this.update({
          loading: false,
          playing: false,
          message: "試聽已失效，請確認播放權限後重試。",
        });
      }
    }
  }

  toggle(track: DeckTrack, ticket: Ticket) {
    if (!track.playable) return;
    if (this.state.id !== track.id) return this.select(track, "after", ticket);
    if (this.state.loading) return;
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
      return;
    }
    if (!this.audio || !this.fresh()) {
      this.update({ playing: true });
      return this.select(
        track,
        this.state.side,
        ticket,
        this.state.seconds >= this.state.duration ? 0 : this.state.seconds,
      );
    }
    if (this.audio.currentTime >= this.audio.duration)
      this.audio.currentTime = 0;
    return this.play(this.audio);
  }

  seek(track: DeckTrack, seconds: number, ticket: Ticket) {
    if (
      !track.playable ||
      this.state.id !== track.id ||
      this.state.loading ||
      !this.audio
    )
      return;
    const next = Math.max(0, Math.min(seconds, this.state.duration));
    if (!this.fresh()) return this.select(track, this.state.side, ticket, next);
    this.audio.currentTime = next;
    this.update({ seconds: next });
  }
}
