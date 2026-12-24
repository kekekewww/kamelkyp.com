import { useState } from "react";
import { acceptAttribute } from "../../lib/cms/media/signatures";
import { type Site, SiteSchema } from "../../lib/deck/schema";
import { emptySite } from "../../lib/deck/site";
import { useEditor } from "./context";
import { AddressInput, addressWarn, fallback, StoredAddress } from "./projects";
import {
  Bilingual,
  Chip,
  Choice,
  Field,
  Icon,
  ItemFoot,
  ItemList,
  newId,
  useItem,
} from "./ui";
import { FileSlot, useKept } from "./videos";

type Recognition = Site["software"]["recognitions"][number];
type Kind = Recognition["kind"];

const KINDS = [
  ["award", "得獎"],
  ["publication", "發表"],
  ["press", "報導"],
] as const;
const NAMES: Record<Kind, string> = {
  award: "獎項名稱",
  publication: "活動名稱",
  press: "媒體名稱",
};
type Text = { zh: string; en: string };
const trimmed = (text: Text | undefined): Text => ({
  zh: text?.zh.trim() ?? "",
  en: text?.en.trim() ?? "",
});
/** A rank as it is saved: no outer spaces, nothing at all when blank. */
export function storedRank(value: Text) {
  const rank = trimmed(value);
  return rank.zh || rank.en ? rank : undefined;
}
/** What the fields show: the typed text, spaces too, while it still matches. */
export function shownRank(typed: Text | null, stored: Text | undefined): Text {
  const [a, b] = [trimmed(typed ?? undefined), trimmed(stored)];
  return typed && a.zh === b.zh && a.en === b.en
    ? typed
    : (stored ?? { zh: "", en: "" });
}
/** For an award's rank and work, which the English page takes from Chinese. */
export const languageHint = (text: Text) =>
  !text.zh.trim() && text.en.trim()
    ? "中文還沒填，中文頁看不到。請補中文。"
    : "英文沒填會用中文。";
/** One stored text. An award's is on the page as typed, line breaks included. */
const about = (kind: Kind, value: Text) =>
  kind === "award"
    ? {
        label: "作品名稱或說明",
        long: true,
        hint: `訪客直接看得到。${languageHint(value)}`,
      }
    : { label: "說明（地點、名次或種類）" };
const DATE =
  /^(\d{4})(?:\s*(?:[-/.]|年)\s*(\d{1,2})(?:\s*(?:[-/.]|月)\s*(\d{1,2})\s*日?|\s*月)?|\s*年)?$/;

