# Chinese-first Site and Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** kamelkyp.com defaults to `/zh` (English stays second), and every word the owner reads in the Studio is Taiwan-usage Traditional Chinese.

**Architecture:**
- **Public side:** one rule changes, the `/` locale negotiation, plus one constant, the `x-default` locale.
- **Studio:** English literals are replaced in place; there is no message catalogue, because Studio has one language.
- **Dates:** every Studio date goes through one new formatter module in Taipei time. The commissions inbox is the exception and stays UTC.
- **Tests:** they pin the visible wording, so each task first rewrites its tests to the Chinese copy (red), then translates (green).

**Tech Stack:** React Router 8, TypeScript, Cloudflare Workers, Vitest (unit + workers pool), Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-10-29-chinese-first-design.md`. Read it first. Its **wording rules and glossary are binding** for every task, including the keep-in-English list and the Home / Homepage rule.

## Global Constraints

- Language: Taiwan usage of Traditional Chinese. No simplified forms. No mainland wording (视频/默认/信息/用户/保存).
- Kept in English: SEO, URL, CTA, Showreel, and product and brand names: YouTube, Google Drive, Google Form, Cloudflare Access, Turnstile, Kamel, KAMEL STUDIO, Studio.
- Full-width punctuation in Chinese sentences (，。：「」？). One half-width space between Chinese and Latin letters or digits (`共 8 項`, `SEO 標題`).
- Never translate data or code: intent values, `code` fields, route paths, query keys, CSS classes, data attributes, test IDs, `safeErrorLog` codes, code comments. Code-like Zod messages (`href_invalid`, `slug_invalid`, `invalid_preview_range`) stay as they are.
- Never change the owner's content, the public-site copy (`app/lib/i18n/copy.ts`), keyboard shortcut keys, or money formatting (`NT$8,000`, `US$`).
- No new dependencies and no `package-lock.json` change. Never `git stash`. Biome runs with `--error-on-warnings`.
- Glossary additions made during the build: `Untitled` → 未命名, `Unknown action` → 未知的操作. Group labels CONTENT / SITE / SETTINGS / OPERATIONS → 內容 / 網站 / 設定 / 營運. The settings item "Site" → 網站設定, to tell it apart from the 網站 group.
- Commands:
  - `npm run test:unit`, `npm run test:worker`, `npm run test:e2e:ci`;
  - `STUDIO_E2E_PORT=5174 npm run test:e2e:studio` (use 5174, because 5173 is held by another process on this machine);
  - `npx tsc --noEmit -p .`, `npm run build`.
- One branch, `claude/chinese-first`, one commit or more per task, and one PR at the end (Task 8).

## Review Focus

1. **Accept-Language with q-values, `q=0` and malformed entries:** `en;q=0.5,zh;q=0.8` → zh, `zh;q=0,en` → en, `en;q=abc,zh` → zh. Tests in Task 1.
2. **Times near Taipei midnight:** 16:30 UTC is 00:30 the next day in Taipei. Absolute formats show `上午 12:30`, and relative days count Taipei calendar days. Tests in Task 2.
3. **Commission dates near Taipei midnight stay on the UTC date** that matches the case ID, and the screen says UTC. Test in Task 7.
4. **Server validation issues (422) reach the form in Chinese,** e.g. a bad URL in settings, not "Enter an address.". Test in Task 6.
5. **`<html lang>`:** Studio pages use `zh-Hant`, while `/studio/preview/...?locale=en` keeps `en`. Test in Task 3.

---

### Task 1: Public site defaults to Chinese

**Files:**
- Modify: `app/lib/i18n/locale-cookie.server.ts` (`getPreferredLocale`), `app/lib/seo/urls.ts:19` (`X_DEFAULT_LOCALE`)
- Test: `tests/unit/locale.test.ts`, `tests/unit/seo.test.ts`, `tests/unit/public-meta.test.ts`, `tests/e2e/seo.spec.ts`
- Docs: `docs/runbooks/release-checklist.md` §F, only if it states the default locale

**Interfaces:**
- Produces: `getPreferredLocale({ cookieHeader, acceptLanguage }): Locale`. The signature is unchanged; only the behaviour changes.

- [ ] **Step 1: Write the failing tests.** In `tests/unit/locale.test.ts`, replace the `ja-JP → en` expectation and add a table test `"defaults to zh unless English comes before Chinese"`:

```ts
const cases: Array<[string | null, "zh" | "en"]> = [
  [null, "zh"], ["", "zh"], ["*", "zh"], ["fr-CA", "zh"], ["ja-JP", "zh"],
  ["en-US,en;q=0.9", "en"], ["zh-TW,zh;q=0.9,en;q=0.8", "zh"],
  ["ja,en-US;q=0.9,zh;q=0.8", "en"], ["en;q=0.5,zh-TW;q=0.8", "zh"],
  ["zh;q=0,en", "en"], ["en;q=abc,zh", "zh"], ["EN-gb", "en"],
];
for (const [acceptLanguage, expected] of cases) {
  expect(getPreferredLocale({ cookieHeader: null, acceptLanguage })).toBe(expected);
}
```

  Keep the existing "cookie wins" test (`kamel_locale=en` with `zh-TW` → `en`). In `tests/unit/seo.test.ts` and `tests/unit/public-meta.test.ts`, change every `x-default` expectation from `/en…` to the matching `/zh…` URL. In `tests/e2e/seo.spec.ts`, update any `x-default` or root-redirect assertion the same way.

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run --config vitest.config.ts tests/unit/locale.test.ts tests/unit/seo.test.ts tests/unit/public-meta.test.ts`. Expected: FAIL on `ja-JP`/`null`/`*`, and on `x-default` still pointing at `/en`.

