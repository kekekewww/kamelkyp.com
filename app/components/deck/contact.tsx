import { useCallback, useEffect, useRef, useState } from "react";
import { useMail } from "./business-mail";
import { Fields } from "./contact-fields";
import {
  compose,
  gmailLink,
  type Problems,
  type Service,
  serviceChoices,
} from "./contact-message";
import type { ContactProps } from "./contact-process";
import { useMark } from "./edit";

export { Process } from "./contact-process";

function useDevice() {
  const [phone, setPhone] = useState(true);
  const [today, setToday] = useState("");
  useEffect(() => {
    const now = new Date();
    setToday(
      [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0"),
      ].join("-"),
    );
    const mobile =
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const slim = matchMedia(
      "(max-width:899px),(max-height:500px) and (max-width:1000px)",
    );
    const update = () => setPhone(mobile || slim.matches);
    update();
    slim.addEventListener("change", update);
    return () => slim.removeEventListener("change", update);
  }, []);
  return { phone, today };
}

function choice(id: string | null) {
  if (!id || !Object.hasOwn(serviceChoices, id)) return null;
  return serviceChoices[id as keyof typeof serviceChoices];
}

function useServiceLinks(lang: string, open: (key: Service) => void) {
  const unit = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const select = (id: string | null, pick?: string) => {
      const target = choice(id);
      const key =
        target?.[0] ?? (pick === "mix" || pick === "transition" ? pick : null);
      if (!key) return;
      open(key);
      if (target) {
        const [, name, value] = target;
        const radio = unit.current?.querySelector<HTMLInputElement>(
          `input[name="${name}"][value="${value}"]`,
        );
        if (radio) radio.checked = true;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!unit.current) return;
        window.scrollTo({
          top:
            window.scrollY +
            unit.current.getBoundingClientRect().top -
            (window.innerWidth < 900 ? 70 : 24),
          behavior: "instant",
        });
        unit.current
          .querySelector<HTMLButtonElement>(`[data-svc-key="${key}"]`)
          ?.focus({ preventScroll: true });
      });
    };
    function follow(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        link.target ||
        link.origin !== location.origin ||
        link.pathname !== `/${lang}` ||
        link.hash !== "#contact"
      )
        return;
      const id = link.getAttribute("href")?.startsWith("#")
        ? null
        : new URLSearchParams(link.search).get("service");
      if (
        !choice(id) &&
        link.dataset.pick !== "mix" &&
        link.dataset.pick !== "transition"
      )
        return;
      event.preventDefault();
      select(id, link.dataset.pick);
    }
    const initial = () =>
      select(new URLSearchParams(location.search).get("service"));
    if (document.readyState === "complete") initial();
    else window.addEventListener("load", initial, { once: true });
    document.addEventListener("click", follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("load", initial);
      document.removeEventListener("click", follow);
    };
  }, [lang, open]);
  return unit;
}

// Keep the clipboard operation in the click handler so opening a long draft
// doesn't lose user activation. A denied copy always leaves selectable text.
function copyNow(text: string, area: HTMLTextAreaElement) {
  const previous = document.activeElement;
  area.hidden = false;
  area.value = text;
  area.focus({ preventScroll: true });
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.hidden = true;
    area.value = "";
    if (previous instanceof HTMLElement)
      previous.focus({ preventScroll: true });
  }
}

