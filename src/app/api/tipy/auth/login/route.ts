import { NextRequest, NextResponse } from "next/server";
import {
  TIPY_SESSION_COOKIE,
  TIPY_SESSION_MAX_AGE,
  createTipySessionToken,
  tipySessionCookieOptions,
  tipyValidEmail,
} from "@/lib/tipy-auth";
import { upsertTipyUser } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; email?: string };
  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();

  if (!name) {
    return NextResponse.json({ error: "Zadaj meno." }, { status: 400 });
  }
  if (!tipyValidEmail(email)) {
    return NextResponse.json({ error: "Zadaj platný e-mail." }, { status: 400 });
  }

  try {
    const user = await upsertTipyUser({ name, email });
    const token = createTipySessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
    });
    const res = NextResponse.json({ ok: true, user });
    res.cookies.set(TIPY_SESSION_COOKIE, token, tipySessionCookieOptions(TIPY_SESSION_MAX_AGE));
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login zlyhal";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
