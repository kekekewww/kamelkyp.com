import { DEFAULT_EMAIL } from "../../lib/cms/business-panel";

export const serviceChoices = {
  vocal_mix: ["mix", "scope", "vocal"],
  full_mix: ["mix", "scope", "full"],
  simple_transition: ["transition", "way", "simple"],
  edit_transition: ["transition", "way", "edit"],
} as const;
export type Service = "mix" | "transition" | "other";
export type Translate = (zh: string, en: string) => string;
export type Problems = Partial<
  Record<"songs" | "feel" | "want" | "who" | "email", string>
>;

export function compose(
  container: HTMLElement,
  service: Service,
  t: Translate,
) {
  const val = (id: string) =>
    container
      .querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)
      ?.value.trim() ?? "";
  const pick = (name: string) =>
    Array.from(
      container.querySelectorAll<HTMLInputElement>(
        `input[name="${name}"]:checked`,
      ),
      (input) => input.dataset.label ?? "",
    );
  const songs = Array.from(container.querySelectorAll("#songs li"), (row) => ({
    title: row.querySelector<HTMLInputElement>(".s-name")?.value.trim(),
    section: row.querySelector<HTMLInputElement>(".s-part")?.value.trim(),
  })).filter((song) => song.title);
  const errors: Problems = {};
  const who = val("who"),
    email = val("email");
  if (service === "transition" && !songs.length)
    errors.songs = t("至少填一首", "Add at least one song");
  if (service === "other" && !val("want"))
    errors.want = t("請填想做什麼", "Tell me what you want");
  if (service === "mix" && !val("feel"))
    errors.feel = t("請填想要的感覺", "Describe the feel");
  if (!who) errors.who = t("請填稱呼", "Add your name");
  if (!email) errors.email = t("請填 Email", "Add your email");
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))
    errors.email = t("Email 不完整", "This email looks incomplete");
  if (Object.keys(errors).length) return { errors };
  const kind =
    service === "other"
      ? t("其他", "Other")
      : pick(service === "mix" ? "scope" : "way")[0];
  const lines: string[] = [];
  const add = (zh: string, en: string, value: string) => {
    if (value) lines.push(t(zh + "：", en + ": ") + value);
  };
  lines.push(
    service === "other"
      ? t(
          "Kamel 你好，我有個需求想和你討論。",
          "Hi Kamel, I have something I would like to discuss.",
        )
      : t(
          `Kamel 你好，我想委託${kind}。`,
          `Hi Kamel, I would like to ask about ${service === "transition" ? (/^e/i.test(kind) ? "an " : "a ") : ""}${kind.toLowerCase()}.`,
        ),
    "",
  );
  if (service !== "other") add("類型", "Type", kind);
  if (service === "mix")
    add(
      "曲風",
      "Genre",
      [...pick("genre"), val("genre2")].filter(Boolean).join(t("、", ", ")),
    );
  if (service === "transition") {
    add("用途", "For", pick("use")[0]);
    lines.push(t("歌單：", "Songs:"));
    songs.forEach(({ title, section }, i) => {
      lines.push(
        `${i + 1}. ${title}${section ? t("，段落 ", ", section ") + section : ""}`,
      );
    });
    add("總長度", "Total length", val("total"));
  }
  if (service === "other") add("想做什麼", "What I want", val("want"));
  else add("想要的感覺", "The feel", val("feel"));
  const refs = Array.from(
    container.querySelectorAll<HTMLInputElement>("#refs input"),
    (input) => input.value.trim(),
  )
    .slice(0, service === "mix" ? 3 : 1)
    .filter(Boolean);
  if (refs.length > 1) lines.push(t("參考曲：", "Reference songs:"), ...refs);
  else if (service === "mix") add("參考曲", "Reference songs", refs[0]);
  else add("參考連結", "Reference link", refs[0]);
  if (service === "mix") add("檔案連結", "Files", val("files"));
  if (container.querySelector("#tidy:checked"))
    add("檔案整理", "File tidying", t("需要", "Yes, please"));
  add("希望完成日", "Needed by", val("due"));
  lines.push("");
  add("稱呼", "Name", who);
  add("Email", "Email", email);
  add("其他聯絡方式", "Other contact", val("alt"));
  return {
    subject: t(`【${kind}】`, `[${kind}] `) + who,
    body: lines.join("\n"),
  };
}

export function gmailLink(
  subject: string,
  body: string,
  address = DEFAULT_EMAIL,
) {
  const url = new URL("https://mail.google.com/mail/");
  url.search = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: address,
    su: subject,
    body,
  }).toString();
  const copyBody = url.href.length > 5500;
  if (copyBody) url.searchParams.delete("body");
  return { href: url.href, copyBody };
}
