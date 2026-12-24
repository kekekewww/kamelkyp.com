// Makes uploads equally loud (docs/deck-levels.md): -15 LUFS, true peak at most
// -1 dBTP, one fixed gain for the whole song, no compressor or limiter.
// MP3 and AAC are never re-encoded; they only get a warning.
import { ConvertError, isLossless, type Job, type Partner } from "./lossless";

export const TARGET = -15;
export const PEAK = -1;
/** Room left while processing, because encoding can raise peaks a little. */
export const HEADROOM = -1.5;
// The rate of the songs already on the site, and of the K-weighting below.
export const RATE = 48_000;

export type Pcm = Pick<
  AudioBuffer,
  "length" | "numberOfChannels" | "sampleRate" | "duration" | "getChannelData"
>;
/** Integrated loudness (LUFS) and true peak (dBTP). */
export type Level = { lufs: number; peak: number };

// Chrome cannot read ALAC (Apple's lossless M4A), so point to what it can.
const ADVICE =
  "請改傳 WAV 或 FLAC（ALAC 格式的 M4A 只有 Safari 讀得了），或先在電腦匯出成 M4A（AAC 192k）再傳。";

/** Decoded at 48 kHz. The browser resamples; the level is left alone. */
export async function decodeSong(file: Blob): Promise<AudioBuffer> {
  let pcm: AudioBuffer;
  try {
    const context = new OfflineAudioContext(1, 1, RATE);
    pcm = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new ConvertError(
      `這個瀏覽器讀不了這個檔案（可能是格式不支援、檔案壞了或記憶體不夠），沒有上傳。${ADVICE}`,
    );
  }
  if (pcm.duration > 3600)
    throw new ConvertError("音檔長度須在一小時內，沒有上傳。");
  return pcm;
}

// BS.1770 K-weighting at 48 kHz: a high shelf, then a high pass.
const SHELF = [
  1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241,
  0.73248077421585,
] as const;
const HIGHPASS = [1, -2, 1, -1.99004745483398, 0.99007225036621] as const;

function filter(input: Float32Array | Float64Array, c: readonly number[]) {
  const [b0, b1, b2, a1, a2] = c;
  const out = new Float64Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

const loudness = (power: number) => -0.691 + 10 * Math.log10(power);
const mean = (values: number[]) =>
  values.reduce((a, b) => a + b, 0) / values.length;
const breathe = () => new Promise((resolve) => setTimeout(resolve));

// Three positions between two samples (4x), windowed sinc, 32 taps each.
const REACH = 16;
const PHASES = [0.25, 0.5, 0.75].map((offset) =>
  Array.from({ length: 2 * REACH }, (_, k) => {
    const x = k - REACH + 1 - offset;
    const window = 0.5 + 0.5 * Math.cos((Math.PI * x) / REACH);
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * window;
  }),
);

function truePeak(samples: Float32Array, floor: number) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const here = Math.abs(samples[i]);
    if (here > peak) peak = here;
    // Only loud neighbourhoods can hold a higher value between samples.
    if (here < floor && Math.abs(samples[i + 1] ?? 0) < floor) continue;
    for (const taps of PHASES) {
      let sum = 0;
      for (let k = 0; k < taps.length; k++)
        sum += taps[k] * (samples[i + k - REACH + 1] ?? 0);
      if (Math.abs(sum) > peak) peak = Math.abs(sum);
    }
  }
  return peak;
}

/** A mono file is measured as it plays: the same sound on both sides. */
export async function measure(pcm: Pcm): Promise<Level> {
  const { numberOfChannels: channels, length } = pcm;
  const step = pcm.sampleRate / 10;
  const power = new Float64Array(Math.max(1, Math.ceil(length / step)));
  let samplePeak = 0;
  for (let c = 0; c < channels; c++) {
    const data = pcm.getChannelData(c);
    for (let i = 0; i < length; i++) {
      const size = Math.abs(data[i]);
      if (!Number.isFinite(size))
        throw new ConvertError(
          "這個檔案裡有壞掉的數值，量不出音量，沒有上傳。請重新匯出再傳。",
        );
      if (size > samplePeak) samplePeak = size;
    }
  }
  let peak = 0;
  for (let c = 0; c < channels; c++) {
    const data = pcm.getChannelData(c);
    await breathe();
    const weighted = filter(filter(data, SHELF), HIGHPASS);
    for (let i = 0; i < length; i++)
      power[Math.floor(i / step)] +=
        weighted[i] * weighted[i] * (channels === 1 ? 2 : 1);
    await breathe();
    peak = Math.max(peak, truePeak(data, samplePeak / 2));
  }
  // 400 ms blocks, one every 100 ms; a shorter file is one block.
  const whole = Math.floor(length / step);
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= whole; i++)
    blocks.push(
      (power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / (4 * step),
    );
  if (!blocks.length) blocks.push(power.reduce((a, b) => a + b, 0) / length);
  const audible = blocks.filter((p) => loudness(p) > -70);
  if (!audible.length)
    throw new ConvertError(
      "這個檔案幾乎是靜音，量不出音量，沒有上傳。請確認匯出的是正確的檔案。",
    );
  const gate = loudness(mean(audible)) - 10;
  const lufs = loudness(mean(audible.filter((p) => loudness(p) > gate)));
  return { lufs, peak: 20 * Math.log10(peak) };
}

