import type { DeckData } from "../../lib/deck/public.server";
import type { Locale } from "../../lib/i18n/locale";
import { commissionServicePath } from "../../lib/services/catalog";
import type { ServiceId } from "../../lib/services/service-id";
import { useMail } from "./business-mail";
import { useMark } from "./edit";
import { priceText } from "./price";
import { serviceLine } from "./search-fill";

const names = {
  vocal_mix: { zh: "人聲混音", en: "Vocal mixing" },
  full_mix: { zh: "完整歌曲混音", en: "Full song mixing" },
  simple_transition: { zh: "簡單銜接", en: "Simple transition" },
  edit_transition: { zh: "剪輯銜接", en: "Edited transition" },
};
export function services({ services, lang, fx }: DeckData) {
  return (Object.keys(names) as ServiceId[]).flatMap((id) => {
    const row = services.find((s) => s.commissionServiceId === id);
    return row
      ? [
          {
            ...row,
            turnaround:
              lang === "zh"
                ? row.turnaround.replace(/(\d)–(?=\d)/g, "$1～")
                : row.turnaround,
            id,
            label: names[id][lang],
            path: commissionServicePath(id),
            cost: priceText(lang, row.price?.amount ?? null, fx),
          },
        ]
      : [];
  });
}
function Cost({ cost, detail = false }: { cost: string; detail?: boolean }) {
  const [base, usd] = cost.split(" (");
  return (
    <>
      {detail && base.startsWith("From ") ? (
        <>
          <small>From </small>
          {base.slice(5)}
        </>
      ) : detail && base.endsWith(" 起") ? (
        <>
          {base.slice(0, -2)}
          <small> 起</small>
        </>
      ) : (
        base
      )}
      {usd && <small className="usd">{" (" + usd}</small>}
    </>
  );
}
export function Prices({ data }: { data: DeckData }) {
  const mark = useMark();
  const { lang, site } = data;
  const en = lang === "en";
  const items = services(data);
  return (
    <section
      className="services"
      id="services"
      {...mark("section:home:services")}
    >
      <h2 {...mark("text:home:services")}>
        {site.home.text.services?.[lang] || (en ? "Prices" : "價格")}
      </h2>
      <div id="spec">
        {(["mix", "transition"] as const).map((group) => {
          const rows = items.filter((s) => s.id.endsWith(group));
          if (!rows.length) return null;
          const label =
            group === "mix"
              ? en
                ? "Mixing"
                : "混音"
              : en
                ? "Song transitions"
                : "歌曲銜接";
          const min = rows.reduce((a, b) =>
            (a.price?.amount ?? Infinity) <= (b.price?.amount ?? Infinity)
              ? a
              : b,
          );
          return (
            <div className="srow" key={group} {...mark("link:prices")}>
              <h3>{label}</h3>
              <p className="price">
                <Cost cost={min.cost} />
              </p>
              {site.home.sections.contact !== false && (
                <a
                  className="cap"
                  href="#contact"
                  data-pick={group}
                  aria-label={(en ? "Book " : "委託") + label}
                >
                  <span>{en ? "Book" : "委託"}</span>
                </a>
              )}
              <ul className="kinds">
                {rows.map((s) => (
                  <li key={s.id}>
                    <a href={"/" + lang + s.path}>
                      <b>{s.label}</b>
                      <span {...mark("link:days")}>{s.turnaround}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
function Bank({
  items,
  path,
  lang,
}: {
  items: { label: string; path: string }[];
  path: string;
  lang: Locale;
}) {
  return items.length ? (
    <div className={"xbank count" + items.length}>
      <i className="cast" />
      <i className="lip" />
      <div className="chassis2 paint">
        {items.map((item) => (
          <a
            className="key"
            key={item.path}
            href={"/" + lang + item.path}
            aria-current={item.path === path ? "page" : undefined}
          >
            <span className="face">
              <b>{item.label}</b>
            </span>
          </a>
        ))}
      </div>
    </div>
  ) : null;
}
function Tape({ value }: { value: string }) {
  return (
    <div className="xtape">
      <b>{value}</b>
      <svg viewBox="0 0 92 44" aria-hidden="true">
        <rect x="1" y="1" width="90" height="42" rx="21" fill="#2B211B" />
        <g
          fill="none"
          stroke="#EFECE3"
          strokeWidth="5"
          strokeDasharray="5.5 4.97"
        >
          <circle cx="24" cy="22" r="10" />
          <circle cx="68" cy="22" r="10" />
        </g>
        <path d="M40 22h12" stroke="#7B6A5D" strokeWidth="3" />
      </svg>
    </div>
  );
}
export function Service({
  data,
  path,
  discount,
}: {
  data: DeckData;
  path: string;
  discount: number | null;
}) {
  const mail = useMail();
  const { lang } = data;
  const en = lang === "en";
  const items = services(data);
  const s = items.find((item) => item.path === path);
  if (!s) return null;
  return (
    <section className="pg">
      <Bank items={items} lang={lang} path={path} />
      <div className="xsvc">
        <div>
          <h1>{s.label}</h1>
          <p className="xsay">
            {serviceLine(data.site.home.text[`${s.id}_lead`]?.[lang], s) ??
              s.shortDescription}
          </p>
          <p className={s.price ? "xcost" : "xcost xask"}>
            <Cost cost={s.cost} detail />
          </p>
          <p className="xdays">{s.turnaround}</p>
          {discount !== null && discount > 0 && (
            <p className="xstu">
              {en
                ? "Students " +
                  discount / 100 +
                  "% off with proof of enrollment"
                : "學生優惠 " + discount / 100 + "%，需學生證明"}
            </p>
          )}
          <a
            className="key xbook"
            href={
              data.site.home.sections.contact === false
                ? "mailto:" + mail + "?subject=" + encodeURIComponent(s.label)
                : "/" + lang + "?service=" + s.id + "#contact"
            }
          >
            <span className="face">
              <b>{en ? "Book" : "委託"}</b>
            </span>
          </a>
        </div>
        {!!s.deliverables.length && (
          <section className="xshelf">
            <h2>{en ? "You get" : "交付"}</h2>
            <ul>
              {s.deliverables.map((v) => (
                <li key={v}>
                  <Tape value={v} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div className="xmore">
        {s.revisions && (
          <section>
            <h2>{en ? "Revisions" : "修改"}</h2>
            <p>{s.revisions}</p>
          </section>
        )}
        {!!s.requirements.length && (
          <section>
            <h2>{en ? "What to prepare" : "需要準備"}</h2>
            <ul>
              {s.requirements.map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
          </section>
        )}
        {!!s.process.length && (
          <section>
            <h2>{en ? "Steps" : "流程"}</h2>
            <ol>
              {s.process.map((v) => (
                <li key={v.title}>
                  <b>{v.title}</b> {v.body}
                </li>
              ))}
            </ol>
          </section>
        )}
        {!!s.faq.length && (
          <section>
            <h2>{en ? "Questions" : "常見問題"}</h2>
            <dl>
              {s.faq.map((v) => (
                <div key={v.question}>
                  <dt>{v.question}</dt>
                  <dd>{v.answer}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
    </section>
  );
}
export function legalLinks({
  terms,
  privacy,
  lang,
}: Pick<DeckData, "terms" | "privacy" | "lang">) {
  return [
    ...(terms
      ? [
          {
            label: lang === "en" ? "Terms of service" : "服務條款",
            path: "/terms",
          },
        ]
      : []),
    ...(privacy
      ? [{ label: lang === "en" ? "Privacy" : "隱私說明", path: "/privacy" }]
      : []),
  ];
}
export function Legal({ data, path }: { data: DeckData; path: string }) {
  const { lang } = data;
  const en = lang === "en",
    terms = path === "/terms";
  const docs = terms ? data.terms : data.privacy;
  return (
    <section className="pg">
      <Bank items={legalLinks(data)} path={path} lang={lang} />
      <div className="xlaw">
        <h1>
          {terms
            ? en
              ? "Terms of service"
              : "服務條款"
            : en
              ? "Privacy"
              : "隱私說明"}
        </h1>
        {docs ? (
          docs.map((doc) => (
            <article key={doc.documentId}>
              <h2>
                {services(data).find((s) => s.id === doc.serviceId)?.label}
              </h2>
              <p className="xeff">
                {en ? "Effective " : "生效日 "}
                {doc.effectiveFrom.slice(0, 10)}
              </p>
              <div className="xdoc">
                <div className="xtoc">
                  {doc.clauses.map((c) => (
                    <a key={c.key} href={"#" + doc.documentId + "-" + c.key}>
                      {c.title}
                    </a>
                  ))}
                </div>
                <div>
                  {doc.clauses.map((c) => (
                    <section key={c.key} id={doc.documentId + "-" + c.key}>
                      <h2>{c.title}</h2>
                      <p>{c.text}</p>
                    </section>
                  ))}
                </div>
              </div>
            </article>
          ))
        ) : (
          <div className="xblank">
            <div className="xshelf">
              <Tape value={en ? "Not published yet" : "尚未發布"} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
