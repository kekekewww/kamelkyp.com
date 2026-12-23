import {
  withOwner,
  withOwnerMutation,
} from "../../../lib/cms/studio/auth.server";
import { json } from "../../../lib/deck/play.server";
import {
  analysisFor,
  changeSite,
  history,
  readDraft,
  switches,
} from "../../../lib/deck/store.server";
export const loader = withOwner(async ({ db }) => {
  const draft = await readDraft(db);
  return json({
    ...draft,
    analysis: await analysisFor(db, draft.site),
    versions: await history(db),
    switches: await switches(db),
  });
});
export const action = withOwnerMutation(async ({ db, request }) => {
  if (request.method !== "POST") throw new Response(null, { status: 405 });
  return json(await changeSite(db, await request.json().catch(() => null)));
});