- [ ] **Step 3: Implement.** In `getPreferredLocale`, the cookie still wins first. Otherwise:
  - split the header on `,`;
  - for each entry, read the tag (`trim`, lowercase) and `q`: `q` defaults to 1; a non-numeric `q` drops the entry; `q <= 0` drops the entry;
  - stable-sort the entries by `q`, descending;
  - return `zh` for the first tag whose primary subtag is `zh`, or `en` for `en`;
  - if neither appears, return `zh`.

  Set `X_DEFAULT_LOCALE: Locale = "zh"`.

- [ ] **Step 4: Run and confirm green.** Run the same command, then `npm run test:unit`. Expected: all pass.

- [ ] **Step 5: Commit.** `git commit -m "feat(i18n): the site defaults to Chinese unless the browser prefers English"`, with the attribution trailer.

---

### Task 2: One Taipei-time formatter for every Studio date

**Files:**
- Create: `app/lib/time/studio-display.ts`
- Modify: `app/lib/time/taipei.ts` (export `taipeiParts`)
- Modify (switch to the new functions):
  - `projects/project-editor.tsx` (`clock`), `recognition/kit/editor-frame.tsx` (`clock`), `settings/form-kit.tsx:129`, `ui/editor-state.ts` (`clock`);
  - `home/format.ts` (`relativeTime`), `projects/project-list.ts` (`relativeTime` and the line-103 date), `music/music-list.tsx:58`, `recognition/kit/editorial.ts:21`;
  - `media/asset-detail.tsx:256`, `media/library.tsx:417`, `settings/settings-editor.tsx:187`;
  - the `formatTaipei` / `taipeiDate` uses in `pricing/{fx-status,price-history,price-version-editor,pricing-index}.tsx` and `terms/{term-editor,term-history,terms-index}.tsx`;
  - every importer of the removed local `relativeTime` (`studio-home.tsx`, `projects-list-view.tsx`, `recognition-list.tsx`, `service-list.tsx`, `writing-list.tsx`, …; find them with `git grep -n relativeTime app`).

  All the bare paths above are under `app/components/studio/`. `commissions/format.ts` is **not** touched here (Task 7).
