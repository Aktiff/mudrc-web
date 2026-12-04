import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { TIPY_SESSION_COOKIE } from "@/lib/tipy-config";

export type TipySessionUser = {
  userId: string;
  email: string;
  name: string;
};

type SessionPayload = TipySessionUser & { exp: number };

/** ~1 year — stay logged in. */
export const TIPY_SESSION_MAX_AGE = 60 * 60 * 24 * 365;

function sessionSecret(): string {
  const fromEnv = process.env.TIPY_SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;
  return process.env.ADMIN_PASSWORD?.trim() || "tipy-dev-session-secret-change-me";
}

function b64url(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  return buf.toString("base64url");
}

function sign(payloadB64: string): string {
  return createHmac("sha256", sessionSecret()).update(payloadB64).digest("base64url");
}

export function createTipySessionToken(user: TipySessionUser, maxAgeSec = TIPY_SESSION_MAX_AGE): string {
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
    if (!payload?.userId || !payload.name || !payload.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      userId: payload.userId,
      email: payload.email || "",
      name: payload.name,
    };
  } catch {
    return null;
  }
}

export function tipySessionCookieOptions(maxAgeSec = TIPY_SESSION_MAX_AGE) {
  const secure = !!(process.env.VERCEL || process.env.NODE_ENV === "production");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: maxAgeSec,
  };
}

export function tipyNormalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function tipyValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/** scrypt hash for Next prototype store (PHP production uses password_hash). */
export function tipyHashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function tipyVerifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hash] = parts;
  try {
    const next = scryptSync(password, salt, 64);
    const prev = Buffer.from(hash, "hex");
    if (prev.length !== next.length) return false;
    return timingSafeEqual(prev, next);
  } catch {
    return false;
  }
}

export function authDiagnostics() {
  return {
    mode: "register+login" as const,
    allowDevTools:
      process.env.TIPY_ALLOW_DEV_LOGIN === "1" ||
      process.env.TIPY_ALLOW_DEV_TOOLS === "1" ||
      (process.env.NODE_ENV !== "production" && process.env.TIPY_ALLOW_DEV_TOOLS !== "0"),
    sessionSecretSet: !!process.env.TIPY_SESSION_SECRET?.trim(),
  };
}

export { TIPY_SESSION_COOKIE };
