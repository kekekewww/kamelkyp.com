import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  balance,
  HEADROOM,
  measure,
  type Pcm,
  RATE,
  reachable,
  roomFor,
  TARGET,
  warning,
} from "../../app/components/deck/level";
import { ConvertError, type Job } from "../../app/components/deck/lossless";

const encodeLevelled = vi.hoisted(() => vi.fn());
vi.mock("../../app/components/deck/transcode", () => ({ encodeLevelled }));

function pcm(data: Float32Array[]) {
  return {
    length: data[0].length,
    numberOfChannels: data.length,
    sampleRate: RATE,
    duration: data[0].length / RATE,
    getChannelData: (c: number) => data[c],
  } as unknown as AudioBuffer;
}

const amplitude = (db: number) => 10 ** (db / 20);
/** 997 Hz over whole seconds, so it also ends next to zero. */
const sine = (db: number, seconds = 2) =>
  Float32Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => amplitude(db) * Math.sin((2 * Math.PI * 997 * i) / RATE),
  );
/** In both channels: `db` dBFS reads `db` LUFS with a true peak of `db`. */
const tone = (db: number) => pcm([sine(db), sine(db)]);
/** A quiet tone with one loud sample, which alone sets the true peak. */
function spiky(db: number, spikeDb: number) {
  const left = sine(db);
  left[1000] = amplitude(spikeDb);
  return pcm([left, sine(db)]);
}

function near(actual: number, expected: number, within = 0.1) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(within);
}

describe("measure: BS.1770 reference values", () => {
  it("reads -3.01 LUFS for a full-scale sine in one channel of two", async () => {
    const level = await measure(pcm([sine(0), new Float32Array(2 * RATE)]));
    near(level.lufs, -3.01, 0.05);
    near(level.peak, 0, 0.05);
  });

  it("reads 0 LUFS for a full-scale sine in both channels", async () => {
    near((await measure(tone(0))).lufs, 0, 0.05);
  });

  it("reads a mono file as dual mono", async () => {
    near((await measure(pcm([sine(0)]))).lufs, 0, 0.05);
    near((await measure(pcm([sine(-23)]))).lufs, -23, 0.05);
  });

  it("gates out a passage more than 10 LU below the rest", async () => {
    const data = new Float32Array(10 * RATE);
    data.set(sine(-20, 5));
    data.set(sine(-40, 5), 5 * RATE);
    // Ungated this is about -23. The blocks across the join stay in.
    near((await measure(pcm([data, data]))).lufs, -20.13, 0.12);
  });

  it("gates out silence", async () => {
    const data = new Float32Array(10 * RATE);
    data.set(sine(-20, 5));
    near((await measure(pcm([data, data]))).lufs, -20.13, 0.12);
  });

  it("measures a file shorter than one block", async () => {
    near((await measure(pcm([sine(-12, 0.2)]))).lufs, -12, 0.2);
  });

  it.each([
    ["digital silence", new Float32Array(RATE)],
    ["below the absolute gate", sine(-80, 1)],
    ["no samples", new Float32Array(0)],
  ])("rejects %s", async (_name, data) => {
    await expect(measure(pcm([data]))).rejects.toThrow("靜音");
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "rejects a %s sample",
    async (bad) => {
      const right = sine(-20);
      right[1234] = bad;
      const result = measure(pcm([sine(-20), right]));
      await expect(result).rejects.toBeInstanceOf(ConvertError);
      await expect(measure(pcm([right]))).rejects.toThrow("壞掉的數值");
    },
  );

  it("finds the peak between samples: fs/4 at 45 degrees", async () => {
    const fade = 480;
    const data = Float32Array.from({ length: RATE }, (_, i) => {
      // Faded, so that the edges add no ringing of their own.
      const edge = Math.min(1, i / fade, (RATE - 1 - i) / fade);
      return edge * 0.5 * Math.sin((Math.PI / 2) * i + Math.PI / 4);
    });
    const samplePeak = 20 * Math.log10(data.reduce((a, b) => Math.max(a, b)));
    near(samplePeak, -9.03, 0.01);
    near((await measure(pcm([data, data]))).peak, -6.02, 0.15);
  });
});

describe("reachable and warning", () => {
  it("leaves the headroom above the true peak", () => {
    expect(reachable({ lufs: -20, peak: -3 })).toBeCloseTo(-18.5);
    expect(reachable({ lufs: -10, peak: 0 })).toBeCloseTo(-11.5);
    expect(reachable({ lufs: -30, peak: HEADROOM })).toBeCloseTo(-30);
  });

  it("says nothing for a matching song", () => {
    expect(warning(TARGET, false, [])).toBeNull();
    expect(warning(-16, false, [])).toBeNull();
    expect(warning(-14, false, [])).toBeNull();
    expect(warning(-16, true, [])).toBeNull();
    expect(warning(-15, true, [{ name: "處理前", lufs: -15.5 }])).toBeNull();
  });

  it("warns about a converted file far below the target, with its cause", () => {
    const note = warning(-30, true, [], "某個檔案的峰值太高");
    expect(note).toContain("-30.0 LUFS");
    expect(note).toContain("原因：某個檔案的峰值太高");
  });

  it("warns about a lossy file more than 1 LU off", () => {
    expect(warning(-13.9, false, [])).toContain("偏大聲");
    expect(warning(-16.1, false, [])).toContain("偏小聲");
  });

  it("warns about versions more than 0.5 LU apart, with what to do", () => {
    const other = (lufs: number | null) => [{ name: "處理前", lufs }];
    expect(warning(-15, true, other(-15.6))).toContain("對不齊");
    expect(warning(-18, true, other(-15))).toContain("先放上這個");
    expect(warning(-15, true, other(-18))).toContain("把「處理前」用 WAV");
    expect(warning(-15, false, other(-18))).toContain("取消，改傳");
    expect(warning(-15, true, other(null))).toContain("量不到「處理前」");
  });
});

/** What the fake browser decodes the picked file to. */
let decoded: () => Promise<AudioBuffer>;
const file = (head: string) => new File([head], "a");
const wav = () => file("RIFF0000WAVEfmt ");
const mp3 = () => file("ID3 not really");
const partner = (lufs: number | null) => async () => [{ name: "處理前", lufs }];

beforeEach(() => {
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData = () => decoded();
    },
  );
  vi.stubGlobal("confirm", undefined);
  // A perfect encoder: the decoded result is the amplified input.
  encodeLevelled.mockReset();
  encodeLevelled.mockImplementation(async (input: Pcm, gain: number) => {
    for (let c = 0; c < input.numberOfChannels; c++) {
      const data = input.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] *= amplitude(gain);
    }
    const m4a = new Blob(["m4a"], { type: "audio/mp4" });
    return { m4a, level: await measure(input) };
  });
});
afterEach(() => vi.unstubAllGlobals());

