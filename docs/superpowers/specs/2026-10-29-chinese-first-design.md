# Chinese-first site and Studio — design (2026-10-29)

## Why

The owner (who publishes as Kamel) says most clients come from **Taiwan**. Traditional Chinese (Taiwan usage) should therefore be
the main language of kamelkyp.com. English stays as a second language for the occasional overseas client.

The Studio (`/studio/*`, the owner-only CMS behind Cloudflare Access) is used by **the owner alone**, so its interface
should be in Traditional Chinese, with no language toggle. This reverses a recorded decision:
`docs/admin-architecture.md` line 9 says "Studio chrome is English".

## Goals

- **A. Public site: Chinese by default.** A visitor whose browser does not clearly prefer English, and search
  engines, get `/zh` first. English (`/en`) keeps working as before.
- **B. Studio: Traditional Chinese interface.** Everything the owner reads in Studio is natural Taiwan-usage Chinese:
  - navigation, page titles, labels, hints, placeholders, buttons and empty states;
  - dialogs, toasts, statuses, error screens and the messages the server returns;
  - dates.

## Non-goals

- No Simplified Chinese and no mainland-China setup. Google Form, YouTube and Drive stay as they are.
- No Studio language toggle, and no translation framework or dictionary for Studio. Studio has one language.
- No new dependencies and no `package-lock.json` change.
- The content model is unchanged: every content field keeps its separate zh/en values.
- No change to public page text in either language, to URLs (`/zh/...`, `/en/...`), or to the commission flow
  (form, Google Form/Sheet, Apps Script, emails).
- The "KAMEL STUDIO" wordmark, the Kamel-only public brand and pricing values stay unchanged.

## Anti-goals (failure even if it "works")

- Mainland or machine-sounding wording, e.g. 视频/默认/信息/用户/保存/发布 in simplified, or 預設值 used for "default
  language". Use Taiwan usage: 影片、預設、資訊、使用者、儲存、發布.
- A half-translated Studio: an English button next to a Chinese one, or an English toast after a Chinese form.
  The exceptions are the glossary's keep-in-English terms and the owner's own content.
- Translating things that are data or code rather than words for the owner. These stay exactly as they are:
  - intent values, error codes, route paths, query keys;
  - CSS classes, data attributes, test IDs and `safeErrorLog` codes;
  - code comments.
- Changing keyboard shortcut keys.

## Part A — public default language

**Today:**
- `/` (`app/routes/language-redirect.tsx`) calls `getPreferredLocale` in `app/lib/i18n/locale-cookie.server.ts`. The
  locale cookie wins; otherwise `Accept-Language` starting with `zh` gives `zh`, and everything else gives `en`. A request
  with no header (Googlebot) gets `en`.
- `X_DEFAULT_LOCALE = "en"` in `app/lib/seo/urls.ts` drives `hreflang="x-default"` in page heads and the sitemap.

**New:**
1. The locale cookie still wins. It is the visitor's explicit choice from the language switch.
2. Otherwise read `Accept-Language` in priority order (q-values, then position):
   - whichever of `zh*` / `en*` appears first wins;
   - if neither appears, or the header is missing, use **`zh`**. *(Builder's call recorded here: a browser listing only, say,
     `ja` gets Chinese. That follows "Chinese unless the browser clearly asks for English".)*
3. `X_DEFAULT_LOCALE = "zh"`, so `x-default` points at `/zh` pages in heads and in `/sitemap.xml`.
4. The language switch already lists 中文 first; keep it.
5. Update the tests that pin the old behaviour (`tests/unit/locale.test.ts`, `tests/unit/seo.test.ts`,
   `tests/unit/public-meta.test.ts`, `tests/e2e/seo.spec.ts` and any others that fail), plus the SEO section of
   `docs/runbooks/release-checklist.md` if it states the default.

Canonical URLs stay per-locale. Search Console needs no action; Google re-reads the sitemap.

## Part B — Studio in Traditional Chinese

### What gets translated

Everything the owner sees anywhere under `/studio/*`. About 160 files in `app/components/studio`, `app/routes/studio` and
`app/routes/api/studio`, plus server-side text in `app/lib/cms/**`:

- **Shell:**
  - nav labels (`app/components/studio/shell/nav.ts`), the sidebar and the "N items need attention" count;
  - the skip link, sign out, "Preview site" / "Live site", the keyboard-shortcuts dialog;
  - the document `<title>` suffixes (e.g. `主頁 — KAMEL STUDIO`).
