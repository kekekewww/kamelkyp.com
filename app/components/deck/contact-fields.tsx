import { useRef, useState } from "react";
import type { Problems, Service, Translate } from "./contact-message";

function Rows({
  songs = false,
  mix,
  t,
  error,
  onEdit,
}: {
  songs?: boolean;
  mix: boolean;
  t: Translate;
  error?: string;
  onEdit: () => void;
}) {
  const [ids, setIds] = useState(songs ? [1, 2] : [1]);
  const counter = useRef(3);
  const list = useRef<HTMLOListElement>(null);
  const max = songs ? 20 : mix ? 3 : 1;
  const focus = (i: number) =>
    requestAnimationFrame(() =>
      list.current?.children[i]?.querySelector("input")?.focus(),
    );
  function append() {
    if (ids.length >= max) return;
    setIds([...ids, counter.current++]);
    focus(ids.length);
  }
  return (
    <div className="f wide">
      <span className="lb" id={songs ? "l-songs" : "l-refs"}>
        {songs ? (
          <>
            {t("歌單", "Songs")} <em>{t("必填", "Required")}</em>
          </>
        ) : (
          <>
            {mix
              ? t("參考曲連結", "Reference songs")
              : t("參考連結", "Reference link")}{" "}
            <i>{t("選填", "Optional")}</i>
          </>
        )}
      </span>
      <ol
        id={songs ? "songs" : "refs"}
        aria-labelledby={songs ? "l-songs" : "l-refs"}
        ref={list}
      >
        {ids.map((id, i) => {
          const n = i + 1;
          const remove = songs
            ? t(`拿掉第 ${n} 首`, `Remove song ${n}`)
            : t(`拿掉連結 ${n}`, `Remove link ${n}`);
          const keydown = (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (n < Math.min(ids.length, max)) focus(n);
            else append();
          };
          return (
            <li key={id} hidden={i >= max}>
              {songs ? (
                <>
                  <b className="num">{n}</b>
                  <label>
                    <span>{t("歌名或連結", "Title or link")}</span>
                    <input
                      type="text"
                      className="s-name"
                      maxLength={300}
                      aria-invalid={i === 0 && !!error}
                      aria-describedby={i === 0 ? "e-songs" : undefined}
                      aria-label={t(
                        `第 ${n} 首的歌名或連結`,
                        `Song ${n}: Title or link`,
                      )}
                      onKeyDown={keydown}
                    />
                  </label>
                  <label className="seg">
                    <span>{t("段落", "Section")}</span>
                    <input
                      type="text"
                      className="s-part"
                      maxLength={60}
                      aria-label={t(`第 ${n} 首的段落`, `Song ${n}: Section`)}
                      placeholder="0:45–1:20"
                      onKeyDown={keydown}
                    />
                  </label>
                </>
              ) : (
                <input
                  type="url"
                  inputMode="url"
                  className="r-url"
                  maxLength={500}
                  placeholder="https://"
                  aria-label={t(`參考連結 ${n}`, `Reference link ${n}`)}
                  onKeyDown={keydown}
                />
              )}
              <button
                type="button"
                className="rm"
                aria-label={remove}
                title={remove}
                hidden={ids.length === 1 || max === 1}
                onClick={() => {
                  setIds(ids.filter((other) => other !== id));
                  focus(Math.min(i, ids.length - 2));
                  onEdit();
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </li>
          );
        })}
      </ol>
      {songs && (
        <p className="err" id="e-songs" hidden={!error}>
          {error}
        </p>
      )}
      <button
        type="button"
        className="more"
        id={songs ? "addSong" : "addRef"}
        hidden={ids.length >= max}
        onClick={append}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span>
          {songs ? t("加一首", "Add a song") : t("加一條", "Add a link")}
        </span>
      </button>
    </div>
  );
}

function Choices({
  name,
  title,
  options,
  days,
  t,
}: {
  name: "scope" | "way" | "genre" | "use";
  title: string;
  options: string[][];
  days?: Record<string, string>;
  t: Translate;
}) {
  const genre = name === "genre";
  return (
    <div className={days ? "f wide" : "f"} data-for={genre ? "mix" : undefined}>
      <span className="lb" id={`l-${name}`}>
        {title}
      </span>
      <fieldset
        className={days ? "chips two" : "chips"}
        id={genre ? "genres" : undefined}
        aria-labelledby={`l-${name}`}
      >
        {options.map(([value, zh, en], i) => {
          const label = t(zh, en);
          const day =
            days?.[value + (name === "scope" ? "_mix" : "_transition")];
          return (
            <label key={value}>
              <input
                type={genre ? "checkbox" : "radio"}
                name={name}
                value={value}
                data-label={label}
                defaultChecked={!genre && i === 0}
              />
              <span>
                {days ? (
                  <>
                    <b>{label}</b>
                    {day && <small data-day={value}>{day}</small>}
                  </>
                ) : (
                  label
                )}
              </span>
            </label>
          );
        })}
        {genre && (
          <input
            type="text"
            id="genre2"
            aria-label={t("其他曲風", "Another genre")}
            placeholder={t("其他曲風", "Another genre")}
            maxLength={60}
          />
        )}
      </fieldset>
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  t: Translate;
  required?: boolean;
  rows?: number;
  type?: string;
  max?: number;
  placeholder?: string;
  error?: string;
  wide?: boolean;
  min?: string;
};
function Field({
  id,
  label,
  t,
  required,
  rows,
  type = "text",
  max,
  placeholder,
  error,
  wide,
  min,
}: FieldProps) {
  const attrs = {
    id,
    maxLength: max,
    "aria-required": required,
    "aria-invalid": !!error,
    "aria-describedby": required ? `e-${id}` : undefined,
    placeholder,
  };
  return (
    <div className={wide ? "f wide" : "f"}>
      <label className="lb" htmlFor={id}>
        {label}{" "}
        {required ? (
          <em>{t("必填", "Required")}</em>
        ) : (
          <i>{t("選填", "Optional")}</i>
        )}
      </label>
      {rows ? (
        <textarea {...attrs} rows={rows} />
      ) : (
        <input
          {...attrs}
          type={type}
          min={min}
          autoComplete={
            id === "who" ? "name" : id === "email" ? "email" : "off"
          }
        />
      )}
      {required && (
        <p className="err" id={`e-${id}`} hidden={!error}>
          {error}
        </p>
      )}
    </div>
  );
}

export function Fields({
  service,
  days,
  t,
  errors,
  onEdit,
  today,
}: {
  service: Service | null;
  days: Record<string, string>;
  t: Translate;
  errors: Problems;
  onEdit: () => void;
  today: string;
}) {
  const mix = service === "mix";
  const transition = service === "transition";
  return (
    <div className="sheet" id="sheet">
      <div className="contact-fields" hidden={!mix}>
        <Choices
          name="scope"
          title={t("類型", "Type")}
          options={[
            ["vocal", "人聲混音", "Vocal mixing"],
            ["full", "完整歌曲混音", "Full song mixing"],
          ]}
          days={days}
          t={t}
        />
        <Choices
          name="genre"
          title={t("曲風", "Genre")}
          options={[
            ["pop", "流行", "Pop"],
            ["ballad", "抒情", "Ballad"],
            ["rock", "搖滾", "Rock"],
            ["electronic", "電子", "Electronic"],
            ["hiphop", "嘻哈", "Hip-hop"],
            ["rnb", "R&B", "R&B"],
          ]}
          t={t}
        />
      </div>
      <div className="contact-fields" hidden={!transition}>
        <Choices
          name="way"
          title={t("類型", "Type")}
          options={[
            ["simple", "簡單銜接", "Simple transition"],
            ["edit", "剪輯銜接", "Edited transition"],
          ]}
          days={days}
          t={t}
        />
        <Choices
          name="use"
          title={t("用途", "For")}
          options={[
            ["dance", "舞蹈", "Dance"],
            ["contest", "比賽", "Competition"],
            ["event", "活動", "Event"],
            ["other", "其他", "Other"],
          ]}
          t={t}
        />
        <Rows songs mix={mix} error={errors.songs} t={t} onEdit={onEdit} />
      </div>
      <div className="contact-fields" hidden={service !== "other"}>
        <Field
          id="want"
          label={t("想做什麼", "What do you want to make?")}
          required
          wide
          rows={4}
          max={2000}
          error={errors.want}
          t={t}
        />
      </div>
      <div className="contact-fields" hidden={!mix && !transition}>
        <Field
          id="feel"
          label={t("想要的感覺", "The feel you want")}
          required={mix}
          wide
          rows={3}
          max={2000}
          error={errors.feel}
          t={t}
        />
      </div>
      <Rows mix={mix} t={t} onEdit={onEdit} />
      <div className="contact-fields" hidden={!transition}>
        <Field
          id="total"
          label={t("總長度", "Total length")}
          max={40}
          placeholder="2:30"
          t={t}
        />
      </div>
      <div className="contact-fields" hidden={!mix}>
        <Field
          id="files"
          label={t("檔案連結", "Link to your files")}
          wide
          type="url"
          max={500}
          placeholder="https://"
          t={t}
        />
      </div>
      <label className="tick">
        <input type="checkbox" id="tidy" />
        <span className="bx" aria-hidden="true">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <span>
          {t("檔案需要整理（另計）", "My files need tidying (extra cost)")}
        </span>
      </label>
      <hr />
      <Field
        id="who"
        label={t("稱呼", "Name")}
        required
        max={80}
        error={errors.who}
        t={t}
      />
      <Field
        id="email"
        label="Email"
        required
        type="email"
        max={160}
        error={errors.email}
        t={t}
      />
      <Field
        id="alt"
        label={t("其他聯絡方式", "Other contact")}
        max={120}
        placeholder={t("LINE、Instagram", "LINE, Instagram")}
        t={t}
      />
      <Field
        id="due"
        label={t("希望完成日", "Needed by")}
        type="date"
        min={today}
        t={t}
      />
    </div>
  );
}