- Test: create `tests/unit/studio-display.test.ts`, and update the relative-time and clock assertions in existing tests (find them with `git grep -nE "min ago|just now|yesterday| d ago|h ago" tests`).

**Interfaces:**
- Produces, all in `app/lib/time/studio-display.ts`; each returns `""` for an unparseable input:
  - `studioDateTime(iso: string): string`, e.g. `2026/10/29 下午 3:15`;
  - `studioTime(iso: string): string`, e.g. `下午 2:02`;
  - `studioDate(iso: string): string`, e.g. `2026/09/02`;
  - `studioRelative(iso: string, nowIso: string): string`.
- Consumes: `taipeiParts(iso): { year; month; day; hour; minute } | null` from `taipei.ts`, newly exported.

- [ ] **Step 1: Write the failing test** `tests/unit/studio-display.test.ts`:

```ts
expect(studioDateTime("2026-10-29T07:15:00Z")).toBe("2026/10/29 下午 3:15");
expect(studioDateTime("2026-10-28T16:05:00Z")).toBe("2026/10/29 上午 12:05");
expect(studioDateTime("2026-10-29T04:00:00Z")).toBe("2026/10/29 下午 12:00");
expect(studioTime("2026-10-29T06:02:00Z")).toBe("下午 2:02");
expect(studioDate("2026-09-01T16:30:00Z")).toBe("2026/09/02");
expect(studioDateTime("nope")).toBe("");
const now = "2026-10-29T07:00:00Z"; // Taipei 15:00
expect(studioRelative("2026-10-29T06:59:30Z", now)).toBe("剛剛");
expect(studioRelative("2026-10-29T07:05:00Z", now)).toBe("剛剛"); // future
expect(studioRelative("2026-10-29T06:55:00Z", now)).toBe("5 分鐘前");
expect(studioRelative("2026-10-29T04:00:00Z", now)).toBe("3 小時前");
expect(studioRelative("2026-10-28T16:30:00Z", now)).toBe("14 小時前"); // Taipei 00:30 same day
expect(studioRelative("2026-10-28T15:30:00Z", now)).toBe("昨天"); // Taipei 23:30 previous day
expect(studioRelative("2026-10-26T07:00:00Z", now)).toBe("3 天前");
expect(studioRelative("2026-09-02T07:00:00Z", now)).toBe("9月2日");
expect(studioRelative("2025-12-31T07:00:00Z", now)).toBe("2025/12/31");
expect(studioRelative("bad", now)).toBe("");
```

