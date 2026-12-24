import {
  withOwner,
  withOwnerMutation,
} from "../../../lib/cms/studio/auth.server";
import { uploadAudio } from "../../../lib/deck/audio.server";
import { json, stream, ticket } from "../../../lib/deck/play.server";
export const loader = withOwner(({ request, env }) =>
  stream(env, request, true),
);
export const action = withOwnerMutation(async ({ request, env }) => {
  if (request.method === "POST")
    return json(
      await ticket(env, true, await request.json().catch(() => null)),
    );
  if (request.method !== "PUT") throw new Response(null, { status: 405 });
  if (request.headers.get("Content-Type")?.startsWith("video/"))
    return json(
      await uploadAudio(
        env,
        request,
        {
          durationMs: Number(request.headers.get("X-Duration-Ms")),
          waveform: [0],
          volume: 0,
        },
        "video",
      ),
    );
  const peaks = request.headers.get("X-Peaks") ?? "";
  if (
    !/^[A-Za-z0-9+/]{1,48000}={0,2}$/.test(peaks) ||
    peaks.length % 4 !== 0 ||
    !request.headers.has("X-Volume")
  )
    throw new Response(null, { status: 422 });
  return json(
    await uploadAudio(env, request, {
      durationMs: Number(request.headers.get("X-Duration-Ms")),
      volume: Number(request.headers.get("X-Volume")),
      waveform: Array.from(atob(peaks), (c) => c.charCodeAt(0) / 255),
    }),
  );
});
