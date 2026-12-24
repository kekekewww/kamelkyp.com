import { type Site, SiteSchema } from "../../lib/deck/schema";
import {
  type Change,
  type Collection,
  type Conflict,
  changes,
  choose,
  merge,
  repair,
  same,
  savable,
  unitValue,
} from "../../lib/deck/site";
import type { Analysis } from "../deck/music-controls";

export type Version = { id: string; revision: number; published_at: string };
export type Snapshot = {
  site: Site;
  /** The current release with its stops, unlisted items included. */
  live: Site | null;
  revision: number;
  publishedId: string | null;
  analysis: Analysis;
  versions: Version[];
};
/** `path` is relative to /api/studio/deck. Throws `Expired` or `Offline`. */
export type Send = (path: string, init?: RequestInit) => Promise<Response>;
export class Expired extends Error {}
export class Offline extends Error {}

export type Status =
  | "saved"
  | "dirty"
  | "saving"
  | "offline"
  | "expired"
  | "conflict"
  | "refused";
export type EditorState = Snapshot & {
  status: Status;
  /** Units typed but not complete enough to store, e.g. a song without a name. */
  incomplete: string[];
  conflicts: Conflict[];
  changes: Change[];
  /** What Undo would take back, or null. */
  undo: string | null;
  /** A publish, withdraw or rollback is running. */
  busy: boolean;
};
type Step = { label: string; before: Site; after: Site; key?: string };
type Backup = { base: Site; site: Site; asked?: string[] };
const BACKUP = "kamel-editor-unsaved";
const DELAY = 700;
const RETRY = 10000;

/**
 * The draft in this tab. Every edit is applied here first and saved shortly
 * after, one request at a time. What the server has not confirmed yet is kept
 * in this tab's session storage, so an expired login, a reload or another tab
 * never costs an edit.
 */