async function run(signal: AudioBuffer, from: File, job: Job = {}) {
  decoded = async () => signal;
  const confirm = vi.fn((_: string) => true);
  const result = await balance(from, { confirm, ...job });
  return { ...result, confirm };
}

describe("balance: lossless", () => {
  it.each([
    ["turns a loud song down", tone(-6), TARGET],
    ["turns a quiet song up", tone(-30), TARGET],
    // Peak -6 allows only 4.5 dB of the 15 it lacks.
    ["raises only as far as the peak allows", spiky(-30, -6), -25.5],
    // Already under the target, but its peak is over the headroom.
    ["lowers a song with a near-full peak", spiky(-16, 0), -17.5],
  ])("%s", async (_name, signal, expected) => {
    const result = await run(signal, wav());
    near(result.lufs, expected);
    expect(result.lossless).toBe(true);
    expect(result.file.type).toBe("audio/mp4");
    expect(result.pcm).toBe(signal);
    expect((await measure(signal)).peak).toBeLessThanOrEqual(HEADROOM + 0.1);
    if (expected < TARGET - 1)
      expect(result.confirm).toHaveBeenCalledWith(
        expect.stringContaining("小聲很多"),
      );
    else expect(result.confirm).not.toHaveBeenCalled();
    expect(result.held).toBe(false);
  });

  it.each([
    ["ceiling", { ceiling: { name: "處理前", lufs: -19 } }],
    ["stored partner", { partners: partner(-19) }],
  ])("goes down to a quieter %s", async (_name, job) => {
    const result = await run(tone(-10), wav(), job);
    near(result.lufs, -19);
    expect(result.held).toBe(true);
    expect(result.confirm).toHaveBeenCalledWith(
      expect.stringContaining("「處理前」最大只能到 -19.0"),
    );
  });

  it("is never raised above the target for a louder partner", async () => {
    const result = await run(tone(-20), wav(), {
      ceiling: { name: "處理前", lufs: -9 },
      partners: partner(-10),
    });
    near(result.lufs, TARGET);
    expect(result.confirm).toHaveBeenCalledWith(
      expect.stringContaining("對不齊"),
    );
  });

  it.each([
    ["the peak keeps it from a partner", spiky(-30, -6), -15, "對不齊"],
    ["a partner cannot be measured", tone(-10), null, "量不到"],
  ])("asks first when %s", async (_name, signal, lufs, text) => {
    const result = await run(signal, wav(), { partners: partner(lufs) });
    expect(result.confirm).toHaveBeenCalledTimes(1);
    expect(result.confirm).toHaveBeenCalledWith(expect.stringContaining(text));
  });
});

