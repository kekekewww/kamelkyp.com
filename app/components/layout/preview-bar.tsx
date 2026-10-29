import type { Locale } from "../../lib/i18n/locale";

/** The previewed locale, named in Studio chrome. */
const LOCALE_LABEL: Record<Locale, string> = { zh: "中文", en: "英文" };

/**
 * Fixed bar on every Studio preview page (admin-architecture §2.4): says the
 * page is not published, switches the previewed locale (the query string is
 * kept) and closes back to the Studio. Studio chrome, so Chinese (zh-Hant)
 * whatever locale is previewed. In-page links lead to the live public site;
 * the bar says so.
 */
export function PreviewBar({
  locale,
  search,
}: {
  locale: Locale;
  /** Current query string (`?locale=en&drafts=1`), kept when switching. */
  search: string;
}) {
  const hrefFor = (next: Locale) => {
    const params = new URLSearchParams(search);
    params.set("locale", next);
    return `?${params.toString()}`;
  };
  return (
    <aside className="preview-bar" aria-label="預覽" lang="zh-Hant">
      <p className="preview-bar__status">預覽 · 尚未發布</p>
      <nav className="preview-bar__locales" aria-label="預覽語言">
        {(["zh", "en"] as const).map((value) => (
          <a
            key={value}
            className="preview-bar__locale"
            href={hrefFor(value)}
            aria-current={value === locale ? "page" : undefined}
          >
            {LOCALE_LABEL[value]}
          </a>
        ))}
      </nav>
      <p className="preview-bar__note">此頁的連結會開啟正式網站。</p>
      <a className="preview-bar__close" href="/studio">
        關閉預覽
      </a>
    </aside>
  );
}
