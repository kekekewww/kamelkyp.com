import { env } from "cloudflare:workers";
import { expect, it, vi } from "vitest";
import {
  issueTicket,
  serveAudio,
  uploadAudio,
} from "../../app/lib/deck/audio.server";
import { payloadStart, rechunk } from "../../app/lib/deck/mp4.server";
import { stream, ticket } from "../../app/lib/deck/play.server";
import { changeSite } from "../../app/lib/deck/store.server";
import { m4aFixture } from "../helpers/deck-mp4";
import { createTestEnv } from "../helpers/test-env";

const { bytes, base, size } = m4aFixture();
const block = 512 * 1024;
const shift = 16 * 1024;
const total = size + shift;
const track = "p:synthetic";
const allow = async () => true;

async function upload() {
  const request = new Request("https://example.test/upload", {
    method: "PUT",
    body: bytes,
    headers: {
      "Content-Length": String(size),
      "Content-Type": "audio/mp4",
    },
  });
  const { id } = await uploadAudio(env, request, {
    durationMs: 192000,
    waveform: [0, 0.2],
    volume: 0.15,
  });
  return id;
}

function read(token: string, range?: string, allowed = true) {
  return serveAudio(
    env,
    new Request("https://example.test/audio", {
      method: range ? "GET" : "HEAD",
      headers: range ? { Range: range } : {},
    }),
    token,
    async () => allowed,
  );
}

async function part(
  token: string,
  start: number,
  length: number,
  full = total,
) {
  const end = start + length - 1;
  const res = await read(token, `bytes=${start}-${end}`);
  expect(res.status).toBe(206);
  expect(res.headers.get("Content-Type")).toBe("audio/mp4");
  expect(res.headers.get("Content-Range")).toBe(
    `bytes ${start}-${end}/${full}`,
  );
  expect(res.headers.get("Content-Length")).toBe(String(length));
  expect(res.headers.get("Cache-Control")).toContain("no-store");
  const body = new Uint8Array(await res.arrayBuffer());
  expect(body.byteLength).toBe(length);
  return body;
}

it("serves a seekable virtual M4A index without changing a previously issued URL", async () => {
  const id = await upload();
  const original = await issueTicket(env, track, id, allow);
  const { token } = await issueTicket(env, track, id, allow, Date.now(), true);
  for (const [key, length] of [
    [original.token, size],
    [token, total],
  ] as const) {
    const head = await read(key);
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe(String(length));
    expect(head.body).toBeNull();
    expect(await part(key, 0, 2, length)).toEqual(bytes.slice(0, 2));
  }

  const prefix = await part(token, 0, 65536);
  const tag = new TextEncoder().encode("stco");
  const index = prefix.findIndex(
    (v, offset) =>
      v === tag[0] && tag.every((b, i) => prefix[offset + i] === b),
  );
  expect(index).toBeGreaterThan(0);
  const view = new DataView(prefix.buffer);
  const count = view.getUint32(index + 8);
  expect(count).toBeGreaterThan(4);
  expect(view.getUint32(index + 12)).toBe(base + shift);
  // WebKit can locate the active window without fetching the entire
  // preceding 44.8-second chunk. Check the byte addresses in the HTTP body.
  const target = base + shift + 120 * 24000;
  let nearest = 0;
  for (let n = 0; n < count; n++) {
    const offset = view.getUint32(index + 12 + 4 * n);
    if (offset > target) break;
    nearest = offset;
  }
  expect(target - nearest).toBeLessThanOrEqual(1.1 * 24000 + 2);
  expect(await part(token, nearest, 1024)).toEqual(
    bytes.slice(nearest - shift, nearest - shift + 1024),
  );

  const old = await part(original.token, 0, 65536, size);
  expect(old.every((value, i) => value === bytes[i])).toBe(true);
});