describe("balance: lossy", () => {
  it.each([
    ["loud", -8, "偏大聲"],
    ["quiet", -25, "偏小聲"],
  ])("keeps a %s file as it is, after asking", async (_name, db, text) => {
    const original = mp3();
    const result = await run(tone(db), original);
    expect(result.file).toBe(original);
    expect(result.lossless).toBe(false);
    near(result.lufs, db);
    expect(result.confirm).toHaveBeenCalledWith(expect.stringContaining(text));
    expect(encodeLevelled).not.toHaveBeenCalled();
  });

  it("does not ask within 1 LU", async () => {
    const result = await run(tone(-15.5), mp3());
    expect(result.confirm).not.toHaveBeenCalled();
  });

  it("asks about an A/B mismatch", async () => {
    const result = await run(tone(-15), mp3(), { partners: partner(-18) });
    expect(result.confirm).toHaveBeenCalledWith(
      expect.stringContaining("對不齊"),
    );
  });
});

describe("balance: nothing to upload", () => {
  const cancelled = new ConvertError("已取消，沒有上傳。");

  it.each([
    ["lossy", mp3],
    ["lossless", wav],
  ])("rejects when the owner refuses (%s)", async (_name, from) => {
    decoded = async () => spiky(-30, -6);
    const confirm = vi.fn(() => false);
    const job = { confirm, partners: partner(-15) };
    await expect(balance(from(), job)).rejects.toThrow(cancelled);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("rejects a warning when there is no way to ask", async () => {
    decoded = async () => tone(-8);
    await expect(balance(mp3())).rejects.toThrow(cancelled);
  });

  it("falls back to the global confirm()", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    decoded = async () => tone(-8);
    await expect(balance(mp3())).resolves.toMatchObject({ lossless: false });
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  const broken = () => {
    const data = sine(-20);
    data[5] = Number.NaN;
    return pcm([data]);
  };
  it.each([
    ["silence", async () => pcm([new Float32Array(RATE)])],
    ["a NaN sample", async () => broken()],
    ["a decode failure", () => Promise.reject(new Error("bad"))],
  ])("rejects %s", async (_name, decode) => {
    for (const from of [wav, mp3]) {
      decoded = decode;
      const progress = vi.fn();
      const job = { progress, confirm: () => true };
      await expect(balance(from(), job)).rejects.toBeInstanceOf(ConvertError);
      if (from === wav) expect(progress.mock.calls.at(-1)).toEqual([null]);
    }
    expect(encodeLevelled).not.toHaveBeenCalled();
  });

  it("stops before converting when already cancelled", async () => {
    decoded = async () => tone(-10);
    const job = { signal: AbortSignal.abort() };
    await expect(balance(wav(), job)).rejects.toThrow(cancelled);
    expect(encodeLevelled).not.toHaveBeenCalled();
  });
});

describe("roomFor", () => {
  it("is what a lossless file can reach, and what a lossy file is", async () => {
    decoded = async () => spiky(-30, -6);
    near(await roomFor(wav()), -25.5);
    near(await roomFor(mp3()), -30);
  });
});
