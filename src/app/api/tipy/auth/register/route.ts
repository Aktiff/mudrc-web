import { NextRequest, NextResponse } from "next/server";
import {
  TIPY_SESSION_COOKIE,
  TIPY_SESSION_MAX_AGE,
  createTipySessionToken,
  tipySessionCookieOptions,
} from "@/lib/tipy-auth";
import { registerTipyUser } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    email?: string;
    password?: string;
  };

  try {
    const user = await registerTipyUser({
      name: String(body.name ?? ""),
      email: String(body.email ?? ""),
      password: String(body.password ?? ""),
    });
    const token = createTipySessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
    });
    const res = NextResponse.json({ ok: true, user });
    res.cookies.set(TIPY_SESSION_COOKIE, token, tipySessionCookieOptions(TIPY_SESSION_MAX_AGE));
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Registrácia zlyhala";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
