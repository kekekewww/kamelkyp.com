import type { Locale } from "../../lib/i18n/locale";
import { convertTwdToUsdCents } from "../../lib/pricing/fx";
import type { FxSnapshot } from "../../lib/pricing/fx-repository.server";
export function priceText(
  lang: Locale,
  twd: number | null,
  fx: FxSnapshot | null,
) {
  if (twd === null) return lang === "en" ? "Quoted per project" : "依專案報價";
  const amount = "NT$" + twd.toLocaleString("en-US");
  if (lang === "zh") return amount + " 起";
  const base = "From " + amount;
  if (
    fx?.scale !== 100000000 ||
    !Number.isSafeInteger(fx.rateScaled) ||
    fx.rateScaled <= 0
  )
    return base;
  return (
    base +
    " (about US$" +
    Math.round(convertTwdToUsdCents(twd, fx.rateScaled) / 100).toLocaleString(
      "en-US",
    ) +
    ")"
  );
}
