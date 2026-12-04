import { NextRequest, NextResponse } from "next/server";
import { sendWinnerAnnouncementIfNeeded } from "@/lib/tipy-email";
import {
  getTipyStore,
  mergeCelebrityDeaths,
  touchPollTimestamp,
} from "@/lib/tipy-storage";
import { pollWikidataDeaths } from "@/lib/tipy-wikipedia";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret =
    process.env.TIPY_CRON_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    "";
  // Vercel Cron sends Authorization: Bearer <CRON_SECRET>
  const auth = req.headers.get("authorization") || "";
  if (secret && auth === `Bearer ${secret}`) return true;
  // Local / manual smoke without secret in non-production or with tipy dev tools
  if (!secret && (process.env.NODE_ENV !== "production" || process.env.TIPY_ALLOW_DEV_LOGIN === "1")) {
    return true;
  }
  // Explicit override for ops
  if (req.headers.get("x-tipy-cron-key") && secret && req.headers.get("x-tipy-cron-key") === secret) {
    return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const store = await getTipyStore();
  const poll = await pollWikidataDeaths(store);

  if (poll.error) {
    await touchPollTimestamp().catch(() => undefined);
    return NextResponse.json({ ok: false, poll }, { status: 502 });
  }

  let next = store;
  if (poll.newlyDead.length) {
    next = await mergeCelebrityDeaths(
      poll.newlyDead.map((d) => ({
        celebrityId: d.celebrityId,
        deathDate: d.deathDate,
      }))
    );
  } else {
    await touchPollTimestamp().catch(() => undefined);
    next = await getTipyStore();
  }

  const mail = await sendWinnerAnnouncementIfNeeded(next);

  return NextResponse.json({
    ok: true,
    poll,
    contest: next.contest,
    mail,
  });
}
