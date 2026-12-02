import { NextRequest, NextResponse } from "next/server";
import {
  TIPY_SESSION_COOKIE,
  createTipySessionToken,
  tipySessionCookieOptions,
} from "@/lib/tipy-auth";
import { tipyAllowDevLogin } from "@/lib/tipy-config";
import { upsertTipyUser } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!tipyAllowDevLogin()) {
    return NextResponse.json({ error: "Dev login je vypnutý." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    email?: string;
  };

  const email = (body.email || "dev@tipy.local").trim().toLowerCase();
  const name = (body.name || "Dev Tipér").trim() || "Dev Tipér";

  const user = await upsertTipyUser({
    googleId: `dev:${email}`,
    email,
    name,
    picture: null,
  });

  const token = createTipySessionToken({
    userId: user.id,
    googleId: user.googleId,
    email: user.email,
    name: user.name,
    picture: user.picture,
  });

  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(TIPY_SESSION_COOKIE, token, tipySessionCookieOptions());
  return res;
}
