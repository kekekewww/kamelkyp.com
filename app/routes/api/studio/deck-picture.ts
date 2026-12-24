import { withOwner } from "../../../lib/cms/studio/auth.server";
import { sendPicture } from "../../../lib/deck/picture.server";
/** Draft pictures for the owner's editor. Visitors get released ones only. */
export const loader = withOwner(({ env, params }) =>
  sendPicture(env, params.id ?? ""),
);
