import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import {
  StudioErrorView,
  studioErrorCopy,
} from "../../app/components/studio/error-view";

function render(status: number, signInHref?: string) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <StudioErrorView status={status} signInHref={signInHref} />
    </MemoryRouter>,
  );
}

describe("Studio error copy", () => {
  it("picks the sign-in copy for 403", () => {
    expect(studioErrorCopy(403)).toEqual({
      title: "登入後才能開啟 Studio",
      body: "Studio 受 Cloudflare Access 保護。請以站主帳號登入，再重新整理此頁。",
    });
  });

  it("keeps the 404 and generic copy", () => {
    expect(studioErrorCopy(404)).toEqual({
      title: "找不到這個 Studio 頁面",
      body: "請檢查網址，或回到 Studio 總覽。",
    });
    expect(studioErrorCopy(500)).toEqual({
      title: "發生錯誤",
      body: "請重新整理頁面再試一次。這個分頁中未儲存的編輯會保留。",
    });
  });
});

describe("Studio error view", () => {
  it("shows the generic 500 view with an in-app link home", () => {
    const html = render(500);
    expect(html).toContain("500 / KAMEL STUDIO");
    expect(html).toContain("<title>500 — KAMEL STUDIO</title>");
    expect(html).toContain(">發生錯誤<");
    expect(html).toContain(
      ">請重新整理頁面再試一次。這個分頁中未儲存的編輯會保留。<",
    );
    expect(html).toMatch(
      /<a[^>]*href="\/studio\/overview"[^>]*>回到 Studio 總覽<\/a>/,
    );
    expect(html).not.toContain("重新登入");
  });

  it("shows the 404 view with the way back to the overview", () => {
    const html = render(404);
    expect(html).toContain(">找不到這個 Studio 頁面<");
    expect(html).toContain(">請檢查網址，或回到 Studio 總覽。<");
    expect(html).toMatch(
      /<a[^>]*href="\/studio\/overview"[^>]*>回到 Studio 總覽<\/a>/,
    );
  });

  it("shows the sign-in view as a full-page link back to the attempted page", () => {
    const html = render(403, "/studio/homepage?tab=hero");
    expect(html).toContain(">登入後才能開啟 Studio<");
    expect(html).toContain(
      ">Studio 受 Cloudflare Access 保護。請以站主帳號登入，再重新整理此頁。<",
    );
    expect(html).toContain('href="/studio/homepage?tab=hero"');
    expect(html).toContain(">重新登入<");
    expect(html).not.toContain("回到 Studio 總覽");
  });

  it("falls back to /studio for a real route 403", () => {
    const html = render(403);
    expect(html).toMatch(/<a[^>]*href="\/studio"[^>]*>重新登入<\/a>/);
  });
});
