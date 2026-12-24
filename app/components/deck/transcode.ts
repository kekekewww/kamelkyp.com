// Turns a lossless song into what the other songs already are: AAC-LC 192k in an
// M4A with its index first. Loaded only when such a file is picked.
//
// One encoder for every browser (FFmpeg's, as WASM): its lead-in is always 1024
// samples, written into the file as an edit list, so versions of a song stay in
// step with each other and with older AAC files. Browsers' own encoders differ
// in that lead-in and do not report it.
import { registerAacEncoder } from "@mediabunny/aac-encoder";
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  EncodedAudioPacketSource,
  type EncodedPacket,
  Mp4OutputFormat,
  NullTarget,
  Output,
  Quality,
} from "mediabunny";
// Served from our own origin, so the page needs no blob: or eval permission.
import workerUrl from "../../../node_modules/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.worker.js?url";
import { decodeSong, HEADROOM, measure, type Pcm, PEAK, RATE } from "./level";
import { ConvertError, type Job } from "./lossless";

const BITRATE = 192_000;
const CHUNK = RATE;

const ADVICE =
  "請改用最新版的 Chrome 或 Safari，或先在電腦匯出成 M4A（AAC 192k）再傳。";

let registered = false;
function register() {
  if (registered) return;
  (globalThis as Record<symbol, unknown>)[
    Symbol.for("@mediabunny/aac-encoder:workerUrl")
  ] = new URL(workerUrl, location.href);
  registerAacEncoder();
  registered = true;
}

type Meta = EncodedAudioChunkMetadata | undefined;

async function encode(pcm: Pcm, job: Job) {
  const { length, numberOfChannels: channels, sampleRate } = pcm;
  const packets: { packet: EncodedPacket; meta: Meta }[] = [];
  const output = new Output({
    format: new Mp4OutputFormat(),
    target: new NullTarget(),
  });
  const source = new AudioSampleSource({
    codec: "aac",
    quality: new Quality({ bitrate: BITRATE }),
    onEncodedPacket: (packet, meta) => {
      packets.push({ packet, meta });
    },
  });
  output.addAudioTrack(source);
  await output.start();
  try {
    for (let at = 0; at < length; at += CHUNK) {
      job.signal?.throwIfAborted();
      const size = Math.min(CHUNK, length - at);
      const data = new Float32Array(size * channels);
      for (let c = 0; c < channels; c++)
        data.set(pcm.getChannelData(c).subarray(at, at + size), c * size);
      const sample = new AudioSample({
        data,
        format: "f32-planar",
        numberOfChannels: channels,
        sampleRate,
        timestamp: at / sampleRate,
      });
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
      job.progress?.((at + size) / length);
    }
    job.signal?.throwIfAborted();
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
  return packets;
}

/** The index goes first, and the last packet ends where the song ends. */
async function mux(
  packets: Awaited<ReturnType<typeof encode>>,
  seconds: number,
) {
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target,
  });
  const source = new EncodedAudioPacketSource("aac");
  output.addAudioTrack(source);
  await output.start();
  const kept = packets.filter(({ packet }) => packet.timestamp < seconds);
  for (const [i, { packet, meta }] of kept.entries())
    await source.add(
      i === kept.length - 1
        ? packet.clone({ duration: seconds - packet.timestamp })
        : packet,
      i === 0 ? (meta ?? packets[0].meta) : undefined,
    );
  await output.finalize();
  if (!target.buffer) throw new Error("empty output");
  return target.buffer;
}

export async function toM4a(pcm: Pcm, job: Job = {}) {
  if (pcm.numberOfChannels > 2)
    throw new ConvertError(
      "這個檔案超過兩聲道，沒有上傳。請先匯出成立體聲再傳。",
    );
  try {
    job.signal?.throwIfAborted();
    register();
    const packets = await encode(pcm, job);
    const bytes = await mux(packets, pcm.length / pcm.sampleRate);
    job.signal?.throwIfAborted();
    return new Blob([bytes], { type: "audio/mp4" });
  } catch (error) {
    if (job.signal?.aborted) throw new ConvertError("已取消，沒有上傳。");
    console.error(error);
    throw new ConvertError(`轉檔失敗，沒有上傳。${ADVICE}`);
  }
}

function amplify(pcm: Pcm, decibels: number) {
  const gain = 10 ** (decibels / 20);
  for (let c = 0; c < pcm.numberOfChannels; c++) {
    const data = pcm.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] *= gain;
  }
}

/**
 * Applies one gain to the whole song (changing `pcm`), encodes it, and checks
 * the decoded result: should encoding have pushed a peak past the limit, it
 * starts again that much lower.
 */
export async function encodeLevelled(pcm: Pcm, gain: number, job: Job = {}) {
  let change = gain;
  for (let tries = 0; tries < 3; tries++) {
    amplify(pcm, change);
    const m4a = await toM4a(pcm, job);
    const level = await measure(await decodeSong(m4a));
    if (level.peak <= PEAK) return { m4a, level };
    change = HEADROOM - level.peak;
  }
  throw new ConvertError(
    "轉檔後的峰值一直超過安全值，沒有上傳。請把原檔音量調低一點再傳。",
  );
}
