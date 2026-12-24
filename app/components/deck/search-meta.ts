import type { MetaDescriptor } from "react-router";
import { pageMeta, seoFromMatches } from "../../lib/cms/public/meta";
import type { DeckData } from "../../lib/deck/public.server";
import { absoluteUrl, canonicalPath } from "../../lib/seo/urls";
import type { ServiceId } from "../../lib/services/service-id";
import { serviceCopy } from "./search-copy";

type Args = Parameters<typeof pageMeta>[0];

/** The new pages' data, which the public layout loaded. */
export function deckFromMatches(matches: Args["matches"]) {
  const layout = matches.find((match) => match.id === "routes/public/layout");
  return (layout?.loaderData as { deck?: DeckData } | undefined)?.deck;
}

/** Head of one of the four service pages. */
export function serviceMeta(
  id: ServiceId,
  {
    matches,
    location,
    loaderData,
  }: Args & {
    loaderData?: { service: { name: string; shortDescription: string } };
  },
): MetaDescriptor[] {
  const deck = deckFromMatches(matches);
  const copy = deck && loaderData ? serviceCopy(deck, id) : null;
  const tags = pageMeta(
    { matches, location },
    {
      title: loaderData?.service.name,
      description: copy?.intro ?? loaderData?.service.shortDescription,
    },
  );
  const seo = seoFromMatches(matches);
  // Structured data only repeats an opening line the visitor can read.
  if (!copy?.lead || !seo) return tags;
  const url = absoluteUrl(seo.origin, canonicalPath(location.pathname));
  return [
    ...tags,
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "Service",
        "@id": `${url}#service`,
        name: copy.name,
        url,
        description: copy.lead,
        ...(copy.amount === undefined
          ? {}
          : {
              offers: {
                "@type": "Offer",
                priceSpecification: {
                  "@type": "PriceSpecification",
                  minPrice: copy.amount,
                  priceCurrency: "TWD",
                },
              },
            }),
      },
    },
  ];
}
