import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { balance } from "../../app/components/deck/level";
import { ConvertError } from "../../app/components/deck/lossless";
import { prepareAudio } from "../../app/components/deck/player";
import { toM4a } from "../../app/components/deck/transcode";

// The browser gets a served path from `?url`; Node's Worker needs a file URL.
// Built from a variable, so Vite does not rewrite it into a served asset.
const local = vi.hoisted(
  () => (path: string) => new URL(path, import.meta.url),
);
vi.mock(
  "../../node_modules/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.worker.js?url",
  () => ({
    default: local(
      "../../node_modules/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.worker.js",
    ).href,
  }),
);

beforeAll(() => {
  vi.stubGlobal("location", {
    href: local("../../index.html").href,
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RATE = 48_000;
function pcm(length: number, channels = 2) {
  const data = Array.from({ length: channels }, (_, c) =>
    Float32Array.from(
      { length },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * (440 + c * 110) * i) / RATE),
    ),
  );
  return {
    length,
    numberOfChannels: channels,
    sampleRate: RATE,
    duration: length / RATE,
    getChannelData: (c: number) => data[c],
  } as unknown as AudioBuffer;
}

function silent(length: number) {
  const quiet = pcm(length, 1);
  quiet.getChannelData(0).fill(0);
  return quiet;
}

type Box = { type: string; start: number; end: number };
function boxes(view: DataView, from = 0, to = view.byteLength): Box[] {
  const found: Box[] = [];
  for (let at = from; at + 8 <= to; ) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(
      ...[4, 5, 6, 7].map((i) => view.getUint8(at + i)),
    );
    if (size < 8) throw new Error(`unexpected box size ${size} for ${type}`);
    found.push({ type, start: at + 8, end: at + size });
    at += size;
  }
  return found;
}

async function inspect(blob: Blob) {
  const buffer = await blob.arrayBuffer();
  const view = new DataView(buffer);
  const top = boxes(view);
  const find = (path: string, parent?: Box) =>
    path.split("/").reduce<Box>((at, type) => {
      const next = boxes(view, at.start, at.end).find((b) => b.type === type);
      if (!next) throw new Error(`no ${type} box`);
      return next;
    }, parent as Box);
  const root: Box = { type: "", start: 0, end: view.byteLength };
  const mvhd = find("moov/mvhd", root);
  const elst = find("moov/trak/edts/elst", root);
  const mdhd = find("moov/trak/mdia/mdhd", root);
  const stsd = find("moov/trak/mdia/minf/stbl/stsd", root);
  const timescale = (b: Box) =>
    view.getUint32(b.start + (view.getUint8(b.start) === 1 ? 20 : 12));
  const wide = view.getUint8(elst.start) === 1;
  const count = view.getUint32(elst.start + 4);
  const segment = wide
    ? Number(view.getBigUint64(elst.start + 8))
    : view.getUint32(elst.start + 8);
  const mediaTime = wide
    ? Number(view.getBigInt64(elst.start + 16))
    : view.getInt32(elst.start + 12);
  // AudioSpecificConfig follows the decoder-specific info tag (0x05).
  const bytes = new Uint8Array(buffer, stsd.start, stsd.end - stsd.start);
  let at = bytes.findIndex(
    (_, i) => String.fromCharCode(...bytes.subarray(i, i + 4)) === "esds",
  );
  const esds = at;
  for (at += 8; at < bytes.length && bytes[at] !== 5; at++);
  for (at++; bytes[at] & 0x80; at++);
  const config = (bytes[at + 1] << 8) | bytes[at + 2];
  return {
    order: top.map((b) => b.type),
    format: String.fromCharCode(...bytes.subarray(12, 16)),
    esds,
    objectType: config >> 11,
    rateIndex: (config >> 7) & 15,
    channels: (config >> 3) & 15,
    edits: count,
    mediaTime,
    mediaScale: timescale(mdhd),
    movieScale: timescale(mvhd),
    presented: (segment * RATE) / timescale(mvhd),
  };
}

describe("toM4a: the real encoder and muxer", () => {
  it.each([
    [1, 2],
    [1023, 2],
    [1024, 1],
    [1025, 2],
    [2048, 2],
    [47 * 1024, 1],
    [RATE, 2],
    [3 * RATE + 123, 1],
    [128 * 1024, 2],
    [5 * 1024, 2],
  ])("%i samples, %i channel(s)", async (length, channels) => {
    const blob = await toM4a(pcm(length, channels));
    expect(blob.type).toBe("audio/mp4");
    const info = await inspect(blob);
    expect(info.order.indexOf("moov")).toBeGreaterThan(-1);
    expect(info.order.indexOf("moov")).toBeLessThan(info.order.indexOf("mdat"));
    expect(info.format).toBe("mp4a");
    expect(info.esds).toBeGreaterThan(-1);
    expect(info.objectType).toBe(2); // AAC-LC
    expect(info.rateIndex).toBe(3); // 48 kHz
    expect(info.channels).toBe(channels);
    expect(info.edits).toBe(1);
    expect(info.mediaTime).toBe(1024);
    expect(info.mediaScale).toBe(RATE);
    // The edit list counts in movie ticks (1/57600 s, 1.2 per sample) and
    // mediabunny rounds its two terms apart, so the stored value can be up to
    // half a sample short. It still rounds to the input length.
    expect(info.movieScale).toBe(57_600);
    expect(Math.abs(info.presented - length)).toBeLessThanOrEqual(0.5);
    expect(Math.round(info.presented)).toBe(length);
    if (length % 5 === 0) expect(info.presented).toBe(length);
  });

  it("writes about 192 kbit/s for busy stereo", async () => {
    let seed = 1;
    const data = [0, 1].map(() =>
      Float32Array.from({ length: 4 * RATE }, () => {
        seed = (seed * 48271) % 2147483647;
        return seed / 2147483647 - 0.5;
      }),
    );
    const blob = await toM4a({
      ...pcm(4 * RATE),
      getChannelData: (c: number) => data[c],
    } as unknown as AudioBuffer);
    const kbps = (blob.size * 8) / 4 / 1000;
    expect(kbps).toBeGreaterThan(160);
    expect(kbps).toBeLessThan(215);
  });

  it("rejects more than two channels", async () => {
    await expect(toM4a(pcm(1024, 3))).rejects.toThrow("超過兩聲道");
    await expect(toM4a(pcm(1024, 6))).rejects.toBeInstanceOf(ConvertError);
  });

  it("reports rising progress up to 1", async () => {
    const seen: (number | null)[] = [];
    await toM4a(pcm(3 * RATE + 5), { progress: (d) => seen.push(d) });
    expect(seen).toHaveLength(4);
    expect(seen).toEqual([...seen].sort((a, b) => Number(a) - Number(b)));
    expect(seen.at(-1)).toBe(1);
  });

  it("stops when aborted mid-way, and works again afterwards", async () => {
    const controller = new AbortController();
    const progress = vi.fn(() => controller.abort());
    const result = toM4a(pcm(5 * RATE), {
      signal: controller.signal,
      progress,
    });
    await expect(result).rejects.toThrow(
      new ConvertError("已取消，沒有上傳。"),
    );
    expect(progress).toHaveBeenCalledTimes(1);
    const after = await inspect(await toM4a(pcm(2048)));
    expect(Math.round(after.presented)).toBe(2048);
  });
});

describe("balance and prepareAudio with the real converter", () => {
  afterEach(() => vi.stubGlobal("OfflineAudioContext", undefined));
  const decodes = (result: () => Promise<AudioBuffer>) =>
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        decodeAudioData = result;
      },
    );
  const wav = () =>
    new File([new TextEncoder().encode("RIFF0000WAVEfmt ")], "a.wav", {
      type: "audio/wav",
    });
  const run = async (signal?: AbortSignal) => {
    const progress = vi.fn();
    const result = await balance(wav(), { signal, progress }).then(
      (value) => value,
      (error: Error) => error,
    );
    return { result, progress };
  };

  it("ends with progress(null) on success", async () => {
    decodes(async () => pcm(2048));
    const { result, progress } = await run();
    expect(result).toMatchObject({ lossless: true });
    expect(progress.mock.calls[0]).toEqual([0]);
    expect(progress.mock.calls.at(-2)).toEqual([1]);
    expect(progress.mock.calls.at(-1)).toEqual([null]);
  });

  it.each([
    ["decode failure", () => Promise.reject(new Error("bad"))],
    ["too many channels", async () => pcm(1024, 3)],
    ["silence", async () => silent(1024)],
  ])("ends with progress(null) on %s", async (_name, decode) => {
    decodes(decode);
    const { result, progress } = await run();
    expect(result).toBeInstanceOf(ConvertError);
    expect(progress.mock.calls.at(-1)).toEqual([null]);
  });

  it("ends with progress(null) when cancelled", async () => {
    decodes(async () => pcm(2048));
    const { result, progress } = await run(AbortSignal.abort());
    expect(result).toEqual(new ConvertError("已取消，沒有上傳。"));
    expect(progress.mock.calls.at(-1)).toEqual([null]);
  });

  it("prepareAudio returns AAC for a WAV", async () => {
    decodes(async () => pcm(RATE));
    const { file, metadata } = await prepareAudio(wav());
    expect(file.type).toBe("audio/mp4");
    expect(metadata.durationMs).toBe(1000);
    expect((await inspect(file)).presented).toBe(RATE);
  });

  it("prepareAudio rejects, with no file, on decode failure and cancel", async () => {
    decodes(() => Promise.reject(new Error("bad")));
    await expect(prepareAudio(wav())).rejects.toBeInstanceOf(ConvertError);
    decodes(async () => pcm(3 * RATE));
    const controller = new AbortController();
    await expect(
      prepareAudio(wav(), {
        signal: controller.signal,
        progress: (done) => {
          if (done) controller.abort();
        },
      }),
    ).rejects.toThrow("已取消");
  });
});
