import {
  base64url,
  decodeJwt,
  decodeProtectedHeader,
  jwtVerify,
  SignJWT,
} from "jose";
import { z } from "zod";
import {
  canonicalMimeType,
  checkUploadDeclaration,
  matchesSignature,
  SIGNATURE_BYTES,
} from "../cms/media/signatures";
import type { Env } from "../env.server";
import { INDEX_SPACE, payloadStart, rechunk } from "./mp4.server";

type Storage = Pick<Env, "DB" | "MEDIA">;
type CanPlay = (trackId: string, audioId: string) => Promise<boolean>;

const analysis = z.object({
  durationMs: z.number().int().positive().max(3600000),
  waveform: z.array(z.number().min(0).max(1)).min(1).max(36000),
  volume: z.number().min(0).max(1),
});

// Storage format: independently authenticated 512 KiB blocks with 16-byte tags.
// Fresh AES and ticket-signing keys per upload. A block number is unique for
// its AES key because the entire object is written once and never overwritten.
const BLOCK = 512 * 1024;
const TAG = 16;
const NO_STORE = { "Cache-Control": "private, no-store" };

function fail(status: number): never {
  throw new Response(null, { status, headers: NO_STORE });
}

function algorithm(index: number) {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setUint32(8, index);
  return { name: "AES-GCM", iv };
}

