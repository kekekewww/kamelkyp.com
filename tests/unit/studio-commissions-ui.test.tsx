/**
 * Studio Commissions inbox markup (wp1 §7.1): server-rendered with
 * react-dom/server inside a routes stub, the same way as the home tests.
 * Real data privacy (sentinels) is the worker and e2e tests' job; this
 * checks what the components themselves print.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";
import {
  CleanupDialog,
  cleanupSubmission,
} from "../../app/components/studio/commissions/cleanup-dialog";
import {
  CommissionsInbox,
  statusChangeMessage,
} from "../../app/components/studio/commissions/commissions-inbox";
import { cleanupFeedback } from "../../app/components/studio/commissions/needs-action";
import {
  EMPTY_QUEUE,
  enqueueSubmission,
  queuedCaseIds,
  STALE_PAGE_CODES,
  settleSubmission,
  useCommissionAction,
} from "../../app/components/studio/commissions/use-commission-action";
import { focusFallbackAfter } from "../../app/components/studio/commissions/use-focus-fallback";
import {
  StudioSessionProvider,
  ToastProvider,
} from "../../app/components/studio/ui";
import type {
  CleanupDueItem,
  CommissionCaseRow,
  CommissionsModel,
} from "../../app/lib/cms/schemas/commission";

function render(element: React.ReactNode, path = "/studio/commissions") {
  const Stub = createRoutesStub([
    {
      path: "/studio/commissions",
      Component: () => (
        <StudioSessionProvider
          initial={{ csrfToken: "csrf", csrfExpiresAt: "", ownerEmail: "o" }}
        >
          <ToastProvider>{element}</ToastProvider>
        </StudioSessionProvider>
      ),
    },
  ]);
  return renderToStaticMarkup(<Stub initialEntries={[path]} />);
}

const SERVICES: CommissionsModel["services"] = [
  { id: "full_mix", name: { zh: "完整歌曲混音", en: "Full Song Mixing" } },
  { id: "vocal_mix", name: { zh: "Vocal 混音", en: "Vocal Mixing" } },
  {
    id: "simple_transition",
    name: { zh: "單純歌曲銜接", en: "Simple Song Transition" },
  },
  {
    id: "edit_transition",
    name: { zh: "編輯／剪輯歌曲銜接", en: "Edited Song Transition" },
  },
];

const ID_1 = "KAM-20261001-E2E0000001";
const ID_2 = "KAM-20261001-E2E0000002";
const ID_3 = "KAM-20261001-E2E0000003";
const ID_4 = "KAM-20261001-E2E0000004";
const ID_5 = "KAM-20261001-E2E0000005";

const DUE: CleanupDueItem = {
  caseId: ID_4,
  serviceId: "simple_transition",
  status: "delivered",
  submittedAt: "2026-10-01T04:00:00.000Z",
  cleanupDueAt: "2026-10-08T00:00:00.000Z",
  studentReviewPending: false,
};

const DELIVERED: CommissionCaseRow = {
  caseId: ID_4,
  serviceId: "simple_transition",
  lockedPriceMinor: 1000,
  currency: "TWD",
  submittedAt: "2026-10-01T04:00:00.000Z",
  status: "delivered",
  cleanupDueAt: "2026-10-08T00:00:00.000Z",
  studentReviewPending: false,
  temporaryRecords: "kept",
};

function model(overrides: Partial<CommissionsModel> = {}): CommissionsModel {
  return {
    now: "2026-10-13T10:00:00.000Z",
    query: { status: null, service: null, cursor: null },
    cursorRejected: false,
    services: SERVICES,
    cases: [
      DELIVERED,
      {
        caseId: ID_3,
        serviceId: "full_mix",
        lockedPriceMinor: 5600,
        currency: "TWD",
        submittedAt: "2026-10-01T03:00:00.000Z",
        status: "pending_review",
        cleanupDueAt: null,
        studentReviewPending: true,
        temporaryRecords: "kept",
      },
      {
        caseId: ID_2,
        serviceId: "full_mix",
        lockedPriceMinor: 26000,
        currency: "USD",
        submittedAt: "2026-10-01T02:00:00.000Z",
        status: "in_production",
        cleanupDueAt: null,
        studentReviewPending: false,
        temporaryRecords: "kept",
      },
      {
        caseId: ID_1,
        serviceId: "full_mix",
        lockedPriceMinor: 8000,
        currency: "TWD",
        submittedAt: "2026-10-01T01:00:00.000Z",
        status: "pending_review",
        cleanupDueAt: null,
        studentReviewPending: false,
        temporaryRecords: "kept",
      },
    ],
    nextCursor: null,
    studentReviews: [
      {
        caseId: ID_3,
        serviceId: "full_mix",
        submittedAt: "2026-10-01T03:00:00.000Z",
        currency: "TWD",
        standardPriceMinor: 8000,
        studentPriceMinor: 5600,
      },
    ],
    cleanupDue: [DUE],
    ...overrides,
  };
}

/** The markup of one `<section id=…>` (sections are never nested). */
function section(html: string, id: string): string {
  const start = html.lastIndexOf("<section", html.indexOf(`id="${id}"`));
  expect(start, `section #${id}`).toBeGreaterThanOrEqual(0);
  return html.slice(start, html.indexOf("</section>", start));
}

