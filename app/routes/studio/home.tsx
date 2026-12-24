import { redirect } from "react-router";
import { withOwner } from "../../lib/cms/studio/auth.server";

// Only the index redirects. Nested routes keep their own loaders and URLs.
export const loader = withOwner(({ request }) =>
  redirect(`/studio/edit${new URL(request.url).search}`),
);
