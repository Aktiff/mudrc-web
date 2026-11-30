import { cookies } from "next/headers";
import { resolveAdminSession, type AdminSession } from "@/lib/admin-auth";
import { listGrantedEventSlugs, listGrantedQuizIds } from "@/lib/moderator-grants";

export function getServerAdminSession(): AdminSession | null {
  const value = cookies().get("admin_session")?.value;
  return resolveAdminSession(value);
}

export async function getServerAdminContext(): Promise<{
  session: AdminSession | null;
  grantedEventSlugs: string[];
  grantedQuizIds: string[];
}> {
  const session = getServerAdminSession();
  if (!session) return { session: null, grantedEventSlugs: [], grantedQuizIds: [] };
  if (session.role === "owner") return { session, grantedEventSlugs: [], grantedQuizIds: [] };
  const [grantedEventSlugs, grantedQuizIds] = await Promise.all([
    listGrantedEventSlugs(session.username),
    listGrantedQuizIds(session.username),
  ]);
  return {
    session,
    grantedEventSlugs,
    grantedQuizIds,
  };
}
