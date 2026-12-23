import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../../lib/cloudflare/context";
import { json, stream, ticket } from "../../lib/deck/play.server";

export function loader({ request, context }: LoaderFunctionArgs) {
  return stream(context.get(cloudflareContext).env, request, false);
}
export async function action({ request, context }: ActionFunctionArgs) {
  if (
    request.method !== "POST" ||
    request.headers.get("Origin") !== new URL(request.url).origin ||
    request.headers.get("Content-Type")?.split(";")[0] !== "application/json"
  )
    throw new Response(null, { status: 403 });
  return json(
    await ticket(
      context.get(cloudflareContext).env,
      false,
      await request.json().catch(() => null),
    ),
  );
}
