/**
 * Prices, working days, footer links and the contact address in the page
 * editor: shared types and rules (client-safe). Reads and writes live in
 * `business-panel.server.ts`. These four publish on their own, never with the
 * page draft.
 */
import type { PriceValues } from "../pricing/sample-quotes";
import type { ServiceId } from "../services/service-id";
import type { LocalizedText } from "./types";

/** The names the page shows, in its order. */
export const BUSINESS_SERVICES: readonly {
  title: string;
  services: readonly (readonly [ServiceId, string])[];
}[] = [
  {
    title: "混音",
    services: [
      ["vocal_mix", "人聲混音"],
      ["full_mix", "完整歌曲混音"],
    ],
  },
  {
    title: "歌曲銜接",
    services: [
      ["simple_transition", "簡單銜接"],
      ["edit_transition", "剪輯銜接"],
    ],
  },
];

export type BusinessPrice = {
  serviceId: ServiceId;
  /** False while the service is not published: visitors do not see its row. */
  visible: boolean;
  /** The rule in force. Null: nothing to base a new price on. */
  active: { id: string; values: PriceValues } | null;
  versionCount: number;
  /** The next scheduled change, which replaces a price published now. */
  next: { effectiveFrom: string; baseTwd: number } | null;
  /** NT$ amounts in the terms in force. */
  termAmounts: number[];
};
export type BusinessDays = {
  serviceId: ServiceId;
  id: string;
  revision: number;
  visible: boolean;
  /** What visitors read now. */
  text: LocalizedText;
  /** An unpublished text from the service page that publishing replaces. */
  draft: string | null;
};
export type BusinessLink = {
  /** `social_links.id`, or `new:<platform>` while there is no row. */
  key: string;
  platform: string;
  label: string;
  /** The stored address. Kept while hidden, so it can be put back. */
  url: string;
  shown: boolean;
};
export type BusinessState = {
  prices: BusinessPrice[];
  days: BusinessDays[];
  footer: { links: BusinessLink[]; token: string; groupShown: boolean };
  email: { live: string; revision: number };
};

/** One confirmed publish. Every part carries what it was based on. */
export type BusinessPublish =
  | {
      section: "prices";
      items: {
        serviceId: ServiceId;
        baseTwd: number;
        activeId: string;
        versionCount: number;
      }[];
    }
  | {
      section: "days";
      items: { id: string; revision: number; from: number; to: number }[];
    }
  | {
      section: "footer";
      token: string;
      items: { key: string; url: string }[];
    }
  | { section: "email"; revision: number; value: string };

/** "4,000", "ＮＴ$ 4000" → 4000. Null unless it is a whole amount from 1. */
export function parseAmount(raw: string): number | null {
  const text = raw
    .normalize("NFKC")
    .trim()
    .replace(/^NT\$?\s*/i, "");
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(text)) return null;
  const value = Number(text.replaceAll(",", ""));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export type DayRange = readonly [from: number, to: number];
export const MAX_DAYS = 365;

export function parseDay(raw: string): number | null {
  const text = raw.normalize("NFKC").trim();
  const value = /^\d{1,3}$/.test(text) ? Number(text) : 0;
  return value >= 1 && value <= MAX_DAYS ? value : null;
}

// The same shapes the page reads for the process (contact-process.tsx).
const DAYS =
  /^(\d+)(?:\s*[–—~～-]\s*(\d+))?\s*(?:個?工作日|business days?|working days?)$/i;
function readDays(text: string): DayRange | null {
  const match = text.trim().match(DAYS);
  return match ? [Number(match[1]), Number(match[2] ?? match[1])] : null;
}
/** The range both languages state; null for free text or two different ranges. */
export function liveDays(text: LocalizedText): DayRange | null {
  const [zh, en] = [readDays(text.zh), readDays(text.en)];
  return zh && en && zh[0] === en[0] && zh[1] === en[1] ? zh : null;
}
export function daysText([from, to]: DayRange): LocalizedText {
  const range = from === to ? String(from) : `${from}–${to}`;
  return {
    zh: `${range} 個工作日`,
    en: `${range} business day${to === 1 ? "" : "s"}`,
  };
}
/** As the page writes it in Chinese. */
export const daysLabel = (range: DayRange) =>
  daysText(range).zh.replace("–", "～");
/** The process shows a range only when all four services state one. */
export function processRange(
  ranges: readonly (DayRange | null)[],
): DayRange | null {
  const known = ranges.filter((range) => range !== null);
  if (known.length !== 4 || ranges.length !== 4) return null;
  const all = known.flat();
  return [Math.min(...all), Math.max(...all)];
}

/** What the redesigned pages show until an address has been confirmed. */
export const DEFAULT_EMAIL = "hi@kamelkyp.com";
/**
 * The address on the redesigned pages. The stored one counts only once the
 * owner confirmed it, so an imported address never appears by itself.
 */
export function publicEmail(brand: {
  contactEmail: string;
  contactEmailConfirmedAt: string | null;
}): string {
  return (
    (brand.contactEmailConfirmedAt && brand.contactEmail.trim()) ||
    DEFAULT_EMAIL
  );
}
