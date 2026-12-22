"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Calendar, ChevronRight, MapPin } from "lucide-react";
import type { QuizEvent } from "@/lib/data";
import { formatEventDateLabel, sortEventsForAdminOverview } from "@/lib/data";
import { nearestUpcomingNight, registrationOnTerm } from "@/lib/future-quizzes";
import { teamKey } from "@/lib/poll";
import { registrationMatchesEvent } from "@/lib/registration-utils";
import { sortVenueTeamsByAttendance, venueTeamAttendance } from "@/lib/venue-team-attendance";
import { type VenueTeam } from "@/lib/venue-team-contact";
import {
  VenueTeamRow,
  contactCountLabel,
  teamCountLabel,
  venueCountLabel,
} from "@/components/admin/VenueTeamRow";

type RegistrationLite = {
  eventSlug?: string;
  venue?: string;
  teamName: string;
  quizDate?: string;
};

/** Keys of teams registered for the nearest upcoming quiz night at this venue. */
function registeredNameKeysForVenue(
  eventsHere: QuizEvent[],
  registrations: RegistrationLite[]
): Set<string> {
  const keys = new Set<string>();
  if (!eventsHere.length || !registrations.length) return keys;

  const primary = eventsHere[0];
  const night = nearestUpcomingNight(primary);
  if (!night) return keys;

  for (const reg of registrations) {
    if (!registrationMatchesEvent(reg, primary.slug, primary.venue)) continue;
    if (!registrationOnTerm(reg, night.date, primary.date)) continue;
    const key = teamKey(reg.teamName);
    if (key) keys.add(key);
  }
  return keys;
}

function teamIsRegistered(team: VenueTeam, aliases: VenueTeam[], registeredKeys: Set<string>): boolean {
  if (registeredKeys.size === 0) return false;
  for (const entry of [team, ...aliases]) {
    if (registeredKeys.has(teamKey(entry.teamName))) return true;
    if (entry.leagueName && registeredKeys.has(teamKey(entry.leagueName))) return true;
  }
  return false;
}

type VenueGroup = {
  key: string;
  venue: string;
  city: string;
  date: string;
  time: string;
  eventSlug: string;
  list: VenueTeam[];
};

type CitySection = {
  key: string;
  city: string;
  venues: VenueGroup[];
};