export class EditorStore {
  private state: EditorState;
  /** The last draft the server confirmed. */
  private saved: Site;
  private steps: Step[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();

  constructor(
    initial: Snapshot,
    private send: Send,
    private storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  ) {
    this.saved = initial.site;
    this.state = {
      ...initial,
      status: "saved",
      incomplete: [],
      conflicts: [],
      changes: changes(initial.live, initial.site),
      undo: null,
      busy: false,
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getState = () => this.state;
  private set(change: Partial<EditorState>) {
    const next = { ...this.state, ...change };
    if (change.site || "live" in change)
      next.changes = changes(next.live, next.site);
    next.undo = this.steps.at(-1)?.label ?? null;
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  /** Picks up edits a reload interrupted. Call once, in the browser. */
  recover(): boolean {
    let backup: Backup | null = null;
    try {
      backup = JSON.parse(this.storage?.getItem(BACKUP) ?? "null");
    } catch {}
    if (!backup) return false;
    const { site, conflicts } = this.join(
      backup.base,
      backup.site,
      this.saved,
      backup.asked ?? [],
    );
    if (same(site, this.saved) && !conflicts.length) {
      this.forget();
      return false;
    }
    this.apply(site, conflicts);
    return true;
  }
  /** Merges, and keeps a question open until the owner has answered it. */
  private join(base: Site, mine: Site, theirs: Site, asked: string[]) {
    const { site, conflicts } = merge(base, mine, theirs);
    for (const id of asked) {
      if (conflicts.some((conflict) => conflict.id === id)) continue;
      const [own, other] = [unitValue(mine, id), unitValue(theirs, id)];
      if (!same(own, other)) conflicts.push({ id, mine: own, theirs: other });
    }
    return { site, conflicts };
  }
  private asked = () => this.state.conflicts.map((conflict) => conflict.id);
  private apply(site: Site, conflicts: Conflict[]) {
    this.set({
      site,
      conflicts,
      status: conflicts.length ? "conflict" : "dirty",
    });
    this.remember();
    if (!conflicts.length) this.later();
  }
  private remember() {
    try {
      this.storage?.setItem(
        BACKUP,
        JSON.stringify({
          base: this.saved,
          site: this.state.site,
          asked: this.asked(),
        } satisfies Backup),
      );
    } catch {}
  }
  private forget() {
    try {
      this.storage?.removeItem(BACKUP);
    } catch {}
  }

  /**
   * One owner action. `change` mutates a copy of the draft. Consecutive edits
   * with the same `key` (typing in one field) are undone together.
   */
  edit(label: string, change: (site: Site) => void, key?: string) {
    const before = this.state.site;
    const after = structuredClone(before);
    change(after);
    repair(after);
    if (same(before, after)) return;
    const last = this.steps.at(-1);
    if (key && last?.key === key) {
      // Another tab's edit may have arrived between two keystrokes. It is
      // not part of this step.
      if (last.after !== before) last.before = reverse(last, before);
      last.after = after;
    } else this.steps.push({ label, before, after, key });
    if (this.steps.length > 50) this.steps.shift();
    this.write(after);
  }
  private write(site: Site) {
    const { status } = this.state;
    // An expired login or an open question is answered first.
    const wait = status === "expired" || status === "conflict";
    this.set({ site, status: wait ? status : "dirty" });
    this.remember();
    if (!wait) this.later();
  }
  /** Takes back the last action and returns its label. */
  undo(): string | null {
    const step = this.steps.pop();
    if (!step) return null;
    this.write(reverse(step, this.state.site));
    return step.label;
  }

  private later(delay = DELAY) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }
  /** One request to the draft at a time, in the order they were asked for. */
  private alone<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
  /** Saves now. False when something still keeps the edits in this tab. */
  flush = (): Promise<boolean> => {
    clearTimeout(this.timer);
    return this.alone(() => this.save());
  };
  private async save(): Promise<boolean> {
    if (this.state.conflicts.length) return false;
    const typed = this.state.site;
    const { site, incomplete } = savable(typed, this.saved);
    if (same(site, this.saved)) {
      if (!incomplete.length) this.forget();
      this.set({ status: incomplete.length ? "dirty" : "saved", incomplete });
      return !incomplete.length;
    }
    this.set({ status: "saving", incomplete });
    try {
      const response = await this.send("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "save",
          revision: this.state.revision,
          site,
        }),
      });
      if (response.status === 409) return await this.rejoin();
      if (!response.ok) {
        this.set({ status: "refused" });
        return false;
      }
      const result = (await response.json()) as { revision: number };
      this.saved = site;
      // A stop reaches visitors at once, without a release.
      const live = this.state.live && structuredClone(this.state.live);
      for (const track of live?.home.tracks ?? [])
        if (site.home.tracks.some((t) => t.id === track.id && !t.playable))
          track.playable = false;
      this.set({ revision: result.revision, live });
    } catch (error) {
      this.stopped(error);
      return false;
    }
    const newer = this.state.site !== typed;
    if (newer) this.remember();
    else if (!incomplete.length) this.forget();
    this.set({ status: newer || incomplete.length ? "dirty" : "saved" });
    if (newer) this.later();
    return !newer && !incomplete.length;
  }

  private stopped(error: unknown) {
    const expired = error instanceof Expired;
    this.set({ status: expired ? "expired" : "offline" });
    // A lost connection comes back by itself, an ended login does not.
    if (!expired) this.later(RETRY);
  }