/** What was typed, as the stored form, or why it cannot be stored. */
function readDate(text: string): { date: string } | { warn: string } {
  const typed = text.normalize("NFKC").trim();
  if (!typed) return { warn: "日期要填。" };
  const match = DATE.exec(typed);
  if (!match) return { warn: "看不懂這個日期，請寫成 2026-08-15。" };
  const [, year, month, day] = match;
  if (!month) return { date: year };
  const m = Number(month);
  if (m < 1 || m > 12) return { warn: `沒有 ${m} 月。` };
  const stem = `${year}-${String(m).padStart(2, "0")}`;
  if (!day) return { date: stem };
  const d = Number(day);
  // Day 0 of the next month is the last day of this one.
  const last = new Date(Date.UTC(Number(year), m, 0)).getUTCDate();
  if (d < 1 || d > last) return { warn: `${year} 年 ${m} 月沒有 ${d} 日。` };
  return { date: `${stem}-${String(d).padStart(2, "0")}` };
}
function spoken(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${y} 年${m ? ` ${m} 月` : ""}${d ? ` ${d} 日` : ""}`;
}

function DateInput({
  value,
  onChange,
  onBlur,
  untouched = false,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** An empty new form is not an error yet. */
  untouched?: boolean;
}) {
  const read = readDate(value);
  const warn = "warn" in read && !(untouched && !value) ? read.warn : undefined;
  return (
    <Field
      label="日期"
      warn={warn}
      hint={"date" in read ? `記成 ${spoken(read.date)}` : "年、年月或年月日"}
    >
      <input
        autoComplete="off"
        placeholder="2026-08-15"
        value={value}
        aria-invalid={!!warn || undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    </Field>
  );
}

/** The optional small picture of one award. */
function Cover({
  slot,
  coverId,
  onChange,
}: {
  slot: string;
  coverId: string | undefined;
  onChange: (coverId: string | undefined) => void;
}) {
  const { files } = useEditor();
  return (
    <FileSlot
      slot={`${slot}:cover`}
      title="小圖"
      note={coverId ? "" : "可以不放"}
      has={!!coverId}
      accept={acceptAttribute("image")}
      send={files.picture}
      done={({ id }) => onChange(id)}
      remove={() => onChange(undefined)}
    >
      {coverId && (
        <img
          className="k-m-thumb"
          src={`/api/studio/deck/picture/${encodeURIComponent(coverId)}`}
          alt="目前的小圖"
        />
      )}
    </FileSlot>
  );
}

/**
 * A picture still tied to an entry that is no longer an award. It is kept
 * until the owner takes it off, and cannot be added or changed here.
 */
export function LeftoverCover({
  coverId,
  onRemove,
}: {
  coverId: string;
  onRemove: () => void;
}) {
  return (
    <div className="k-m-file">
      <img
        className="k-m-thumb"
        src={`/api/studio/deck/picture/${encodeURIComponent(coverId)}`}
        alt="還連著的小圖"
      />
      <div>
        <b>小圖</b>
        <span>
          只有得獎用小圖。這張還連著，媒體庫仍算使用中。移除關聯並發布後才解除，圖片不會刪。
        </span>
      </div>
      <button type="button" className="k-btn" onClick={onRemove}>
        移除小圖關聯
      </button>
    </div>
  );
}

export function RecognitionsPanel() {
  const { state, go } = useEditor();
  const { recognitions } = state.site.software;
  return (
    <div className="k-body">
      <button
        type="button"
        className="k-btn add"
        onClick={() => go({ name: "recognition" })}
      >
        <Icon name="plus" />
        加一項
      </button>
      {KINDS.map(([kind, title]) => {
        const items = recognitions.filter((r) => r.kind === kind);
        return (
          <section className="k-group" key={kind}>
            <h3>{title}</h3>
            {items.length ? (
              <ItemList
                collection="recognitions"
                items={items}
                detail={(r) =>
                  [
                    r.kind === "award" && r.rank?.zh.trim(),
                    r.description?.zh,
                    spoken(r.date),
                  ]
                    .filter(Boolean)
                    .join("，")
                }
              />
            ) : (
              <p className="k-hint">還沒有內容。</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function RecognitionPanel({ id }: { id?: string }) {
  return id ? <Existing key={id} id={id} /> : <Add />;
}

function Existing({ id }: { id: string }) {
  const { go } = useEditor();
  const { item, edit } = useItem("recognitions", id);
  const [date, setDate] = useState<string | null>(null);
  const [typed, setTyped] = useState<Text | null>(null);
  if (!item)
    return (
      <div className="k-body">
        <p>找不到這一項。</p>
        <button
          type="button"
          className="k-btn"
          onClick={() => go({ name: "recognitions" })}
        >
          回到清單
        </button>
      </div>
    );
  return (
    <>
      <div className="k-body">
        <Choice
          label="這是什麼"
          value={item.kind}
          options={KINDS}
          onChange={(kind) =>
            edit("改種類", (row) => {
              row.kind = kind;
            })
          }
        />
        <Bilingual
          label={NAMES[item.kind]}
          value={item.title}
          required
          onChange={(title) =>
            edit(
              "改名稱",
              (row) => {
                row.title = title;
              },
              "title",
            )
          }
        />
        {item.kind === "award" && (
          <Bilingual
            label="名次"
            value={shownRank(typed, item.rank)}
            hint={languageHint(shownRank(typed, item.rank))}
            onChange={(value) => {
              setTyped(value);
              const rank = storedRank(value);
              // A space at either end alone changes nothing to save.
              if (rank?.zh === item.rank?.zh && rank?.en === item.rank?.en)
                return;
              edit(
                "改名次",
                (row) => {
                  if (rank) row.rank = rank;
                  else delete row.rank;
                },
                "rank",
              );
            }}
          />
        )}
        <DateInput
          value={date ?? item.date}
          onChange={(text) => {
            setDate(text);
            const read = readDate(text);
            if ("date" in read)
              edit(
                "改日期",
                (row) => {
                  row.date = read.date;
                },
                "date",
              );
          }}
          onBlur={() => {
            if (date !== null && "date" in readDate(date)) setDate(null);
          }}
        />
        <Bilingual
          {...about(item.kind, item.description ?? { zh: "", en: "" })}
          value={item.description ?? { zh: "", en: "" }}
          onChange={(value) =>
            edit(
              "改說明",
              (row) => {
                if (value.zh || value.en) row.description = value;
                else delete row.description;
              },
              "description",
            )
          }
        />
        <StoredAddress
          label="來源連結"
          value={item.url ?? ""}
          optional
          onValid={(url) =>
            edit(
              "改來源連結",
              (row) => {
                if (url) row.url = url;
                else delete row.url;
              },
              "url",
            )
          }
        />
        {item.kind !== "award" && item.coverId && (
          <LeftoverCover
            coverId={item.coverId}
            onRemove={() =>
              edit("移除小圖關聯", (row) => {
                delete row.coverId;
              })
            }
          />
        )}
        {item.kind === "award" && (
          <Cover
            slot={`recognition:${id}`}
            coverId={item.coverId}
            onChange={(coverId) =>
              edit("改小圖", (row) => {
                if (coverId) row.coverId = coverId;
                else delete row.coverId;
              })
            }
          />
        )}
      </div>
      <ItemFoot collection="recognitions" id={id} />
    </>
  );
}

function Add() {
  const { store, toast, go } = useEditor();
  const [kind, setKind] = useState<Kind>("award");
  const [title, setTitle] = useState({ zh: "", en: "" });
  const [rank, setRank] = useState({ zh: "", en: "" });
  const [date, setDate] = useState("");
  const [description, setDescription] = useState({ zh: "", en: "" });
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  // Kept, so a picture that arrives after the drawer moved on is not lost.
  const [{ coverId }, cover] = useKept<{ coverId: string | undefined }>(
    "add:recognition",
    { coverId: undefined },
  );
  const read = readDate(date);
  const missing = [
    !title.zh.trim() && "名稱",
    !("date" in read) && "日期",
    addressWarn(url) && "正確的網址",
  ].filter(Boolean);

  function add() {
    if (!("date" in read) || missing.length) return;
    const id = newId();
    const name = fallback(title);
    const row: Recognition = {
      id,
      title: name,
      listed: true,
      kind,
      date: read.date,
      ...(url.trim() ? { url: url.trim() } : {}),
      ...(description.zh.trim() || description.en.trim()
        ? { description: fallback(description) }
        : {}),
      ...(kind === "award" && storedRank(rank) ? { rank: fallback(rank) } : {}),
      ...(kind === "award" && coverId ? { coverId } : {}),
    };
    const trial = emptySite();
    trial.software.recognitions.push(row);
    if (!SiteSchema.safeParse(trial).success)
      return setError("有欄位太長或格式不對，請檢查。");
    store.edit(`加「${name.zh}」`, (site) => {
      // Newest first within its group.
      const all = site.software.recognitions;
      const at = all.findIndex((r) => r.kind === kind);
      all.splice(at < 0 ? all.length : at, 0, row);
    });
    cover.set({ coverId: undefined });
    go({ name: "recognition", id });
    toast("存好了，只有你看得到。", () => {
      const label = store.undo();
      const left = store.getState().site.software.recognitions;
      if (!left.some((r) => r.id === id)) go({ name: "recognitions" });
      if (label) toast(`復原了：${label}。`);
    });
  }
  return (
    <>
      <div className="k-body">
        <Choice
          label="這是什麼"
          value={kind}
          options={KINDS}
          onChange={setKind}
        />
        <Bilingual label={NAMES[kind]} value={title} onChange={setTitle} />
        {kind === "award" && (
          <Bilingual
            label="名次"
            value={rank}
            onChange={setRank}
            hint={languageHint(rank)}
          />
        )}
        <DateInput value={date} onChange={setDate} untouched />
        <Bilingual
          {...about(kind, description)}
          value={description}
          onChange={setDescription}
        />
        <p className="k-hint">英文沒填會用中文。</p>
        <AddressInput label="來源連結" value={url} onChange={setUrl} />
        {kind === "award" && (
          <Cover
            slot="recognition:new"
            coverId={coverId}
            onChange={(coverId) => cover.set({ coverId })}
          />
        )}
        {error && (
          <p className="k-warn" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="k-foot">
        <div>
          <Chip seen="draft" />
          {missing.length > 0 && (
            <small className="k-hint">還缺{missing.join("、")}</small>
          )}
        </div>
        <button
          type="button"
          className="k-btn add"
          disabled={missing.length > 0}
          onClick={add}
        >
          先存草稿
        </button>
      </footer>
    </>
  );
}
