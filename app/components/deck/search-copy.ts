import type { DeckData } from "../../lib/deck/public.server";
import type { ServiceId } from "../../lib/services/service-id";
import { dayRange } from "./contact-process";
import { amountOf, fill, money, serviceLine } from "./search-fill";
import { services } from "./services";

export function homeDescription(data: DeckData) {
  const { lang, site } = data;
  const rows = services(data);
  const lowest = (...ids: ServiceId[]) => {
    const amounts = rows
      .filter((row) => ids.includes(row.id))
      .map(amountOf)
      .filter((amount) => amount !== undefined);
    return money(amounts.length ? Math.min(...amounts) : undefined);
  };
  // One service only, so the "lowest" is that service's own price.
  return fill(site.home.text.searchDesc?.[lang], {
    vocalMixPrice: lowest("vocal_mix"),
    fullMixPrice: lowest("full_mix"),
    simpleTransitionPrice: lowest("simple_transition"),
    editTransitionPrice: lowest("edit_transition"),
    mixPrice: lowest("vocal_mix", "full_mix"),
    transitionPrice: lowest("simple_transition", "edit_transition"),
    days: dayRange({
      lang,
      days: Object.fromEntries(rows.map((row) => [row.id, row.turnaround])),
    }),
  });
}

export function softwareSearch({ lang, site }: DeckData) {
  const { text } = site.software;
  return {
    title: fill(text.searchTitle?.[lang], {}),
    description: fill(text.searchDesc?.[lang], {}),
  };
}

export function serviceCopy(data: DeckData, id: ServiceId) {
  const row = services(data).find((item) => item.id === id);
  if (!row) return null;
  const { lang, site } = data;
  const line = (key: "intro" | "lead") =>
    serviceLine(site.home.text[`${id}_${key}`]?.[lang], row);
  return {
    name: row.label,
    amount: amountOf(row),
    intro: line("intro"),
    lead: line("lead"),
  };
}