function aesKey(keys: Uint8Array) {
  return crypto.subtle.importKey("raw", keys.slice(0, 32), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encryptUpload(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  output: FixedLengthStream,
  key: CryptoKey,
  size: number,
  pending: Uint8Array[],
) {
  const writer = output.writable.getWriter();
  let index = 0;
  let seen = 0;
  let used = 0;
  const block = new Uint8Array(BLOCK);
  try {
    for (;;) {
      const { value, done } = pending.length
        ? { value: pending.shift() as Uint8Array, done: false }
        : await reader.read();
      if (done) break;
      seen += value.byteLength;
      if (seen > size) fail(422);
      let offset = 0;
      while (offset < value.byteLength) {
        const n = Math.min(BLOCK - used, value.byteLength - offset);
        block.set(value.subarray(offset, offset + n), used);
        offset += n;
        used += n;
        if (used === BLOCK || (seen === size && offset === value.byteLength)) {
          const bytes = block.subarray(0, used);
          await writer.write(
            await crypto.subtle.encrypt(algorithm(index++), key, bytes),
          );
          used = 0;
        }
      }
    }
    if (seen !== size) fail(422);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    await reader.cancel().catch(() => {});
    throw error;
  }
}

/** Owner authorization and CSRF checks must precede this raw-body upload. */
export async function uploadAudio(
  env: Storage,
  request: Request,
  metadata: z.input<typeof analysis>,
  kind: "audio" | "video" = "audio",
) {
  if (!env.MEDIA) fail(503);
  const parsed = analysis.safeParse(metadata);
  if (!parsed.success || !request.body) fail(422);
  const length = request.headers.get("Content-Length");
  if (!length || !/^\d{1,12}$/.test(length)) fail(411);
  const size = Number(length);
  const mime = canonicalMimeType(request.headers.get("Content-Type"), "");
  const check = checkUploadDeclaration(
    { sizeBytes: size, mimeType: mime },
    kind,
  );
  if (!check.ok) fail(check.status);

  // Validate before opening an R2 write, even for split signatures.
  const reader = request.body.getReader();
  const pending: Uint8Array[] = [];
  const head = new Uint8Array(Math.min(size, SIGNATURE_BYTES));
  let filled = 0;
  while (filled < head.length) {
    const { value, done } = await reader.read();
    if (done) fail(422);
    if (!value.length) continue;
    pending.push(value);
    const part = value.subarray(0, head.length - filled);
    head.set(part, filled);
    filled += part.length;
  }
  if (!matchesSignature(mime, head)) {
    await reader.cancel().catch(() => {});
    fail(415);
  }
  const id = crypto.randomUUID();
  const path = `deck/${crypto.randomUUID()}`;
  const keys = crypto.getRandomValues(new Uint8Array(64));
  const sizeEncrypted = size + Math.ceil(size / BLOCK) * TAG;
  const pipe = new FixedLengthStream(sizeEncrypted);
  const key = await aesKey(keys);
  const [encrypted, stored] = await Promise.allSettled([
    encryptUpload(reader, pipe, key, size, pending),
    env.MEDIA.put(path, pipe.readable, {
      httpMetadata: {
        contentType: "application/octet-stream",
        cacheControl: "no-store",
      },
    }),
  ]);
  if (encrypted.status === "rejected" && encrypted.reason instanceof Response) {
    throw encrypted.reason;
  }
  if (
    encrypted.status === "rejected" ||
    stored.status === "rejected" ||
    stored.value.size !== sizeEncrypted
  ) {
    fail(502);
  }
  const { durationMs, waveform, volume } = parsed.data;
  await env.DB.prepare(
    `INSERT INTO deck_audio
     (id, storage_key, key_bytes, mime_type, size_bytes, duration_ms, waveform_json, volume, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      path,
      base64url.encode(keys),
      mime,
      size,
      durationMs,
      JSON.stringify(waveform),
      volume,
      new Date().toISOString(),
    )
    .run();
  return { id };
}

async function loadAudio(env: Storage, id: string) {
  const audio = await env.DB.prepare(
    "SELECT storage_key, key_bytes, mime_type, size_bytes FROM deck_audio WHERE id = ?",
  )
    .bind(id)
    .first<{
      storage_key: string;
      key_bytes: string;
      mime_type: string;
      size_bytes: number;
    }>();
  if (!audio) fail(404);
  return { ...audio, keys: base64url.decode(audio.key_bytes) };
}

export async function issueTicket(
  env: Storage,
  trackId: string,
  audioId: string,
  canPlay: CanPlay,
  now = Date.now(),
  optimizeSeek = false,
) {
  if (!env.MEDIA) fail(503);
  if (!(await canPlay(trackId, audioId))) fail(403);
  const audio = await loadAudio(env, audioId);
  const exp = Math.floor(now / 1000) + 180;
  // The layout is immutable for each ticket. Pre-existing tickets and
  // unsupported containers continue to address the original byte stream.
  const indexed =
    optimizeSeek &&
    audio.mime_type === "audio/mp4" &&
    rechunk(
      await readBytes(env, audio, 0, Math.min(BLOCK, audio.size_bytes) - 1),
      audio.size_bytes,
    );
  const token = await new SignJWT(
    indexed ? { layout: "aac1", payload: payloadStart(indexed) } : {},
  )
    .setProtectedHeader({ alg: "HS256", kid: audioId })
    .setSubject(trackId)
    .setAudience("deck")
    .setJti(crypto.randomUUID())
    .setExpirationTime(exp)
    .sign(audio.keys.subarray(32));
  // The device's clock may be wrong. Tell it how long this lasts from now on.
  return { token, expiresAt: exp * 1000, validFor: exp * 1000 - now };
}

/** A single request can fetch at most one block's worth, even with bytes=0-. */
function rangeFor(
  header: string | null,
  size: number,
  mime: string,
  payload = 0,
  jump = false,
) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header ?? "bytes=0-");
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Number(match[2]) : size - 1;
  if (start >= size || end < start) return null;
  // Let a fast-start M4A reader finish its initial probes on a slow link
  // without waiting for full blocks. Keep suffix and bounded seeks intact.
  const part = 64 * 1024;
  let limit = BLOCK;
  const toEnd = end >= size - 1 || end - start >= BLOCK;
  if (mime === "audio/mp4" && match[1] && toEnd) {
    if (!payload) {
      if (start < 2 * part) limit = part;
    } else if (!match[2]) {
      // Other browsers play while a part is still coming in.
      if (start < part) limit = part;
    } else {
      // WebKit names the end of the file. The index can fill a short part on
      // its own, which costs one more round trip before the first sound. Let
      // the first part reach past the index. End on a multiple of 64 KiB:
      // WebKit leaves a smaller remainder aside, and on a slow connection the
      // sound runs dry in front of it and does not return.
      const opening = Math.ceil(payload / part + 1) * part;
      const past = start - opening;
      // After a jump it waits for the whole part before it plays. Keep that
      // one short. Parts end on this grid, so a start off the grid is a jump.
      // A jump to just past the opening looks like reading on, so the player
      // says when it is about to make one.
      const grid = 2 * part;
      if (past < 0) {
        // Close to its end, a few bytes would not be worth the round trip.
        limit = Math.min(BLOCK, past > -part ? grid - past : -past);
      } else if (past ? past % grid : jump)
        limit = Math.ceil(past / grid + 1) * grid - past;
    }
  }
  return { start, end: Math.min(end, size - 1, start + limit - 1) };
}

export async function serveAudio(
  env: Storage,
  request: Request,
  token: string,
  canPlay: CanPlay,
) {
  if (!env.MEDIA) fail(503);
  if (!["GET", "HEAD"].includes(request.method)) fail(405);
  if (!token || token.length > 2048) fail(403);
  let id: string | undefined;
  let subject: string | undefined;
  try {
    id = decodeProtectedHeader(token).kid;
    subject = decodeJwt(token).sub;
  } catch {
    fail(403);
  }
  if (typeof id !== "string" || id.length !== 36) fail(403);
  if (typeof subject !== "string") fail(403);
  // Look up the key and the present permission in one go. Nothing is read
  // from storage or answered before both the signature and it are good.
  const [audio, allowed] = await Promise.all([
    loadAudio(env, id),
    canPlay(subject, id),
  ]);
  const { payload } = await jwtVerify(token, audio.keys.subarray(32), {
    algorithms: ["HS256"],
    audience: "deck",
    requiredClaims: ["exp", "sub"],
  }).catch(() => fail(403));
  if (!allowed) fail(403);

  const shift = payload.layout === "aac1" ? INDEX_SPACE : 0;
  const size = audio.size_bytes + shift;
  const headers = new Headers({
    ...NO_STORE,
    "Accept-Ranges": "bytes",
    "Content-Type": audio.mime_type,
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  });
  const requested = request.headers.get("Range");
  if (request.method === "HEAD" && !requested) {
    headers.set("Content-Length", String(size));
    return new Response(null, { headers });
  }
  const range = rangeFor(
    requested,
    size,
    audio.mime_type,
    typeof payload.payload === "number" ? payload.payload : 0,
    new URL(request.url).searchParams.has("jump"),
  );
  if (!range) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = range;
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  if (request.method === "HEAD")
    return new Response(null, { status: 206, headers });

  let result: Uint8Array<ArrayBuffer>;
  if (shift && start < BLOCK + shift) {
    // Only the first source block can contain rewritten boxes. Read at most
    // one more block when the response spans the boundary.
    const last = Math.min(
      audio.size_bytes - 1,
      Math.max(BLOCK - 1, end - shift),
    );
    const indexed = rechunk(
      await readBytes(env, audio, 0, last),
      audio.size_bytes,
    );
    if (!indexed) fail(502);
    result = indexed.slice(start, end + 1);
  } else {
    result = await readBytes(env, audio, start - shift, end - shift);
  }
  return new Response(result, { status: 206, headers });
}

// A song opens with several reads of its first block: the ticket, the probes
// and the first sound. Keep the latest few, so that only one of them waits for
// storage. An object is written once, so a copy is never out of date. This
// holds sound only. Every request still checks the permission first.
const openings = new Map<string, Uint8Array<ArrayBuffer>>();
const OPENINGS = 12;

async function readBytes(
  env: Storage,
  audio: Awaited<ReturnType<typeof loadAudio>>,
  start: number,
  end: number,
) {
  if (!env.MEDIA) fail(503);
  const size = audio.size_bytes;
  // At most two adjacent encrypted blocks, fetched in one R2 operation.
  const first = Math.floor(start / BLOCK);
  const last = Math.floor(end / BLOCK);
  const kept = last ? undefined : openings.get(audio.storage_key);
  if (kept) return kept.slice(start, end + 1);
  const offset = first * (BLOCK + TAG);
  const length = Math.min(size, (last + 1) * BLOCK) + (last + 1) * TAG - offset;
  const object = await env.MEDIA.get(audio.storage_key, {
    range: { offset, length },
  });
  if (!object) fail(404);
  const encrypted = await object.arrayBuffer();
  if (encrypted.byteLength !== length) fail(502);
  const key = await aesKey(audio.keys);
  const result = new Uint8Array(end - start + 1);
  for (let index = first; index <= last; index++) {
    const position = (index - first) * (BLOCK + TAG);
    const bytes = encrypted.slice(position, position + BLOCK + TAG);
    const plain = await crypto.subtle
      .decrypt(algorithm(index), key, bytes)
      .catch(() => fail(502));
    if (!index) {
      openings.delete(audio.storage_key);
      openings.set(audio.storage_key, new Uint8Array(plain));
      for (const key of openings.keys()) {
        if (openings.size <= OPENINGS) break;
        openings.delete(key);
      }
    }
    const from = Math.max(start, index * BLOCK);
    const to = Math.min(end + 1, (index + 1) * BLOCK);
    result.set(
      new Uint8Array(plain, from - index * BLOCK, to - from),
      from - start,
    );
  }
  return result;
}