it("maps overlap, encrypted block crossings and EOF into the original media", async () => {
  const id = await upload();
  const { token } = await issueTicket(env, track, id, allow, Date.now(), true);
  const payload = base + shift;
  const prefix = await part(token, 0, 65536);
  const overlap = await part(token, payload - 32, 64);
  expect(overlap).toEqual(prefix.slice(payload - 32, payload + 32));
  expect(overlap.slice(32)).toEqual(bytes.slice(base, base + 32));

  for (const offset of [
    65536 - 17,
    block - 9,
    2 * block - 15,
    6 * block + 101,
    size - 32,
  ]) {
    const data = await part(token, offset + shift, 32);
    expect(data).toEqual(bytes.slice(offset, offset + 32));
  }
  const tail = await read(token, "bytes=-17");
  expect(tail.headers.get("Content-Range")).toBe(
    `bytes ${total - 17}-${total - 1}/${total}`,
  );
  expect(new Uint8Array(await tail.arrayBuffer())).toEqual(bytes.slice(-17));
  const beyond = await read(token, `bytes=${total}-`);
  expect(beyond.status).toBe(416);
  expect(beyond.headers.get("Content-Range")).toBe(`bytes */${total}`);

  const start = block + shift - 17;
  const response = await read(token, `bytes=${start}-`);
  expect(response.status).toBe(206);
  const data = new Uint8Array(await response.arrayBuffer());
  expect(data.length).toBeGreaterThan(17);
  expect(data.length).toBeLessThanOrEqual(block);
  expect(data.every((value, i) => value === bytes[start - shift + i])).toBe(
    true,
  );
});

it("checks expiry and stop permission for both index and payload reads", async () => {
  const id = await upload();
  const now = Date.now();
  const permit = await issueTicket(env, track, id, allow, now, true);
  expect(permit.expiresAt).toBe(Math.floor(now / 1000) * 1000 + 180000);
  const stale = await issueTicket(env, track, id, allow, now - 181000, true);
  await part(permit.token, 0, 2);
  for (const range of [undefined, "bytes=0-1", "bytes=3200000-"]) {
    await expect(read(permit.token, range, false)).rejects.toMatchObject({
      status: 403,
    });
    await expect(read(stale.token, range)).rejects.toMatchObject({
      status: 403,
    });
  }
});

it("selects the indexed layout through both players and enforces draft scope and immediate stop", async () => {
  const runtime = createTestEnv({ DB: env.DB, MEDIA: env.MEDIA });
  const afterId = await upload();
  const song = {
    id: "synthetic",
    title: { zh: "測試", en: "Test" },
    afterId,
    playable: true,
  };
  const site = { schema_version: 1, home: { tracks: [song] }, software: {} };
  const input = { id: song.id, side: "after" };
  const get = (url: string, draft: boolean, start: number) =>
    stream(
      runtime,
      new Request(new URL(url, "https://example.test"), {
        headers: { Range: `bytes=${start}-` },
      }),
      draft,
    );
  await changeSite(env.DB, { op: "save", revision: 0, site });
  const draft = await ticket(runtime, true, input);
  await expect(get(draft.url, false, 0)).rejects.toMatchObject({ status: 403 });
  await expect(ticket(runtime, false, input)).rejects.toMatchObject({
    status: 403,
  });
  await changeSite(env.DB, { op: "publish", revision: 1 });
  await env.DB.prepare(
    "UPDATE site_switch SET redesign_enabled=1 WHERE id=1",
  ).run();
  const live = await ticket(runtime, false, input);
  for (const [key, mode] of [
    [draft, true],
    [live, false],
  ] as const) {
    const head = await get(key.url, mode, 0);
    expect(head.headers.get("Content-Range")).toBe(`bytes 0-65535/${total}`);
    const at = base + shift + 120 * 24000;
    const seek = await get(key.url, mode, at);
    expect(seek.status).toBe(206);
    expect(seek.headers.get("Content-Range")).toBe(
      `bytes ${at}-${at + block - 1}/${total}`,
    );
    const part = new Uint8Array(await seek.arrayBuffer());
    expect(part.every((b, i) => bytes[at - shift + i] === b)).toBe(true);
  }
  song.playable = false;
  await changeSite(env.DB, { op: "save", revision: 2, site });
  for (const [key, mode] of [
    [draft, true],
    [live, false],
  ] as const) {
    await expect(get(key.url, mode, 3250000)).rejects.toMatchObject({
      status: 403,
    });
    await expect(ticket(runtime, mode, input)).rejects.toMatchObject({
      status: 403,
    });
  }
});

