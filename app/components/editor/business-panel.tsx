/**
 * Prices with working days, and footer links or the contact address, changed
 * beside the page. Each publishes on its own after a look at the difference;
 * until then what was typed stays in this tab and visitors see nothing of it.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  BUSINESS_SERVICES,
  type BusinessState,
  daysLabel,
  liveDays,
  parseAmount,
} from "../../lib/cms/business-panel";
import {
  dayFields,
  dayValues,
  type Reviewed,
  review,
  SECTION_NAME,
  type Section,
  setEdits,
  shownProcess,
  startingPrice,
  twd,
} from "./business-edits";
import { discard, load, useBusiness } from "./business-session";
import { BusinessNote, PublishBusiness } from "./dialogs";
import { Chip, Choice, Field } from "./ui";

/** Prices and days are one panel with two areas and two confirmations. */
const TOGETHER: Record<Section, readonly Section[]> = {
  prices: ["prices", "days"],
  days: ["prices", "days"],
  footer: ["footer"],
  email: ["email"],
};

export function BusinessPanel({ section }: { section: Section }) {
  const { state, edits, note, busy } = useBusiness(true);
  // The footer and the address share one place; the address bar picks first.
  const [tab, setTab] = useState({ from: section, section });
  if (tab.from !== section) setTab({ from: section, section });
  const shown = tab.from === section ? tab.section : section;
  const sections = TOGETHER[shown];
  // Arriving for the days: they start further down the same panel.
  const body = useRef<HTMLDivElement>(null);
  const ready = state !== null;
  useEffect(() => {
    const box = body.current;
    const days = box?.querySelector<HTMLElement>("[data-days]");
    // Only this list may move, never the editor around it.
    if (box && days && ready && section === "days")
      box.scrollTop = days.offsetTop - 16;
  }, [ready, section]);
  return (
    <>
      <div className="k-body k-biz" aria-busy={busy} ref={body}>
        {(shown === "footer" || shown === "email") && (
          <Choice
            label="改哪一個"
            value={shown}
            options={[
              ["footer", SECTION_NAME.footer],
              ["email", SECTION_NAME.email],
            ]}
            onChange={(next) => setTab({ from: section, section: next })}
          />
        )}
        {state ? (
          <BusinessFields
            section={shown}
            state={state}
            edits={edits}
            busy={busy}
          />
        ) : (
          !note && <p role="status">讀取中…</p>
        )}
      </div>
      {(!state || sections.length === 1) && (
        <footer className="k-foot">
          <SectionNote section={shown} />
          {state && (
            <SectionFoot
              section={shown}
              state={state}
              reviewed={review(shown, state, edits[shown])}
              busy={busy}
            />
          )}
        </footer>
      )}
    </>
  );
}

/** The last result about this section, and a way on after a problem. */
function SectionNote({ section }: { section: Section }) {
  const { note, busy } = useBusiness();
  return (
    <>
      <div role="status">
        <BusinessNote about={[section]} />
      </div>
      {note?.bad && (note.section ?? section) === section && !busy && (
        <button type="button" className="k-btn" onClick={() => void load()}>
          重新讀取
        </button>
      )}
    </>
  );
}

/** What visitors see of one section, and its own way out. */
export function SectionFoot({
  section,
  state,
  reviewed,
  busy = false,
}: {
  section: Section;
  state: BusinessState;
  reviewed: Reviewed;
  busy?: boolean;
}) {
  const name = SECTION_NAME[section];
  return (
    <div className="k-biz-acts">
      <Chip
        seen={
          !visible(section, state)
            ? "draft"
            : reviewed.changed
              ? "changed"
              : "live"
        }
      />
      {reviewed.changed && (
        <button
          type="button"
          className="k-btn"
          disabled={busy}
          aria-label={`${name}不改了`}
          onClick={() => discard(section)}
        >
          不改了
        </button>
      )}
      <PublishBusiness section={section} label={`${name}：看差異並發布`}>
        看差異並發布
      </PublishBusiness>
    </div>
  );
}

