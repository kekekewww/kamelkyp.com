import { useState } from "react";
import { Link } from "react-router";
import type { Site } from "../../lib/deck/schema";
import {
  changes,
  choose,
  emptySite,
  type PageName,
  unitValue,
} from "../../lib/deck/site";
import { unknownCodes, WIDE_BRACE } from "../deck/search-fill";
import { useEditor } from "./context";
import { describe } from "./describe";
import { Lines } from "./dialogs";
import { Bilingual, Icon, Switch } from "./ui";
import { SEARCH, SECTIONS, setText, shownText, TEXTS } from "./words";

/** All texts of the page shown, in both languages. */
export function TextsPanel() {
  const { state, page } = useEditor();
  const search = new Set(
    SEARCH[page].flatMap((group) => group.fields.map(([key]) => key)),
  );
  return (
    <div className="k-body">
      {Object.entries(TEXTS[page])
        .filter(([key]) => !search.has(key))
        .map(([key, { name }]) => (
          <TextPair key={key} name={name} field={key} />
        ))}
      <p className="k-hint">清空就會用原本的字。</p>
      {page === "software" && <Asks />}
      <section>
        <h3>搜尋介紹{page === "home" && "和服務頁開頭句"}</h3>
        {SEARCH[page].map(({ title, hint, codes, fields }) => (
          <div key={title}>
            <h4>{title}</h4>
            {hint && <p className="k-hint">{hint}</p>}
            {fields.map(([key, label]) => {
              const value = shownText(state.site, page, key);
              const wrong = (["zh", "en"] as const).flatMap((lang) =>
                unknownCodes(value[lang], codes).map(
                  (code) => `${lang === "zh" ? "中文" : "英文"}的 ${code}`,
                ),
              );
              const wide = wrong.some((line) => WIDE_BRACE.test(line));
              return (
                <div key={key}>
                  <TextPair name={`${title}${label}`} field={key} long />
                  {wrong.length > 0 && (
                    <p className="k-warn" role="alert">
                      不認得的代號：{wrong.join("、")}。
                      {wide &&
                        (codes.length
                          ? "大括號打成全形了，請改成半形 { }。"
                          : "這一格不能用代號，請拿掉大括號。")}
                      改好之前，網頁用原本的文字。
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </section>
    </div>
  );
}
function TextPair({
  field: key,
  name,
  long,
}: {
  field: string;
  name: string;
  long?: boolean;
}) {
  const { store, state, page } = useEditor();
  return (
    <Bilingual
      label={name}
      long={long}
      value={shownText(state.site, page, key)}
      onChange={(value) => {
        const now = shownText(state.site, page, key);
        for (const lang of ["zh", "en"] as const)
          if (value[lang] !== now[lang])
            store.edit(
              `改「${name}」`,
              (site) => setText(site, page, key, lang, value[lang]),
              `text:${page}:${key}`,
            );
      }}
    />
  );
}
/** Which project each kind of work points to. */
function Asks() {
  const { store, state } = useEditor();
  const { text, projects } = state.site.software;
  return (
    <section>
      <h3>接案的例子</h3>
      {(["web", "app", "mobile", "site"] as const).map((key) => {
        const name = shownText(state.site, "software", key).zh;
        return (
          <label className="k-field" key={key}>
            <span>{name}</span>
            <select
              value={text[`${key}Project`]?.zh ?? ""}
              onChange={(event) => {
                const id = event.target.value;
                store.edit(`改「${name}」的例子`, (site) => {
                  if (id)
                    site.software.text[`${key}Project`] = { zh: id, en: id };
                  else delete site.software.text[`${key}Project`];
                });
              }}
            >
              <option value="">不放</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title.zh}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </section>
  );
}

export function sectionOrder(site: Site, page: PageName) {
  const all = Object.keys(SECTIONS[page]);
  return [
    ...new Set([
      ...site[page].order.filter((key) => all.includes(key)),
      ...all,
    ]),
  ];
}
export function SectionsPanel() {
  const { store, state, page, toast } = useEditor();
  const order = sectionOrder(state.site, page);
  const move = (key: string, by: number) => {
    const next = [...order];
    const at = next.indexOf(key);
    next.splice(at, 1);
    next.splice(at + by, 0, key);
    store.edit(`移動「${SECTIONS[page][key]}」`, (site) => {
      site[page].order = next;
    });
  };
  return (
    <div className="k-body">
      <ul className="k-rows sections">
        {order.map((key, i) => {
          const name = SECTIONS[page][key];
          const on = state.site[page].sections[key] !== false;
          return (
            <li key={key}>
              <Switch
                checked={on}
                onChange={(next) => {
                  store.edit(`${next ? "打開" : "關掉"}「${name}」`, (site) => {
                    if (next) delete site[page].sections[key];
                    else site[page].sections[key] = false;
                  });
                  toast(
                    `「${name}」${next ? "打開" : "關掉"}了，發布後訪客才會看到。`,
                    () => {
                      store.undo();
                    },
                  );
                }}
              >
                {name}
              </Switch>
              <button
                type="button"
                className="k-ib up"
                aria-label={`「${name}」往上`}
                disabled={!i}
                onClick={() => move(key, -1)}
              >
                <Icon name="back" />
              </button>
              <button
                type="button"
                className="k-ib down"
                aria-label={`「${name}」往下`}
                disabled={i === order.length - 1}
                onClick={() => move(key, 1)}
              >
                <Icon name="back" />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="k-hint">沒有內容的區塊，網頁上會自動收起來。</p>
    </div>
  );
}

const when = (value: string) =>
  new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(`${value.replace(" ", "T")}Z`));
export function HistoryPanel() {
  const { store, state, toast, ask } = useEditor();
  const [open, setOpen] = useState<string | null>(null);
  const [old, setOld] = useState<Site | null>(null);
  const [loading, setLoading] = useState(false);
  async function look(id: string) {
    if (open === id) return setOpen(null);
    setOpen(id);
    setOld(null);
    setLoading(true);
    setOld(await store.version(id));
    setLoading(false);
  }
  const undo = () => {
    const label = store.undo();
    if (label) toast(`復原了：${label}。`);
  };
  function back(id: string, time: string) {
    const now = state.publishedId;
    ask({
      title: `讓訪客看 ${time} 的版本？`,
      text: "訪客看到的整個網頁會回到那時候。你現在的草稿不會變，關掉播放的歌也不會打開。價格、天數、頁尾連結和聯絡信箱不會跟著退回。",
      yes: "退回這一版",
      run: async () => {
        const error = await store.rollback(id);
        if (error) return toast(error);
        toast(`退回了，訪客看到的是 ${time} 的版本。`, async () => {
          if (now) toast((await store.rollback(now)) ?? "改回剛才的版本了。");
        });
      },
    });
  }
  return (
    <div className="k-body">
      {!state.versions.length && <p>還沒發布過。</p>}
      <ul className="k-versions">
        {state.versions.map((version, i) => {
          const time = when(version.published_at);
          const current = version.id === state.publishedId;
          const list =
            open === version.id && old
              ? changes(state.live ?? emptySite(), old)
              : [];
          return (
            <li key={version.id}>
              <button
                type="button"
                className="k-row"
                aria-expanded={open === version.id}
                onClick={() => look(version.id)}
              >
                <b>{time}</b>
                <small>
                  第 {state.versions.length - i} 次發布
                  {current && "，訪客現在看到的"}
                </small>
              </button>
              {!current && (
                <button
                  type="button"
                  className="k-btn"
                  disabled={state.busy}
                  onClick={() => back(version.id, time)}
                >
                  退回這一版
                </button>
              )}
              {open === version.id && (
                <div className="k-old">
                  {loading && <p role="status">讀取中…</p>}
                  {!loading && !old && <p>沒有讀到，請再試一次。</p>}
                  {old && !list.length && <p>和訪客現在看到的一樣。</p>}
                  {old &&
                    list.map((change) => {
                      const { what, title, lines } = describe(
                        change,
                        state.live,
                        old,
                      );
                      const value = unitValue(old, change.id);
                      return (
                        <div className="k-change" key={change.id}>
                          <small>{what}</small>
                          <b>{title}</b>
                          <Lines lines={lines} names={["現在", "那時候"]} />
                          {!change.id.startsWith("sort:") &&
                            value !== undefined && (
                              <button
                                type="button"
                                className="k-link"
                                onClick={() => {
                                  store.edit(`拿回「${title}」`, (site) => {
                                    Object.assign(
                                      site,
                                      choose(site, change.id, value),
                                    );
                                  });
                                  toast(
                                    `「${title}」拿回草稿了，發布後訪客才看得到。`,
                                    undo,
                                  );
                                }}
                              >
                                只拿回這一項
                              </button>
                            )}
                        </div>
                      );
                    })}
                  {old && (
                    <button
                      type="button"
                      className="k-link"
                      onClick={() => {
                        store.edit(`把 ${time} 的版本放進草稿`, (site) => {
                          Object.assign(site, structuredClone(old));
                        });
                        toast("整份放進草稿了，發布後訪客才看得到。", undo);
                      }}
                    >
                      整份放進草稿再改
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const MORE: [string, [string, string, string][]][] = [
  [
    "委託",
    [
      ["委託案件", "/studio/commissions", ""],
      ["服務條款和隱私說明", "/studio/services/terms", ""],
    ],
  ],
  [
    "其他設定",
    [
      ["交付內容和服務說明", "/studio/services", ""],
      ["上傳過的檔案", "/studio/media", ""],
      ["搜尋標題和分享圖", "/studio/settings/site", ""],
      ["原本的後台", "/studio/overview", "所有舊功能都在"],
    ],
  ],
];
export function MorePanel() {
  return (
    <div className="k-body">
      <p className="k-hint">
        在新分頁開啟，這裡的草稿會保留。各項設定分開儲存和發布。
      </p>
      {MORE.map(([title, links]) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul className="k-links">
            {links.map(([name, to, detail]) => (
              <li key={to}>
                <Link to={to} target="_blank" rel="noopener noreferrer">
                  <b>{name}</b>
                  {detail && <small>{detail}</small>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <a className="k-link" href="/cdn-cgi/access/logout">
        登出
      </a>
    </div>
  );
}
