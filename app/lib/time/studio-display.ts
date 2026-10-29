/**
 * Studio display dates and times: Taipei time, Taiwan usage, a 12-hour
 * clock with 上午/下午 (client-safe).
 *
 * Built from `taipeiParts`, never from `Intl` output, whose ICU spacing
 * differs between Node and workerd: server render and hydration agree.
 * Display only; `datetime-local` values and `dateTime` attributes keep
 * their machine formats. Each function returns "" for an unparsable value.
 */
import { taipeiParts } from "./taipei";

type TaipeiParts = NonNullable<ReturnType<typeof taipeiParts>>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const pad = (value: number) => String(value).padStart(2, "0");

const dateText = (parts: TaipeiParts) =>
  `${parts.year}/${pad(parts.month)}/${pad(parts.day)}`;

const timeText = (parts: TaipeiParts) =>
  `${parts.hour < 12 ? "上午" : "下午"} ${parts.hour % 12 || 12}:${pad(parts.minute)}`;

/** Days since the epoch on the Taipei calendar. */
const dayNumber = (parts: TaipeiParts) =>
  Date.UTC(parts.year, parts.month - 1, parts.day) / DAY;

/** `2026/10/29 下午 3:15` */
export function studioDateTime(iso: string): string {
  const parts = taipeiParts(iso);
  return parts ? `${dateText(parts)} ${timeText(parts)}` : "";
}

/** `下午 2:02` */
export function studioTime(iso: string): string {
  const parts = taipeiParts(iso);
  return parts ? timeText(parts) : "";
}

/** `2026/09/02` */
export function studioDate(iso: string): string {
  const parts = taipeiParts(iso);
  return parts ? dateText(parts) : "";
}

/**
 * 剛剛 · `5 分鐘前` · `3 小時前` (same Taipei day) · 昨天 · `3 天前` ·
 * `9月2日` (same Taipei year) · then `studioDate`. Pure: the loader passes
 * its own `now`, so the server render and the hydrated client agree.
 */
export function studioRelative(iso: string, nowIso: string): string {
  const then = taipeiParts(iso);
  const now = taipeiParts(nowIso);
  if (!then || !now) return "";
  const elapsed = Date.parse(nowIso) - Date.parse(iso);
  if (elapsed < MINUTE) return "剛剛";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} 分鐘前`;
  const days = dayNumber(now) - dayNumber(then);
  if (days === 0) return `${Math.floor(elapsed / HOUR)} 小時前`;
  if (days === 1) return "昨天";
  if (days < 7) return `${days} 天前`;
  if (then.year === now.year) return `${then.month}月${then.day}日`;
  return dateText(then);
}
