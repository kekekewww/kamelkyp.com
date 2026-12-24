import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  choose,
  emptySite,
  type PageName,
  unitValue,
} from "../../lib/deck/site";
import type { Locale } from "../../lib/i18n/locale";
import {
  pendingSections,
  review as reviewBusiness,
  SECTION_NAME,
  type Section,
} from "./business-edits";
import {
  confirmation,
  discard,
  load as loadBusiness,
  publish as publishBusiness,
  useBusiness,
} from "./business-session";
import { usePendingBusiness } from "./business-status";
import { type Panel, useEditor } from "./context";
import { describe, isItem, type Line, panelOf } from "./describe";
import { Stage } from "./stage";
import { Icon, Segments } from "./ui";
import { PAGE_NAME } from "./words";

export function Dialog({
  label,
  className,
  onClose,
  locked = false,
  children,
}: {
  label: string;
  className: string;
  onClose: () => void;
  /** Stays open until one of its buttons ends it. */
  locked?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => from?.focus?.();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a native dialog
    <dialog
      ref={ref}
      className={`k-dialog ${className}`}
      aria-label={label}
      // React also passes on these events from a dialog opened inside this one.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        if (locked && event.target === event.currentTarget)
          event.preventDefault();
      }}
      onClick={(event) => {
        if (!locked && event.target === ref.current) ref.current?.close();
      }}
    >
      {children}
    </dialog>
  );
}
export function Head({
  title,
  onClose,
}: {
  title: string;
  onClose: () => void;
}) {
  return (
    <header className="k-head">
      <h2>{title}</h2>
      <button
        type="button"
        className="k-ib"
        aria-label="關閉"
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </header>
  );
}
export function Lines({
  lines,
  names = ["現在", "改成"],
}: {
  lines: Line[];
  names?: [string, string];
}) {
  return lines.map(([label, from, to]) => (
    <dl className="k-lines" key={label}>
      <dt>{label}</dt>
      <dd>
        <span>{names[0]}</span>
        <del>{from}</del>
      </dd>
      <dd>
        <span>{names[1]}</span>
        <ins>{to}</ins>
      </dd>
    </dl>
  ));
}

