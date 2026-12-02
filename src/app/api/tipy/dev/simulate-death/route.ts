import { NextRequest, NextResponse } from "next/server";
import { tipyAllowDevTools } from "@/lib/tipy-config";
import { sendWinnerAnnouncementIfNeeded } from "@/lib/tipy-email";
import { getTipyStore, markTipyDeath } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

/** Dev/test helper: mark a celebrity dead + attempt winner email. */
export async function POST(req: NextRequest) {
  const secret = process.env.TIPY_CRON_SECRET?.trim() || process.env.CRON_SECRET?.trim() || "";
  const auth = req.headers.get("authorization") || "";
  const bearerOk = !!secret && auth === `Bearer ${secret}`;

  if (!tipyAllowDevTools() && !bearerOk) {
    return NextResponse.json({ error: "Dev simulate vypnuté." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    celebrityId?: string;
    deathDate?: string;
  };
  const celebrityId = String(body.celebrityId || "").trim();
  if (!celebrityId) {
    return NextResponse.json({ error: "celebrityId required" }, { status: 400 });
  }
  const deathDate = String(body.deathDate || new Date().toISOString().slice(0, 10));

  const store = await markTipyDeath({ celebrityId, deathDate });
  const mail = await sendWinnerAnnouncementIfNeeded(store);
  const fresh = await getTipyStore();

  return NextResponse.json({ ok: true, contest: fresh.contest, mail });
}