export default function KontaktyPage() {
  const [teams, setTeams] = useState<VenueTeam[]>([]);
  const [events, setEvents] = useState<QuizEvent[]>([]);
  const [registrations, setRegistrations] = useState<RegistrationLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedCity, setSelectedCity] = useState<string | null>(null);
  const [selectedVenue, setSelectedVenue] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetch(`/api/admin/venue-teams?_=${Date.now()}`, { cache: "no-store", credentials: "same-origin" }).then((r) =>
        r.ok ? r.json() : { teams: [] }
      ),
      fetch(`/api/admin/events?_=${Date.now()}`, { cache: "no-store", credentials: "same-origin" }).then((r) =>
        r.ok ? r.json() : { events: [] }
      ),
      fetch(`/api/admin/registrations?_=${Date.now()}`, { cache: "no-store", credentials: "same-origin" }).then((r) =>
        r.ok ? r.json() : { registrations: [] }
      ),
    ])
      .then(([teamData, eventData, regData]) => {
        setTeams(teamData.teams ?? []);
        setEvents(eventData.events ?? []);
        setRegistrations(regData.registrations ?? []);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sortedEvents = useMemo(() => sortEventsForAdminOverview(events), [events]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return teams;
    const digits = q.replace(/\D/g, "");
    const cityByVenue = new Map<string, string>();
    for (const event of events) {
      cityByVenue.set(event.venue.trim().toLowerCase(), event.city);
    }
    return teams.filter((team) => {
      const city = cityByVenue.get(team.venue.trim().toLowerCase()) ?? "";
      return (
        city.toLowerCase().includes(q) ||
        team.teamName.toLowerCase().includes(q) ||
        team.venue.toLowerCase().includes(q) ||
        (digits.length > 0 &&
          team.phones.some((phone) => phone.toLowerCase().includes(q) || phone.replace(/\D/g, "").includes(digits)))
      );
    });
  }, [teams, filter, events]);

  const grouped = useMemo(() => {
    const eventsByVenue = new Map<string, QuizEvent[]>();
    for (const event of sortedEvents) {
      const key = event.venue.trim().toLowerCase();
      const bucket = eventsByVenue.get(key);
      if (bucket) bucket.push(event);
      else eventsByVenue.set(key, [event]);
    }

    const assigned = new Set<string>();
    const sections: VenueGroup[] = [];
    const seen = new Set<string>();

    for (const event of sortedEvents) {
      const key = event.venue.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const eventsHere = eventsByVenue.get(key) ?? [event];
      const slugs = new Set(eventsHere.map((entry) => entry.slug));
      const list = sortVenueTeamsByAttendance(
        filtered.filter((team) => {
          if (assigned.has(team.id)) return false;
          const match =
            (team.eventSlug && slugs.has(team.eventSlug)) || team.venue.trim().toLowerCase() === key;
          if (!match) return false;
          assigned.add(team.id);
          return true;
        }),
        eventsHere
      );
      if (list.length === 0) continue;
      const primary = eventsHere[0];
      sections.push({
        key,
        venue: primary.venue,
        city: primary.city,
        date: primary.date,
        time: primary.time,
        eventSlug: primary.slug,
        list,
      });
    }

    const orphans = filtered.filter((team) => !assigned.has(team.id));
    return { sections, orphans };
  }, [sortedEvents, filtered]);

  const citySections = useMemo(() => {
    const byCity = new Map<string, VenueGroup[]>();
    for (const section of grouped.sections) {
      const key = section.city.trim().toLowerCase() || "bez-mesta";
      const bucket = byCity.get(key);
      if (bucket) bucket.push(section);
      else byCity.set(key, [section]);
    }
    const sections: CitySection[] = Array.from(byCity.entries()).map(([key, venues]) => ({
      key,
      city: venues[0]?.city || "Bez mesta",
      venues: venues.slice().sort((a, b) => a.venue.localeCompare(b.venue, "sk")),
    }));
    sections.sort((a, b) => a.city.localeCompare(b.city, "sk"));
    if (grouped.orphans.length > 0) {
      const byVenue = new Map<string, VenueTeam[]>();
      for (const team of grouped.orphans) {
        const key = team.venue.trim().toLowerCase() || "bez-podniku";
        const bucket = byVenue.get(key);
        if (bucket) bucket.push(team);
        else byVenue.set(key, [team]);
      }
      const venues: VenueGroup[] = Array.from(byVenue.entries()).map(([key, list]) => {
        const venueName = list[0]?.venue.trim() || "Bez podniku";
        const venueKey = venueName.trim().toLowerCase();
        const venueEvents = events.filter((event) => event.venue.trim().toLowerCase() === venueKey);
        return {
          key: `orphan:${key}`,
          venue: venueName,
          city: "Iné / nepriradené",
          date: "",
          time: "",
          eventSlug: "",
          list: sortVenueTeamsByAttendance(list, venueEvents),
        };
      });
      venues.sort((a, b) => a.venue.localeCompare(b.venue, "sk"));
      sections.push({ key: "orphans", city: "Iné / nepriradené", venues });
    }
    return sections;
  }, [grouped, events]);

  const aliasesOf = (team: VenueTeam) =>
    team.linkId ? teams.filter((other) => other.id !== team.id && other.linkId === team.linkId) : [];

  const addPhone = async (team: VenueTeam, phone: string): Promise<string | null> => {
    const res = await fetch("/api/admin/venue-teams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add-phone", teamId: team.id, phone }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error ?? "Číslo sa nepodarilo uložiť.";
    setTeams(data.teams ?? []);
    return null;
  };

  const unifyPhones = async (team: VenueTeam): Promise<string | null> => {
    const res = await fetch("/api/admin/venue-teams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "unify-phones", teamId: team.id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error ?? "Čísla sa nepodarilo zjednotiť.";
    setTeams(data.teams ?? []);
    return null;
  };

  const renameTeam = async (team: VenueTeam, nextName: string): Promise<string | null> => {
    const res = await fetch("/api/admin/venue-teams", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rename-team", teamId: team.id, nextName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error ?? "Tím sa nepodarilo premenovať.";
    setTeams(data.teams ?? []);
    return null;
  };

  const removeTeam = async (team: VenueTeam) => {
    if (!confirm(`Odstrániť kontakt „${team.teamName}" z databázy? Registrácie to nezmaže.`)) return;
    setDeletingId(team.id);
    try {
      const res = await fetch(`/api/admin/venue-teams?id=${encodeURIComponent(team.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (res.ok) setTeams((prev) => prev.filter((entry) => entry.id !== team.id));
    } finally {
      setDeletingId(null);
    }
  };

  const citySection = citySections.find((section) => section.key === selectedCity) ?? null;
  const venueSection = citySection?.venues.find((venue) => venue.key === selectedVenue) ?? null;

  if (venueSection && citySection) {
    const venueKey = venueSection.venue.trim().toLowerCase();
    const venueEvents = venueSection.key.startsWith("orphan:")
      ? events.filter((event) => event.venue.trim().toLowerCase() === venueKey)
      : sortedEvents.filter((event) => event.venue.trim().toLowerCase() === venueKey);
    const registeredKeys = registeredNameKeysForVenue(venueEvents, registrations);

    return (
      <div className="w-full min-w-0">
        <button
          type="button"
          onClick={() => setSelectedVenue(null)}
          className="inline-flex items-center gap-2 text-sm font-semibold text-brand-muted hover:text-brand-text mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          {citySection.city}
        </button>
        <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">{venueSection.venue}</h1>
        <p className="text-brand-muted text-sm mb-2 flex flex-wrap items-center gap-x-2">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-brand-orange" />
            {venueSection.city}
          </span>
          {venueSection.date ? (
            <span>
              {formatEventDateLabel(venueSection.date)}
              {venueSection.time ? ` o ${venueSection.time}` : ""}
            </span>
          ) : null}
        </p>
        <p className="text-brand-text text-sm font-semibold mb-6">{contactCountLabel(venueSection.list.length)}</p>
        {venueSection.eventSlug ? (
          <div className="mb-6">
            <Link
              href={`/admin/udalosti/${venueSection.eventSlug}?tab=registracie`}
              className="text-sm font-semibold text-brand-orange-readable hover:underline"
            >
              Otvoriť v udalosti
            </Link>
          </div>
        ) : null}
        {venueSection.list.length === 0 ? (
          <div className="bg-brand-card rounded-2xl border border-brand-border p-12 text-center">
            <p className="text-brand-muted">Pre tento podnik zatiaľ nemáme uložený kontakt.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {venueSection.list.map((team) => {
              const aliases = aliasesOf(team);
              return (
                <VenueTeamRow
                  key={team.id}
                  team={team}
                  aliases={aliases}
                  attendance={venueTeamAttendance(team, venueEvents)}
                  registered={teamIsRegistered(team, aliases, registeredKeys)}
                  deleting={deletingId === team.id}
                  onDelete={() => removeTeam(team)}
                  onRename={(nextName) => renameTeam(team, nextName)}
                  onAddPhone={(phone) => addPhone(team, phone)}
                  onUnifyPhones={() => unifyPhones(team)}
                />
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (citySection) {
    return (
      <div className="w-full min-w-0">
        <button
          type="button"
          onClick={() => {
            setSelectedCity(null);
            setSelectedVenue(null);
          }}
          className="inline-flex items-center gap-2 text-sm font-semibold text-brand-muted hover:text-brand-text mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          Všetky mestá
        </button>
        <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">{citySection.city}</h1>
        <p className="text-brand-text text-sm font-semibold mb-6">
          {venueCountLabel(citySection.venues.length)} ·{" "}
          {contactCountLabel(citySection.venues.reduce((sum, venue) => sum + venue.list.length, 0))}
        </p>
        <div className="space-y-3">
          {citySection.venues.map((venue) => (
            <button
              key={venue.key}
              type="button"
              onClick={() => setSelectedVenue(venue.key)}
              className="w-full text-left bg-brand-card rounded-2xl border border-brand-border px-6 sm:px-8 py-5 hover:border-brand-orange hover:bg-brand-warm transition-colors group"
            >
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 rounded-xl bg-brand-tint flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5 text-brand-orange" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-lg text-brand-text group-hover:text-brand-orange-readable flex items-center gap-2">
                    {venue.venue}
                    <ChevronRight className="w-4 h-4 opacity-40 group-hover:opacity-100" />
                  </div>
                  {venue.date ? (
                    <p className="text-brand-muted text-sm mt-1">
                      {formatEventDateLabel(venue.date)}
                      {venue.time ? ` o ${venue.time}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="text-sm font-semibold text-brand-text text-right shrink-0">
                  {contactCountLabel(venue.list.length)}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0">
      <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Kontakty</h1>
      <p className="text-brand-muted text-sm mb-2">
        Telefóny a názvy tímov podľa miest a podnikov — z registrácií aj zo starších kvízov. Čísla sa ukladajú tak,
        ako ich napísali; prázdne pole a samé nuly sa nepridajú.
      </p>
      <p className="text-brand-muted text-xs mb-6">
        Ďalšie číslo pri novej registrácii sa k kontaktu pridá. Číslo, ktoré zistíš neskôr, doplníš priamo tu. Prepojenia
        aliasov a ligy rieš v{" "}
        <Link href="/admin/timy" className="font-semibold text-brand-orange-readable hover:underline">
          Tímoch
        </Link>
        .
      </p>
      <div className="flex flex-wrap items-center gap-3 mb-8">
        <input
          className="input text-sm w-full sm:max-w-xs"
          placeholder="Hľadať mesto, podnik, tím alebo číslo..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="text-brand-muted text-sm">{contactCountLabel(filtered.length)}</span>
      </div>
      {loading && <p className="text-brand-muted text-sm">Načítavam...</p>}
      {!loading && citySections.length === 0 && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-12 text-center">
          <p className="text-brand-muted">Zatiaľ žiadne uložené kontakty.</p>
        </div>
      )}
      <div className="space-y-3">
        {citySections.map((section) => {
          const teamCount = section.venues.reduce((sum, venue) => sum + venue.list.length, 0);
          return (
            <button
              key={section.key}
              type="button"
              onClick={() => {
                setSelectedCity(section.key);
                setSelectedVenue(null);
              }}
              className="w-full text-left bg-brand-card rounded-2xl border border-brand-border px-6 sm:px-8 py-5 hover:border-brand-orange hover:bg-brand-warm transition-colors group"
            >
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 rounded-xl bg-brand-tint flex items-center justify-center shrink-0">
                  <MapPin className="w-5 h-5 text-brand-orange" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-lg text-brand-text group-hover:text-brand-orange-readable flex items-center gap-2">
                    {section.city}
                    <ChevronRight className="w-4 h-4 opacity-40 group-hover:opacity-100" />
                  </div>
                  <p className="text-brand-muted text-sm mt-1">{venueCountLabel(section.venues.length)}</p>
                </div>
                <div className="text-sm font-semibold text-brand-text text-right shrink-0">
                  {contactCountLabel(teamCount)}
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {!loading && citySections.length > 0 ? (
        <p className="text-brand-muted text-xs mt-6">
          Celkom {teamCountLabel(filtered.length)} v kontaktoch podľa podnikov.
        </p>
      ) : null}
    </div>
  );
}
