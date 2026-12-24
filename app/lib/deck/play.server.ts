import { z } from "zod";
import type { Env } from "../env.server";
import { issueTicket, serveAudio } from "./audio.server";
import { previewDeck } from "./gate.server";
import { Side } from "./schema";
import { readDraft, readPublished, switches } from "./store.server";

const target = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/),
  side: z.union([Side, z.literal("video")]),
});
async function resolveFile(
  env: Env,
  draft: boolean,
  id: string,
  side: Side | "video",
) {
  const db = env.DB;
  const [open, site] = await Promise.all([
    draft || previewDeck(env) || switches(db).then((s) => s.redesign),
    draft ? readDraft(db).then((d) => d.site) : readPublished(db),
  ]);
  if (!open) return;
  if (side === "video") {
    const video = site?.home.videos.find(
      (v) => v.id === id && v.source === "file" && v.embed,
    );
    if (
      video?.placement === "track" &&
      !site?.home.tracks.some((t) => t.videoId === id && t.playable)
    )
      return;
    return video?.sourceId;
  }
  const track = site?.home.tracks.find(
    (t) => t.id === id && t.playable && t.source === "file",
  );
  return track?.[`${side}Id`];
}
function authorize(env: Env, draft: boolean) {
  return async (subject: string, file: string) => {
    const [scope, side, id] = subject.split(":");
    const parsed = target.safeParse({ side, id });
    if (!parsed.success || scope !== (draft ? "d" : "p")) return false;
    return file === (await resolveFile(env, draft, id, parsed.data.side));
  };
}
export async function ticket(env: Env, draft: boolean, input: unknown) {
  const parsed = target.safeParse(input);
  if (!parsed.success) throw new Response(null, { status: 422 });
  const { id, side } = parsed.data;
  const audioId = await resolveFile(env, draft, id, side);
  if (!audioId) throw new Response(null, { status: 403 });
  const { token, expiresAt, validFor } = await issueTicket(
    env,
    `${draft ? "d" : "p"}:${side}:${id}`,
    audioId,
    // Just looked up. Every read of the sound asks again.
    async () => true,
    Date.now(),
    side !== "video",
  );
  return {
    url:
      (draft ? "/api/studio/deck/audio" : "/api/deck/audio") +
      "?ticket=" +
      encodeURIComponent(token),
    expiresAt,
    validFor,
  };
}
export function stream(env: Env, request: Request, draft: boolean) {
  return serveAudio(
    env,
    request,
    new URL(request.url).searchParams.get("ticket") ?? "",
    authorize(env, draft),
  );
}
export function json(value: unknown) {
  return Response.json(value, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