// WebKit waits for all of the part it asks for after a jump.
it("answers a jump with a short part and then reads on in full ones", async () => {
  const id = await upload();
  const { token } = await issueTicket(env, track, id, allow, Date.now(), true);
  const opening = Math.ceil((base + shift) / 65536 + 1) * 65536;
  const ask = async (start: number, query = "", to = `${total - 1}`) => {
    const res = await serveAudio(
      env,
      new Request(`https://example.test/audio${query}`, {
        headers: { Range: `bytes=${start}-${to}` },
      }),
      token,
      allow,
    );
    const body = new Uint8Array(await res.arrayBuffer());
    expect(body.every((b, i) => b === bytes[start - shift + i])).toBe(true);
    return start + body.length;
  };
  for (const start of [opening + 16384, 442368, 2_000_000]) {
    const end = await ask(start);
    expect(end - start).toBeGreaterThanOrEqual(131072);
    expect(end - start).toBeLessThan(262144);
    expect((end - opening) % 131072).toBe(0);
    // Reading on from there is not a jump.
    expect((await ask(end)) - end).toBe(block);
    expect((await ask(end + block)) - end).toBe(2 * block);
  }
  // Right behind the opening only the player can tell a jump.
  expect((await ask(opening)) - opening).toBe(block);
  expect((await ask(opening, "?jump=1")) - opening).toBe(131072);
  const on = opening + 131072;
  expect((await ask(on, "?jump=1")) - on).toBe(block);
  // Others play while a part still comes in. They keep the full one.
  expect((await ask(442368, "?jump=1", "")) - 442368).toBe(block);
  expect((await ask(65536, "", "")) - 65536).toBe(block);
});

// WebKit names the end of the file. Other browsers send "bytes=0-".
it("brings WebKit the index and the first sound in one aligned part", async () => {
  const id = await upload();
  const { token } = await issueTicket(env, track, id, allow, Date.now(), true);
  const head = rechunk(bytes.slice(0, block), size);
  if (!head) throw new Error("Expected a rechunked M4A header");
  const payload = payloadStart(head);
  expect(payload).toBe(base + shift);

  const first = await read(token, `bytes=0-${total - 1}`);
  const [, end] = /^bytes 0-(\d+)\//.exec(
    first.headers.get("Content-Range") ?? "",
  ) ?? ["", ""];
  const next = Number(end) + 1;
  expect(next % 65536).toBe(0);
  expect(next - payload).toBeGreaterThanOrEqual(65536);
  expect(next - payload).toBeLessThan(2 * 65536);
  const opening = new Uint8Array(await first.arrayBuffer());
  expect(opening.length).toBe(next);
  expect(opening.every((b, i) => b === head[i])).toBe(true);

  // From there on the parts are full, and the bytes join up.
  const second = await read(token, `bytes=${next}-${total - 1}`);
  expect(second.headers.get("Content-Range")).toBe(
    `bytes ${next}-${next + block - 1}/${total}`,
  );
  const rest = new Uint8Array(await second.arrayBuffer());
  expect(rest.every((b, i) => b === bytes[next - shift + i])).toBe(true);

  // A read that starts inside the first part ends where the first part ends.
  const inside = await read(token, `bytes=60000-${total - 1}`);
  expect(inside.headers.get("Content-Range")).toBe(
    `bytes 60000-${next - 1}/${total}`,
  );
  // Close to that end it goes on for two more multiples, never a few bytes.
  for (const start of [next - 1, next - 100, next - 65535, 70000]) {
    const near = await read(token, `bytes=${start}-${total - 1}`);
    expect(near.headers.get("Content-Range")).toBe(
      `bytes ${start}-${next + 131071}/${total}`,
    );
    const got = new Uint8Array(await near.arrayBuffer());
    expect(got.length).toBeGreaterThanOrEqual(65536);
    expect(got.every((b, i) => b === bytes[start - shift + i])).toBe(true);
  }
  // Open reads and files without the rewritten index keep the short parts.
  const open = await read(token, "bytes=0-");
  expect(open.headers.get("Content-Range")).toBe(`bytes 0-65535/${total}`);
  const plain = await issueTicket(env, track, id, allow);
  const old = await read(plain.token, `bytes=0-${size - 1}`);
  expect(old.headers.get("Content-Range")).toBe(`bytes 0-65535/${size}`);
});

