import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { cloudflareContext } from "../../lib/cloudflare/context";
import { pageMeta } from "../../lib/cms/public/meta";
export function loader({ context, params }: LoaderFunctionArgs) {
  if (!context.get(cloudflareContext).deck)
    throw new Response(null, { status: 404 });
  return { locale: params.lang };
}
export const meta: MetaFunction<typeof loader> = ({
  matches,
  location,
  loaderData,
}) =>
  pageMeta(
    { matches, location },
    { title: loaderData?.locale === "en" ? "Software" : "軟體開發" },
  );
export default function Software() {
  return null;
}
