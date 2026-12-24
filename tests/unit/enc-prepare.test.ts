import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConvertError } from "../../app/components/deck/lossless";
import { prepareAudio } from "../../app/components/deck/player";
import { createFiles } from "../../app/components/editor/files";

const encodeLevelled = vi.hoisted(() => vi.fn());
const loaded = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../app/components/deck/transcode", () => {
  loaded.count++;
  return { encodeLevelled };
});

const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255);
const zeros = (n: number): number[] => new Array(n).fill(0);
const box = (type: string, ...parts: number[][]): number[] => {
  const body = parts.flat();
  return [...u32(8 + body.length), ...text(type), ...body];
};
const m4a = (format: string) => [
  ...box("ftyp", text("M4A "), u32(0)),
  ...box(
    "moov",
    box(
      "trak",
      box(
        "mdia",
        box("hdlr", zeros(8), text("soun"), zeros(13)),
        box(
          "minf",
          box("stbl", box("stsd", zeros(4), u32(1), box(format, zeros(28)))),
        ),
      ),
    ),
  ),
];
const noise = Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251);
const file = (head: number[], name: string, type = "") =>
  new File([new Uint8Array([...head, ...noise])], name, { type });
const sha = async (blob: Blob) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
  ].join(",");

const riff = [...text("RIFF"), ...u32(36), ...text("WAVE")];
const lossless = () => [
  file(riff, "a.wav", "audio/wav"),
  file(text("fLaC"), "a.flac", "audio/flac"),
  file(m4a("alac"), "a.m4a", "audio/mp4"),
];

const tone = Float32Array.from(
  { length: 48000 },
  (_, i) => 0.178 * Math.sin((2 * Math.PI * 1000 * i) / 48000),
);

beforeEach(() => {
  encodeLevelled.mockReset();
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData = async () => ({
        duration: 1,
        length: 48000,
        numberOfChannels: 1,
        sampleRate: 48000,
        // About -15 LUFS, so that a lossy file needs no warning.
        getChannelData: () => tone,
      });
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("prepareAudio: lossy files", () => {
  it("uploads the same bytes and never loads the converter", async () => {
    const files = [
      file([...text("ID3"), 4, 0, ...zeros(20)], "a.mp3", "audio/mpeg"),
      file([0xff, 0xf1, 0x4c, 0x80, ...zeros(20)], "a.aac", "audio/aac"),
      file(m4a("mp4a"), "a.m4a", "audio/mp4"),
      file([...text("OggS"), ...zeros(24), ...text("\x01vorbis")], "a.ogg"),
    ];
    for (const original of files) {
      const { file: ready } = await prepareAudio(original);
      expect(await sha(ready)).toBe(await sha(original));
      expect(ready.name).not.toBe(original.name);
    }
    expect(encodeLevelled).not.toHaveBeenCalled();
    expect(loaded.count).toBe(0);
  });

  it("refuses a WAV named .mp3 rather than uploading it", async () => {
    await expect(
      prepareAudio(file(riff, "a.mp3", "audio/mpeg")),
    ).rejects.toThrow("請選擇支援");
    expect(encodeLevelled).not.toHaveBeenCalled();
  });
});

describe("prepareAudio: lossless files", () => {
  it("returns the converted audio/mp4", async () => {
    const made = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mp4" });
    const level = { lufs: -15, peak: -3 };
    encodeLevelled.mockResolvedValue({ m4a: made, level });
    for (const original of lossless()) {
      const result = await prepareAudio(original);
      expect(result.file.type).toBe("audio/mp4");
      expect(await sha(result.file)).toBe(await sha(made));
      expect(result.lufs).toBe(level.lufs);
      expect(result.metadata.durationMs).toBe(1000);
    }
    expect(encodeLevelled).toHaveBeenCalledTimes(3);
  });

  it.each(["轉檔失敗，沒有上傳。", "已取消，沒有上傳。"])(
    "rejects with ConvertError and returns no file: %s",
    async (message) => {
      encodeLevelled.mockRejectedValue(new ConvertError(message));
      for (const original of lossless())
        await expect(prepareAudio(original)).rejects.toThrow(
          new ConvertError(message),
        );
    },
  );

  it("hands the job to the converter", async () => {
    encodeLevelled.mockRejectedValue(new ConvertError("x"));
    const job = { signal: new AbortController().signal, progress: vi.fn() };
    await expect(prepareAudio(lossless()[0], job)).rejects.toBeInstanceOf(
      ConvertError,
    );
    expect(encodeLevelled.mock.calls[0][2]).toBe(job);
  });

  it("sends nothing from the editor when conversion fails", async () => {
    encodeLevelled.mockRejectedValue(new ConvertError("轉檔失敗，沒有上傳。"));
    const send = vi.fn();
    const files = createFiles(
      send,
      { token: () => "t", setToken: () => {} },
      vi.fn(),
    );
    await expect(files.audio(lossless()[0])).rejects.toThrow("轉檔失敗");
    expect(send).not.toHaveBeenCalled();
  });
});