it("opens a song with one storage read and still asks for permission every time", async () => {
  const id = await upload();
  const get = vi.fn((...args: Parameters<R2Bucket["get"]>) =>
    env.MEDIA.get(...args),
  );
  const counted = { DB: env.DB, MEDIA: { get } as unknown as R2Bucket };
  const canPlay = vi.fn(allow);
  const ask = (token: string, range: string) =>
    serveAudio(
      counted,
      new Request("https://example.test/audio", { headers: { Range: range } }),
      token,
      canPlay,
    );
  const now = Date.now();
  const { token } = await issueTicket(counted, track, id, allow, now, true);
  for (const range of ["bytes=0-1", `bytes=0-${total - 1}`, "bytes=0-"])
    expect((await ask(token, range)).status).toBe(206);
  expect(get).toHaveBeenCalledTimes(1);
  expect(canPlay.mock.calls).toEqual(Array(3).fill([track, id]));

  // The sound is at hand now. That must not open it to anyone.
  canPlay.mockResolvedValue(false);
  await expect(ask(token, "bytes=0-1")).rejects.toMatchObject({ status: 403 });
  canPlay.mockResolvedValue(true);
  const stale = await issueTicket(
    counted,
    track,
    id,
    allow,
    now - 181000,
    true,
  );
  for (const bad of [stale.token, `${token}x`])
    await expect(ask(bad, "bytes=0-1")).rejects.toMatchObject({ status: 403 });

  // A refused read further on never reaches the storage.
  canPlay.mockResolvedValue(false);
  await expect(ask(token, `bytes=${3 * block}-`)).rejects.toMatchObject({
    status: 403,
  });
  await expect(ask(`${token}x`, `bytes=${3 * block}-`)).rejects.toMatchObject({
    status: 403,
  });
  expect(get).toHaveBeenCalledTimes(1);
});

it("refuses a song at once after its stop although its opening is at hand", async () => {
  const runtime = createTestEnv({ DB: env.DB, MEDIA: env.MEDIA });
  const afterId = await upload();
  const { revision } = (await env.DB.prepare(
    "SELECT revision FROM page_documents WHERE id=1",
  ).first<{ revision: number }>()) ?? { revision: 0 };
  const song = {
    id: "opening",
    title: { zh: "測試", en: "Test" },
    afterId,
    playable: true,
  };
  const site = { schema_version: 1, home: { tracks: [song] }, software: {} };
  await changeSite(env.DB, { op: "save", revision, site });
  await changeSite(env.DB, { op: "publish", revision: revision + 1 });
  await env.DB.prepare(
    "UPDATE site_switch SET redesign_enabled=1 WHERE id=1",
  ).run();
  const live = await ticket(runtime, false, { id: song.id, side: "after" });
  const get = () =>
    stream(
      runtime,
      new Request(new URL(live.url, "https://example.test"), {
        headers: { Range: "bytes=0-1" },
      }),
      false,
    );
  expect((await get()).status).toBe(206);
  // The site switch and the stop of one song both count from the next read.
  await env.DB.prepare(
    "UPDATE site_switch SET redesign_enabled=0 WHERE id=1",
  ).run();
  await expect(get()).rejects.toMatchObject({ status: 403 });
  await env.DB.prepare(
    "UPDATE site_switch SET redesign_enabled=1 WHERE id=1",
  ).run();
  expect((await get()).status).toBe(206);
  song.playable = false;
  await changeSite(env.DB, { op: "save", revision: revision + 2, site });
  await expect(get()).rejects.toMatchObject({ status: 403 });
});
