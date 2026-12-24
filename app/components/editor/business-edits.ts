import {
  BUSINESS_SERVICES,
  type BusinessPublish,
  type BusinessState,
  type DayRange,
  daysLabel,
  liveDays,
  parseAmount,
  parseDay,
  processRange,
} from "../../lib/cms/business-panel";
import type { ServiceId } from "../../lib/services/service-id";
import { studioDateTime } from "../../lib/time/studio-display";
import type { Line } from "./describe";

export type Section = BusinessPublish["section"];
export const SECTIONS: readonly Section[] = [
  "prices",
  "days",
  "footer",
  "email",
];
export const SECTION_NAME: Record<Section, string> = {
  prices: "價格",
  days: "天數",
  footer: "頁尾連結",
  email: "聯絡信箱",
};
/** What was typed and not published, by field. Fields nobody touched are absent. */
export type Edits = Record<Section, Record<string, string>>;

const NAMES = Object.fromEntries(
  BUSINESS_SERVICES.flatMap((group) => group.services),
) as Record<ServiceId, string>;
export const twd = (amount: number) => `NT$${amount.toLocaleString("en-US")}`;

// ---- Kept in this tab until published, also when the panel closes

const KEY = "kamel-business";
const none = (): Edits => ({ prices: {}, days: {}, footer: {}, email: {} });
const listeners = new Set<() => void>();
let kept: Edits | null = null;
type Draft = {
  fields: Record<string, string>;
  base: string;
  conflict: boolean;
};
const saved: Partial<Record<Section, Draft>> = {};
let live: BusinessState | null = null;
let conflicts: Partial<Record<Section, number>> = {};

export function restoredDraft(section: Section) {
  return saved[section];
}

function read(): Edits {
  const edits = none();
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}");
    for (const section of SECTIONS) {
      for (const [key, value] of Object.entries(stored?.[section] ?? {}))
        if (typeof value === "string") edits[section][key] = value;
      const original = stored?.originals?.[section];
      if (typeof original?.base === "string")
        saved[section] = {
          fields: edits[section],
          base: original.base,
          conflict: original.conflict === true,
        };
    }
  } catch {
    // No storage, or not ours: start without edits.
  }
  return edits;
}
export function getEdits(): Edits {
  kept ??= read();
  return kept;
}
/** One tab-local write pairs each pending input with its comparison value.
 * Cached versions are only compared, never sent as publish guards. */
function persist() {
  const edits = getEdits();
  const stored = { ...edits };
  const originals: Partial<Record<Section, Omit<Draft, "fields">>> = {};
  for (const section of SECTIONS) {
    if (!Object.keys(edits[section]).length) {
      delete saved[section];
      continue;
    }
    if (live) {
      const fields = pendingFields(section, live, edits[section]);
      if (!Object.keys(fields).length) {
        delete saved[section];
        stored[section] = {};
        continue;
      }
      saved[section] = {
        fields,
        base: JSON.stringify(baseline(section, live, fields)),
        conflict: !!conflicts[section],
      };
    }
    const draft = saved[section];
    if (draft) {
      stored[section] = draft.fields;
      originals[section] = { base: draft.base, conflict: draft.conflict };
    }
  }
  try {
    if (SECTIONS.some((section) => Object.keys(stored[section]).length))
      window.sessionStorage.setItem(
        KEY,
        JSON.stringify({ ...stored, originals }),
      );
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Still kept in memory while this page is open.
  }
}

export function rememberDrafts(
  state: BusinessState | null,
  changed: Partial<Record<Section, number>>,
) {
  live = state;
  conflicts = changed;
  if (
    state &&
    SECTIONS.some((section) => Object.keys(getEdits()[section]).length)
  )
    persist();
}

