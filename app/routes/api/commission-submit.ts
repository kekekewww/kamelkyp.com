import type { ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { cloudflareContext } from "../../lib/cloudflare/context";
import {
  commissionClosedResponse,
  isCommissionEnabled,
} from "../../lib/commission/availability.server";
import { enforceSubmissionRateLimit } from "../../lib/commission/submission-rate-limit.server";
import { submitCommission } from "../../lib/commission/submit.server";
import { previewDeck } from "../../lib/deck/gate.server";
import { isLocale, type Locale } from "../../lib/i18n/locale";
import { isServiceId } from "../../lib/services/service-id";

const TEST_SITE_KEY = "1x00000000000000000000AA";
const EnvelopeSchema = z.object({
  locale: z.string(),
  draft: z.unknown(),
  clientClaimedTotal: z.number().optional(),
  termVersionIds: z.array(z.string().min(1)),
  termsAccepted: z.literal(true),
  turnstileToken: z.string().min(1),
  existingCaseId: z
    .string()
    .regex(/^KAM-\d{8}-[0-9A-HJKMNP-TV-Z]{10}$/)
    .optional(),
});

const SAFE_CODES = new Set([
  "request_ip_missing",
  "submission_rate_limited",
  "terms_not_accepted",
  "term_version_mismatch",
  "active_price_rule_not_found",
  "active_terms_unavailable",
  "fx_rate_missing",
  "fx_rate_stale",
  "turnstile_missing",
  "turnstile_unavailable",
  "turnstile_expired",
  "turnstile_failed",
  "turnstile_hostname_mismatch",
  "turnstile_action_mismatch",
  "case_not_found",
  "case_payload_mismatch",
]);

// A closed service (no active price or terms) or no usable exchange rate for
// an English quote is not the visitor's mistake: the public code stays
// `service_unavailable` while the log names the cause.
const UNAVAILABLE_CODES = new Set([
  "active_price_rule_not_found",
  "active_terms_unavailable",
  "fx_rate_missing",
  "fx_rate_stale",
]);

function safeCode(error: unknown): string {
  if (error instanceof z.ZodError) return "validation_failed";
  if (error instanceof Error && SAFE_CODES.has(error.message)) {
    return error.message;
  }
  return "service_unavailable";
}

function localizedMessage(locale: Locale, code: string): string {
  if (code === "term_version_mismatch") {
    return locale === "zh"
      ? "條款已更新。請重新整理頁面，閱讀並同意新版條款後再送出。"
      : "The terms were updated. Reload the page, read and accept the new version, then submit again.";
  }
  if (code === "submission_rate_limited") {
    return locale === "zh"
      ? "嘗試次數過多，請稍後再試。"
      : "Too many attempts. Try again later.";
  }
  if (code === "fx_rate_missing" || code === "fx_rate_stale") {
    // Same words as the prepare route.
    return locale === "zh"
      ? "目前無法鎖定美金價格，請稍後再試。"
      : "The USD price cannot be locked right now. Try again later.";
  }
  if (code.startsWith("turnstile_")) {
    return locale === "zh"
      ? "防機器人驗證失敗，請重新驗證。"
      : "Bot verification failed. Verify again.";
  }
  return locale === "zh"
    ? "目前無法送出委託，請檢查資料後再試。"
    : "The commission could not be submitted. Check the details and try again.";
}

export async function action({ request, context }: ActionFunctionArgs) {
  const env = context.get(cloudflareContext).env;
  const requestIp = request.headers.get("CF-Connecting-IP");
  const rayId = request.headers.get("CF-Ray") ?? undefined;
  let locale: Locale = "zh";
  let serviceId: string | undefined;
  try {
    const parsed = EnvelopeSchema.parse(await request.json());
    if (!isLocale(parsed.locale)) throw new Error("locale_invalid");
    locale = parsed.locale;
    if (previewDeck(env) || !(await isCommissionEnabled(env.DB)))
      return commissionClosedResponse(locale);
    await enforceSubmissionRateLimit(env.SUBMISSION_RATE_LIMITER, requestIp);
    if (
      typeof parsed.draft === "object" &&
      parsed.draft !== null &&
      "serviceId" in parsed.draft &&
      typeof parsed.draft.serviceId === "string" &&
      isServiceId(parsed.draft.serviceId)
    ) {
      serviceId = parsed.draft.serviceId;
    }
    const usesTestChallenge = env.TURNSTILE_SITE_KEY === TEST_SITE_KEY;
    const result = await submitCommission({
      db: env.DB,
      locale,
      rawDraft: parsed.draft,
      clientClaimedTotal: parsed.clientClaimedTotal,
      termVersionIds: parsed.termVersionIds,
      termsAccepted: parsed.termsAccepted,
      turnstileToken: parsed.turnstileToken,
      turnstileSecret: env.TURNSTILE_SECRET,
      requestIp: requestIp ?? "",
      now: new Date().toISOString(),
      turnstileFetcher: fetch,
      allowedHostnames: new Set([
        usesTestChallenge ? "localhost" : new URL(env.APP_ORIGIN).hostname,
      ]),
      expectedAction: usesTestChallenge ? "test" : "commission-submit",
      googleUrl: env.APPS_SCRIPT_URL,
      googleSecret: env.APPS_SCRIPT_HMAC_SECRET,
      googleFetcher: fetch,
      existingCaseId: parsed.existingCaseId,
    });
    if (result.state === "pending_retry") {
      return Response.json(
        {
          ok: false,
          error: {
            code: "retry_required",
            message:
              locale === "zh"
                ? "表單或通知仍在同步中，請保留此頁並重試。"
                : "The form or notification is still syncing. Keep this page and retry.",
            retryCaseId: result.caseId,
          },
        },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }
    return Response.json(
      {
        ok: true,
        data: {
          caseId: result.caseId,
          serviceId: result.serviceId,
          submittedAt: result.submittedAt,
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Error && error.message === "commission_closed")
      return commissionClosedResponse(locale);
    const code = safeCode(error);
    console.error(JSON.stringify({ code, serviceId, rayId }));
    // Terms published while the page was open: the visitor reloads to read
    // and accept the new version (the wizard keeps the draft).
    const publicCode =
      code === "term_version_mismatch"
        ? "terms_changed"
        : code === "service_unavailable" || UNAVAILABLE_CODES.has(code)
          ? "service_unavailable"
          : "validation_failed";
    return Response.json(
      {
        ok: false,
        error: { code: publicCode, message: localizedMessage(locale, code) },
      },
      {
        status:
          code === "submission_rate_limited"
            ? 429
            : code === "term_version_mismatch"
              ? 409
              : 400,
        headers: { "cache-control": "no-store" },
      },
    );
  }
}
