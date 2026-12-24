import { describe, expect, it } from "vitest";
import { ConvertError, isLossless } from "../../app/components/deck/lossless";

type Bytes = number[];
const text = (s: string): Bytes => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number): Bytes => [24, 16, 8, 0].map((s) => (n >>> s) & 255);
const zeros = (n: number): Bytes => new Array(n).fill(0);
const box = (type: string, ...parts: Bytes[]): Bytes => {
  const body = parts.flat();
  return [...u32(8 + body.length), ...text(type), ...body];
};
/** A box written with the 64-bit size form. */
const big = (type: string, ...parts: Bytes[]): Bytes => {
  const body = parts.flat();
  return [
    ...u32(1),
    ...text(type),
    ...u32(0),
    ...u32(16 + body.length),
    ...body,
  ];
};
const trak = (handler: string, format: string, make = box) =>
  make(
    "trak",
    make(
      "mdia",
      box("hdlr", zeros(8), text(handler), zeros(13)),
      make(
        "minf",
        make("stbl", box("stsd", zeros(4), u32(1), box(format, zeros(28)))),
      ),
    ),
  );
const ftyp = box("ftyp", text("M4A "), u32(0));
const mdat = box("mdat", zeros(100));
const moov = (...traks: Bytes[]) => box("moov", ...traks);
const file = (bytes: Bytes, name = "a.bin", type = "") =>
  new File([new Uint8Array(bytes)], name, { type });
const m4a = (format: string) => [
  ...ftyp,
  ...moov(trak("soun", format)),
  ...mdat,
];

const wav = [...text("RIFF"), ...u32(36), ...text("WAVE"), ...zeros(40)];
const flac = [...text("fLaC"), ...zeros(40)];
const ogg = (packet: string) => [
  ...text("OggS"),
  ...zeros(22),
  1,
  30,
  ...text(packet),
  ...zeros(30),
];
const mp3 = [...text("ID3"), 4, 0, ...zeros(40)];
const mp3Frame = [0xff, 0xfb, 0x90, 0x00, ...zeros(40)];
const adts = [0xff, 0xf1, 0x4c, 0x80, ...zeros(40)];

describe("isLossless reads the content", () => {
  it.each([
    ["WAV", wav, true],
    ["FLAC", flac, true],
    ["Ogg FLAC", ogg("\x7fFLAC"), true],
    ["Ogg Vorbis", ogg("\x01vorbis"), false],
    ["Ogg Opus", ogg("OpusHead"), false],
    ["MP3 with ID3", mp3, false],
    ["MP3 frame", mp3Frame, false],
    ["ADTS AAC", adts, false],
    ["M4A mp4a", m4a("mp4a"), false],
    ["M4A alac", m4a("alac"), true],
    ["M4A sowt PCM", m4a("sowt"), true],
  ])("%s", async (_name, bytes, expected) => {
    expect(await isLossless(file(bytes))).toBe(expected);
  });

  it("ignores a name or type that lies, both ways", async () => {
    expect(await isLossless(file(wav, "a.mp3", "audio/mpeg"))).toBe(true);
    expect(await isLossless(file(m4a("alac"), "a.m4a", "audio/mp4"))).toBe(
      true,
    );
    expect(await isLossless(file(flac, "a.m4a", "audio/mp4"))).toBe(true);
    expect(await isLossless(file(mp3, "a.wav", "audio/wav"))).toBe(false);
    expect(await isLossless(file(adts, "a.flac", "audio/flac"))).toBe(false);
    expect(await isLossless(file(m4a("mp4a"), "a.alac.wav"))).toBe(false);
  });

  it.each(["mp4a", "alac"])("finds %s when moov follows mdat", async (f) => {
    const bytes = [...ftyp, ...mdat, ...moov(trak("soun", f))];
    expect(await isLossless(file(bytes))).toBe(f === "alac");
  });

  it.each(["mp4a", "alac"])("handles 64-bit box sizes (%s)", async (f) => {
    const bytes = [
      ...ftyp,
      ...big("mdat", zeros(100)),
      ...big("moov", trak("soun", f, big)),
    ];
    expect(await isLossless(file(bytes))).toBe(f === "alac");
  });

  it.each(["mp4a", "alac"])("skips the video track (%s)", async (f) => {
    const bytes = [
      ...ftyp,
      ...moov(box("mvhd", zeros(100)), trak("vide", "avc1"), trak("soun", f)),
      ...mdat,
    ];
    expect(await isLossless(file(bytes))).toBe(f === "alac");
  });

  it("counts any lossless sound track", async () => {
    const bytes = [
      ...ftyp,
      ...moov(trak("soun", "mp4a"), trak("soun", "alac")),
    ];
    expect(await isLossless(file(bytes))).toBe(true);
  });

  it.each([
    ["no moov", [...ftyp, ...mdat]],
    ["ftyp only", ftyp],
    ["truncated moov", m4a("alac").slice(0, ftyp.length + 30)],
    ["video only", [...ftyp, ...moov(trak("vide", "avc1"))]],
    ["unknown codec", m4a("zzzz")],
    ["encrypted", m4a("enca")],
    ["zero-length junk box", [...ftyp, ...u32(4), ...text("junk")]],
  ])("throws ConvertError for an unreadable M4A: %s", async (_name, bytes) => {
    await expect(isLossless(file(bytes))).rejects.toBeInstanceOf(ConvertError);
  });
});