export function setEdits(section: Section, fields: Record<string, string>) {
  kept = { ...getEdits(), [section]: fields };
  if (!live) delete saved[section];
  persist();
  for (const listener of listeners) listener();
}
export function onEdits(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ---- What would change

export type Reviewed = {
  /** Something typed differs from what visitors see. */
  changed: boolean;
  lines: Line[];
  /** To read before publishing. Never blocks. */
  notes: string[];
  /** Why a field cannot be published, by field. */
  problems: Record<string, string>;
  /** Null while there is nothing to publish or a field is wrong. */
  body: BusinessPublish | null;
};

/** `instagram.com/name` → `https://instagram.com/name`; null when not a web address. */
export function webAddress(raw: string): string | null {
  const text = raw.trim();
  const full = /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]\S*)?$/i.test(text)
    ? `https://${text}`
    : text;
  if (!/^https:\/\/[^/\\\s]\S*$/i.test(full)) return null;
  try {
    const url = new URL(full);
    return url.hostname.includes(".") && !url.username && !url.password
      ? full
      : null;
  } catch {
    return null;
  }
}

/** The lowest price of the group's published services, as the home page shows. */
export function startingPrice(
  state: BusinessState,
  services: (typeof BUSINESS_SERVICES)[number]["services"],
  edits: Record<string, string> = {},
): number | null {
  const amounts = services.flatMap(([id]) => {
    const price = state.prices.find((item) => item.serviceId === id);
    if (!price?.visible || !price.active) return [];
    return [parseAmount(edits[id] ?? "") ?? price.active.values.baseTwd];
  });
  return amounts.length ? Math.min(...amounts) : null;
}

export const dayFields = (id: ServiceId) => [`${id}:from`, `${id}:to`] as const;
/** The two boxes of a service: typed, else what visitors see. */
export function dayValues(
  state: BusinessState,
  id: ServiceId,
  edits: Record<string, string>,
): [string, string] {
  const row = state.days.find((item) => item.serviceId === id);
  const live = row ? liveDays(row.text) : null;
  const [from, to] = dayFields(id);
  return [
    edits[from] ?? (live ? String(live[0]) : ""),
    edits[to] ?? (live ? String(live[1]) : ""),
  ];
}
export function typedDays(values: readonly [string, string]): DayRange | null {
  const [from, to] = values.map(parseDay);
  return from && to && from <= to ? [from, to] : null;
}
/** What the process on the page says with these edits; null: no range there. */
export function shownProcess(
  state: BusinessState,
  edits: Record<string, string> = {},
): DayRange | null {
  return processRange(
    state.days
      .filter((row) => row.visible)
      .map((row) => {
        const touched = dayFields(row.serviceId).some((key) => key in edits);
        return touched
          ? typedDays(dayValues(state, row.serviceId, edits))
          : liveDays(row.text);
      }),
  );
}

