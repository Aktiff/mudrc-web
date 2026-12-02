import { NextRequest, NextResponse } from "next/server";
import {
  TIPY_OAUTH_STATE_COOKIE,
  TIPY_SESSION_COOKIE,
  createTipySessionToken,
  exchangeGoogleCode,
  tipyOAuthRedirectUri,
  tipySessionCookieOptions,
} from "@/lib/tipy-auth";
import { getTipyBasePath, tipyHref } from "@/lib/tipy-config";
import { upsertTipyUser } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto");
  const basePath = getTipyBasePath(host);
  const home = tipyHref(basePath, "/");

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const err = req.nextUrl.searchParams.get("error");
  const cookieState = req.cookies.get(TIPY_OAUTH_STATE_COOKIE)?.value;

  const fail = (msg: string) => {
    const url = req.nextUrl.clone();
    url.pathname = home;
    url.search = `?authError=${encodeURIComponent(msg)}`;
    const res = NextResponse.redirect(url);
    res.cookies.set(TIPY_OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };

  if (err) return fail(err);
  if (!code || !state || !cookieState || state !== cookieState) {
    return fail("Neplatný OAuth state.");
  }

  try {
    const redirectUri = tipyOAuthRedirectUri(host, proto);
    const profile = await exchangeGoogleCode({ code, redirectUri });
    const user = await upsertTipyUser(profile);
    const token = createTipySessionToken({
      userId: user.id,
      googleId: user.googleId,
      email: user.email,
      name: user.name,
      picture: user.picture,
    });

    const url = req.nextUrl.clone();
    url.pathname = home;
    url.search = "";
    const res = NextResponse.redirect(url);
    res.cookies.set(TIPY_SESSION_COOKIE, token, tipySessionCookieOptions());
    res.cookies.set(TIPY_OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "OAuth zlyhal";
    return fail(message);
  }
}
