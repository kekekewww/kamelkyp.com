import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { softwareSearch } from "../../components/deck/search-copy";
import { deckFromMatches } from "../../components/deck/search-meta";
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
}) => {
  const deck = deckFromMatches(matches);
  const own = deck && softwareSearch(deck);
  return pageMeta(
    { matches, location },
    {
      title:
        own?.title ?? (loaderData?.locale === "en" ? "Software" : "軟體開發"),
      description: own?.description,
    },
  );
};
export default function Software() {
  return null;
}
