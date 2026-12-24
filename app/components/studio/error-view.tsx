/**
 * Studio error screen shared by the `/studio` ErrorBoundary. The 403 variant
 * is the "sign in again" prompt: it is shown for a real route 403 and for an
 * expired Access session (see `studioSessionExpired`).
 */
import { Link } from "react-router";

export function studioErrorCopy(status: number): {
  title: string;
  body: string;
} {
  if (status === 403) {
    return {
      title: "登入後才能開啟 Studio",
      body: "Studio 受 Cloudflare Access 保護。請以站主帳號登入，再重新整理此頁。",
    };
  }
  if (status === 404) {
    return {
      title: "找不到這個 Studio 頁面",
      body: "請檢查網址，或回到 Studio 總覽。",
    };
  }
  return {
    title: "發生錯誤",
    body: "請重新整理頁面再試一次。這個分頁中未儲存的編輯會保留。",
  };
}

export function StudioErrorView({
  status,
  signInHref = "/studio",
}: {
  status: number;
  /** Where the sign-in link leads; a full-page load so Access can intercept. */
  signInHref?: string;
}) {
  const { title, body } = studioErrorCopy(status);
  return (
    <div className="studio">
      <title>{`${status} — KAMEL STUDIO`}</title>
      <meta name="robots" content="noindex,nofollow" />
      <main className="studio-page studio-page--narrow" id="studio-main">
        <section className="studio-stub">
          <span className="studio-stub__trace" aria-hidden="true" />
          <p className="studio-section-label">{status} / KAMEL STUDIO</p>
          <h1 className="studio-stub__title">{title}</h1>
          <p className="studio-stub__body">{body}</p>
          {status === 403 ? (
            <a className="studio-link" href={signInHref}>
              重新登入
            </a>
          ) : (
            <Link className="studio-link" to="/studio/overview">
              回到 Studio 總覽
            </Link>
          )}
        </section>
      </main>
    </div>
  );
}
