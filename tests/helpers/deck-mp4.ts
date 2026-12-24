const ascii = (s: string) => new TextEncoder().encode(s);
function words(...values: number[]) {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => {
    view.setUint32(i * 4, value);
  });
  return bytes;
}

function join(...parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }
  return result;
}

function box(name: string, ...parts: Uint8Array[]) {
  const body = join(...parts);
  return join(words(body.length + 8), ascii(name), body);
}

// Synthetic AAC-LC index with deterministic byte patterns, for byte-range
// and layout tests only. The generated payload is not decodable audio.
const samples = 9000;
const scale = 48000;
const ticks = 1024;
const offset = (i: number) => i * 512 - (i % 2) * 2;

export function m4aFixture() {
  const ftyp = box("ftyp", ascii("M4A "), words(0), ascii("M4A isommp42"));
  const matrix = words(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);
  const mvhd = box(
    "mvhd",
    words(0, 0, 0, scale, samples * ticks, 65536, 0x01000000, 0, 0),
    matrix,
    new Uint8Array(24),
    words(2),
  );
  const tkhd = box(
    "tkhd",
    words(3, 0, 0, 1, 0, samples * ticks, 0, 0, 0, 0x01000000),
    matrix,
    words(0, 0),
  );
  const mdhd = box("mdhd", words(0, 0, 0, scale, samples * ticks, 0x55c40000));
  const hdlr = box("hdlr", words(0, 0), ascii("soun"), new Uint8Array(13));
  const esds = box(
    "esds",
    words(0),
    Uint8Array.of(3, 25, 0, 1, 0, 4, 17, 0x40, 0x15, 0, 1, 128),
    words(192000, 192000),
    Uint8Array.of(5, 2, 0x11, 0x90, 6, 1, 2),
  );
  const entry = box(
    "mp4a",
    words(0, 1, 0, 0, 0x00020010, 0, scale * 65536),
    esds,
  );
  const stsd = box("stsd", words(0, 1), entry);
  const stts = box("stts", words(0, 1, samples, ticks));
  const stsz = box(
    "stsz",
    words(
      0,
      0,
      samples,
      ...Array.from({ length: samples }, (_, i) => (i % 2 ? 514 : 510)),
    ),
  );
  // Two 44.8-second chunks followed by two 51.2-second chunks.
  const stsc = box("stsc", words(0, 2, 1, 2100, 1, 3, 2400, 1));
  const entries = [0, 2100, 4200, 6600];
  const dinf = box("dinf", box("dref", words(0, 1), box("url ", words(1))));
  function header(base: number) {
    const stco = box(
      "stco",
      words(0, entries.length, ...entries.map((i) => base + offset(i))),
    );
    const stbl = box("stbl", stsd, stts, stsc, stsz, stco);
    const minf = box("minf", box("smhd", words(0, 0)), dinf, stbl);
    const trak = box("trak", tkhd, box("mdia", mdhd, hdlr, minf));
    return join(
      ftyp,
      box("moov", mvhd, trak),
      words(8 + offset(samples)),
      ascii("mdat"),
    );
  }
  const base = header(0).length;
  const bytes = new Uint8Array(base + offset(samples));
  bytes.set(header(base));
  for (let i = base; i < bytes.length; i++) bytes[i] = (i - base) % 251;
  return { bytes, base, size: bytes.length };
}
