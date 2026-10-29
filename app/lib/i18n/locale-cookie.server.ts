import type { Locale } from "./locale";

const COOKIE_NAME = "kamel_locale";

export function parseLocaleCookie(header: string | null): Locale | null {
  const value = header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.split("=")[1];

  return value === "zh" || value === "en" ? value : null;
}

/**
 * The locale for `/`: the cookie (the visitor's choice in the language
 * switch) wins; otherwise whichever of `zh*` / `en*` the browser ranks first;
 * otherwise `zh` (no header, `*`, or only other languages).
 */
export function getPreferredLocale(input: {
  cookieHeader: string | null;
  acceptLanguage: string | null;
}): Locale {
  const cookie = parseLocaleCookie(input.cookieHeader);
  if (cookie) return cookie;
  for (const tag of rankedLanguageTags(input.acceptLanguage ?? "")) {
    const primary = tag.split("-")[0];
    if (primary === "zh" || primary === "en") return primary;
  }
  return "zh";
}

/**
 * Accept-Language tags, lowercased, by q descending and then header order.
 * `q` defaults to 1; an entry whose `q` is not a number, or is <= 0, is
 * dropped.
 */
function rankedLanguageTags(header: string): string[] {
  const entries: Array<{ tag: string; q: number }> = [];
  for (const entry of header.split(",")) {
    const [tag = "", ...params] = entry.split(";").map((part) => part.trim());
    const weight = params.find((param) => param.toLowerCase().startsWith("q="));
    const q = weight === undefined ? 1 : Number(weight.slice(2));
    if (Number.isFinite(q) && q > 0) {
      entries.push({ tag: tag.toLowerCase(), q });
    }
  }
  // Array.prototype.sort is stable, so equal weights keep header order.
  return entries.sort((a, b) => b.q - a.q).map((entry) => entry.tag);
}

export function serializeLocaleCookie(locale: Locale): string {
  return [
    `${COOKIE_NAME}=${locale}`,
    "Path=/",
    "Max-Age=31536000",
    "SameSite=Lax",
    "Secure",
  ].join("; ");
}
