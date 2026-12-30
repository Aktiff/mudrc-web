import Link from "next/link";
import { Plus, Calendar, ChevronRight } from "lucide-react";
import EventPromoChecks from "@/components/admin/EventPromoChecks";
import FacebookEventPostButton from "@/components/admin/FacebookEventPostButton";
import VenuePosterButton from "@/components/admin/VenuePosterButton";
import { formatEventDateLabel, sortEventsForAdminOverview, type QuizEvent } from "@/lib/data";
import { isExternalEvent, isValidStoredEvent } from "@/lib/event-normalize";
import { getPollActiveFlagsBySlug } from "@/lib/poll-storage";
import {
  formatEuroAmount,
  formatSkPlayerCountTotal,
  formatSkTeamCount,
} from "@/lib/registration-utils";
import { nextQuizRegistrationEstimate } from "@/lib/quiz-headcounts";
import { getServerAdminContext } from "@/lib/admin-session-server";
import { venueQuizLabel } from "@/lib/quiz-type";
import { readAllEventsRaw, readRegistrations, type Registration } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function AdminUdalostitPage() {
  const { session, grantedEventSlugs } = await getServerAdminContext();
  const isModerator = session?.role === "moderator";
  const allowed = new Set(grantedEventSlugs);

  let events: QuizEvent[] = [];
  let registrations: Registration[] = [];
  try {
    events = (await readAllEventsRaw()).events.filter((event) => event && typeof event.slug === "string");
    if (isModerator) {
      events = events.filter((event) => allowed.has(event.slug));
    }
  } catch (error) {
    console.error("admin events list:", error);
  }
  try {
    registrations = (await readRegistrations()).registrations ?? [];
  } catch (error) {
    console.error("admin events registrations:", error);
  }
  let pollActiveBySlug: Record<string, boolean> = {};
  try {
    pollActiveBySlug = await getPollActiveFlagsBySlug(events.map((event) => event.slug));
  } catch (error) {
    console.error("admin events polls:", error);
  }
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
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Udalosti</h1>
          <p className="text-brand-muted text-sm">
            {isModerator
              ? "Podniky, ktoré môžeš moderovať"
              : "Spravuj kvízové udalosti a podniky"}
          </p>
        </div>
        {!isModerator && (
          <Link href="/admin/udalosti/nova" className="btn-primary text-sm py-2.5 px-5 shrink-0 self-start">
            <Plus className="w-4 h-4" /> Nová udalosť
          </Link>
        )}
      </div>
      <div className="space-y-4">
        {sortedEvents.map((e) => {
          const invalid = !isValidStoredEvent(e);
          const next = nextQuizRegistrationEstimate(e, registrations);
          return (
          <article
            key={e.slug}
            className={`bg-brand-card rounded-2xl border px-6 sm:px-8 py-5 sm:py-6 ${
              invalid ? "border-red-400/60" : "border-brand-border"
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-8">
              <Link href={`/admin/udalosti/${e.slug}`} className="flex items-start gap-4 min-w-0 flex-1 group">
                <div className="w-11 h-11 rounded-xl bg-brand-tint flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5 text-brand-orange" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-lg text-brand-text group-hover:text-brand-orange-readable transition-colors">
                    {venueQuizLabel(e.venue, e.quizType)}
                  </div>
                  <div className="text-brand-muted text-sm mt-1">
                    {e.city} &mdash; {formatEventDateLabel(e.date ?? "")} o {e.time ?? ""}
                  </div>
                  <div className="text-brand-muted-light text-xs mt-1 font-mono">/{e.slug}{invalid ? " · neúplný záznam" : ""}</div>
                </div>
              </Link>

              <div className="flex flex-wrap items-center gap-2 lg:max-w-md xl:max-w-lg">
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                    e.active
                      ? "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-300"
                      : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                  }`}
                >
                  {e.active ? "Kvíz aktívny" : "Kvíz vypnutý"}
                </span>
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                    e.leagueActive !== false
                      ? "bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                      : "bg-brand-surface text-brand-muted border border-brand-border"
                  }`}
                >
                  {e.leagueActive !== false ? "Liga zapnutá" : "Liga vypnutá"}
                </span>
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                    pollActiveBySlug[e.slug]
                      ? "bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300"
                      : "bg-brand-surface text-brand-muted border border-brand-border"
                  }`}
                >
                  {pollActiveBySlug[e.slug] ? "Anketa zapnutá" : "Anketa vypnutá"}
                </span>
                {isExternalEvent(e) ? (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
                    Prázdna · registrácia mimo mudrc.sk
                  </span>
                ) : (
                  e.registrationOpen === false && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-brand-surface text-brand-muted border border-brand-border">
                      Registrácie zatvorené
                    </span>
                  )
                )}
              </div>

              <div className="flex items-center gap-4 text-sm text-brand-muted shrink-0 lg:min-w-[16rem] lg:justify-end">
                <div className="flex flex-col sm:flex-row lg:flex-col gap-0.5 sm:gap-3 lg:gap-1 lg:text-right">
                  {isExternalEvent(e) ? (
                    <span className="font-semibold text-brand-text">Externý odkaz — bez mudrc registrácií</span>
                  ) : next.date ? (
                    <>
                      <span>{formatSkTeamCount(next.teams)} na najbližší</span>
                      <span>{formatSkPlayerCountTotal(next.players)}</span>
                      <span className="font-semibold text-brand-text">
                        Odhad príjmu {formatEuroAmount(next.earned)}
                      </span>
                      {next.title && (
                        <span className="text-brand-muted-light text-xs">{next.title}</span>
                      )}
                    </>
                  ) : (
                    <span className="font-semibold text-brand-text">Žiadny nadchádzajúci kvíz</span>
                  )}
                  <span className="text-brand-muted-light">
                    {(e.leagueTable ?? []).length} v lige · {visibleResultsCount(e.pastResults)} výsledkov
                  </span>
                </div>
                <Link href={`/admin/udalosti/${e.slug}`} aria-label={`Otvoriť ${e.venue}`} className="text-brand-muted-light hover:text-brand-orange p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center">
                  <ChevronRight className="w-5 h-5 shrink-0" />
                </Link>
              </div>
            </div>
            {!isModerator && (
              <div className="mt-4 sm:pl-[3.75rem] space-y-3">
                <VenuePosterButton
                  event={{
                    slug: e.slug,
                    venue: e.venue,
                    city: e.city,
                    address: e.address,
                    date: e.date,
                    time: e.time,
                    entryFee: e.entryFee,
                    quizType: e.quizType,
                    minPlayers: e.minPlayers,
                    maxPlayers: e.maxPlayers,
                    ownerPhone: e.ownerPhone,
                  }}
                />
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
