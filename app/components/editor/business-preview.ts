/**
 * Typed prices, days, links and email on the page beside the panel and in
 * 「發布後會變成」. The editor sends them to its page frame; they are never
 * saved, and visitors never get them.
 */
import { useMemo, useSyncExternalStore } from "react";
import {
  type BusinessState,
  daysText,
  parseAmount,
} from "../../lib/cms/business-panel";
import type { DeckData } from "../../lib/deck/public.server";
import type { ServiceId } from "../../lib/services/service-id";
import {
  dayFields,
  dayValues,
  type Edits,
  pendingSections,
  review,
  typedDays,
  webAddress,
} from "./business-edits";
import { useBusiness } from "./business-session";

type Links = { id: string; label: string; url: string }[];
export type BusinessValues = {
  prices: Partial<Record<ServiceId, number>>;
  days: Partial<Record<ServiceId, { zh: string; en: string }>>;
  links: Links;
  email: string;
};

/** Every value as it would be published. A wrong one stays as visitors see it. */
export function valuesOf(state: BusinessState, edits: Edits): BusinessValues {
  const values: BusinessValues = {
    prices: {},
    days: {},
    links: [],
    email: state.email.live,
  };
  for (const { serviceId, active } of state.prices)
    if (active)
      values.prices[serviceId] =
        parseAmount(edits.prices[serviceId] ?? "") ?? active.values.baseTwd;
  for (const { serviceId, text } of state.days) {
    const touched = dayFields(serviceId).some((key) => key in edits.days);
    const range = touched
      ? typedDays(dayValues(state, serviceId, edits.days))
      : null;
    values.days[serviceId] = range ? daysText(range) : text;
  }
  if (state.footer.groupShown)
    for (const link of state.footer.links) {
      const live = link.shown ? link.url : "";
      const raw = edits.footer[link.key];
      const url = raw === undefined ? live : raw.trim() && webAddress(raw);
      const shown = url ?? live;
      if (shown)
        values.links.push({ id: link.key, label: link.label, url: shown });
    }
  const email = review("email", state, edits.email).body;
  if (email?.section === "email") values.email = email.value;
  return values;
}

/** The page data with these values in place of the published ones. */
export function withBusiness<
  D extends Pick<DeckData, "lang" | "services" | "email">,
  L extends Links[number],
>(data: D, social: L[], values: BusinessValues) {
  return {
    data: {
      ...data,
      email: values.email,
      services: data.services.map((row) => {
        const id = row.commissionServiceId as ServiceId | null;
        const amount = id && values.prices[id];
        const days = id && values.days[id];
        return {
          ...row,
          price: row.price && amount ? { ...row.price, amount } : row.price,
          turnaround: days ? days[data.lang] : row.turnaround,
        };
      }),
    } as D,
    // A link keeps its name in the page's language when the page has it.
    social: values.links.map((link) => {
      const known = social.find((row) => row.id === link.id);
      return known ? { ...known, url: link.url } : link;
    }) as (L | Links[number])[],
  };
}

// ---- In the editor

const MARK = "改過，還沒發布";
/** What to show in the frame and how to mark it. Null: not known, or as it is. */
export function useBusinessValues() {
  const { state, edits } = useBusiness();
  return useMemo(
    () => ({
      values: state && valuesOf(state, edits),
      marks: Object.fromEntries(
        pendingSections(state, edits).map((name) => [`link:${name}`, MARK]),
      ),
    }),
    [state, edits],
  );
}
export function postBusiness(to: Window, values: BusinessValues | null) {
  to.postMessage({ kamelBusiness: { values } }, window.location.origin);
}

// ---- In the page frame

let received: BusinessValues | null = null;
const listeners = new Set<() => void>();
function receive(event: MessageEvent) {
  if (event.origin !== window.location.origin || event.source !== window.parent)
    return;
  const message = (
    event.data as { kamelBusiness?: { values: BusinessValues | null } } | null
  )?.kamelBusiness;
  if (!message) return;
  received = message.values;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  // A page on its own has no editor to hear.
  if (!listeners.size && window.parent !== window)
    window.addEventListener("message", receive);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("message", receive);
  };
}
const getReceived = () => received;
/** The values the editor sent; null shows the page as it is published. */
export const useShownBusiness = () =>
  useSyncExternalStore(subscribe, getReceived, getReceived);
export function useBusinessPreview<
  D extends Pick<DeckData, "lang" | "services" | "email">,
  L extends Links[number],
>(data: D, social: L[]) {
  const values = useShownBusiness();
  return useMemo(
    () => (values ? withBusiness(data, social, values) : { data, social }),
    [data, social, values],
  );
}
