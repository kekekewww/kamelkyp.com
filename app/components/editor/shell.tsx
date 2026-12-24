import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocation, useNavigate } from "react-router";
import type { PageName } from "../../lib/deck/site";
import type { Locale } from "../../lib/i18n/locale";
import { useStudioSession } from "../studio/ui/studio-session";
import { AddTracksPanel } from "./add-tracks";
import { BusinessPanel } from "./business-panel";
import { usePendingBusiness } from "./business-status";
import {
  type Editor,
  EditorContext,
  PANELS,
  type Panel,
  type PanelName,
  useEditor,
} from "./context";
import { panelOf } from "./describe";
import { Conflicts, Dialog, Finder, Look, Review } from "./dialogs";
import { createFiles, createSend } from "./files";
import type { FromFrame } from "./messages";
import {
  HistoryPanel,
  MorePanel,
  SectionsPanel,
  TextsPanel,
} from "./page-panels";
import { ProjectPanel, ProjectsPanel } from "./projects";
import { RecognitionPanel, RecognitionsPanel } from "./recognitions";
import { Stage } from "./stage";
import { EditorStore, type Snapshot, type Status } from "./store";
import { TrackPanel, TracksPanel } from "./tracks";
import { Icon, Menu, PANEL_OF, playbackUndoNote, Segments } from "./ui";
import { VideoPanel, VideosPanel } from "./videos";
import { PAGE_NAME, SECTIONS, setText } from "./words";

const LISTS: Partial<Record<PanelName, [PanelName, string]>> = {
  track: ["tracks", "全部歌曲"],
  "add-tracks": ["tracks", "全部歌曲"],
  video: ["videos", "全部影片"],
  project: ["projects", "全部作品"],
  recognition: ["recognitions", "全部"],
};
const TITLES: Record<PanelName, [title: string, adding?: string]> = {
  tracks: ["全部歌曲"],
  track: ["改這首歌"],
  "add-tracks": ["加歌"],
  videos: ["幕後影片"],
  video: ["改這支影片", "加影片"],
  projects: ["開發作品"],
  project: ["改這件作品", "加開發作品"],
  recognitions: ["得獎與發表"],
  recognition: ["改這一項", "加一項"],
  texts: ["網頁上的字"],
  sections: ["區塊"],
  history: ["發布過的版本"],
  prices: ["價格與天數"],
  days: ["價格與天數"],
  footer: ["頁尾連結"],
  email: ["聯絡信箱"],
  more: ["其他設定與委託案件"],
};
const SOFTWARE: PanelName[] = [
  "projects",
  "project",
  "recognitions",
  "recognition",
];
const MUSIC: PanelName[] = ["tracks", "track", "add-tracks", "videos", "video"];