/** The markup of the `<li>` that holds one case row. */
function row(html: string, caseId: string): string {
  const start = html.indexOf(`aria-label="案件 ${caseId}"`);
  expect(start, `row ${caseId}`).toBeGreaterThanOrEqual(0);
  return html.slice(
    html.lastIndexOf("<li", start),
    html.indexOf("</li>", start),
  );
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("CommissionsInbox", () => {
  it("lists the permanent case fields with stored prices and service names", () => {
    const html = render(<CommissionsInbox data={model()} />);
    for (const id of [ID_1, ID_2, ID_3, ID_4]) expect(html).toContain(id);
    expect(row(html, ID_1)).toContain("NT$8,000");
    expect(row(html, ID_2)).toContain("US$260.00");
    expect(row(html, ID_4)).toContain("NT$1,000");
    expect(row(html, ID_1)).toContain("2026/10/01");
    expect(row(html, ID_1)).toMatch(/lang="zh-Hant"[^>]*>完整歌曲混音</);
    expect(row(html, ID_1)).toMatch(/lang="en"[^>]*>Full Song Mixing</);
    expect(row(html, ID_1)).toMatch(
      /translate="no"[^>]*>KAM-20261001-E2E0000001</,
    );
    // The submitted date is the case ID's UTC date, and the header says so.
    expect(html).toContain("<span>送出日期（UTC）</span>");
    expect(row(html, ID_1)).toContain("送出日期（UTC）");
  });

  it("shows status words and markers, never colour alone", () => {
    const html = render(<CommissionsInbox data={model()} />);
    expect(row(html, ID_1)).toContain("待審閱");
    expect(row(html, ID_2)).toContain("製作中");
    expect(row(html, ID_3)).toContain("學生價待確認");
    expect(row(html, ID_4)).toContain("已交付");
    expect(row(html, ID_4)).toContain("待清理");
    const cleaned = render(
      <CommissionsInbox
        data={model({
          cases: [
            {
              ...DELIVERED,
              caseId: ID_5,
              cleanupDueAt: null,
              temporaryRecords: "removed",
            },
          ],
        })}
      />,
    );
    expect(row(cleaned, ID_5)).toContain("已清理");
  });

  it("labels each status control with its case and selects the current status", () => {
    const html = render(<CommissionsInbox data={model()} />);
    for (const [id, status] of [
      [ID_1, "pending_review"],
      [ID_2, "in_production"],
      [ID_4, "delivered"],
    ] as const) {
      const markup = row(html, id);
      const label = markup.match(
        new RegExp(
          `<label[^>]*for="([^"]+)"[^>]*>${escapeRegExp(id)} 的狀態</label>`,
        ),
      );
      expect(label, id).not.toBeNull();
      const select = markup.match(
        new RegExp(
          `<select[^>]*id="${escapeRegExp(label?.[1] ?? "")}"[^>]*>([\\s\\S]*?)</select>`,
        ),
      );
      expect(select, id).not.toBeNull();
      expect(select?.[1].match(/<option /g) ?? []).toHaveLength(8);
      expect(select?.[1]).toMatch(
        new RegExp(`<option value="${status}" selected="">`),
      );
      // Server markup (before hydration): Update is disabled, so an early
      // click cannot submit the plain form as a GET filter navigation. Once
      // hydrated it is `aria-disabled` while the selection is unchanged (not
      // `disabled`), so focus stays on it after a change lands (wp1 §4.10).
      expect(markup).toMatch(
        /<button[^>]*type="submit"[^>]*disabled=""[^>]*>更新<span class="visually-hidden"> KAM-\d{8}-E2E\d{7} 的狀態<\/span>/,
      );
    }
  });

  it("lists pending student prices with both stored prices and two decisions", () => {
    const html = render(<CommissionsInbox data={model()} />);
    const queue = section(html, "student-reviews");
    expect(queue).toContain("待確認的學生價");
    expect(queue).toContain(ID_3);
    expect(queue).toContain("NT$8,000");
    expect(queue).toContain("NT$5,600");
    expect(queue).toContain(
      `保留學生價<span class="visually-hidden"> ${ID_3}</span>`,
    );
    expect(queue).toContain(
      `改收原價<span class="visually-hidden"> ${ID_3}</span>`,
    );
    expect(queue).toContain(`aria-label="學生價，案件 ${ID_3}"`);
    expect(queue).toContain(
      "請先在 Google Form 確認學生證明。網站不會看到這份證明。",
    );
    expect(queue).toMatch(/<h2[^>]*tabindex="-1"/);
  });

  it("lists due cleanups with a confirm button, blocked while a student price is open", () => {
    const html = render(<CommissionsInbox data={model()} />);
    const queue = section(html, "cleanup-due");
    expect(queue).toContain("待清理");
    expect(queue).toContain(ID_4);
    expect(queue).toContain(`aria-label="清理，案件 ${ID_4}"`);
    expect(queue).toContain(
      '確認清理<span class="visually-hidden"> KAM-20261001-E2E0000004</span>',
    );
    expect(queue).not.toContain("請先決定學生價");
    expect(queue).toMatch(/<h2[^>]*tabindex="-1"/);

    const blocked = section(
      render(
        <CommissionsInbox
          data={model({
            cleanupDue: [{ ...DUE, studentReviewPending: true }],
          })}
        />,
      ),
      "cleanup-due",
    );
    expect(blocked).toContain("請先決定學生價");
    expect(blocked).toContain('href="#student-reviews"');
    expect(blocked).toMatch(
      /<button[^>]*disabled=""[^>]*>確認清理<span class="visually-hidden"> KAM-20261001-E2E0000004/,
    );
  });

  it("always renders both queues, with an empty line when there is nothing to do", () => {
    const html = render(
      <CommissionsInbox data={model({ studentReviews: [], cleanupDue: [] })} />,
    );
    expect(section(html, "student-reviews")).toContain("沒有待確認的學生價。");
    expect(section(html, "cleanup-due")).toContain("沒有待清理的案件。");
  });

  it("states the privacy rule and prints no identity data or record links", () => {
    const html = render(<CommissionsInbox data={model()} />);
    expect(html).toContain("<title>委託 — KAMEL STUDIO</title>");
    // The whole paragraph: JSX line breaks only fall between CJK and Latin.
    expect(html).toContain(
      "網站只保存案件編號、服務、鎖定價格、日期與狀態。完整需求請到 Google Form、對應的 Sheet 或 Gmail 查看。案件交付、取消或暫停七天後，請刪除那些紀錄，再到這裡確認清理。",
    );
    expect(html).not.toContain("@");
    expect(html).not.toMatch(/payload/i);
    expect(html).not.toMatch(/google_response/i);
    expect(html).not.toMatch(/href="https?:\/\//);
  });

  it("summarises the queues in the top bar", () => {
    const html = render(<CommissionsInbox data={model()} />);
    expect(html).toContain("0 件待審閱 · 1 筆學生價待確認 · 1 件待清理");
  });

  it("filters by status and service through a GET form without a cursor", () => {
    const html = render(
      <CommissionsInbox
        data={model({
          query: {
            status: "pending_review",
            service: "full_mix",
            cursor: null,
          },
        })}
      />,
      "/studio/commissions?status=pending_review&service=full_mix",
    );
    const at = html.indexOf('role="search"');
    expect(at).toBeGreaterThanOrEqual(0);
    const form = html.slice(
      html.lastIndexOf("<form", at),
      html.indexOf("</form>", at),
    );
    expect(form).toMatch(/<form[^>]*method="get"/);
    expect(form).toContain('aria-label="篩選案件"');
    expect(form).toMatch(/<select[^>]*name="status"/);
    expect(form).toMatch(/<select[^>]*name="service"/);
    expect(form).not.toContain('name="cursor"');
    expect(form).toMatch(/<option value="pending_review" selected="">待審閱</);
    expect(form).toMatch(/<option value="full_mix" selected="">完整歌曲混音</);
    expect(form).toContain(">全部<");
    expect(form).toContain("套用");
    expect(html).toContain("篩選 · 2");
    expect(html).toContain("清除篩選");
  });

  it("pages to older cases with the filters kept, and back to the newest", () => {
    const html = render(
      <CommissionsInbox
        data={model({
          query: {
            status: "pending_review",
            service: "full_mix",
            cursor: "a.b",
          },
          nextCursor: "c-d.e_f",
        })}
      />,
    );
    expect(html).toContain(
      'href="/studio/commissions?status=pending_review&amp;service=full_mix&amp;cursor=c-d.e_f"',
    );
    expect(html).toContain("更早的案件");
    expect(html).toContain(
      'href="/studio/commissions?status=pending_review&amp;service=full_mix"',
    );
    expect(html).toContain("最新的案件");
    expect(html).toContain('aria-label="案件分頁"');
  });

  it("explains a rejected page link", () => {
    const html = render(
      <CommissionsInbox data={model({ cursorRejected: true })} />,
    );
    expect(html).toContain("這個分頁連結已失效。目前顯示最新的案件。");
    expect(render(<CommissionsInbox data={model()} />)).not.toContain(
      "這個分頁連結已失效",
    );
  });

  it("has an empty state for no cases and for no matches", () => {
    const empty = render(
      <CommissionsInbox
        data={model({ cases: [], studentReviews: [], cleanupDue: [] })}
      />,
    );
    expect(empty).toContain("還沒有委託");
    expect(empty).toContain("有人送出委託表單後，案件會顯示在這裡。");
    const filtered = render(
      <CommissionsInbox
        data={model({
          cases: [],
          query: { status: "cancelled", service: null, cursor: null },
        })}
      />,
    );
    expect(filtered).toContain("沒有符合篩選條件的案件");
    expect(filtered).toContain("清除篩選");
  });

  it("says an empty older page has no older cases, not that there are none", () => {
    for (const status of [null, "cancelled"] as const) {
      const html = render(
        <CommissionsInbox
          data={model({
            cases: [],
            query: { status, service: null, cursor: "a.b" },
          })}
        />,
      );
      const cases = html.slice(html.indexOf('class="commissions-cases"'));
      expect(cases, String(status)).toContain("沒有更早的案件");
      expect(cases, String(status)).not.toContain("還沒有委託");
      expect(cases, String(status)).not.toContain("沒有符合篩選條件的案件");
      expect(cases, String(status)).toContain("最新的案件");
    }
  });
});

function DialogHarness({
  item,
  pending = [],
}: {
  item: CleanupDueItem;
  /** Cases whose cleanup is in flight or waiting on the queue's fetcher. */
  pending?: readonly string[];
}) {
  const real = useCommissionAction("/studio/commissions/cleanup", () => {});
  const action =
    pending.length > 0
      ? { ...real, busy: true, pendingCaseIds: new Set(pending) }
      : real;
  return (
    <CleanupDialog
      item={item}
      services={SERVICES}
      open
      action={action}
      error={null}
      onClose={() => {}}
    />
  );
}

describe("CleanupDialog", () => {
  it("ports the three-item checklist with a disabled confirm outside the form", () => {
    const html = render(<DialogHarness item={DUE} />);
    expect(html).toContain(`確認清理 ${ID_4}`);
    expect(html).toContain(
      "請先自行刪除以下資料。網站無法存取 Google 或 Gmail 的資料。",
    );
    expect(html).toContain("已刪除 Google Form 回覆與對應的 Sheet 資料列");
    const form = html.match(/<form[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/form>/);
    expect(form).not.toBeNull();
    const [, formId, body] = form ?? [];
    expect(html).toMatch(/<form[^>]*action="\/studio\/commissions\/cleanup"/);
    for (const name of [
      "googleRecordsDeleted",
      "gmailDeleted",
      "otherSensitiveCopiesDeleted",
    ]) {
      const input = body?.match(
        new RegExp(`<input[^>]*name="${name}"[^>]*>`),
      )?.[0];
      expect(input, name).toContain('type="checkbox"');
      expect(input, name).toContain('required=""');
    }
    expect(body).toMatch(
      new RegExp(
        `<input type="hidden" name="caseId" value="${escapeRegExp(ID_4)}"`,
      ),
    );
    expect(body).toContain("<fieldset");
    expect(body).toContain("<legend");
    const confirm = html.match(/<button[^>]*form="([^"]+)"[^>]*>/);
    expect(confirm?.[1]).toBe(formId);
    expect(confirm?.[0]).toContain('name="intent"');
    expect(confirm?.[0]).toContain('value="confirm-cleanup"');
    expect(confirm?.[0]).toContain('disabled=""');
    expect(html).toContain("勾選全部三項後才能繼續。");
    expect(html).toContain(
      "確認後，會移除這個案件在這裡的暫存紀錄，以及它在 Apps Script 紀錄表中的項目。永久紀錄會保留：案件編號、服務、鎖定價格、日期與狀態。Gmail 與 Google Drive 的垃圾桶，以及 Google 的備份，可能會依各自的保存期限保留資料。",
    );
    expect(html).not.toMatch(/href="https?:\/\//);
  });

  it("says Confirming only while this case's cleanup is in flight", () => {
    const confirmButton = (html: string) =>
      html.match(/<button[^>]*form="[^"]+"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
    // Another case's cleanup is in flight: this dialog has sent nothing.
    const other = confirmButton(
      render(<DialogHarness item={DUE} pending={[ID_5]} />),
    );
    expect(other).toContain("確認清理");
    expect(other).not.toContain("確認中");
    expect(other).not.toContain("aria-busy");
    const own = confirmButton(
      render(<DialogHarness item={DUE} pending={[ID_5, ID_4]} />),
    );
    expect(own).toContain("確認中…");
    expect(own).toContain('aria-busy="true"');
  });
});

describe("cleanupSubmission", () => {
  const fields = {
    intent: "confirm-cleanup",
    caseId: ID_4,
    googleRecordsDeleted: "on",
    gmailDeleted: "on",
    otherSensitiveCopiesDeleted: "on",
  };

  it("posts the confirmed checklist", () => {
    expect(cleanupSubmission(ID_4, true, new Set())).toEqual(fields);
  });

  it("still posts while another case's cleanup is in flight: the queue holds it", () => {
    expect(cleanupSubmission(ID_4, true, new Set([ID_5]))).toEqual(fields);
  });

  it("posts nothing twice for one case, nor before all three are checked", () => {
    expect(cleanupSubmission(ID_4, true, new Set([ID_4]))).toBeNull();
    expect(cleanupSubmission(ID_4, false, new Set())).toBeNull();
  });
});

describe("statusChangeMessage", () => {
  it("names the case and the new status, with the UTC cleanup day", () => {
    expect(statusChangeMessage("changed", ID_1, "pending_deposit", null)).toBe(
      `${ID_1} 已改為「待付訂金」。`,
    );
    expect(statusChangeMessage("undone", ID_1, "pending_review", null)).toBe(
      `${ID_1} 已改回「待審閱」。`,
    );
    expect(statusChangeMessage("unchanged", ID_1, "paused", null)).toBe(
      `${ID_1} 已經是「已暫停」。`,
    );
    // 17:30 UTC is already the next day in Taipei; the cleanup day stays UTC.
    expect(
      statusChangeMessage(
        "changed",
        ID_4,
        "delivered",
        "2026-10-28T17:30:00.000Z",
      ),
    ).toBe(`${ID_4} 已改為「已交付」。清理日：10月28日。`);
  });
});

describe("cleanupFeedback", () => {
  const sent = { intent: "confirm-cleanup", caseId: ID_4 };
  const failed = {
    ok: false as const,
    code: "cleanup_gateway_failed",
    message: "沒有刪除任何資料：Apps Script 紀錄表沒有確認。請稍後再試一次。",
  };

  it("shows a failure in the open dialog, so Retry is one click", () => {
    expect(cleanupFeedback(failed, sent, ID_4)).toEqual({
      close: false,
      inlineError: failed.message,
      toast: null,
    });
  });

  it("toasts a failure that arrives after the dialog was closed", () => {
    for (const openCaseId of [null, ID_5]) {
      expect(cleanupFeedback(failed, sent, openCaseId)).toEqual({
        close: false,
        inlineError: null,
        toast: { tone: "error", message: failed.message },
      });
    }
  });

  it("closes only the dialog of the confirmed case", () => {
    const done = cleanupFeedback(
      { ok: true, intent: "confirm-cleanup", caseId: ID_4 },
      sent,
      ID_4,
    );
    expect(done.close).toBe(true);
    expect(done.toast?.message).toBe(
      `已移除 ${ID_4} 的暫存紀錄。永久紀錄會保留。`,
    );
    expect(
      cleanupFeedback(
        { ok: true, intent: "confirm-cleanup", caseId: ID_4 },
        sent,
        ID_5,
      ).close,
    ).toBe(false);
    const stale = cleanupFeedback(
      {
        ok: false,
        code: "cleanup_not_due",
        message: "這個案件還不需要清理。",
      },
      sent,
      ID_4,
    );
    expect(stale).toEqual({
      close: true,
      inlineError: null,
      toast: { tone: "error", message: "這個案件還不需要清理。" },
    });
  });
});

describe("submission queue", () => {
  const a = { intent: "set-status", caseId: ID_1, status: "pending_deposit" };
  const b = { intent: "set-status", caseId: ID_2, status: "preview_approval" };
  const c = { intent: "set-status", caseId: ID_3, status: "in_production" };

  it("posts at once when nothing is in flight", () => {
    const step = enqueueSubmission(EMPTY_QUEUE, a, true);
    expect(step.post).toBe(a);
    expect(step.queue).toEqual({ inFlight: a, waiting: [] });
  });

  it("never posts over a submission in flight: the next one waits for it", () => {
    // A second post on the same fetcher would abort the first one.
    const first = enqueueSubmission(EMPTY_QUEUE, a, true);
    const second = enqueueSubmission(first.queue, b, true);
    expect(second.post).toBeNull();
    const third = enqueueSubmission(second.queue, c, false);
    expect(third.post).toBeNull();
    expect(queuedCaseIds(third.queue)).toEqual(new Set([ID_1, ID_2, ID_3]));

    const settledA = settleSubmission(third.queue);
    expect(settledA.finished).toBe(a);
    expect(settledA.post).toBe(b);
    expect(queuedCaseIds(settledA.queue)).toEqual(new Set([ID_2, ID_3]));
    const settledB = settleSubmission(settledA.queue);
    expect(settledB.finished).toBe(b);
    expect(settledB.post).toBe(c);
    const settledC = settleSubmission(settledB.queue);
    expect(settledC.finished).toBe(c);
    expect(settledC.post).toBeNull();
    expect(settledC.queue).toEqual(EMPTY_QUEUE);
  });

  it("waits for a busy fetcher even with nothing of its own in flight", () => {
    const step = enqueueSubmission(EMPTY_QUEUE, a, false);
    expect(step.post).toBeNull();
    const settled = settleSubmission(step.queue);
    // The finished request was not made through the queue: not reported.
    expect(settled.finished).toBeNull();
    expect(settled.post).toBe(a);
  });
});

describe("focusFallbackAfter", () => {
  it("checks focus at once after a success: its revalidation already ran", () => {
    expect(
      focusFallbackAfter({ ok: true, intent: "set-status", caseId: ID_1 }),
    ).toBe("now");
  });

  it("waits for the reload that a stale-page code asks for", () => {
    for (const code of STALE_PAGE_CODES) {
      expect(focusFallbackAfter({ ok: false, code, message: "m" }), code).toBe(
        "after-reload",
      );
    }
  });

  it("leaves focus alone when nothing leaves the page", () => {
    for (const code of ["cleanup_gateway_failed", "no_answer"]) {
      expect(
        focusFallbackAfter({ ok: false, code, message: "m" }),
        code,
      ).toBeNull();
    }
  });
});
