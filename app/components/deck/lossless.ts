// Which uploads are worth making smaller. The bytes decide: a name can lie, and
// an .m4a may hold AAC or lossless ALAC.

/** How far a conversion is, 0 to 1. null once it is over. */
export type Job = {
  signal?: AbortSignal;
  progress?: (done: number | null) => void;
  /** No louder than this: another version being uploaded with it needs it. */
  ceiling?: { name: string; lufs: number };
  /** The other versions of the song already stored, to match. */
  partners?: () => Promise<Partner[]>;
  /** Shows a warning; false means do not upload. Defaults to confirm(). */
  confirm?: (message: string) => boolean;
};

/** `off`: it cannot be measured because the song is switched off. */
export type Partner = { name: string; lufs: number | null; off?: boolean };

/** Carries a message the owner can act on. */
export class ConvertError extends Error {}

const LOSSY = new Set(["mp4a", "Opus", ".mp3", "ac-3", "ec-3"]);
// ALAC, FLAC and the ways of writing plain PCM.
const LOSSLESS = new Set([
  ...["alac", "fLaC", "lpcm", "sowt", "twos", "in24", "in32"],
  ...["fl32", "fl64", "ipcm", "fpcm", "raw ", "NONE"],
]);

const ascii = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(...bytes.subarray(at, at + 4));
const read = async (file: Blob, from: number, to: number) =>
  new Uint8Array(await file.slice(from, to).arrayBuffer());

/** The boxes that lie directly inside bytes[from, to). */
function* boxes(bytes: Uint8Array, from = 0, to = bytes.length) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at);
    let head = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) return;
    yield { type: ascii(bytes, at + 4), start: at + head, end: at + size };
    at += size;
  }
}

/** The moov box, wherever in the file it was written. */
async function movie(file: Blob) {
  for (let at = 0; at + 8 <= file.size; ) {
    const head = await read(file, at, at + 16);
    const view = new DataView(head.buffer);
    let size = view.getUint32(0);
    if (size === 1 && head.length === 16) size = Number(view.getBigUint64(8));
    else if (size === 0) size = file.size - at;
    if (size < 8) return;
    if (ascii(head, 4) === "moov") return read(file, at, at + size);
    at += size;
  }
}

/** The sample entry of each sound track: "mp4a", "alac" and so on. */
async function soundFormats(file: Blob) {
  const moov = await movie(file);
  const found: string[] = [];
  if (!moov) return found;
  const child = (
    parent: { start: number; end: number } | undefined,
    type: string,
  ) =>
    parent &&
    [...boxes(moov, parent.start, parent.end)].find((b) => b.type === type);
  const [root] = boxes(moov);
  if (!root) return found;
  for (const trak of boxes(moov, root.start, root.end)) {
    if (trak.type !== "trak") continue;
    const mdia = child(trak, "mdia");
    const handler = child(mdia, "hdlr");
    if (!handler || ascii(moov, handler.start + 8) !== "soun") continue;
    const stsd = child(child(child(mdia, "minf"), "stbl"), "stsd");
    // Version and count come before the first entry's size and type.
    if (stsd) found.push(ascii(moov, stsd.start + 12));
  }
  return found;
}

export async function isLossless(file: Blob) {
  const head = await read(file, 0, 64);
  if (ascii(head, 0) === "RIFF" && ascii(head, 8) === "WAVE") return true;
  if (ascii(head, 0) === "fLaC") return true;
  if (ascii(head, 0) === "OggS")
    return String.fromCharCode(...head).includes("\x7fFLAC");
  if (ascii(head, 4) !== "ftyp") return false;
  const formats = await soundFormats(file);
  if (formats.some((format) => LOSSLESS.has(format))) return true;
  if (formats.length && formats.every((format) => LOSSY.has(format)))
    return false;
  throw new ConvertError(
    "讀不出這個 M4A 裡是什麼聲音格式，沒有上傳。請重新匯出成 M4A（AAC）或 WAV 再傳。",
  );
}
