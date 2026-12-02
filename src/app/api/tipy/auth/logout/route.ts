import { NextResponse } from "next/server";
import { TIPY_SESSION_COOKIE } from "@/lib/tipy-auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(TIPY_SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
