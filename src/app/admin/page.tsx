import Link from "next/link";
import { Calendar, Plus, PauseCircle } from "lucide-react";
import EventPromoChecks from "@/components/admin/EventPromoChecks";
import FacebookEventPostButton from "@/components/admin/FacebookEventPostButton";
import { formatEventDateLabel, sortEventsForAdminOverview } from "@/lib/data";
import { mergeRegistrationsWithPayBookings } from "@/lib/pay-admin";
import { readPayTeams, scrubStrayMockPayTeamsOffRealEvents } from "@/lib/pay-storage";
import {
  formatEuroAmount,
  formatSkPlayerCountTotal,
  formatSkTeamCount,
} from "@/lib/registration-utils";
import { nextQuizRegistrationEstimate } from "@/lib/quiz-headcounts";
import { getServerAdminContext } from "@/lib/admin-session-server";
import { venueQuizLabel } from "@/lib/quiz-type";
import { readEvents, readRegistrations } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  const { session, grantedEventSlugs, grantedQuizIds } = await getServerAdminContext();
  const isModerator = session?.role === "moderator";

  if (!isModerator) {
    await scrubStrayMockPayTeamsOffRealEvents().catch((error) => {
      console.error("scrubStrayMockPayTeamsOffRealEvents failed:", error);
    });
  }
  const [{ events: allEvents }, { registrations }, payTeams] = await Promise.all([
    readEvents({ fresh: true }),
    readRegistrations(),
    isModerator ? Promise.resolve([]) : readPayTeams(),
  ]);
  const allowed = new Set(grantedEventSlugs);
  const events = isModerator ? allEvents.filter((event) => allowed.has(event.slug)) : allEvents;
  const allRegistrations = isModerator
    ? registrations
    : mergeRegistrationsWithPayBookings(registrations, payTeams);
  const sortedEvents = sortEventsForAdminOverview(events);
  const moderatorKey = isModerator ? session?.username.trim().toLowerCase() ?? "" : "";
  const visibleResultsCount = (pastResults: { savedBy?: string }[] | undefined) => {
    const rows = pastResults ?? [];
    if (!isModerator) return rows.length;
    if (!moderatorKey) return 0;
    return rows.filter((r) => r.savedBy?.trim().toLowerCase() === moderatorKey).length;
  };

  return (
    <div className="w-full min-w-0">
      <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Prehľad</h1>
      <p className="text-brand-muted text-sm mb-8">
        {isModerator
          ? `Vitaj, ${session?.username}. Vidíš len podniky a kvízy, ku ktorým máš moderátorský prístup.`
          : "Vitaj v admin rozhraní Mudrc kvíz"}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
          <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Udalosti</div>
          <div className="font-display text-4xl text-brand-text">{events.length}</div>
        </div>
        {isModerator ? (
          <Link
            href="/admin/hotove-kvizy"
            className="bg-brand-card rounded-2xl border border-brand-border p-6 hover:border-brand-orange transition-colors block"
          >
            <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Povolené kvízy</div>
            <div className="font-display text-4xl text-brand-text">{grantedQuizIds.length}</div>
          </Link>
        ) : (
          <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
            <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Tímov v ligách</div>
            <div className="font-display text-4xl text-brand-text">
              {events.reduce((sum, e) => sum + e.leagueTable.length, 0)}
            </div>
          </div>
        )}
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
          <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">
            {isModerator ? "Uložených výsledkov" : "Odohraných kvízov"}
          </div>
          <div className="font-display text-4xl text-brand-text">
            {events.reduce((sum, e) => sum + visibleResultsCount(e.pastResults), 0)}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <h2 className="font-display text-2xl text-brand-text tracking-wide">Udalosti</h2>
        {!isModerator && (
          <Link href="/admin/udalosti/nova" className="btn-primary text-sm py-2.5 px-5 self-start">
            <Plus className="w-4 h-4" /> Nová udalosť
          </Link>
        )}
      </div>

      <div className="space-y-3">
        {sortedEvents.map((e) => {
          const next = nextQuizRegistrationEstimate(e, allRegistrations);
          return (
          <article
            key={e.slug}
            className="bg-brand-card rounded-2xl border border-brand-border px-6 py-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
              <Link href={`/admin/udalosti/${e.slug}`} className="flex items-center gap-4 min-w-0 hover:text-brand-orange-readable">
                <div className="w-10 h-10 rounded-xl bg-brand-tint flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5 text-brand-orange" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-brand-text break-words">{venueQuizLabel(e.venue, e.quizType)}</span>
                    {!e.active && (
                      <span className="flex items-center gap-1 text-xs text-amber-600 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 px-2 py-0.5 rounded-full">
                        <PauseCircle className="w-3 h-3" /> Kvíz vypnutý
                      </span>
                    )}
                    {e.leagueActive === false && (
                      <span className="text-xs text-brand-muted bg-brand-surface px-2 py-0.5 rounded-full border border-brand-border">
                        Liga vypnutá
                      </span>
                    )}
                  </div>
                  <div className="text-brand-muted text-sm">
                    {e.city} &mdash; {formatEventDateLabel(e.date)} o {e.time}
                  </div>
                </div>
              </Link>
              <div className="text-sm text-brand-muted sm:shrink-0 sm:text-right pl-14 sm:pl-0">
                {next.date ? (
                  <>
                    <div>
                      {formatSkTeamCount(next.teams)} · {formatSkPlayerCountTotal(next.players)}
                      {" · "}
                      Odhad {formatEuroAmount(next.earned)}
                    </div>
                    {next.title && (
                      <div className="text-brand-muted-light text-xs mt-0.5">{next.title}</div>
                    )}
                  </>
                ) : (
                  <div>Žiadny nadchádzajúci kvíz</div>
                )}
                <div className="text-brand-muted-light text-xs mt-0.5">
                  {e.leagueTable.length} v lige · {visibleResultsCount(e.pastResults)} kvízov
                </div>
              </div>
            </div>
            {!isModerator && (
              <div className="mt-4 sm:pl-14 space-y-3">
                <FacebookEventPostButton slug={e.slug} />
                <EventPromoChecks event={e} />
              </div>
            )}
          </article>
          );
        })}
      </div>
    </div>
  );
}
