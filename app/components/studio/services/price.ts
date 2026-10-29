/**
 * Price display for the Studio (client-safe). Numbers only ever come from
 * the database: the active price rule for commission services, the row's own
 * amount otherwise. Nothing here invents or suggests a price.
 */
import type { Currency, PriceMode } from "../../../lib/cms/schemas/service";

export const PRICE_MODE_OPTIONS: ReadonlyArray<{
  value: PriceMode;
  label: string;
  description: string;
}> = [
  {
    value: "fixed",
    label: "固定價格",
    description: "整個服務一個價格。",
  },
  {
    value: "starting_from",
    label: "起價",
    description: "最低價格；最終報價依專案而定。",
  },
  {
    value: "custom_quote",
    label: "客製報價",
    description: "不顯示數字。訪客會請你報價。",
  },
  {
    value: "contact",
    label: "聯絡洽詢",
    description: "不顯示數字。訪客會先與你聯絡。",
  },
];

const MODE_LABEL = Object.fromEntries(
  PRICE_MODE_OPTIONS.map((option) => [option.value, option.label]),
) as Record<PriceMode, string>;

export const CURRENCY_OPTIONS: ReadonlyArray<{
  value: Currency;
  label: string;
}> = [
  { value: "TWD", label: "NT$ (TWD)" },
  { value: "USD", label: "US$ (USD)" },
];

const PREFIX: Record<Currency, string> = { TWD: "NT$", USD: "US$" };

export function formatMoney(amount: number, currency: Currency): string {
  return `${PREFIX[currency]}${Math.round(amount).toLocaleString("en-US")}`;
}

type PriceLabelInput = {
  commissionServiceId: string | null;
  livePrice: { baseTwd: number; versionId: string } | null;
  priceMode: PriceMode;
  priceAmount: number | null;
  currency: Currency | null;
};

/** One-line price for list rows. */
export function servicePriceLabel(row: PriceLabelInput): string {
  if (row.commissionServiceId) {
    return row.livePrice
      ? `${formatMoney(row.livePrice.baseTwd, "TWD")} 起`
      : "沒有生效中的價格";
  }
  switch (row.priceMode) {
    case "custom_quote":
    case "contact":
      return MODE_LABEL[row.priceMode];
    case "fixed":
    case "starting_from": {
      if (row.priceAmount === null || row.currency === null) {
        return `${MODE_LABEL[row.priceMode]} · 尚未設定價格`;
      }
      const money = formatMoney(row.priceAmount, row.currency);
      return row.priceMode === "fixed" ? money : `${money} 起`;
    }
  }
}
