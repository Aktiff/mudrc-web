import { headers } from "next/headers";
import { cookies } from "next/headers";
import {
  getTipyBasePath,
  isTipyHostname,
  tipyHref,
  tipyPublicOrigin,
} from "@/lib/tipy-config";
import {
  TIPY_SESSION_COOKIE,
  verifyTipySessionToken,
  type TipySessionUser,
} from "@/lib/tipy-auth";

export function tipyRequestContext() {
  const h = headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "";
  const proto = h.get("x-forwarded-proto") || h.get("x-forwarded-protocol") || null;
  const origin = tipyPublicOrigin(host, proto);
  let originHost = "";
  try {
    originHost = new URL(origin).hostname;
  } catch {
    originHost = "";
  }
  const basePath = isTipyHostname(originHost) ? "" : getTipyBasePath(host);
  return {
    host,
    proto,
    basePath,
    origin,
    href: (path: string) => tipyHref(basePath, path),
    absolute: (path: string) => `${origin}${tipyHref(basePath, path)}`,
  };
}

export function getTipySessionFromCookies(): TipySessionUser | null {
  const jar = cookies();
  return verifyTipySessionToken(jar.get(TIPY_SESSION_COOKIE)?.value);
}