type Fields = {
  state: BusinessState;
  edits: Record<string, string>;
  reviewed: Reviewed;
  busy: boolean;
  change: (fields: Record<string, string>) => void;
};
export function BusinessFields({
  section,
  state,
  edits,
  busy = false,
}: {
  section: Section;
  state: BusinessState;
  edits: Record<Section, Record<string, string>>;
  busy?: boolean;
}) {
  const fields = (name: Section): Fields => ({
    state,
    edits: edits[name],
    reviewed: review(name, state, edits[name]),
    busy,
    change: (next) => setEdits(name, { ...edits[name], ...next }),
  });
  return (
    <fieldset disabled={busy} className="k-biz-fields">
      <legend className="k-sr">
        {TOGETHER[section].map((name) => SECTION_NAME[name]).join("和")}
      </legend>
      {section === "footer" ? (
        <Links {...fields("footer")} />
      ) : section === "email" ? (
        <Email {...fields("email")} />
      ) : (
        <Services prices={fields("prices")} days={fields("days")} />
      )}
    </fieldset>
  );
}

/** False while visitors see nothing of this section. */
function visible(section: Section, state: BusinessState) {
  if (section === "prices") return state.prices.some((row) => row.visible);
  if (section === "days") return state.days.some((row) => row.visible);
  if (section === "footer")
    return state.footer.groupShown && state.footer.links.some((l) => l.shown);
  return true;
}
function Notes({ notes }: { notes: string[] }) {
  return notes.map((note) => (
    <p className="k-warn" key={note}>
      {note}
    </p>
  ));
}
const HIDDEN = "這個服務沒上架，訪客看不到。";

type Service = (typeof BUSINESS_SERVICES)[number]["services"][number];
/** Prices above, days below: two areas, each published by itself. */
function Services({ prices, days }: { prices: Fields; days: Fields }) {
  const { state } = prices;
  const process = shownProcess(state, days.edits);
  return (
    <>
      <Area section="prices" title="價格" fields={prices}>
        {BUSINESS_SERVICES.map((group) => {
          const start = startingPrice(state, group.services, prices.edits);
          return (
            <div key={group.title}>
              <h4>{group.title}</h4>
              {group.services.map((service) => (
                <Price key={service[0]} service={service} {...prices} />
              ))}
              <p className="k-hint">
                {start === null
                  ? "這一組都沒上架，首頁不會顯示。"
                  : `首頁的「${group.title}」取這組最低的，會寫 ${twd(start)} 起。`}
              </p>
            </div>
          );
        })}
        <p>
          <a className="k-link" href="/studio/services/pricing">
            加收、優惠和預約改價
          </a>
        </p>
      </Area>
      <Area section="days" title="要幾個工作日" fields={days}>
        {BUSINESS_SERVICES.map((group) => (
          <div key={group.title}>
            <h4>{group.title}</h4>
            {group.services.map((service) => (
              <Days key={service[0]} service={service} {...days} />
            ))}
          </div>
        ))}
        <p role="status">
          {process
            ? `流程會自動寫 ${daysLabel(process)}。`
            : "四個服務都上架、也都填好天數，流程才會寫天數。"}
        </p>
      </Area>
    </>
  );
}
function Area({
  section,
  title,
  fields: { state, reviewed, busy },
  children,
}: {
  section: Section;
  title: string;
  fields: Fields;
  children: ReactNode;
}) {
  return (
    <section
      className="k-biz-area"
      aria-label={title}
      data-days={section === "days" ? "" : undefined}
    >
      <h3>{title}</h3>
      {children}
      <Notes notes={reviewed.notes} />
      <SectionNote section={section} />
      <SectionFoot
        section={section}
        state={state}
        reviewed={reviewed}
        busy={busy}
      />
    </section>
  );
}
function Price({
  service: [id, name],
  state,
  edits,
  reviewed,
  change,
}: Fields & { service: Service }) {
  const price = state.prices.find((item) => item.serviceId === id);
  if (!price) return null;
  const now = price.active?.values.baseTwd;
  const value = edits[id] ?? now?.toLocaleString("en-US") ?? "";
  const next = parseAmount(value);
  const problem = reviewed.problems[id];
  return (
    <div className="k-biz-item">
      <label className="k-biz-row">
        <b>{name}</b>
        <span className="k-biz-money">
          NT$
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={`${name}的起價，新台幣`}
            aria-invalid={problem ? true : undefined}
            disabled={!price.active}
            value={value}
            onChange={(event) => change({ [id]: event.target.value })}
            onBlur={() => {
              if (id in edits && next)
                change({ [id]: next.toLocaleString("en-US") });
            }}
          />
          起
        </span>
      </label>
      {problem ? (
        <p className="k-warn">{problem}</p>
      ) : (
        now !== undefined &&
        next !== null &&
        next !== now && (
          <p className="k-hint">
            訪客現在看到 {twd(now)}，{next > now ? "貴了" : "便宜了"}{" "}
            {twd(Math.abs(next - now))}
          </p>
        )
      )}
      {!price.active && (
        <p className="k-hint">還沒有價格，請到原本的價格頁設定。</p>
      )}
      {!price.visible && <p className="k-hint">{HIDDEN}</p>}
    </div>
  );
}
function Days({
  service: [id, name],
  state,
  edits,
  reviewed,
  change,
}: Fields & { service: Service }) {
  const row = state.days.find((item) => item.serviceId === id);
  if (!row) return null;
  const [from, to] = dayFields(id);
  const values = dayValues(state, id, edits);
  const problem = reviewed.problems[id];
  const live = liveDays(row.text);
  return (
    <div className="k-biz-item">
      <div className="k-biz-row">
        <b>{name}</b>
        <span className="k-biz-days">
          {(["最短", "最長"] as const).map((end, i) => (
            <span key={end}>
              {i === 1 && <i aria-hidden="true">～</i>}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                aria-label={`${name}${end}幾個工作日`}
                aria-invalid={problem ? true : undefined}
                disabled={!row.visible}
                value={values[i]}
                onChange={(event) =>
                  change({
                    [from]: i === 0 ? event.target.value : values[0],
                    [to]: i === 1 ? event.target.value : values[1],
                  })
                }
              />
            </span>
          ))}
        </span>
      </div>
      {problem && <p className="k-warn">{problem}</p>}
      {live
        ? !problem &&
          values.join() !== live.join() && (
            <p className="k-hint">訪客現在看到 {daysLabel(live)}</p>
          )
        : row.text.zh && (
            <p className="k-hint">現在寫的是「{row.text.zh}」。</p>
          )}
      {!row.visible && (
        <p className="k-hint">
          {HIDDEN}
          <a href={`/studio/services/${encodeURIComponent(row.id)}`}>
            先去上架
          </a>
        </p>
      )}
    </div>
  );
}

