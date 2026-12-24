import { createContext, RouterContextProvider } from "react-router";
import type { Env } from "../env.server";

interface CloudflareContextValue {
  deck?: boolean;
  env: Env;
  ctx: ExecutionContext;
  security: {
    nonce: string;
    requestId: string;
  };
}

export const cloudflareContext = createContext<CloudflareContextValue>();

export function createCloudflareContextProvider(
  env: Env,
  ctx: ExecutionContext,
  security: CloudflareContextValue["security"],
  deck = false,
) {
  const provider = new RouterContextProvider();
  provider.set(cloudflareContext, {
    env,
    ctx,
    security,
    ...(deck ? { deck } : {}),
  });
  return provider;
}
