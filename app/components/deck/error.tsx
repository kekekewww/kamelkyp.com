import type { Locale } from "../../lib/i18n/locale";
import { MeterFace } from "./meter";
import { Footer, Header } from "./shell";

function barHeight(i: number, missing: boolean) {
  const level = 0.18 + 0.8 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.37));
  if (missing) {
    const fade = Math.max(0, Math.min(1, (30 - i) / 8));
    return Math.max(2, level * fade * 60);
  }
  return i >= 40 && i <= 52 ? 2 : Math.min(1, level * 1.5) * 60;
}

export function DeckError({
  lang,
  status,
  origin,
}: {
  lang: Locale;
  status: number;
  origin?: string;
}) {
  const en = lang === "en",
    missing = status === 404;
  const angle = missing ? -46 : 44;
  const title = missing
    ? en
      ? "Page not found"
      : "找不到這個頁面"
    : en
      ? "Something went wrong"
      : "目前無法顯示這個頁面";
  return (
    <>
      <title>{title + " | Kamel"}</title>
      <meta name="robots" content="noindex" />
      <meta
        property="og:image"
        content={(origin ?? "") + "/deck/og/home-" + lang + ".png"}
      />
      <Header lang={lang} order={["works", "services", "contact"]} />
      <main id="main">
        <section className="pg xlost">
          <div className="xrow">
            <div className="xdead" aria-hidden="true">
              <i className="cast" />
              <i className="foot l" />
              <i className="foot r" />
              <i className="lip" />
              <div className="chassis2 paint">
                <div className="xbez">
                  <div className="xscreen">
                    <span className="xcode">{status}</span>
                    <svg
                      className="xline"
                      viewBox="0 0 716 64"
                      preserveAspectRatio="none"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      {Array.from({ length: 72 }, (_, i) => i * 10).map((x) => {
                        const h = barHeight(x / 10, missing);
                        return (
                          <rect
                            key={x}
                            x={x}
                            y={(32 - h / 2).toFixed(1)}
                            width="6"
                            height={h.toFixed(1)}
                          />
                        );
                      })}
                    </svg>
                  </div>
                  <div className="xmets">
                    <MeterFace angle={angle} />
                    <MeterFace angle={angle} />
                  </div>
                </div>
              </div>
            </div>
            <div>
              <h1>{title}</h1>
              <div className="xacts">
                {!missing && (
                  <button
                    type="button"
                    className="cap"
                    onClick={() => location.reload()}
                  >
                    <span>{en ? "Try again" : "再試一次"}</span>
                  </button>
                )}
                <a className="cap" href={"/" + lang}>
                  <span>{en ? "Home" : "回首頁"}</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer data={{ lang, terms: null, privacy: null }} />
    </>
  );
}
