import { NextRequest, NextResponse } from "next/server";
import { MODERATOR_USERS } from "@/lib/admin-auth";
import { getAdminSessionFromRequest } from "@/lib/admin-session";
import {
  listGrantedEventSlugs,
  listGrantedQuizIds,
  listGrantsForEvent,
  readAllModeratorAccess,
} from "@/lib/moderator-grants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Neautorizovaný prístup" }, { status: 401 });
  }

  if (session.role === "owner") {
    const slug = req.nextUrl.searchParams.get("slug")?.trim();
    const access = await readAllModeratorAccess();
    const grants = slug ? await listGrantsForEvent(slug) : access.grants;
    return NextResponse.json({
      role: session.role,
      username: session.username,
      moderators: MODERATOR_USERS.map((user) => user.username),
      grants,
      quizGrants: access.quizGrants,
    });
  }

  const [grantedEventSlugs, grantedQuizIds] = await Promise.all([
    listGrantedEventSlugs(session.username),
    listGrantedQuizIds(session.username),
  ]);
  return NextResponse.json({
    role: session.role,
    username: session.username,
    grantedEventSlugs,
    grantedQuizIds,
  });
}