/** The loudest this song can be made without its peaks passing the headroom. */
export const reachable = ({ lufs, peak }: Level) => lufs + (HEADROOM - peak);

const db = (value: number) => value.toFixed(1);

/** Quieter than this, a converted song needs the owner's agreement. */
const TOO_QUIET = TARGET - 1;

/**
 * What to tell the owner before storing, or nothing. `cause` says what held a
 * converted file down.
 */
export function warning(
  own: number,
  adjustable: boolean,
  others: Partner[],
  cause = "",
) {
  const lines: string[] = [];
  if (adjustable && own < TOO_QUIET)
    lines.push(
      `這個檔案放上去是 ${db(own)} LUFS，比其他歌（${TARGET}）小聲很多。原因：${cause}。做法：取消，把那個檔案的峰值壓低（例如用音訊軟體的限幅器）再傳；同一首的其他版本也要重傳。`,
    );
  if (!adjustable && Math.abs(own - TARGET) > 1)
    lines.push(
      `這首會偏${own > TARGET ? "大" : "小"}聲（${db(own)} LUFS，其他歌是 ${TARGET}）。MP3、AAC、M4A 不會自動調整音量；建議取消，改傳 WAV。`,
    );
  for (const other of others) {
    if (other.lufs === null && other.off)
      lines.push(
        `量不到「${other.name}」的音量，因為這首歌的「可以播放」關著。做法：取消，先打開「可以播放」，再傳一次。`,
      );
    else if (other.lufs === null)
      lines.push(
        `量不到「${other.name}」的音量，無法確認兩版一樣大聲。建議取消，重新整理後再傳一次。`,
      );
    else if (Math.abs(own - other.lufs) > 0.5) {
      const louder = other.lufs > own;
      lines.push(
        `這個檔案和「${other.name}」音量對不齊：這個 ${db(own)}、「${other.name}」${db(other.lufs)} LUFS，訪客切換時會忽大忽小。` +
          (louder
            ? `做法：先放上這個，再把「${other.name}」用 WAV 或 FLAC 重傳一次，它會自動對齊。`
            : adjustable
              ? `做法：把「${other.name}」用 WAV 或 FLAC 重傳一次。`
              : "做法：取消，改傳這一版的 WAV 或 FLAC，會自動對齊。"),
      );
    }
  }
  return lines.length
    ? `${lines.join("\n\n")}\n\n按「確定」照樣上傳，按「取消」就不上傳。`
    : null;
}

/** The converter, fetched only once a lossless file is picked. */
export async function converter() {
  try {
    // Only a browser converts. This keeps the encoder out of the server build.
    if (import.meta.env.SSR && import.meta.env.PROD) throw new Error();
    return await import("./transcode");
  } catch {
    throw new ConvertError(
      "轉檔工具沒有載入成功，沒有上傳。請確認網路、重新整理頁面再試。",
    );
  }
}

/** How loud a file may end up here, to agree on one level before uploading. */
export async function roomFor(file: Blob) {
  const lossless = await isLossless(file);
  const level = await measure(await decodeSong(file));
  return lossless ? reachable(level) : level.lufs;
}

const stop = (job: Job) => {
  if (job.signal?.aborted) throw new ConvertError("已取消，沒有上傳。");
};

/**
 * What to upload for a picked song, with its sound and level. A lossless file
 * becomes a level-matched AAC; any other file comes back untouched.
 */
export async function balance(file: File, job: Job = {}) {
  const lossless = await isLossless(file);
  // Reading a long file takes seconds, so show the step from the start.
  if (lossless) job.progress?.(0);
  try {
    const pcm: Pcm = await decodeSong(file);
    let level = await measure(pcm);
    stop(job);
    const others = (await job.partners?.()) ?? [];
    let out: Blob = file;
    // Held down for the sake of another version, not by its own peaks.
    let held = false;
    let cause = "";
    if (lossless) {
      const own = Math.min(TARGET, reachable(level));
      let target = own;
      cause = `這個檔案（${file.name}）的峰值太高`;
      const limits = [
        ...(job.ceiling ? [job.ceiling] : []),
        ...others.flatMap(({ name, lufs }) =>
          lufs === null ? [] : [{ name, lufs }],
        ),
      ];
      for (const limit of limits) {
        // Rounding apart, the two are the same level.
        if (limit.lufs >= target - 0.05) continue;
        target = limit.lufs;
        held = true;
        cause = `要和「${limit.name}」一樣大聲，而「${limit.name}」最大只能到 ${db(limit.lufs)} LUFS（它的峰值太高，或本身就小聲）`;
      }
      const { encodeLevelled } = await converter();
      ({ m4a: out, level } = await encodeLevelled(
        pcm,
        target - level.lufs,
        job,
      ));
    }
    stop(job);
    const note = warning(level.lufs, lossless, others, cause);
    // Nothing is stored unless the owner has seen the warning and agreed.
    if (note && !(job.confirm ?? globalThis.confirm)?.(note))
      throw new ConvertError("已取消，沒有上傳。");
    return { file: out, lossless, pcm, lufs: level.lufs, held };
  } finally {
    if (lossless) job.progress?.(null);
  }
}
