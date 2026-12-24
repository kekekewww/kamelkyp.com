/** `/api/studio/business`: prices, days, footer links and email of the page editor. */
import {
  loadBusiness,
  publishBusiness,
} from "../../../lib/cms/business-panel.server";
import { isCmsError } from "../../../lib/cms/db/errors";
import {
  withOwner,
  withOwnerMutation,
} from "../../../lib/cms/studio/auth.server";
import {
  cmsErrorJson,
  jsonError,
  jsonOk,
} from "../../../lib/cms/studio/responses";

export const loader = withOwner(async ({ db, now }) =>
  jsonOk(await loadBusiness(db, now)),
);
export const action = withOwnerMutation(async ({ db, request, now }) => {
  if (request.method !== "POST") return jsonError("invalid_request", 405);
  try {
    await publishBusiness(db, await request.json().catch(() => null), now);
  } catch (error) {
    if (!isCmsError(error)) throw error;
    return cmsErrorJson(error);
  }
  return jsonOk(await loadBusiness(db, now));
});
