// A playback-only layout for single-track fast-start M4A. The AAC packets,
// timing and edit list stay byte-identical. A fixed shift lets any subsequent
// Range map back to storage without rescanning the index.
export const INDEX_SPACE = 16 * 1024;

type Box = { start: number; end: number; type: string };

function check(ok: unknown): asserts ok {
  if (!ok) throw new RangeError("Unsupported M4A layout");
}

function table(type: string, count: number, entries: number[]) {
  const bytes = new Uint8Array(16 + 4 * entries.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, bytes.length);
  bytes.set(new TextEncoder().encode(type), 4);
  view.setUint32(12, count);
  for (const [i, x] of entries.entries()) view.setUint32(16 + 4 * i, x);
  return bytes;
}

function layout(bytes: Uint8Array, size: number) {
  check(bytes.length <= size && size < 0xffffffff - INDEX_SPACE);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const read = (at: number) => view.getUint32(at);
  const name = (at: number) =>
    String.fromCharCode(...bytes.subarray(at, at + 4));

  function children(start: number, end: number) {
    const boxes: Box[] = [];
    while (start < end) {
      const length = read(start);
      check(length >= 8 && start + length <= end && boxes.length < 128);
      boxes.push({ start, end: start + length, type: name(start + 4) });
      start += length;
    }
    return boxes;
  }
  function one(boxes: Box[], type: string) {
    const matches = boxes.filter((b) => b.type === type);
    check(matches.length === 1);
    return matches[0];
  }
  function inside(parent: Box, type: string) {
    return one(children(parent.start + 8, parent.end), type);
  }
  function count(box: Box, width: number) {
    const n = read(box.start + 12);
    check(n > 0 && box.start + 16 + n * width === box.end);
    return n;
  }

  const top = children(0, size);
  const movie = one(top, "moov");
  const data = one(top, "mdat");
  const base = data.start + 8;
  check(top[0].type === "ftyp" && data.end === size && base <= bytes.length);
  check(top.every((b) => ["ftyp", "moov", "free", "mdat"].includes(b.type)));
  const track = inside(movie, "trak");
  const media = inside(track, "mdia");
  check(name(inside(media, "hdlr").start + 16) === "soun");
  const info = inside(media, "minf");
  const index = inside(info, "stbl");
  const boxes = children(index.start + 8, index.end);
  check(
    boxes.every((b) =>
      ["stsd", "stts", "stsc", "stsz", "stco", "sgpd", "sbgp"].includes(b.type),
    ),
  );
  const desc = one(boxes, "stsd").start;
  check(read(desc + 12) === 1 && name(desc + 20) === "mp4a");
  const sizes = one(boxes, "stsz");
  const samples = read(sizes.start + 16);
  check(
    read(sizes.start + 12) === 0 &&
      samples > 0 &&
      sizes.start + 20 + samples * 4 === sizes.end,
  );
  const times = one(boxes, "stts");
  const runs = count(times, 8);
  let timed = 0;
  for (let i = 0; i < runs; i++) {
    const at = times.start + 16 + 8 * i;
    check(read(at + 4) > 0);
    timed += read(at);
  }
  check(timed === samples);

  const offsets = one(boxes, "stco");
  const groups = one(boxes, "stsc");
  const chunks = count(offsets, 4);
  const mappings = count(groups, 12);
  // Keep the entire new table within the reserved space, even for long clips.
  const perChunk = Math.max(8, Math.ceil(samples / 4000));
  check(Math.ceil(samples / perChunk) > chunks);
  const positions: number[] = [];
  let group = 0;
  let width = 0;
  let pos = base;
  let sample = 0;
  // Refuse interleaved tracks, gaps and invalid offsets. Never infer packet
  // boundaries from an average bitrate (AAC sample sizes are variable).
  for (let chunk = 1; chunk <= chunks; chunk++) {
    const entry = groups.start + 16 + 12 * group;
    if (group < mappings && read(entry) === chunk) {
      width = read(entry + 4);
      check(read(entry + 8) === 1);
      group++;
    }
    check(width > 0 && sample + width <= samples);
    check(read(offsets.start + 12 + 4 * chunk) === pos);
    for (let j = 0; j < width; j++, sample++) {
      if (sample % perChunk === 0) positions.push(pos + INDEX_SPACE);
      const length = read(sizes.start + 20 + 4 * sample);
      check(length > 0);
      pos += length;
    }
  }
  check(sample === samples && group === mappings && pos === size);
  const mapping = [1, perChunk, 1];
  const last = samples % perChunk;
  if (last) mapping.push(positions.length, last, 1);
  const replacements = [
    { box: groups, value: table("stsc", mapping.length / 3, mapping) },
    { box: offsets, value: table("stco", positions.length, positions) },
  ].sort((a, b) => a.box.start - b.box.start);

  const result = new Uint8Array(bytes.length + INDEX_SPACE);
  const out = new DataView(result.buffer);
  let from = 0;
  let to = 0;
  for (const { box, value } of replacements) {
    result.set(bytes.subarray(from, box.start), to);
    to += box.start - from;
    result.set(value, to);
    to += value.length;
    from = box.end;
  }
  const growth = to - from;
  const padding = INDEX_SPACE - growth;
  check(padding >= 8);
  result.set(bytes.subarray(from, data.start), to);
  for (const box of [movie, track, media, info, index])
    out.setUint32(box.start, box.end - box.start + growth);
  out.setUint32(data.start + growth, padding);
  result.set(new TextEncoder().encode("free"), data.start + growth + 4);
  result.set(bytes.subarray(data.start), data.start + INDEX_SPACE);
  return result;
}

// Unsupported containers keep the original representation at ticket issue.
// Once a layout has been selected, a read failure must never change it.
export function rechunk(bytes: Uint8Array, size: number) {
  try {
    return layout(bytes, size);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** Where the sound begins in a file that "rechunk" returned. */
export function payloadStart(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 0;
  // "mdat". Its presence and the boxes before it have been checked.
  while (view.getUint32(at + 4) !== 0x6d646174) at += view.getUint32(at);
  return at + 8;
}