function parse(hash: string): Panel | null {
  const [name, id] = hash.replace(/^#/, "").split("/");
  return (PANELS as readonly string[]).includes(name)
    ? { name: name as PanelName, id: id ? decodeURIComponent(id) : undefined }
    : null;
}
const STATUS: Record<Status, string> = {
  saved: "草稿存好了",
  dirty: "還沒存好",
  saving: "存檔中…",
  offline: "連不上，會自動再試",
  expired: "登入過期",
  conflict: "等你選要留哪一個",
  refused: "有內容存不進去",
};

function ReviewButton() {
  const { state, review } = useEditor();
  const pending = usePendingBusiness();
  const count = state.changes.length;
  return (
    <button
      type="button"
      className={count || pending.length ? "k-btn main" : "k-btn dark"}
      onClick={review}
    >
      {pending.length ? (
        <>
          待發布
          <span className="k-sr">
            ，{pending.join("、")}須分區確認，開啟發布總覽
          </span>
        </>
      ) : count ? (
        <>
          發布<b>{count}</b>
          <span className="k-sr">項修改</span>
        </>
      ) : (
        <>
          <Icon name="check" />
          都發布了
        </>
      )}
    </button>
  );
}

export function PageEditor({ initial }: { initial: Snapshot }) {
  const session = useStudioSession();
  const token = useRef(session.csrfToken);
  token.current = session.csrfToken;
  const { setToken } = session;
  const [{ store, files }] = useState(() => {
    const access = {
      token: () => token.current,
      setToken: (next: string) => {
        token.current = next;
        setToken(next);
      },
    };
    const send = createSend(access);
    const store = new EditorStore(initial, send, window.sessionStorage);
    return {
      store,
      files: createFiles(send, access, (known) => store.addAnalysis(known)),
    };
  });
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const location = useLocation();
  const navigate = useNavigate();
  const panel = parse(location.hash);
  const [page, setPage] = useState<PageName>(
    panel && SOFTWARE.includes(panel.name) ? "software" : "home",
  );
  const [lang, setLang] = useState<Locale>("zh");
  const [device, setDevice] = useState<"pc" | "phone">("pc");
  const [target, setTarget] = useState<string | null>(null);
  const [open, setOpen] = useState<"review" | "find" | "live" | "draft" | null>(
    null,
  );
  const [note, setNote] = useState<{ text: string; undo?: () => void } | null>(
    null,
  );
  const [question, setQuestion] = useState<Parameters<Editor["ask"]>[0] | null>(
    null,
  );
  const drawer = useRef<HTMLElement>(null);

  const go = useCallback(
    (next: Panel | null) =>
      navigate(
        {
          search: window.location.search,
          hash: next
            ? `${next.name}${next.id ? `/${encodeURIComponent(next.id)}` : ""}`
            : "",
        },
        { preventScrollReset: true },
      ),
    [navigate],
  );
  const toast = useCallback(
    (text: string, undo?: () => void) => setNote({ text, undo }),
    [],
  );
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), note.undo ? 12000 : 7000);
    return () => clearTimeout(timer);
  }, [note]);
  const undo = useCallback(() => {
    const before = store.getState().site.home.tracks;
    const label = store.undo();
    if (!label) return;
    const { site, live } = store.getState();
    toast(
      `復原了：${label}。${playbackUndoNote(before, site.home.tracks, live)}`,
    );
  }, [store, toast]);

  // ---- Keeping edits safe
  useEffect(() => {
    if (store.recover()) toast("接回上次還沒存好的修改。");
    const again = () => {
      const { status } = store.getState();
      if (status === "expired" || status === "offline") void store.flush();
    };
    // Leaving with an unsaved edit asks first; hiding the tab saves at once.
    const leave = (event: BeforeUnloadEvent) => {
      if (store.getState().status !== "saved") event.preventDefault();
    };
    const hide = () => {
      if (document.visibilityState === "hidden") {
        if (store.getState().status === "dirty") void store.flush();
      } else again();
    };
    window.addEventListener("online", again);
    window.addEventListener("focus", again);
    window.addEventListener("beforeunload", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("online", again);
      window.removeEventListener("focus", again);
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("visibilitychange", hide);
      if (store.getState().status === "dirty") void store.flush();
    };
  }, [store, toast]);

  // ---- The panel decides which page is shown and what is outlined
  const { name, id } = panel ?? {};
  useEffect(() => {
    if (!name) return setTarget(null);
    if (SOFTWARE.includes(name)) setPage("software");
    if (MUSIC.includes(name) || name === "prices" || name === "days")
      setPage("home");
    const collection = Object.entries(PANEL_OF).find(
      ([, value]) => value === name,
    )?.[0];
    setTarget(collection && id ? `${collection}:${id}` : null);
    drawer.current?.focus({ preventScroll: true });
  }, [name, id]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const typing = (event.target as Element).matches?.(
        "input:not([type=radio],[type=checkbox],[type=range]),textarea,select",
      );
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key === "k") {
        event.preventDefault();
        setOpen("find");
      } else if (mod && event.key === "z" && !event.shiftKey && !typing) {
        event.preventDefault();
        undo();
      } else if (event.key === "Escape" && !event.defaultPrevented) go(null);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [undo, go]);

  function act(action: string) {
    if (action.startsWith("hide:")) {
      const [, on, key] = action.split(":");
      store.edit(`關掉「${SECTIONS[on as PageName][key]}」`, (site) => {
        site[on as PageName].sections[key] = false;
      });
      toast(
        `「${SECTIONS[on as PageName][key]}」關掉了，發布後訪客才會看到。`,
        undo,
      );
    } else if ((PANELS as readonly string[]).includes(action)) {
      go({ name: action as PanelName });
    }
  }
  function hear(message: FromFrame) {
    if (message.type === "goto") {
      setPage(message.page);
      go(null);
    } else if (message.type === "do") act(message.action);
    else if (message.type === "key") {
      if (message.key === "undo") undo();
      else if (message.key === "find") setOpen("find");
      else go(null);
    } else if (message.type === "text") {
      const [, on, key] = message.target.split(":");
      store.edit(
        "改文字",
        (site) => setText(site, on as PageName, key, lang, message.value),
        message.target,
      );
    } else if (message.type === "pick") {
      if (message.target.startsWith("link:")) {
        const name = message.target.slice(5);
        if (
          name === "prices" ||
          name === "days" ||
          name === "footer" ||
          name === "email"
        )
          go({ name });
      } else go(panelOf(message.target));
    }
  }

  const marks = useMemo(
    () =>
      Object.fromEntries(
        state.changes.map((change) => [
          change.id,
          change.kind === "new" ? "還沒發布" : "改過，還沒發布",
        ]),
      ),
    [state.changes],
  );
  const editor: Editor = {
    store,
    state,
    files,
    page,
    lang,
    go,
    toast,
    ask: setQuestion,
    review: () => setOpen("review"),
  };
  const adding = panel && !panel.id && TITLES[panel.name][1];
  const list = panel && LISTS[panel.name];
  const safe = state.status === "saved" || state.status === "saving";
  const body: Record<PanelName, () => ReactNode> = {
    tracks: () => <TracksPanel />,
    track: () => <TrackPanel key={id} id={id ?? ""} />,
    "add-tracks": () => <AddTracksPanel />,
    videos: () => <VideosPanel />,
    video: () => <VideoPanel key={id} id={id} />,
    projects: () => <ProjectsPanel />,
    project: () => <ProjectPanel key={id} id={id} />,
    recognitions: () => <RecognitionsPanel />,
    recognition: () => <RecognitionPanel key={id} id={id} />,
    texts: () => <TextsPanel key={page} />,
    sections: () => <SectionsPanel />,
    history: () => <HistoryPanel />,
    prices: () => <BusinessPanel section="prices" />,
    days: () => <BusinessPanel section="days" />,
    footer: () => <BusinessPanel section="footer" />,
    email: () => <BusinessPanel section="email" />,
    more: () => <MorePanel />,
  };
  const inSongPanel = name === "tracks" || name === "track";
  const notice = (
    <div className="k-toast" role="status" data-on={note ? "" : undefined}>
      {note && (
        <>
          <p>{note.text}</p>
          {note.undo && (
            <button
              type="button"
              onClick={() => {
                const run = note.undo;
                setNote(null);
                run?.();
              }}
            >
              復原
            </button>
          )}
          <button
            type="button"
            className="k-ib"
            aria-label="關閉訊息"
            onClick={() => setNote(null)}
          >
            <Icon name="x" />
          </button>
        </>
      )}
    </div>
  );
  return (
    <EditorContext value={editor}>
      <div className="k-editor" data-open={panel ? "" : undefined}>
        <header className="k-bar">
          <h1>
            Kamel <small>後台</small>
          </h1>
          <Segments
            label="哪一頁"
            value={page}
            options={[
              ["home", PAGE_NAME.home],
              ["software", PAGE_NAME.software],
            ]}
            onChange={(next) => {
              setPage(next);
              go(null);
            }}
          />
          <Segments
            label="畫面大小"
            className="wide"
            value={device}
            options={[
              [
                "pc",
                <>
                  <Icon name="pc" />
                  電腦
                </>,
              ],
              [
                "phone",
                <>
                  <Icon name="phone" />
                  手機
                </>,
              ],
            ]}
            onChange={setDevice}
          />
          <Segments
            label="看哪個語言"
            value={lang}
            options={[
              ["zh", "中文"],
              ["en", "EN"],
            ]}
            onChange={setLang}
          />
          <i />
          <div className="k-acts">
            <span className="k-saved" data-status={state.status} role="status">
              {STATUS[state.status]}
            </span>
            <button
              type="button"
              className="k-btn dark"
              onClick={() => setOpen("find")}
            >
              <Icon name="find" />
              <span>我要…</span>
            </button>
            <button
              type="button"
              className="k-btn dark k-undo"
              aria-label="復原"
              disabled={!state.undo}
              title={state.undo ? `復原：${state.undo}` : undefined}
              onClick={undo}
            >
              <Icon name="undo" />
              <span>復原</span>
            </button>
            <button
              type="button"
              className="k-btn dark"
              onClick={() => setOpen("live")}
            >
              <Icon name="eye" />
              <span>看網站</span>
            </button>
            <ReviewButton />
            <Menu
              label="其他功能"
              className="k-ib light"
              items={[
                { label: "網頁上的字", run: () => go({ name: "texts" }) },
                {
                  label: "打開、關掉或移動區塊",
                  run: () => go({ name: "sections" }),
                },
                { label: "退回之前的版本", run: () => go({ name: "history" }) },
                "-",
                {
                  label: "價格",
                  run: () => go({ name: "prices" }),
                },
                { label: "製作天數", run: () => go({ name: "days" }) },
                { label: "頁尾連結", run: () => go({ name: "footer" }) },
                { label: "聯絡信箱", run: () => go({ name: "email" }) },
                "-",
                {
                  label: "其他設定與委託案件",
                  run: () => go({ name: "more" }),
                },
              ]}
            />
          </div>
        </header>
        {!safe && state.status !== "dirty" && state.status !== "conflict" && (
          <div className="k-alert" role="alert">
            {state.status === "expired" ? (
              <>
                <p>登入過期了。修改還在這一頁，不會不見。</p>
                <a
                  className="k-btn"
                  href="/studio/edit"
                  target="_blank"
                  rel="noreferrer"
                >
                  開新分頁登入
                </a>
              </>
            ) : state.status === "offline" ? (
              <p>連不上網站。修改還在這一頁，連上後會自動存好。</p>
            ) : (
              <p>有內容存不進去。請檢查剛改的地方，或按復原。</p>
            )}
            <button
              type="button"
              className="k-btn"
              onClick={() => void store.flush()}
            >
              再存一次
            </button>
          </div>
        )}
        <div className="k-work">
          <main aria-label="你的網站，可以點著改">
            <Stage
              page={page}
              lang={lang}
              device={device}
              site={state.site}
              analysis={state.analysis}
              marks={marks}
              target={target}
              onMessage={hear}
            />
          </main>
          {panel && (
            <aside
              className="k-drawer"
              ref={drawer}
              tabIndex={-1}
              aria-label={adding || TITLES[panel.name][0]}
            >
              <header className="k-head">
                {list && (
                  <button
                    type="button"
                    className="k-link"
                    onClick={() => go({ name: list[0] })}
                  >
                    <Icon name="back" />
                    {list[1]}
                  </button>
                )}
                <h2>{adding || TITLES[panel.name][0]}</h2>
                <button
                  type="button"
                  className="k-ib k-panel-undo"
                  aria-label={state.undo ? `復原：${state.undo}` : "復原"}
                  disabled={!state.undo}
                  onClick={undo}
                >
                  <Icon name="undo" />
                </button>
                <button
                  type="button"
                  className="k-ib"
                  aria-label="關閉，回到網頁"
                  onClick={() => go(null)}
                >
                  <Icon name="x" />
                </button>
              </header>
              {body[panel.name]()}
              {inSongPanel && notice}
            </aside>
          )}
        </div>
        {!inSongPanel && notice}
        {open === "review" && (
          <Review
            onClose={() => setOpen(null)}
            onLook={() => setOpen("draft")}
          />
        )}
        {open === "find" && (
          <Finder
            onClose={() => setOpen((now) => (now === "find" ? null : now))}
            onLook={() => setOpen("live")}
          />
        )}
        {(open === "live" || open === "draft") && (
          <Look
            page={page}
            lang={lang}
            draft={open === "draft"}
            onClose={() => setOpen(null)}
          />
        )}
        {state.status === "conflict" && <Conflicts />}
        {question && (
          <Dialog
            label={question.title}
            className="ask"
            onClose={() => setQuestion(null)}
          >
            <h2>{question.title}</h2>
            <p>{question.text}</p>
            <div className="k-pick">
              <button
                type="button"
                className="k-btn"
                onClick={() => setQuestion(null)}
              >
                先不要
              </button>
              <button
                type="button"
                className="k-btn main"
                onClick={() => {
                  setQuestion(null);
                  question.run();
                }}
              >
                {question.yes}
              </button>
            </div>
          </Dialog>
        )}
      </div>
    </EditorContext>
  );
}
