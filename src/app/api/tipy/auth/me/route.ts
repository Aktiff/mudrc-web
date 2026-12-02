import { NextResponse } from "next/server";
import { authDiagnostics } from "@/lib/tipy-auth";
import { getTipySessionFromCookies } from "@/lib/tipy-request";
import { getTipySmtpDiagnostics } from "@/lib/tipy-smtp";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = getTipySessionFromCookies();
  return NextResponse.json({
    user: session,
    auth: authDiagnostics(),
    smtp: getTipySmtpDiagnostics(),
  });
}
