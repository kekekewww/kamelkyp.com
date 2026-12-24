import { type LoaderFunctionArgs, redirect } from "react-router";
import { cloudflareContext } from "../lib/cloudflare/context";
import { getPreferredLocale } from "../lib/i18n/locale-cookie.server";

export function loader({ request, context }: LoaderFunctionArgs) {
  const locale = getPreferredLocale({
    chineseFirst: context?.get(cloudflareContext)?.deck || undefined,
    cookieHeader: request.headers.get("cookie"),
    acceptLanguage: request.headers.get("accept-language"),
  });
  return redirect(`/${locale}`, {
    headers: {
      "cache-control": "private, no-store",
      vary: "Accept-Language, Cookie",
    },
  });
}
