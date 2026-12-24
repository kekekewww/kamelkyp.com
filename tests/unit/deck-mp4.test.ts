import { expect, it } from "vitest";
import { rechunk } from "../../app/lib/deck/mp4.server";
import { m4aFixture } from "../helpers/deck-mp4";

// Walk declared sizes instead of searching for strings inside compressed data.
function child(bytes: Uint8Array, name: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let pos = 0; pos < bytes.length; ) {
    const length = view.getUint32(pos);
    if (length < 8 || pos + length > bytes.length)
      throw new Error("Invalid box boundary");
    if (String.fromCharCode(...bytes.subarray(pos + 4, pos + 8)) === name)
      return bytes.subarray(pos + 8, pos + length);
    pos += length;
  }
  throw new Error(`Missing ${name}`);
}

const { bytes, base, size } = m4aFixture();
const pad = 16384;
const prefix = bytes.slice(0, 65536);

function table(head: Uint8Array, name: string) {
  return ["moov", "trak", "mdia", "minf", "stbl", name].reduce(child, head);
}

function uint(bytes: Uint8Array, offset: number) {
  return new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ).getUint32(offset);
}

function rebuilt() {
  const input = prefix.slice();
  const head = rechunk(input, size);
  if (!head) throw new Error("Expected a rechunked M4A header");
  expect(head.length).toBe(input.length + pad);
  return head;
}

it("expands only the index, retaining AAC descriptions, sample tables and the start of mdat", () => {
  const head = rebuilt();
  for (const name of ["stsd", "stsz", "stts"]) {
    const original = table(prefix, name);
    const result = table(head, name);
    expect(result.length).toBe(original.length);
    expect(result.every((b, i) => b === original[i])).toBe(true);
  }
  expect(uint(head, base + pad - 8)).toBe(size - base + 8);
  expect(String.fromCharCode(...head.slice(base + pad - 4, base + pad))).toBe(
    "mdat",
  );
  expect(head.subarray(base + pad).every((b, i) => b === bytes[base + i])).toBe(
    true,
  );
});

it("maps all 9000 variable-size samples to short chunks at their shifted offsets", () => {
  const head = rebuilt();
  const stsc = table(head, "stsc");
  const stco = table(head, "stco");
  const chunks = uint(stco, 4);
  const runs = uint(stsc, 4);
  expect(stco.length).toBe(8 + 4 * chunks);
  expect(stsc.length).toBe(8 + 12 * runs);
  expect(uint(stsc, 8)).toBe(1);
  let run = 0;
  let first = 0;
  const seekSeconds = [0, 40, 79, 120, 139, 179, 191];
  for (let i = 0; i < chunks; i++) {
    if (run + 1 < runs && uint(stsc, 8 + 12 * (run + 1)) === i + 1) run++;
    const samples = uint(stsc, 12 + 12 * run);
    expect(uint(stsc, 16 + 12 * run)).toBe(1);
    const at = uint(stco, 8 + 4 * i);
    // 510 and 514 alternately, including odd sample starts.
    expect(at).toBe(base + pad + 512 * first - (first % 2) * 2);
    expect(samples).toBeGreaterThan(0);
    const from = (first * 1024) / 48000;
    const to = ((first + samples) * 1024) / 48000;
    expect(to - from).toBeLessThanOrEqual(1.1);
    for (const sec of seekSeconds) {
      if (sec >= from && sec < to) {
        expect(sec - from).toBeLessThanOrEqual(1.1);
        expect(at).toBeGreaterThanOrEqual(base + pad + (sec - 1.1) * 24000 - 2);
      }
    }
    first += samples;
  }
  expect(first).toBe(9000);
  expect(run + 1).toBe(runs);
});

it("rejects a truncated table, a mismatched file length and a non-audio handler", () => {
  expect(rechunk(bytes.slice(0, base - 30), size)).toBeNull();
  expect(rechunk(prefix.slice(), base + 5)).toBeNull();
  const input = prefix.slice();
  const hdlr = ["moov", "trak", "mdia", "hdlr"].reduce<Uint8Array>(
    child,
    input,
  );
  hdlr.set(new TextEncoder().encode("vide"), 8);
  expect(rechunk(input, size)).toBeNull();
});

it("rejects inconsistent chunk counts and offsets instead of misaddressing media", () => {
  const badCount = prefix.slice();
  table(badCount, "stsc")[15] = 0;
  expect(rechunk(badCount, size)).toBeNull();
  const badOffset = prefix.slice();
  table(badOffset, "stco")[15] ^= 1;
  expect(rechunk(badOffset, size)).toBeNull();
});
