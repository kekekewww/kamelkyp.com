import { useEffect, useSyncExternalStore } from "react";
import type {
  BusinessPublish,
  BusinessState,
} from "../../lib/cms/business-panel";
import {
  SessionExpiredError,
  studioFetch,
  studioSessionExpired,
} from "../../lib/cms/studio/session.client";
import { useStudioSession } from "../studio/ui/studio-session";
import {
  baseline,
  getEdits,
  onEdits,
  pendingFields,
  pendingSections,
  rememberDrafts,
  restoredDraft,
  review,
  SECTIONS,
  type Section,
  setEdits,
} from "./business-edits";
import { announcePublished, onPublishedElsewhere } from "./business-refresh";
import { Expired, Offline } from "./store";

export type Note = {
  text: string;
  bad?: boolean;
  expired?: boolean;
  conflict?: boolean;
  /** The section it is about; absent: all of them. */
  section?: Section;
};
const DONE: Record<Section, string> = {
  prices: "發布好了，訪客現在看到新的價格。",
  days: "發布好了，訪客現在看到新的天數。",
  footer: "發布好了，頁尾已經換成新的連結。",
  email: "發布好了，客人現在會寫到新的信箱。",
};

const expiredNote: Note = {
  text: "登入過期了。填的都還在，重新登入後再試一次。",
  bad: true,
  expired: true,
};
export type Outcome = {
  /** What visitors see now, when it could be read. */
  fresh?: BusinessState;
  published: boolean;
  note: Note;
};
/** Sends one confirmed section and says what became of it. */
export async function send(
  section: Section,
  body: BusinessPublish,
  edits: Record<string, string>,
  call: (init?: RequestInit) => Promise<Response>,
): Promise<Outcome> {
  const read = async () => {
    const response = await call();
    if (!response.ok) throw new Offline();
    return (await response.json()) as BusinessState;
  };
  const done = (fresh: BusinessState): Outcome => ({
    fresh,
    published: true,
    note: { text: DONE[section] },
  });
  let conflict = false;
  const refused = (text: string, fresh?: BusinessState): Outcome => ({
    fresh,
    published: false,
    note: { text, bad: true, conflict },
  });
  try {
    const response = await call({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return done((await response.json()) as BusinessState);
    conflict = response.status === 409;
    if (!conflict && response.status < 500) {
      const problem = (await response.json().catch(() => null)) as {
        message?: string;
        issues?: { message: string }[];
      } | null;
      return refused(
        `沒有發布。${problem?.issues?.[0]?.message ?? problem?.message ?? "請檢查剛改的地方。"}`,
      );
    }
  } catch (error) {
    if (error instanceof Expired)
      return { published: false, note: expiredNote };
  }
  // Changed elsewhere, or the answer was lost: what visitors see now decides.
  try {
    const fresh = await read();
    if (conflict)
      return refused(
        "沒有發布。這裡剛在別的地方改過，已經換成最新的。你填的還在，請再看一次。",
        fresh,
      );
    return review(section, fresh, edits).changed
      ? refused("沒有發布成功，請再試一次。", fresh)
      : done(fresh);
  } catch (error) {
    if (error instanceof Expired)
      return { published: false, note: expiredNote };
    return refused(
      conflict
        ? "沒有發布。這裡剛在別的地方改過，請重新讀取。你填的還在。"
        : "連不上網站，不確定有沒有發布。填的都還在，連上後請重新讀取。",
    );
  }
}

// ---- One session for the whole editor: panel, overview and previews agree

type Session = {
  /** What visitors see, as last read. */
  state: BusinessState | null;
  note: Note | null;
  conflicts: Partial<Record<Section, number>>;
  /** Reading for the first time, or publishing. */
  busy: boolean;
};
const FIRST: Session = { state: null, note: null, conflicts: {}, busy: false };
let session = FIRST;
const listeners = new Set<() => void>();
function set(next: Partial<Session>) {
  session = { ...session, ...next };
  if (next.state || next.conflicts)
    rememberDrafts(session.state, session.conflicts);
  for (const listener of listeners) listener();
}
/** Another tab published, or the owner is back from the older Studio. */
function follow() {
  const back = () => {
    if (document.visibilityState === "visible" && session.state) void refresh();
  };
  // Closing or reloading asks first, whichever panel is open, if any.
  const leave = (event: BeforeUnloadEvent) => {
    if (pendingSections(session.state, getEdits()).length)
      event.preventDefault();
  };
  const stop = onPublishedElsewhere(() => void refresh());
  window.addEventListener("beforeunload", leave);
  document.addEventListener("visibilitychange", back);
  return () => {
    stop();
    window.removeEventListener("beforeunload", leave);
    document.removeEventListener("visibilitychange", back);
  };
}
let unfollow: (() => void) | null = null;
/** The page frame and the publish button listen as long as the editor is open. */
export function subscribe(listener: () => void) {
  listeners.add(listener);
  unfollow ??= follow();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    unfollow?.();
    unfollow = null;
  };
}
const getSession = () => session;

type Access = { csrfToken: string; setToken: (token: string) => void };
let access: Access = { csrfToken: "", setToken: () => {} };
export function setAccess(next: Access) {
  access = next;
}
async function call(init: RequestInit = {}) {
  try {
    return await studioFetch("/api/studio/business", {
      ...init,
      cache: "no-store",
      csrfToken: access.csrfToken,
      onToken: (token) => {
        access = { ...access, csrfToken: token };
        access.setToken(token);
      },
    });
  } catch (error) {
    // Access answers with a redirect to its login host, which fetch blocks.
    throw error instanceof SessionExpiredError || (await studioSessionExpired())
      ? new Expired()
      : new Offline();
  }
}
async function read() {
  const response = await call();
  if (!response.ok) throw new Offline();
  return (await response.json()) as BusinessState;
}

/** Counts reads and publishes: an older answer never replaces a newer one. */
let turn = 0;

/** A refresh, a retry and a response from another section all carry live values. */
function receive(state: BusinessState, published?: Section) {
  const old = session.state;
  const conflicts = { ...session.conflicts };

  for (const section of SECTIONS) {
    const fields = getEdits()[section];
    if (section === published || !Object.keys(fields).length) {
      delete conflicts[section];
      continue;
    }
    const restored = old ? undefined : restoredDraft(section);
    const prior = old
      ? JSON.stringify(baseline(section, old, fields))
      : restored?.base;
    if (
      !prior ||
      (!restored?.conflict &&
        prior === JSON.stringify(baseline(section, state, fields)))
    )
      continue;
    const pending = old
      ? pendingFields(section, old, fields)
      : (restored?.fields ?? fields);
    if (JSON.stringify(fields) !== JSON.stringify(pending))
      setEdits(section, pending);
    if (review(section, state, pending).changed) conflicts[section] = turn;
    else delete conflicts[section];
  }
  return { state, conflicts };
}

/** Bind a click to the actual differences, including the revision sent to the server. */
export function confirmation(section: Section) {
  const { state, conflicts } = session;
  return JSON.stringify([
    section,
    conflicts[section],
    state && review(section, state, getEdits()[section]),
  ]);
}

export async function load() {
  if (session.busy) return;
  turn++;
  set({ busy: true, note: null });
  try {
    set({ ...receive(await read()), busy: false });
  } catch (error) {
    set({
      busy: false,
      note:
        error instanceof Expired
          ? expiredNote
          : { text: "沒有讀到，請確認網路後再試一次。", bad: true },
    });
  }
}
/** Reads again without getting in the way. A failure keeps what is known. */
export async function refresh() {
  if (session.busy) return;
  const mine = ++turn;
  try {
    const state = await read();
    // A failed first read is answered now; the result of a publish stays.
    if (mine === turn)
      set({
        ...receive(state),
        note: session.note?.section ? session.note : null,
      });
  } catch {
    // Publishing checks again and says so.
  }
}
/** Publishes one section. The others stay as they are. */
export async function publish(section: Section, confirmed?: string) {
  if (session.conflicts[section] && !confirmed) return;
  if (confirmed !== undefined && confirmed !== confirmation(section)) return;
  const edits = getEdits()[section];
  const body = session.state && review(section, session.state, edits).body;
  if (!body || session.busy) return;
  turn++;
  set({ busy: true, note: null });
  const { fresh, published, note } = await send(section, body, edits, call);
  // The new values come first, so nothing shows the old ones in between.
  set({
    ...(fresh ? receive(fresh, published ? section : undefined) : {}),
    note: { ...note, section },
    busy: false,
  });
  if (published) {
    if (getEdits()[section] === edits) setEdits(section, {});
    announcePublished();
  }
}

/** Takes back what was typed in one section, and any message about it. */
export function discard(section: Section) {
  setEdits(section, {});
  const conflicts = { ...session.conflicts };
  delete conflicts[section];
  set({
    conflicts,
    note: session.note?.section === section ? null : session.note,
  });
}

/** For tests: a page that was just opened. */
export function resetSession() {
  turn++;
  session = FIRST;
  rememberDrafts(null, {});
}

/**
 * The session as it is now. `open` is for a surface that shows the values:
 * it reads them when it opens. Others wait until something was typed.
 */
export function useBusiness(open = false) {
  const { csrfToken, setToken } = useStudioSession();
  const now = useSyncExternalStore(subscribe, getSession, getSession);
  const edits = useSyncExternalStore(onEdits, getEdits, getEdits);
  const typed = SECTIONS.some((name) => Object.keys(edits[name]).length > 0);
  useEffect(() => setAccess({ csrfToken, setToken }), [csrfToken, setToken]);
  useEffect(() => {
    if (!open) return;
    const { state, note, busy } = getSession();
    // An earlier success is old news; a problem stays until it is dealt with.
    if (note && !note.bad && !busy) set({ note: null });
    void (state ? refresh() : load());
  }, [open]);
  useEffect(() => {
    if (typed && !getSession().state) void load();
  }, [typed]);
  return { ...now, edits };
}