  /** Another tab saved first: join both, and ask only about real collisions. */
  private async rejoin(): Promise<boolean> {
    const latest = await this.read();
    const { site, conflicts } = this.join(
      this.saved,
      this.state.site,
      latest.site,
      this.asked(),
    );
    this.saved = latest.site;
    this.set({ ...latest, site });
    if (conflicts.length) {
      this.set({ conflicts, status: "conflict" });
      this.remember();
      return false;
    }
    this.remember();
    return this.save();
  }
  private async read(): Promise<Snapshot> {
    const response = await this.send("");
    if (!response.ok) throw new Offline();
    const body = (await response.json()) as Snapshot;
    return {
      ...body,
      site: SiteSchema.parse(body.site),
      live: body.live && SiteSchema.parse(body.live),
    };
  }
  /** Loads the server's state, keeping unsaved edits. */
  refresh = () => this.alone(() => this.reload());
  private async reload() {
    try {
      const latest = await this.read();
      const { site, conflicts } = this.join(
        this.saved,
        this.state.site,
        latest.site,
        this.asked(),
      );
      const clean = same(site, latest.site) && !conflicts.length;
      this.saved = latest.site;
      this.set({ ...latest, site: clean ? latest.site : site });
      if (clean) {
        this.forget();
        this.set({ status: "saved", conflicts: [] });
      } else this.apply(site, conflicts);
      return true;
    } catch (error) {
      this.stopped(error);
      return false;
    }
  }
  /** Answers one collision. The rest of both edits is already joined. */
  settle(id: string, side: "mine" | "theirs") {
    const conflict = this.state.conflicts.find((c) => c.id === id);
    if (!conflict) return;
    const site =
      side === "mine"
        ? this.state.site
        : choose(this.state.site, id, conflict.theirs);
    this.apply(
      site,
      this.state.conflicts.filter((c) => c !== conflict),
    );
  }

  /**
   * Saves the draft, then runs one release command as a whole. Resolves to an
   * error message for the owner, or null.
   */
  private command(body: Record<string, unknown>): Promise<string | null> {
    if (this.state.busy) return Promise.resolve("上一個動作還沒完成，請稍候。");
    this.set({ busy: true });
    clearTimeout(this.timer);
    return this.alone(() => this.run(body));
  }
  private async run(body: Record<string, unknown>): Promise<string | null> {
    try {
      const saved = await this.save();
      if (
        !saved &&
        !(this.state.status === "dirty" && this.state.incomplete.length)
      )
        return STOPPED[this.state.status] ?? "草稿還沒存好，請再按一次。";
      const response = await this.send("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, revision: this.state.revision }),
      });
      if (response.status === 409) {
        await this.reload();
        return "另一個分頁剛改過內容，已經合併進來。請看過再按一次。";
      }
      if (response.status === 404) return "這個版本或項目已經不在了。";
      if (!response.ok)
        return "沒有發布，訪客看到的沒有變。請檢查圖片、影片和音檔是否都還在。";
      await this.reload();
      return null;
    } catch (error) {
      this.stopped(error);
      return STOPPED[this.state.status] as string;
    } finally {
      this.set({ busy: false });
    }
  }
  publish = (units: string[]) => this.command({ op: "publish", units });
  withdraw = (collection: Collection, id: string) =>
    this.command({ op: "withdraw", item: { collection, id } });
  rollback = (version: string) => this.command({ op: "rollback", version });
  /** Loads one old version, for a look or a comparison. */
  version = async (id: string): Promise<Site | null> => {
    try {
      const response = await this.send(`?version=${encodeURIComponent(id)}`);
      if (!response.ok) return null;
      return SiteSchema.parse(
        ((await response.json()) as { site: unknown }).site,
      );
    } catch {
      return null;
    }
  };
  /** Waveforms of files uploaded in this tab. */
  addAnalysis(analysis: Analysis) {
    this.set({ analysis: { ...this.state.analysis, ...analysis } });
  }
}
/** Takes one step back out of a draft. Newer edits from another tab stay. */
function reverse(step: Step, now: Site): Site {
  const { site, conflicts } = merge(step.after, step.before, now);
  return conflicts.reduce(
    (next, { id, theirs }) => choose(next, id, theirs),
    site,
  );
}
const STOPPED: Partial<Record<Status, string>> = {
  expired: "登入過期了。修改還在這一頁，重新登入後就會存好。",
  offline: "連不上網站。修改還在這一頁，連上後會自動再存。",
  conflict: "先選好要用哪一邊的內容，再發布。",
  refused: "有內容存不進去。請檢查剛改的地方。",
};
