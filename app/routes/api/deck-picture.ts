import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../../lib/cloudflare/context";
import { awardCover } from "../../lib/deck/award";
import { deckEnabled } from "../../lib/deck/gate.server";
import { sendPicture } from "../../lib/deck/picture.server";
import { readPublished } from "../../lib/deck/store.server";

export async function loader({ params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const id = params.id;
  const missing = () => new Response(null, { status: 404 });
  if (!env.MEDIA || !id || !(await deckEnabled(env))) return missing();
  const site = await readPublished(env.DB);
  if (
    !site ||
    !(
      site.home.videos.some((v) => v.coverId === id) ||
      site.software.projects.some((p) => p.screenIds.includes(id)) ||
      awardCover(site, id)
    )
  )
    return missing();
  return sendPicture(env, id);
}