export function Contact({ lang, days, text }: ContactProps) {
  const mark = useMark();
  const address = useMail();
  const t = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const { phone, today } = useDevice();
  const [service, setService] = useState<Service | null>(null);
  const [errors, setErrors] = useState<Problems>({});
  const [manual, setManual] = useState("");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [addressStatus, setAddressStatus] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const mail = useRef<HTMLDivElement>(null);
  const messageVersion = useRef(0);
  const reset = useCallback(() => {
    messageVersion.current++;
    setManual("");
    setCopied(false);
    setNotice("");
    setErrors({});
  }, []);
  const open = useCallback(
    (key: Service) => {
      reset();
      setService(key);
    },
    [reset],
  );
  const unit = useServiceLinks(lang, open);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (!addressStatus) return;
    const timer = setTimeout(() => setAddressStatus(""), 2600);
    return () => clearTimeout(timer);
  }, [addressStatus]);
  useEffect(() => {
    if (manual) {
      area.current?.focus();
      area.current?.select();
    }
  }, [manual]);
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setAddressStatus(t("已複製", "Copied"));
    } catch {
      setAddressStatus(t("請手動選取", "Select it manually"));
    }
  }
  async function prepare(gmail: boolean) {
    if (!service || !unit.current || !area.current || (gmail && phone)) return;
    const result = compose(unit.current, service, t);
    reset();
    const version = messageVersion.current;
    if (result.errors) {
      setErrors(result.errors);
      const first = Object.keys(result.errors)[0];
      const invalid = unit.current.querySelector<HTMLElement>(
        first === "songs" ? "#songs .s-name" : `#${first}`,
      );
      invalid?.focus({ preventScroll: true });
      invalid?.scrollIntoView({ block: "center" });
      return;
    }
    if (gmail) {
      const { href, copyBody } = gmailLink(
        result.subject,
        result.body,
        address,
      );
      if (copyBody) {
        if (copyNow(result.body, area.current))
          setNotice(
            t(
              "內文已複製，貼到信裡",
              "Message copied. Paste it into the email",
            ),
          );
        else setManual(result.body);
      }
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await navigator.clipboard.writeText(result.body);
    } catch {
      if (version !== messageVersion.current || !area.current) return;
      if (!copyNow(result.body, area.current)) {
        setManual(result.body);
        return;
      }
    }
    if (version !== messageVersion.current) return;
    setCopied(true);
    if (phone)
      mail.current?.querySelector("a")?.scrollIntoView({ block: "nearest" });
  }
  const services = [
    ["mix", "混音", "Mixing"],
    ["transition", "歌曲銜接", "Transitions"],
    ["other", "其他", "Other"],
  ] as const;
  return (
    <section
      className={phone ? "contact is-phone" : "contact"}
      id="contact"
      aria-labelledby="h-con"
      {...mark("section:home:contact")}
    >
      <div className="ctext" ref={mail}>
        <h2 id="h-con" {...mark("text:home:contactTitle")}>
          {text.contactTitle?.[lang] || t("聯絡", "Contact")}
        </h2>
        {phone ? (
          <a
            className="mail"
            id="copy"
            href={`mailto:${address}`}
            title={t("寫信給 Kamel", "Email Kamel")}
          >
            <span id="mail">{address}</span>
          </a>
        ) : (
          <button
            className="mail"
            id="copy"
            type="button"
            onClick={copyAddress}
            title={t("複製信箱", "Copy address")}
          >
            <span id="mail">{address}</span>
          </button>
        )}
        <output id="copied">{addressStatus}</output>
      </div>
      <div className="unit" ref={unit}>
        <i className="cast" aria-hidden="true" />
        <i className="foot l" aria-hidden="true" />
        <i className="foot r" aria-hidden="true" />
        <i className="lip" aria-hidden="true" />
        <div className="chassis2 paint">
          {/* No form action, draft persistence, or automatic submission on Enter. */}
          <div
            id="form"
            data-svc={service ?? undefined}
            onInput={(event) => {
              const input = event.target as HTMLInputElement;
              messageVersion.current++;
              if (copied || manual || notice) {
                setCopied(false);
                setManual("");
                setNotice("");
              }
              const key = (
                input.classList.contains("s-name") ? "songs" : input.id
              ) as keyof Problems;
              if (key && errors[key])
                setErrors({ ...errors, [key]: undefined });
            }}
          >
            <fieldset className="svcs">
              <legend className="sr">
                {t("需要什麼", "What do you need?")}
              </legend>
              {services.map(([key, zh, en]) => (
                <button
                  key={key}
                  type="button"
                  className="key"
                  data-svc-key={key}
                  aria-expanded={key === service}
                  aria-pressed={key === service}
                  aria-controls="fields"
                  onClick={() => {
                    reset();
                    setService(service === key ? null : key);
                  }}
                >
                  <span className="face">
                    <b>{t(zh, en)}</b>
                  </span>
                </button>
              ))}
            </fieldset>
            <div id="fields" hidden={!service}>
              <Fields
                service={service}
                days={days}
                t={t}
                errors={errors}
                onEdit={reset}
                today={today}
              />
              <div className="ends">
                <button
                  className={copied ? "key big ok" : "key big"}
                  id="copyAll"
                  type="button"
                  onClick={() => prepare(false)}
                >
                  <span className="face">
                    <b>
                      {copied
                        ? t("已複製", "Copied")
                        : t("複製內文", "Copy message")}
                    </b>
                  </span>
                </button>
                {!phone && (
                  <button
                    className="key big"
                    id="mailGo"
                    type="button"
                    onClick={() => prepare(true)}
                  >
                    <span className="face">
                      <b>{t("開啟 Gmail", "Open Gmail")}</b>
                    </span>
                  </button>
                )}
              </div>
              <p id="tell" aria-live="polite">
                {manual
                  ? t(
                      "沒有複製成功，請手動選取",
                      "Copy failed. Select the text below",
                    )
                  : notice}
              </p>
              <textarea
                id="manual"
                ref={area}
                className="manual"
                rows={9}
                readOnly
                hidden={!manual}
                aria-label={t("內文", "Message")}
                value={manual}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
