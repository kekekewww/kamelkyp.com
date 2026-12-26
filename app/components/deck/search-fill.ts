/*
 * The owner writes prices and days in search text and service opening lines
 * as codes. A line that cannot be filled completely is not used at all, so no
 * brace ever reaches a visitor.
 */
export const CODES = {
  home: [
    "vocalMixPrice",
    "fullMixPrice",
    "simpleTransitionPrice",
    "editTransitionPrice",
    "mixPrice",
    "transitionPrice",
    "days",
  ],
  service: ["price", "days"],
  software: [],
} as const;

const CODE = /\{([^{}]*)\}/g;
const BRACE = /[{}｛｝﹛﹜]/;
/** Look-alike braces from a Chinese keyboard. They never work as a code. */
export const WIDE_BRACE = /[｛｝﹛﹜]/;

/** What in a line would keep it from being used, as typed. */
export function unknownCodes(text: string, allowed: readonly string[]) {
  const rest = text.replace(CODE, (all, name) =>
    allowed.includes(name) ? "" : all,
  );
  return rest.match(/\{[^{}]*\}|[{}｛｝﹛﹜]/g) ?? [];
}

/** The finished line, or null to keep what the page shows without it. */
export function fill(
  template: string | undefined,
  values: Record<string, string | null>,
) {
  let missing = false;
  const line = template?.trim().replace(CODE, (_, name) => {
    const value = Object.hasOwn(values, name) ? values[name] : null;
    if (!value) missing = true;
    return value ?? "";
  });
  return line && !missing && !BRACE.test(line) ? line : null;
}

export const money = (amount: number | undefined) =>
  amount === undefined ? null : `NT$${amount.toLocaleString("en-US")}`;

type Row = {
  price: { amount: number; currency: string } | null;
  turnaround: string;
};
export const amountOf = ({ price }: Row) =>
  price?.currency === "TWD" ? price.amount : undefined;

/** A service's opening line or search text, filled from what it charges now. */
export function serviceLine(template: string | undefined, row: Row) {
  return fill(template, {
    price: money(amountOf(row)),
    days: row.turnaround || null,
  });
}