const ASK: Record<Section, [title: string, yes: string, text: string]> = {
  prices: [
    "發布新的價格？",
    "確認改價",
    "按下去就生效，英文版會一起改。已經送出的案件照當時的價格，不會變。",
  ],
  days: ["發布新的天數？", "發布天數", "按下去訪客就會看到，英文版會一起改。"],
  footer: [
    "發布頁尾連結？",
    "發布連結",
    "按下去訪客就會看到，音樂首頁和開發頁的頁尾一起改。",
  ],
  email: ["換成新的信箱？", "發布信箱", "按下去客人就會寫到新的信箱。"],
};
/** Opens the last look at one section. Only that section goes out. */
export function PublishBusiness({
  section,
  className = "k-btn main",
  label,
  children,
}: {
  section: Section;
  className?: string;
  /** Its full name where several look the same. */
  label?: string;
  children?: ReactNode;
}) {
  const { state, edits, busy } = useBusiness();
  const [asking, setAsking] = useState<string | null>(null);
  const current = confirmation(section);
  if (asking !== null && asking !== current) setAsking(null);
  const reviewed = state && reviewBusiness(section, state, edits[section]);
  const [title, yes, text] = ASK[section];
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={busy ? undefined : label}
        disabled={busy || !reviewed?.body}
        onClick={() => setAsking(current)}
      >
        {busy ? "處理中…" : (children ?? yes)}
      </button>
      {asking === current && reviewed?.body && (
        <Dialog label={title} className="ask" onClose={() => setAsking(null)}>
          <h2>{title}</h2>
          <Lines lines={reviewed.lines} />
          {reviewed.notes.map((note) => (
            <p className="k-warn" key={note}>
              {note}
            </p>
          ))}
          <p>{text}只發布這一區，其他還沒發布的修改不會一起出去。</p>
          <div className="k-pick">
            <button
              type="button"
              className="k-btn"
              onClick={() => setAsking(null)}
            >
              先不要
            </button>
            <button
              type="button"
              className="k-btn main"
              onClick={() => {
                setAsking(null);
                void publishBusiness(section, asking);
              }}
            >
              {yes}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
/** What the last read or publish came to. */
export function BusinessNote({ about }: { about?: readonly Section[] }) {
  const { note, conflicts, state, edits } = useBusiness();
  const visible =
    note && (!about || !note.section || about.includes(note.section))
      ? note
      : null;
  const changed = pendingSections(state, edits).filter(
    (section) =>
      conflicts[section] &&
      (!about || about.includes(section)) &&
      !(visible?.conflict && visible.section === section),
  );
  return (
    <>
      {changed.length > 0 && (
        <p className="k-warn">
          {changed.map((section) => SECTION_NAME[section]).join("、")}
          剛在別的地方改過。你填的還在，請重新看差異並確認發布。
        </p>
      )}
      {visible &&
        (visible.bad ||
          !visible.section ||
          !changed.includes(visible.section)) && (
          <p className={visible.bad ? "k-warn" : undefined}>
            {visible.text}
            {visible.expired && (
              <>
                {" "}
                <a href="/studio/edit" target="_blank" rel="noreferrer">
                  開新分頁登入
                </a>
              </>
            )}
          </p>
        )}
    </>
  );
}
/** Prices, days, links and email in the overview: listed, published one by one. */
export function PendingBusiness({ onEdit }: { onEdit: (to: Section) => void }) {
  const { state, edits, note, busy } = useBusiness();
  const pending = pendingSections(state, edits);
  return (
    <>
      <div role="status">
        <BusinessNote />
      </div>
      {note?.bad && !busy && (
        <button
          type="button"
          className="k-btn"
          onClick={() => void loadBusiness()}
        >
          重新讀取
        </button>
      )}
      {pending.length > 0 && (
        <section>
          <h3>價格、天數、頁尾和信箱</h3>
          <p className="k-hint">
            訪客現在看到的還是舊的。這裡每一區各自確認發布，不會跟網頁的修改一起出去。
          </p>
          {pending.map((section) => {
            const reviewed =
              state && reviewBusiness(section, state, edits[section]);
            return (
              <div className="k-change" key={section}>
                <small>訪客看到舊版</small>
                <b>{SECTION_NAME[section]}</b>
                {reviewed ? (
                  <Lines lines={reviewed.lines} />
                ) : (
                  <p>{busy ? "讀取中…" : "還沒讀到訪客現在看到的內容。"}</p>
                )}
                {reviewed && Object.keys(reviewed.problems).length > 0 && (
                  <p className="k-warn">還有欄位沒填好，先不能發布。</p>
                )}
                <div className="k-pick">
                  <button
                    type="button"
                    className="k-link"
                    onClick={() => onEdit(section)}
                  >
                    再改
                  </button>
                  <button
                    type="button"
                    className="k-link"
                    disabled={busy}
                    onClick={() => discard(section)}
                  >
                    不要這個修改
                  </button>
                  <PublishBusiness section={section} className="k-btn" />
                </div>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

/**
 * Everything unpublished. The ticked page changes go out together or not at
 * all; prices, days, links and email are listed and published one by one.
 */
export function Review({
  onClose,
  onLook,
}: {
  onClose: () => void;
  onLook: () => void;
}) {
  const { store, state, go, toast } = useEditor();
  const pending = usePendingBusiness();
  const [off, setOff] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ready = state.changes.filter(
    (change) => !state.incomplete.includes(change.id),
  );
  const chosen = ready.filter((change) => !off.includes(change.id));
  const open = (id: string) => {
    onClose();
    go(panelOf(id));
  };
  async function publish() {
    const back = state.publishedId;
    const count = chosen.length;
    setError(null);
    const failed = await store.publish(chosen.map((change) => change.id));
    if (failed) return setError(failed);
    onClose();
    toast(
      `${count} 項發布了，訪客看得到。${
        pending.length ? `${pending.join("、")}還沒發布，要另外確認。` : ""
      }`,
      back
        ? async () => {
            const problem = await store.rollback(back);
            toast(problem ?? "退回了，訪客看到的是上一版。修改還在草稿裡。");
          }
        : undefined,
    );
  }
  return (
    <Dialog label="還沒發布的修改" className="side" onClose={onClose}>
      <Head title="這些還沒發布" onClose={onClose} />
      <div className="k-body">
        {state.changes.length + state.incomplete.length + pending.length ===
          0 && <p>沒有要發布的，訪客看到的就是最新版。</p>}
        {state.incomplete.map((id) => {
          const value = unitValue(state.site, id) as
            | { title?: { zh: string } }
            | undefined;
          return (
            <div className="k-change" key={`missing-${id}`}>
              <div>
                <b>{value?.title?.zh || "沒有名稱"}</b>
                <p className="k-warn">還有欄位沒填好，先不能發布。</p>
                <button
                  type="button"
                  className="k-link"
                  onClick={() => open(id)}
                >
                  去補
                </button>
              </div>
            </div>
          );
        })}
        {(["home", "software"] as const).map((page) => {
          const list = ready.filter((change) => change.page === page);
          if (!list.length) return null;
          return (
            <section key={page}>
              <h3>{PAGE_NAME[page]}</h3>
              {list.map((change) => {
                const { what, title, lines } = describe(
                  change,
                  state.live,
                  state.site,
                );
                return (
                  <div className="k-change" key={change.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!off.includes(change.id)}
                        onChange={(event) =>
                          setOff(
                            event.target.checked
                              ? off.filter((id) => id !== change.id)
                              : [...off, change.id],
                          )
                        }
                      />
                      <span>
                        <small>{what}</small>
                        <b>{title}</b>
                      </span>
                    </label>
                    <div>
                      <Lines lines={lines} />
                      <button
                        type="button"
                        className="k-link"
                        onClick={() => open(change.id)}
                      >
                        再改
                      </button>
                      {!change.id.startsWith("sort:") && (
                        <button
                          type="button"
                          className="k-link"
                          onClick={() => {
                            store.edit(`不要改「${title}」`, (site) => {
                              const old = state.live ?? emptySite();
                              const value = unitValue(old, change.id);
                              Object.assign(
                                site,
                                // A new item is taken off the page, not erased.
                                value === undefined && isItem(change.id)
                                  ? choose(site, change.id, {
                                      ...(unitValue(site, change.id) as object),
                                      listed: false,
                                    })
                                  : choose(site, change.id, value),
                              );
                            });
                          }}
                        >
                          {change.kind === "new" && isItem(change.id)
                            ? "先不要放"
                            : "不要這個修改"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          );
        })}
        <PendingBusiness
          onEdit={(name) => {
            onClose();
            go({ name });
          }}
        />
      </div>
      <footer className="k-foot">
        {error && (
          <p className="k-warn" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="k-btn" onClick={onLook}>
          先預覽
        </button>
        {(ready.length > 0 || pending.length === 0) && (
          <button
            type="button"
            className="k-btn main grow"
            disabled={!chosen.length || state.busy}
            onClick={publish}
          >
            {state.busy
              ? "發布中…"
              : chosen.length
                ? `發布${pending.length ? "網頁的" : ""} ${chosen.length} 項`
                : "沒有勾選"}
          </button>
        )}
      </footer>
    </Dialog>
  );
}

/** The page without tools: as it is for visitors, or as it will be. */
export function Look({
  page: first,
  lang: firstLang,
  draft,
  onClose,
}: {
  page: PageName;
  lang: Locale;
  draft: boolean;
  onClose: () => void;
}) {
  const { state } = useEditor();
  const pending = usePendingBusiness();
  const [which, setWhich] = useState<"live" | "draft">(
    draft ? "draft" : "live",
  );
  const [page, setPage] = useState(first);
  const [lang, setLang] = useState(firstLang);
  const [device, setDevice] = useState<"pc" | "phone">("pc");
  const site = useMemo(
    () => (which === "draft" ? state.site : (state.live ?? emptySite())),
    [which, state.site, state.live],
  );
  return (
    <Dialog label="看網站" className="full" onClose={onClose}>
      <header className="k-bar">
        <Segments
          label="看哪一版"
          value={which}
          options={[
            ["live", "訪客現在看到的"],
            ["draft", "發布後會變成"],
          ]}
          onChange={setWhich}
        />
        <Segments
          label="哪一頁"
          value={page}
          options={[
            ["home", "音樂首頁"],
            ["software", "開發頁"],
          ]}
          onChange={setPage}
        />
        <Segments
          label="語言"
          value={lang}
          options={[
            ["zh", "中文"],
            ["en", "EN"],
          ]}
          onChange={setLang}
        />
        <span className="wide">
          <Segments
            label="畫面大小"
            value={device}
            options={[
              ["pc", "電腦"],
              ["phone", "手機"],
            ]}
            onChange={setDevice}
          />
        </span>
        <i />
        <button type="button" className="k-btn dark" onClick={onClose}>
          關閉
        </button>
      </header>
      {which === "live" && !state.live && (
        <p className="k-note">還沒發布過，訪客現在看到的是原本的網站。</p>
      )}
      {which === "draft" && pending.length > 0 && (
        <p className="k-note">
          包含還沒發布的{pending.join("、")}，要各自確認發布後訪客才看得到。
        </p>
      )}
      <Stage
        view
        business={which === "draft"}
        page={page}
        lang={lang}
        device={device}
        site={site}
        analysis={state.analysis}
        onMessage={(message) => {
          if (message.type === "goto") setPage(message.page);
        }}
      />
    </Dialog>
  );
}

/** Two tabs changed the same thing. Nothing is saved until this is answered. */
export function Conflicts() {
  const { store, state } = useEditor();
  const theirs = useMemo(
    () =>
      state.conflicts.reduce(
        (site, conflict) => choose(site, conflict.id, conflict.theirs),
        state.site,
      ),
    [state.conflicts, state.site],
  );
  return (
    <Dialog
      label="兩個分頁改了同一個地方"
      className="ask"
      locked
      onClose={() => {}}
    >
      <h2>另一個分頁也改了這裡</h2>
      <p>其他修改已經合在一起。這幾處請選要留哪一個。</p>
      {state.conflicts.map((conflict) => {
        const [kind, page] = conflict.id.split(":");
        const change = {
          id: conflict.id,
          page:
            kind === "text" || kind === "show" || kind === "layout"
              ? (page as PageName)
              : ("home" as const),
          kind: "changed" as const,
        };
        const { title, lines } = describe(change, theirs, state.site);
        return (
          <div className="k-change" key={conflict.id}>
            <b>{title || "這一項"}</b>
            {conflict.mine === undefined || conflict.theirs === undefined ? (
              <p>
                {conflict.mine === undefined
                  ? "這裡把它拿掉了，另一個分頁改了它。"
                  : "另一個分頁把它拿掉了，這裡改了它。"}
              </p>
            ) : (
              <Lines lines={lines} names={["另一個分頁", "這裡"]} />
            )}
            <div className="k-pick">
              <button
                type="button"
                className="k-btn"
                onClick={() => store.settle(conflict.id, "mine")}
              >
                用這裡的
              </button>
              <button
                type="button"
                className="k-btn"
                onClick={() => store.settle(conflict.id, "theirs")}
              >
                用另一個分頁的
              </button>
            </div>
          </div>
        );
      })}
    </Dialog>
  );
}

const TASKS: [string, Panel | "review" | "look", string][] = [
  ["選哪些歌可以播", { name: "tracks" }, "播放 機器 關掉 試聽"],
  ["加新歌", { name: "add-tracks" }, "上傳 音檔 作品 新增 youtube 原創"],
  ["換歌的順序", { name: "tracks" }, "排序 排列 前面"],
  ["替歌加上處理前的聲音", { name: "tracks" }, "混音前 比較 切換"],
  ["下架一首歌", { name: "tracks" }, "刪除 隱藏 移除 拿掉"],
  ["加幕後影片", { name: "video" }, "ig instagram 連結 新增 過程"],
  ["換影片的順序", { name: "videos" }, "排序"],
  ["改網頁上的字", { name: "texts" }, "文字 標題 文案 流程"],
  ["關掉或移動一個區塊", { name: "sections" }, "版面 順序 隱藏 打開"],
  ["加開發作品", { name: "project" }, "軟體 程式 app 新增"],
  ["換主打、排開發作品", { name: "projects" }, "排序 下架"],
  ["加得獎、發表或報導", { name: "recognition" }, "獎項 比賽 論文 演講 新聞"],
  ["改價格", { name: "prices" }, "費用 多少錢 服務 報價"],
  ["改製作天數", { name: "days" }, "幾天 時間 工作日 天數"],
  ["改聯絡信箱", { name: "email" }, "email 郵件"],
  ["改交付內容和服務說明", { name: "more" }, "服務"],
  ["改頁尾連結", { name: "footer" }, "instagram youtube 社群"],
  ["看委託案件和條款", { name: "more" }, "客人 隱私 規則"],
  ["退回上一版", { name: "history" }, "復原 版本 歷史 還原"],
  ["看還沒發布的", "review", "發布 草稿"],
  ["看訪客看到的網站", "look", "預覽"],
];
/** "I want to…": finds a task, a song or any other item by its name. */
export function Finder({
  onClose,
  onLook,
}: {
  onClose: () => void;
  onLook: () => void;
}) {
  const { state, go, review } = useEditor();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const { home, software } = state.site;
  const items = q
    ? (
        [
          ["track", "歌", home.tracks],
          ["video", "影片", home.videos],
          ["project", "開發作品", software.projects],
          ["recognition", "得獎與發表", software.recognitions],
        ] as const
      ).flatMap(([name, noun, list]) =>
        list
          .filter((row) =>
            `${row.title.zh} ${row.title.en}`.toLowerCase().includes(q),
          )
          .map((row) => ({
            key: row.id,
            label: row.title.zh,
            detail: noun,
            to: { name, id: row.id } as Panel,
          })),
      )
    : [];
  const tasks = TASKS.filter(([label, , more]) =>
    `${label} ${more}`.toLowerCase().includes(q),
  ).map(([label, to]) => ({ key: label, label, detail: "", to }));
  const found = [...items.slice(0, 12), ...tasks];
  const pick = (to: Panel | "review" | "look") => {
    onClose();
    if (to === "review") review();
    else if (to === "look") onLook();
    else go(to);
  };
  return (
    <Dialog label="我要做什麼" className="find" onClose={onClose}>
      <header className="k-head">
        <input
          type="search"
          autoFocus
          aria-label="我要做什麼"
          placeholder="加歌、改價格，或輸入歌名"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing &&
              found[0]
            )
              pick(found[0].to);
          }}
        />
        <button
          type="button"
          className="k-ib"
          aria-label="關閉"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </header>
      <ul className="k-found">
        {found.map((row) => (
          <li key={row.key}>
            <button type="button" onClick={() => pick(row.to)}>
              {row.label}
              {row.detail && <small>{row.detail}</small>}
            </button>
          </li>
        ))}
        {!found.length && <li className="k-hint">找不到，換個說法試試。</li>}
      </ul>
    </Dialog>
  );
}