function Links({ state, edits, reviewed, change }: Fields) {
  const { links, groupShown } = state.footer;
  return (
    <>
      {!groupShown && (
        <p className="k-warn">
          頁尾的社群連結整組關著，訪客一個都看不到。{" "}
          <a href="/studio/settings/footer">去打開</a>
        </p>
      )}
      {links.map((link) => {
        const value = edits[link.key] ?? (link.shown ? link.url : "");
        return (
          <div key={link.key}>
            <Field
              label={link.label}
              warn={reviewed.problems[link.key]}
              hint={value.trim() ? undefined : "空白，頁尾不顯示這一個。"}
            >
              <input
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://"
                aria-invalid={reviewed.problems[link.key] ? true : undefined}
                value={value}
                onChange={(event) => change({ [link.key]: event.target.value })}
              />
            </Field>
            {link.url && !value.trim() && (
              <button
                type="button"
                className="k-link"
                onClick={() => change({ [link.key]: link.url })}
              >
                放回 {link.url}
              </button>
            )}
          </div>
        );
      })}
      <p className="k-hint">
        音樂首頁和開發頁的頁尾一樣。清空並發布，那一個就不顯示。
      </p>
    </>
  );
}

function Email({ state, edits, reviewed, change }: Fields) {
  return (
    <>
      <Field
        label="客人寫信到這裡"
        warn={reviewed.problems.email}
        hint="音樂首頁和開發頁都用這個信箱。"
      >
        <input
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={reviewed.problems.email ? true : undefined}
          value={edits.email ?? state.email.live}
          onChange={(event) => change({ email: event.target.value })}
        />
      </Field>
      {reviewed.lines.length > 0 && (
        <p className="k-hint">訪客現在看到 {state.email.live}</p>
      )}
      <Notes notes={reviewed.notes} />
    </>
  );
}