- [ ] **Step 2: Run and confirm it fails.** Run `npx vitest run --config vitest.config.ts tests/unit/studio-display.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement** using `taipeiParts`. Do not use `Intl` output for these formats, because ICU spacing varies between Node and workerd.
  - Absolute formats: hour12 = `h % 12 || 12`, period = `h < 12 ? "上午" : "下午"`, minutes 2-digit, month and day 2-digit.
  - Relative rules:
    - under 60 s, or in the future → 剛剛;
    - under 60 min → `N 分鐘前`;
    - same Taipei calendar day → `N 小時前`;
    - previous Taipei day → 昨天;
    - under 7 Taipei days → `N 天前`;
    - same Taipei year → `M月D日` (no padding);
    - otherwise `studioDate`.

  Then switch every listed call site, delete the local `relativeTime` and `clock` helpers, and remove `editor-state.ts`'s `timeZone` parameter if nothing needs a zone other than Taipei.

- [ ] **Step 4: Update the existing assertions** found by the `git grep` above to the new Chinese output. Then run `npm run test:unit` and `npx tsc --noEmit -p .`. Expected: all pass, with no type errors.

- [ ] **Step 5: Commit.** `git commit -m "feat(studio): one Taipei-time formatter in Chinese for every Studio date"`.

---

### Task 3: Shell, document language, error and preview chrome

**Files:**
- Modify:
  - `app/components/studio/shell/{nav.ts,studio-shell.tsx,studio-page.tsx}`, plus the keyboard-shortcuts dialog (`git grep -ln "Keyboard shortcuts" app`);
  - `app/components/studio/error-view.tsx`;
  - `app/routes/studio/{root.tsx,shell.tsx}`, `app/routes/studio/preview/layout.tsx`, and the preview bar component (`git grep -ln "preview-bar\|PreviewBar" app/components`);
  - `app/lib/cms/public/meta.ts:100`, `app/root.tsx:61-67` (`documentLanguage`), `app/styles/studio/base.css` (the `.studio :lang(zh)` rule).
- Test: `tests/unit/{studio-shell.test.tsx,preview-bar.test.tsx,studio-error-view.test.tsx}`, `tests/e2e-studio/{shell.spec.ts,seo.spec.ts,wp5-admin-legacy.spec.ts}`

**Interfaces:**
- Produces:
  - nav labels:
    - groups: 內容 / 網站 / 設定 / 營運;
    - items: 總覽, 作品, 音樂, 獲獎與肯定, 文章, 服務, 主頁, 社群連結, 媒體庫, 品牌, 網站設定, 分類與標籤, 頁尾, 委託, 價格, 條款;
    - links: 預覽網站, 正式網站, 登出, 鍵盤快捷鍵, 跳至主要內容.

    Later tasks' e2e tests locate pages by these names.
  - `StudioPage` titles stay `` `${title} — KAMEL STUDIO` ``, with Chinese `title` values.

- [ ] **Step 1: Write the failing tests.**
  - `studio-error-view.test.tsx`:
    - 403 copy: title `登入後才能開啟 Studio`, body `Studio 受 Cloudflare Access 保護。請以站主帳號登入，再重新整理此頁。`, link `重新登入`;
    - 404: `找不到這個 Studio 頁面` / `請檢查網址，或回到 Studio 總覽。` / link `回到 Studio 總覽`;
    - 500: `發生錯誤` / `請重新整理頁面再試一次。這個分頁中未儲存的編輯會保留。`.
  - `studio-shell.test.tsx` and `shell.spec.ts`: the nav names above, and the attention count `8 項需要處理` (pattern `` `${n} 項需要處理` ``).
  - Add to `shell.spec.ts`: `/studio` has `html[lang="zh-Hant"]`; `/studio/preview/home?locale=en` has `html[lang="en"]`; `/studio/preview/home` has `html[lang="zh-Hant"]`.
  - `preview-bar.test.tsx`: the bar's labels in Chinese, and the preview `<title>` `` `預覽：${title} — KAMEL STUDIO` ``, with `未命名` when there is no title.

- [ ] **Step 2: Run and confirm they fail.**
  - `npx vitest run --config vitest.config.ts tests/unit/studio-shell.test.tsx tests/unit/preview-bar.test.tsx tests/unit/studio-error-view.test.tsx`
  - `STUDIO_E2E_PORT=5174 npx playwright test -c playwright.studio.config.ts tests/e2e-studio/shell.spec.ts`

  Expected: FAIL on the English copy and `lang="en"`.

- [ ] **Step 3: Implement.**
  - Translate the listed files, following the spec's glossary and wording rules.
  - In `app/root.tsx`, non-preview Studio routes get `"zh-Hant"`.
  - In `base.css`, narrow `.studio :lang(zh)` so it only reaches content-preview text. Studio chrome keeps its current line height; compare a screenshot of `/studio` before and after.

- [ ] **Step 4: Run and confirm green.** Run the Step 2 commands plus `seo.spec.ts` and `wp5-admin-legacy.spec.ts` (update their English locators first). Expected: all pass.

- [ ] **Step 5: Commit.** `git commit -m "feat(studio): Chinese shell, error screen and preview chrome; Studio pages are zh-Hant"`.

---

### Task 4: Shared Studio UI kit and server plumbing

**Files:**
- Modify:
  - `app/components/studio/ui/**` (23 files), `app/components/studio/blocks/**`, `app/components/studio/settings/form-kit.tsx`;
  - `app/lib/cms/studio/responses.ts`, `app/lib/cms/validation.ts`, `app/lib/cms/db/errors.ts`, `app/lib/cms/studio/session.client.ts` (callers' "Session expired…" copy);
  - `app/routes/api/studio/*.ts` (any message strings).
- Test: `tests/unit/{studio-ui.test.tsx,upload-ui.test.tsx,studio-blocks.test.tsx}`, plus worker tests asserting `responses.ts` / `validation.ts` messages (`git grep -nE "Unknown action|Session expired" tests`).

**Interfaces:**
- Produces:
  - bilingual field markers `中文` / `英文`, replacing `ZH` / `EN`, wherever the shared localized-field components render them;
  - shared button and banner copy: 儲存, 儲存草稿, 發布, 取消發布, 取消, 捨棄變更, 尚未儲存的變更, 還原, 刪除, 預覽, 上傳;
  - `unknownIntent` message `` `未知的操作${intent ? `「${intent}」` : ""}。` ``;
  - session-expired message `登入已過期。請重新登入後再試一次。`.

  Tasks 5–7 rely on these exact words.

- [ ] **Step 1: Write the failing tests.** Change the English expectations in the listed tests to the Chinese copy above. Add one assertion that a localized field renders `中文` and `英文` labels.
- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run --config vitest.config.ts tests/unit/studio-ui.test.tsx tests/unit/upload-ui.test.tsx tests/unit/studio-blocks.test.tsx` and the affected worker test files. Expected: FAIL.
- [ ] **Step 3: Translate the listed files.** Translate every user-visible string: text, `aria-label`, `title`, `placeholder`, `alt`, confirm text, toasts, and server `message:`. Keep `code` values.
- [ ] **Step 4: Run and confirm green.** Run `npm run test:unit` and `npm run test:worker`. Expected: all pass.
- [ ] **Step 5: Commit.** `git commit -m "feat(studio): Chinese shared form kit, blocks and server responses"`.

---

### Task 5: Content editors (projects, music, recognition, writing, services)

**Files:**
- Modify:
  - `app/components/studio/{projects,music,recognition,writing,services}/**`, except `services/price.ts` money formatting;
  - `app/routes/studio/{projects,music,recognition,writing}/*.tsx` and `app/routes/studio/services/{list,new,edit}.tsx`;
  - `app/lib/cms/repositories/{projects,music,recognition,services}.server.ts` (messages).
- Test:
  - `tests/unit/{studio-project-ui.test.tsx,studio-project-form.test.ts,studio-p4-services.test.tsx,studio-editorial-screens.test.tsx}`;
  - `tests/unit/studio-p4-format.test.ts`, only its `service prices` / `groupServices` blocks. Its `relativeTime` block belongs to Task 2.
  - `tests/worker/{studio-projects,studio-music,studio-recognition}.test.ts`;
  - `tests/e2e-studio/p1-projects.spec.ts`.

**Interfaces:**
- Consumes: Task 2's formatter, Task 3's nav names, Task 4's shared copy.

- [ ] **Step 1:** Rewrite the listed tests' English expectations and locators to the Chinese copy the screens will show. Status names: 草稿 / 已發布 / 已封存 / 已排程. Featured: 精選. Slug: 網址代稱.
- [ ] **Step 2:** Run the listed unit and worker files and `p1-projects.spec.ts` (with `STUDIO_E2E_PORT=5174`). Expected: FAIL.
- [ ] **Step 3:** Translate the listed files.
- [ ] **Step 4:** Run the Step 2 tests plus `npm run test:unit` and `npm run test:worker`. Expected: all pass.
- [ ] **Step 5: Commit.** `git commit -m "feat(studio): Chinese content editors"`.

---

### Task 6: Dashboard, homepage, media, social links, settings and footer

**Files:**
- Modify:
  - `app/components/studio/{home,homepage,media,social,settings,footer}/**`, except `form-kit.tsx` (Task 4);
  - `app/routes/studio/{home,homepage,social}.tsx`, `app/routes/studio/media/*.tsx`, `app/routes/studio/settings/*.tsx`;
  - `app/lib/cms/repositories/{studio-home,homepage,media-library,social-links,footer,taxonomies}.server.ts`;
  - `app/lib/cms/settings-write.server.ts`, `app/lib/cms/taxonomy.server.ts`, `app/lib/cms/media/{assets,upload}.server.ts`;
  - the user-facing messages in `app/lib/cms/schemas/*.ts` except `term-draft.ts` (Task 7). For example, `"Enter an address."` → `請輸入網址。`, `"This address is too long."` → `網址太長。`, `"Remove the user name and password from the address."` → `請移除網址中的使用者名稱與密碼。`.
  - In `homepage.server.ts`, change `entryFromRow`'s `"Untitled"` to `未命名`.
- Test:
  - `tests/unit/{studio-p4-home.test.tsx,studio-p4-settings.test.tsx,studio-footer-ui.test.tsx}`;
  - `tests/worker/{studio-home.test.ts,studio-home-commission-closed.test.ts,studio-homepage.test.ts,studio-settings-write.test.ts,studio-social.test.ts,studio-footer.test.ts}`;
  - `tests/e2e-studio/{p2-media.spec.ts,footer.spec.ts,p6-feedback.spec.ts}`.

- [ ] **Step 1:** Rewrite those tests' English expectations and locators. Add the Review Focus #4 test in `tests/worker/studio-settings-write.test.ts`: saving brand settings with an invalid social or CTA URL returns 422, and its `issues` message is the Chinese text (`請輸入網址。` or the matching translated message).
- [ ] **Step 2:** Run the listed unit, worker and e2e files. Expected: FAIL.
- [ ] **Step 3:** Translate the listed files. The dashboard heading and its title are 總覽; the homepage editor is 主頁.
- [ ] **Step 4:** Run the Step 2 tests plus `npm run test:unit` and `npm run test:worker`. Expected: all pass.
- [ ] **Step 5: Commit.** `git commit -m "feat(studio): Chinese dashboard, homepage, media, social, settings and footer"`.

---

### Task 7: Operations (commissions, pricing, terms)

**Files:**
- Modify:
  - `app/components/studio/{commissions,pricing,terms}/**`;
  - `app/routes/studio/commissions/*`, `app/routes/studio/services/{pricing,pricing-edit,terms,terms-edit}.tsx`;
  - `app/lib/cms/repositories/{commissions,pricing,terms}.server.ts`, `app/lib/cms/schemas/term-draft.ts`.
- Test:
  - `tests/unit/{studio-commissions-format.test.ts,studio-commissions-ui.test.tsx,studio-pricing-ui.test.tsx,studio-terms-ui.test.tsx}`;
  - `tests/worker/{studio-terms.test.ts,studio-pricing.test.ts}`;
  - `tests/e2e-studio/{commissions.spec.ts,wp2-pricing-terms.spec.ts}`.

**Interfaces:**
- Produces, in `commissions/format.ts` (UTC is kept on purpose):
  - `formatCaseDate(iso): string` returns UTC `YYYY/MM/DD`;
  - `formatShortDate(iso): string` returns UTC `M月D日`.

- [ ] **Step 1: Write the failing tests.**
  - In `studio-commissions-format.test.ts`:
    - `formatCaseDate("2026-10-20T18:00:00Z")` → `"2026/10/20"`;
    - Review Focus #3: `formatCaseDate("2026-10-28T17:30:00Z")` → `"2026/10/28"`, even though that is 10/29 in Taipei;
    - `formatShortDate("2026-10-20T18:00:00Z")` → `"10月20日"`.
  - In `studio-commissions-ui.test.tsx`, the submitted-date column header contains `（UTC）`.
  - Terms copy:
    - review checkbox `已由合格的法律專業人士審閱此版本。`;
    - buttons `發布中文版` / `發布英文版`.
  - FX refresh copy in `studio-pricing.test.ts`:
    - success contains `匯率已更新：1 TWD = ` and `（匯率日期 2026-10-14）`;
    - failure `匯率服務沒有回應，請稍後再試。`.
  - Rewrite the remaining English expectations and locators in the listed files.
- [ ] **Step 2: Run them and confirm they fail.** Run the listed unit, worker and e2e files. Expected: FAIL.
- [ ] **Step 3: Translate the listed files and change both formatters.** The FX success message is `` `匯率已更新：1 TWD = ${formatFxRate(...)} USD（匯率日期 ${snapshot.rateDate}）。` ``. Keep the ISO rate date, since it identifies the data.
- [ ] **Step 4: Run and confirm green.** Run the Step 2 tests plus `npm run test:unit` and `npm run test:worker`. Expected: all pass.
- [ ] **Step 5: Commit.** `git commit -m "feat(studio): Chinese commissions, pricing and terms; commission dates stay UTC"`.

---

### Task 8: Leftover sweep, docs, full verification, PR

**Files:**
- Modify: anything the sweep finds, `tests/e2e-studio/wp7-final-sweep.spec.ts`, `docs/admin-architecture.md:9`
- Create: none

- [ ] **Step 1: Run the leftover scan** and review every hit:

```bash
git grep -nE '>[^<{}]*\b[A-Za-z]{3,} [A-Za-z]{3,}[^<{}]*<|"[A-Z][a-z]+( [A-Za-z]+)+[.?!]?"|(aria-label|title|placeholder|alt)="[A-Za-z][^"]*"' -- app/components/studio app/routes/studio app/routes/api/studio app/lib/cms
```

  Translate every user-visible hit. Leave code, comments, codes, keep-in-English terms and seed content.

- [ ] **Step 2:** Update `wp7-final-sweep.spec.ts` locators. Replace the "Studio chrome is English" sentence in `docs/admin-architecture.md` with: the Studio interface is Taiwan-usage Traditional Chinese, the glossary is in `docs/superpowers/specs/2026-10-29-chinese-first-design.md`, and the owner's content keeps its zh/en fields.

- [ ] **Step 3: Full verification.** Run:
  - `npx biome check --error-on-warnings .` (or the repo's lint script);
  - `npx tsc --noEmit -p .`, `npm run test:unit`, `npm run test:worker`;
  - `npm run test:e2e:ci`, `STUDIO_E2E_PORT=5174 npm run test:e2e:studio`;
  - `npm run build`.

  Expected: all green. If `test:e2e:ci` fails only with ECONNREFUSED, rerun it once.

- [ ] **Step 4: Manual read-through.** On `STUDIO_E2E_PORT=5174 npm run dev` with the Studio e2e owner env, take a screenshot of:
  - each nav page;
  - one editor per content type, the pricing and terms editors, a commission detail, and the homepage editor;
  - the shortcuts dialog.

  Read each one for leftover English and awkward wording, fix what you find, and save the screenshots for the owner.

- [ ] **Step 5: Commit, push, PR.** Commit the fixes as `fix(studio): last English strings and docs`. Push `claude/chinese-first` and open one PR against `main`. Its body:
  - links the spec and this plan;
  - lists the builder calls (Home 總覽 / Homepage 主頁, commission dates UTC, unknown browser languages → zh, CJK–Latin spacing, Studio line height);
  - includes the screenshots.
