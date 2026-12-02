import { NextRequest, NextResponse } from "next/server";
import {
  TIPY_OAUTH_STATE_COOKIE,
  createOAuthState,
  googleAuthUrl,
  tipyOAuthRedirectUri,
  tipySessionCookieOptions,
} from "@/lib/tipy-auth";
import { tipyAllowDevLogin, tipyGoogleConfigured, tipyHref, getTipyBasePath } from "@/lib/tipy-config";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto");
  const basePath = getTipyBasePath(host);

  if (!tipyGoogleConfigured()) {
    if (tipyAllowDevLogin()) {
      const url = req.nextUrl.clone();
      url.pathname = tipyHref(basePath, "/");
      url.searchParams.set("devLogin", "1");
      return NextResponse.redirect(url);
    }
    return NextResponse.json(
      { error: "Google OAuth nie je nastavené (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)." },
      { status: 503 }
    );
  }

  const state = createOAuthState();
  const redirectUri = tipyOAuthRedirectUri(host, proto);
  const authUrl = googleAuthUrl({ redirectUri, state });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(TIPY_OAUTH_STATE_COOKIE, state, {
    ...tipySessionCookieOptions(60 * 15),
    httpOnly: true,
  });
  return res;
}
