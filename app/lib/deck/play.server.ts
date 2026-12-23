import { z } from "zod";
import type { Env } from "../env.server";
import { issueTicket, serveAudio } from "./audio.server";
import { Side } from "./schema";
import { readDraft, readPublished, switches } from "./store.server";

const target = z.strictObject({ id: z.string().min(1).max(96), side: Side });
async function findTrack(db: D1Database, draft: boolean, id: string) {
  if (!draft && !(await switches(db)).redesign) return;
  const site = draft ? (await readDraft(db)).site : await readPublished(db);
  return site?.home.tracks.find(
    (t) => t.id === id && t.playable && t.source === "file",
  );
}
function authorize(db: D1Database, draft: boolean) {
  return async (subject: string, audioId: string) => {
    if (!subject.startsWith(draft ? "d:" : "p:")) return false;
    const t = await findTrack(db, draft, subject.slice(2));
    return !!t && [t.beforeId, t.afterId, t.vocalId].includes(audioId);
  };
}
export async function ticket(env: Env, draft: boolean, input: unknown) {
  const parsed = target.safeParse(input);
  if (!parsed.success) throw new Response(null, { status: 422 });
  const { id, side } = parsed.data;
  const track = await findTrack(env.DB, draft, id);
  const audioId = track?.[`${side}Id`];
  if (!audioId) throw new Response(null, { status: 403 });
  const { token, expiresAt } = await issueTicket(
    env,
    (draft ? "d:" : "p:") + id,
    audioId,
    authorize(env.DB, draft),
  );
  return {
    url:
      (draft ? "/api/studio/deck/audio" : "/api/deck/audio") +
      "?ticket=" +
      encodeURIComponent(token),
    expiresAt,
  };
}
export function stream(env: Env, request: Request, draft: boolean) {
  return serveAudio(
    env,
    request,
    new URL(request.url).searchParams.get("ticket") ?? "",
    authorize(env.DB, draft),
  );
}
export function json(value: unknown) {
  return Response.json(value, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