export function review(
  section: Section,
  state: BusinessState,
  edits: Record<string, string>,
): Reviewed {
  const result: Reviewed = {
    changed: false,
    lines: [],
    notes: [],
    problems: {},
    body: null,
  };
  const { lines, notes, problems } = result;
  const finish = (body: BusinessPublish) => {
    result.changed = lines.length > 0 || Object.keys(problems).length > 0;
    if (lines.length && !Object.keys(problems).length) result.body = body;
    return result;
  };

  if (section === "prices") {
    const items: Extract<BusinessPublish, { section: "prices" }>["items"] = [];
    for (const price of state.prices) {
      const raw = edits[price.serviceId];
      if (raw === undefined || !price.active) continue;
      const name = NAMES[price.serviceId];
      const now = price.active.values.baseTwd;
      const next = parseAmount(raw);
      if (next === null) {
        problems[price.serviceId] = "請填 1 以上的整數。";
        continue;
      }
      if (next === now) continue;
      items.push({
        serviceId: price.serviceId,
        baseTwd: next,
        activeId: price.active.id,
        versionCount: price.versionCount,
      });
      lines.push([name, `${twd(now)} 起`, `${twd(next)} 起`]);
      if (Math.abs(next - now) > now / 2)
        notes.push(`「${name}」差了超過一半，請再看一次數字。`);
      if (price.next)
        notes.push(
          `「${name}」已經排定 ${studioDateTime(price.next.effectiveFrom)} 改成 ${twd(price.next.baseTwd)}，到時會蓋過這次的價格。`,
        );
      if (price.termAmounts.includes(now))
        notes.push(`服務條款裡也寫著 ${twd(now)}，記得一起看「${name}」。`);
    }
    for (const { title, services } of BUSINESS_SERVICES) {
      const from = startingPrice(state, services);
      const to = startingPrice(state, services, edits);
      if (from !== null && to !== null && from !== to && items.length)
        lines.push([`首頁的「${title}」`, `${twd(from)} 起`, `${twd(to)} 起`]);
    }
    return finish({ section, items });
  }

  if (section === "days") {
    const items: Extract<BusinessPublish, { section: "days" }>["items"] = [];
    for (const row of state.days) {
      const touched = dayFields(row.serviceId).some((key) => key in edits);
      if (!touched || !row.visible) continue;
      const live = liveDays(row.text);
      const values = dayValues(state, row.serviceId, edits);
      // Free text whose boxes are empty again: nothing to change.
      if (!live && !values.some((value) => value.trim())) continue;
      const next = typedDays(values);
      if (!next) {
        problems[row.serviceId] =
          "兩格都要填 1 到 365 的數字，前面不能比後面大。";
        continue;
      }
      if (live && live[0] === next[0] && live[1] === next[1]) continue;
      items.push({
        id: row.id,
        revision: row.revision,
        from: next[0],
        to: next[1],
      });
      const name = NAMES[row.serviceId];
      lines.push([
        name,
        live ? daysLabel(live) : row.text.zh || "沒有寫",
        daysLabel(next),
      ]);
      if (row.draft)
        notes.push(
          `「${name}」在服務頁有一份還沒發布的天數「${row.draft}」，會換成這裡的。`,
        );
    }
    if (items.length) {
      const label = (range: DayRange | null) =>
        range ? daysLabel(range) : "不寫天數";
      const from = label(shownProcess(state));
      const to = label(shownProcess(state, edits));
      if (from !== to) lines.push(["流程的「製作」", from, to]);
    }
    return finish({ section, items });
  }

  if (section === "footer") {
    const items: Extract<BusinessPublish, { section: "footer" }>["items"] = [];
    for (const link of state.footer.links) {
      const raw = edits[link.key];
      if (raw === undefined) continue;
      const now = link.shown ? link.url : "";
      const next = raw.trim() ? webAddress(raw) : "";
      if (next === null) {
        problems[link.key] = "網址要完整，從 https:// 開始。";
        continue;
      }
      if (next === now) continue;
      items.push({ key: link.key, url: next });
      lines.push([link.label, now || "不顯示", next || "不顯示"]);
    }
    return finish({ section, token: state.footer.token, items });
  }

  const { live, revision } = state.email;
  const value = (edits.email ?? live).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value))
    problems.email = value
      ? "這個信箱看起來不完整。"
      : "要留一個信箱，客人才能寫信給你。";
  else if (value !== live) {
    lines.push(["聯絡信箱", live, value]);
    notes.push("發布前先寄一封信到新信箱，確定收得到。");
  }
  return finish({ section, revision, value });
}

/**
 * Sections with something typed that visitors do not see yet. Before the
 * published values are known, anything typed counts.
 */
export function pendingSections(
  state: BusinessState | null,
  edits: Edits,
): Section[] {
  return SECTIONS.filter(
    (section) =>
      Object.keys(edits[section]).length > 0 &&
      (!state || review(section, state, edits[section]).changed),
  );
}

/** A field restored to its original value must not overwrite a newer edit. */
export function pendingFields(
  section: Section,
  state: BusinessState,
  fields: Record<string, string>,
) {
  const pending: Record<string, string> = {};
  if (section === "days") {
    for (const { serviceId } of state.days) {
      const [from, to] = dayFields(serviceId);
      if (!(from in fields || to in fields)) continue;
      // Older drafts can have just one endpoint. Keep its original partner.
      const [start, end] = dayValues(state, serviceId, fields);
      const pair = { [from]: start, [to]: end };
      if (review(section, state, pair).changed) Object.assign(pending, pair);
    }
  } else {
    for (const [key, value] of Object.entries(fields)) {
      if (review(section, state, { [key]: value }).changed)
        pending[key] = value;
    }
  }
  return pending;
}

/** Compare only rows this tab is editing, including their publish guards. */
export function baseline(
  section: Section,
  state: BusinessState,
  fields: Record<string, string>,
) {
  if (section === "prices")
    return state.prices.filter((row) => row.serviceId in fields);
  if (section === "days")
    return state.days.filter((row) =>
      dayFields(row.serviceId).some((key) => key in fields),
    );
  return state[section];
}