- **Every Studio page:**
  - headings, section labels, field labels, hints, placeholders, buttons and links;
  - empty states, confirm dialogs, badges and status names, table headers;
  - `aria-label`s and other accessible names.
- **Server messages shown in Studio:**
  - the `message:` strings in `app/lib/cms/**` (about 87, e.g. `repositories/*.server.ts`, `settings-write.server.ts`,
    `studio/responses.ts` defaults such as "Unknown action");
  - validation messages in `app/lib/cms/schemas/*` (about 17, e.g. "Enter an address.");
  - the pricing and terms messages (e.g. the FX refresh result in `repositories/pricing.server.ts`).
- **Studio error screen:** `StudioErrorView` / `studioErrorCopy` (`app/components/studio/error-view.tsx`, added by
  PR #25. Wait for #25 to merge, then translate it).
- **Bilingual field markers:** "ZH" / "EN" tabs and labels on content fields become 中文 / 英文. The terms editor's
  "Publish ZH version" becomes 發布中文版, and "Publish EN version" becomes 發布英文版.
- **Dates and times:** one shared Studio formatter module (`zh-TW`, `Asia/Taipei`, 12-hour clock with 上午/下午) with three variants:
  - **date-time**, e.g. `2026/10/29 下午 3:15`;
  - **time only**, e.g. `下午 2:02`, for "已儲存 下午 2:02" and the backup banner;
  - **date only**, e.g. `2026/09/02`.

  Plus relative times in Chinese: `5 分鐘前`, `昨天`, `9月2日`, with day boundaries counted in Taipei time. Every Studio date
  display goes through it:
  - the four `Intl.DateTimeFormat("en-GB", …)` sites: `project-editor.tsx`, `recognition/kit/editor-frame.tsx`,
    `settings/form-kit.tsx`, `ui/editor-state.ts`;
  - `formatTaipei`-style helpers (pricing schedules);
  - the relative-time helpers in `home/format.ts` and `projects/project-list.ts`;
  - the raw `YYYY-MM-DD` slices in the media library, asset detail and music list.

  **Exception, the commissions inbox** (`commissions/format.ts`): its dates stay **UTC on purpose**. The submitted date
  matches the date segment of the case ID (`KAM-<UTC yyyymmdd>-…`, `app/lib/cases/case-id.ts`), and the commission flow is
  out of scope. Show those dates in the same `2026/10/29` shape, with a visible `UTC` note (e.g. a column header
  `送出日期（UTC）`), so the time-zone difference is explicit. *(Builder's call recorded here.)*

  Money formatting (`NT$8,000`, `US$`) stays as is.
- **Document language:** in `app/root.tsx`, Studio routes get `lang="zh-Hant"` instead of `en`. Studio preview
  routes keep their current per-locale logic.
  - Side effect to handle: `.studio :lang(zh) { line-height: 1.7 }` in `app/styles/studio/base.css` would then apply to
    every Studio element. Narrow it so the Studio keeps its dense layout, e.g. to content-preview text only.

### What does not change

- the owner's content, in either language: titles, bodies, seeds including "Sample: …" English titles.
- The Studio preview pane's language toggle. It previews the public site in both languages; only its own labels
  become 中文 / 英文.
- Public-site copy (`app/lib/i18n/copy.ts`) and the public error pages.
- Identifiers, codes and comments (see anti-goals).

### Wording rules

- Taiwan usage, concise and direct. Where the public site already names a thing, use the same word: 作品、服務、
  文章、主頁.
- **Home vs Homepage** *(builder's call recorded here)*: Studio has both.
  - "Home" is the Studio dashboard at `/studio` (shortcut `h`, with the attention count). It becomes **總覽**.
  - "Homepage" edits the public home page at `/studio/homepage`. It becomes **主頁**, the public site's own word
    (`copy.ts` `home: "主頁"`).

  No Studio label uses 首頁.
- **Kept in English** (the owner's choice): **SEO, URL, CTA, Showreel**. Product and brand names stay as written:
  YouTube, Google Drive, Google Form, Cloudflare Access, Turnstile, Kamel, KAMEL STUDIO.
- Full-width punctuation in Chinese sentences (，。：「」？). Digits and Latin text stay half-width.
  *(Builder's call recorded here: put one half-width space between Chinese and Latin letters or digits, e.g. `共 8 項`,
  `SEO 標題`, `發布 2 個版本`. Apply it consistently.)*
- **Glossary.** Use it everywhere; extend it for new terms and keep the extension consistent:

| English | 中文 | English | 中文 |
| --- | --- | --- | --- |
| Save | 儲存 | Projects | 作品 |
| Save draft | 儲存草稿 | Music | 音樂 |
| Publish | 發布 | Recognition | 獲獎與肯定 |
| Unpublish | 取消發布 | Writing | 文章 |
| Draft | 草稿 | Services | 服務 |
| Published | 已發布 | Homepage / Home (dashboard) | 主頁 / 總覽 |
| Scheduled | 已排程 | Social links | 社群連結 |
| Archive / Archived | 封存 / 已封存 | Media | 媒體庫 |
| Restore | 還原 | Settings | 設定 |
| Delete | 刪除 | Brand | 品牌 |
| Cancel | 取消 | Site | 網站 |
| Discard changes | 捨棄變更 | Taxonomies | 分類與標籤 |
| Unsaved changes | 尚未儲存的變更 | Footer | 頁尾 |
| Preview | 預覽 | Commissions | 委託 |
| Live site | 正式網站 | Pricing | 價格 |
| Featured | 精選 | Terms | 條款 |
| Sort order | 排序 | Exchange rate | 匯率 |
| Slug | 網址代稱 | Sign out | 登出 |
| Title / Summary | 標題 / 摘要 | Sign in again | 重新登入 |
| Cover image | 封面圖片 | Search / Filter | 搜尋 / 篩選 |
| Upload | 上傳 | Required / Optional | 必填 / 選填 |
| Status | 狀態 | Something went wrong | 發生錯誤 |

### How to change it

- Replace the English literals **in place**. Studio has one language, so there is no message catalogue.
  Where a label map already exists, translate the map rather than its call sites. Examples: status names, the
  `AVAILABILITY_LABEL` map, `FEATURED_INFO`, the price-history state labels.
- Server `message:` strings are translated where they are written. The `code` values next to them stay English;
  tests and the client switch on codes, not messages.
  - Some Zod `message:` values are really codes, e.g. `href_invalid`, `slug_invalid`, `invalid_preview_range`. They stay
    as they are.
  - Where such a code reaches the screen, map it to Chinese at display time.
- Put the shared date formatter in one Studio module, and have the four call sites and any Taipei-time helpers use it.

### Tests

- Update the assertions that pin English Studio copy:
  - about 184 text-based locators in the 10 `tests/e2e-studio/*.spec.ts` files;
  - copy assertions in about 34 `tests/unit` / `tests/worker` files.

  Prefer keeping text-based locators, translated, since they check the wording the owner sees.
- Add unit tests for the new Accept-Language rule and for the shared date formatter.
- Run Biome (`--error-on-warnings`), `tsc`, `npm run test:unit`, `npm run test:worker`, `npm run test:e2e:ci` and
  `npm run test:e2e:studio` (`STUDIO_E2E_PORT=5174` if 5173 is busy).
- **Manual check:** open every Studio nav page and the main editors (one per content type, pricing, terms,
  commissions, homepage, settings, media) on the dev server. Read them for leftover English and for awkward
  wording. Take screenshots for the owner.

### Docs

- `docs/admin-architecture.md`: replace "Studio chrome is English" with the new rule (Traditional Chinese, Taiwan
  usage, glossary in this spec).
- Older specs that quote English Studio copy are historical; leave them.

## Constraints

- Local machine runs Node 22 (the repo wants 24); builds work.
- Never `git stash`. No lockfile changes. Biome `--error-on-warnings`.
- The owner merges PRs, or says "merge if CI passes". Production deploys are a manual workflow that the owner approves.
  One deploy at the end is enough.
- Preview-deploy e2e on GitHub is occasionally flaky (network resets, a click before hydration). Rerun the failed job
  once before treating a failure as real.

## Done when

- `curl -H 'Accept-Language:' https://<preview>/` redirects to `/zh`, `en-US` goes to `/en`, and `ja` goes to `/zh`.
  `x-default` points to `/zh` in page heads and the sitemap.
- Every Studio page and dialog reads as Taiwan Chinese, apart from the keep-in-English terms and the owner's content.
  Dates read like `2026/10/29 下午 3:15`.
- All suites above are green, and `npm run build` succeeds.
- `docs/admin-architecture.md` is updated.

## Left to the builder

- How to split the work into PRs. Several area-sized PRs are fine (public default + shell + dates first, then
  content editors, settings and homepage, operations, server messages); so is one.
- Exact Chinese for strings the glossary doesn't cover, within the wording rules.
- The module name and shape of the date formatter.
- Locator strategy details in e2e, as long as the tests still check visible wording.
