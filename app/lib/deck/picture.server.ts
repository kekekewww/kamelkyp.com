import { UPLOAD_RULES } from "../cms/media/signatures";
import type { Env } from "../env.server";

/** The caller decides who may see it. Only ready library pictures are sent. */
export async function sendPicture(env: Pick<Env, "DB" | "MEDIA">, id: string) {
  const missing = () => new Response(null, { status: 404 });
  const row = await env.DB.prepare(
    "SELECT storage_key,mime_type FROM media_assets WHERE id=? AND kind='image' AND state='ready' AND source='r2' AND archived_at IS NULL",
  )
    .bind(id)
    .first<{ storage_key: string; mime_type: string }>();
  if (
    !env.MEDIA ||
    !row ||
    !UPLOAD_RULES.image.mimeTypes.includes(row.mime_type)
  )
    return missing();
  const file = await env.MEDIA.get(row.storage_key);
  return file
    ? new Response(file.body, {
        headers: {
          "Content-Type": row.mime_type,
          "Cache-Control": "private, no-store",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      })
    : missing();
}
