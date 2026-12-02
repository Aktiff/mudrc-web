import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import {
  TIPY_OAUTH_STATE_COOKIE,
  TIPY_SESSION_COOKIE,
  tipyAllowDevLogin,
  tipyGoogleConfigured,
  tipyPublicOrigin,
} from "@/lib/tipy-config";

export type TipySessionUser = {
  userId: string;
  googleId: string;
  email: string;
  name: string;
  picture?: string | null;
};

type SessionPayload = TipySessionUser & { exp: number };

function sessionSecret(): string {
  const fromEnv = process.env.TIPY_SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;
  // Dev-only fallback — production must set TIPY_SESSION_SECRET.
  return process.env.ADMIN_PASSWORD?.trim() || "tipy-dev-session-secret-change-me";
}

function b64url(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf.toString("base64url");
}

function sign(payloadB64: string): string {
  return createHmac("sha256", sessionSecret()).update(payloadB64).digest("base64url");
}

export function createTipySessionToken(user: TipySessionUser, maxAgeSec = 60 * 60 * 24 * 30): string {
  const payload: SessionPayload = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + maxAgeSec,
  };
  const payloadB64 = b64url(JSON.stringify(payload));
  return `${payloadB64}.${sign(payloadB64)}`;
}

export function verifyTipySessionToken(token: string | undefined | null): TipySessionUser | null {
  if (!token || !token.includes(".")) return null;
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) return null;
  const expected = sign(payloadB64);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as SessionPayload;
    if (!payload?.userId || !payload.email || !payload.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      userId: payload.userId,
      googleId: payload.googleId,
      email: payload.email,
      name: payload.name,
      picture: payload.picture ?? null,
    };
  } catch {
    return null;
  }
}

export function tipySessionCookieOptions(maxAgeSec = 60 * 60 * 24 * 30) {
  const secure = !!(process.env.VERCEL || process.env.NODE_ENV === "production");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: maxAgeSec,
  };
}

export { TIPY_SESSION_COOKIE, TIPY_OAUTH_STATE_COOKIE };

export function createOAuthState(): string {
  return randomBytes(24).toString("hex");
}

export function googleAuthUrl(input: { redirectUri: string; state: string }): string {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID chýba");
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: input.state,
    access_type: "online",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function tipyOAuthRedirectUri(host?: string | null, proto?: string | null): string {
  const origin = tipyPublicOrigin(host, proto);
  // Callback lives under /api/tipy — not rewritten away on subdomain.
  return `${origin}/api/tipy/auth/callback`;
}

export type GoogleProfile = {
  googleId: string;
  email: string;
  name: string;
  picture?: string | null;
};

export async function exchangeGoogleCode(input: {
  code: string;
  redirectUri: string;
}): Promise<GoogleProfile> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth nie je nakonfigurované (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: input.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const tokenBody = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenBody.access_token) {
    throw new Error(
      tokenBody.error_description || tokenBody.error || `Google token exchange failed (${tokenRes.status})`
    );
  }

  const profileRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokenBody.access_token}` },
  });
  const profile = (await profileRes.json().catch(() => ({}))) as {
    sub?: string;
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
  };
  if (!profileRes.ok || !profile.sub || !profile.email) {
    throw new Error("Nepodarilo sa načítať Google profil.");
  }

  return {
    googleId: profile.sub,
    email: profile.email,
    name: profile.name || profile.email,
    picture: profile.picture ?? null,
  };
}

export function authDiagnostics() {
  return {
    googleConfigured: tipyGoogleConfigured(),
    allowDevLogin: tipyAllowDevLogin(),
    sessionSecretSet: !!process.env.TIPY_SESSION_SECRET?.trim(),
  };
}
