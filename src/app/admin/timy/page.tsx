"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { VenueTeamRow, teamCountLabel } from "@/components/admin/VenueTeamRow";
import type { CompoundAliasSuggestion } from "@/lib/team-links";
import { teamKey } from "@/lib/poll";
import { type VenueTeam } from "@/lib/venue-team-contact";

type FlatTeamRow = {
  key: string;
  primary: VenueTeam;
  members: VenueTeam[];
  aliases: VenueTeam[];
  venues: string[];
  phones: string[];
};

function uniqueSorted(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out.sort((a, b) => a.localeCompare(b, "sk"));
}

function mergePhones(members: VenueTeam[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const member of members) {
    for (const phone of member.phones) {
      const key = phone.replace(/\D/g, "") || phone.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(phone);
    }
  }
  return out;
}

function buildFlatRows(teams: VenueTeam[]): FlatTeamRow[] {
  const byLink = new Map<string, VenueTeam[]>();
  const singles: VenueTeam[] = [];

  for (const team of teams) {
    const linkId = team.linkId?.trim();
    if (!linkId) {
      singles.push(team);
      continue;
    }
    const bucket = byLink.get(linkId) ?? [];
    bucket.push(team);
    byLink.set(linkId, bucket);
  }

  const rows: FlatTeamRow[] = [];

  for (const [linkId, members] of Array.from(byLink.entries())) {
    const sorted = members
      .slice()
      .sort(
        (a, b) =>
          a.teamName.localeCompare(b.teamName, "sk") || a.venue.localeCompare(b.venue, "sk")
      );
    const primary = sorted[0];
    rows.push({
      key: `link:${linkId}`,
      primary,
      members: sorted,
      aliases: sorted.slice(1),
      venues: uniqueSorted(sorted.map((entry) => entry.venue)),
      phones: mergePhones(sorted),
    });
  }

  for (const team of singles) {
    rows.push({
      key: `solo:${team.id}`,
      primary: team,
      members: [team],
      aliases: [],
      venues: uniqueSorted([team.venue]),
      phones: mergePhones([team]),
    });
  }

  return rows.sort((a, b) => a.primary.teamName.localeCompare(b.primary.teamName, "sk"));
}

export default function TimyPage() {
  const [teams, setTeams] = useState<VenueTeam[]>([]);
  const [aliasSuggestions, setAliasSuggestions] = useState<CompoundAliasSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState<"quiz" | "full">("quiz");
  const [linkQuery, setLinkQuery] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkingBusy, setLinkingBusy] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [suggestionBusy, setSuggestionBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetch(`/api/admin/venue-teams?_=${Date.now()}`, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { teams: [], aliasSuggestions: [] }))
      .then((data) => {
        setTeams(data.teams ?? []);
        setAliasSuggestions(data.aliasSuggestions ?? []);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flatRows = useMemo(() => buildFlatRows(teams), [teams]);

  const filteredRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return flatRows;
    const digits = q.replace(/\D/g, "");
    return flatRows.filter((row) => {
      const names = row.members.map((member) => member.teamName.toLowerCase());
      const venues = row.venues.map((venue) => venue.toLowerCase());
      const phones = row.phones;
      return (
        names.some((name) => name.includes(q)) ||
        venues.some((venue) => venue.includes(q)) ||
        (digits.length > 0 &&
          phones.some((phone) => phone.toLowerCase().includes(q) || phone.replace(/\D/g, "").includes(digits)))
      );
    });
  }, [flatRows, filter]);

  const saveLink = async (
    action: "link" | "unlink" | "merge" | "league-name",
    teamId: string,
    otherTeamId?: string
  ) => {
    setLinkingBusy(true);
    setLinkError("");
    try {
      const res = await fetch("/api/admin/venue-teams", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, teamId, otherTeamId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLinkError(data.error ?? "Prepojenie sa nepodarilo uložiť.");
        return;
      }
      setTeams(data.teams ?? []);
      setLinkingId(null);
      setLinkMode("quiz");
      setLinkQuery("");
      load();
    } finally {
      setLinkingBusy(false);
    }
  };

  const applyAliasSuggestion = async (suggestion: CompoundAliasSuggestion) => {
    const compound =
      teams.find((team) => teamKey(team.teamName) === teamKey(suggestion.compoundName)) ??
      teams.find((team) => team.teamName.trim() === suggestion.compoundName.trim());
    if (!compound) {
      setSuggestionError(`Nenašiel sa záznam pre „${suggestion.compoundName}“.`);
      return;
    }
    const parts = suggestion.partNames
      .map((name) => teams.find((team) => teamKey(team.teamName) === teamKey(name)))
      .filter((team): team is VenueTeam => Boolean(team));
    if (!parts.length) {
      setSuggestionError("Nenašli sa samostatné časti na prepojenie.");
      return;
    }
    setSuggestionBusy(suggestion.compoundName);
    setSuggestionError("");
    try {
      let currentTeams = teams;
      for (const part of parts) {
        const res = await fetch("/api/admin/venue-teams", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "link", teamId: compound.id, otherTeamId: part.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setSuggestionError(data.error ?? "Prepojenie sa nepodarilo uložiť.");
          return;
        }
        currentTeams = data.teams ?? currentTeams;
      }
      setTeams(currentTeams);
      load();
    } finally {
      setSuggestionBusy(null);
    }
  };

  const openLink = (teamId: string, mode: "quiz" | "full") => {
    setLinkError("");
    setLinkQuery("");
    if (linkingId === teamId && linkMode === mode) {
      setLinkingId(null);
      return;
    }
    setLinkingId(teamId);
    setLinkMode(mode);
  };

  const displayTeam = (row: FlatTeamRow): VenueTeam => ({
    ...row.primary,
    phones: row.phones,
  });

  return (
    <div className="w-full min-w-0">
      <h1 className="font-display text-4xl text-brand-text tracking-wide mb-1">Tímy</h1>
      <p className="text-brand-muted text-sm mb-2">
        Všetky tímy z registrácií aj starších kvízov v jednom zozname — bez delenia podľa mesta či podniku. Prepojené
        názvy sú tí istí ľudia a nedostanú dvakrát ten istý kvíz (aj naprieč podnikmi). Úplné prepojenie navyše sčíta
        ich body v lige do jedného tímu.
      </p>
      <p className="text-brand-muted text-xs mb-6">
        Rovnaký telefón naprieč podnikmi prepojí aliasy automaticky; zložené názvy typu A/B (napr. Birell/Tankisti) treba
        potvrdiť nižšie. Telefóny podľa podnikov nájdeš v{" "}
        <Link href="/admin/kontakty" className="font-semibold text-brand-orange-readable hover:underline">
          Kontaktoch
        </Link>
        .
      </p>

      {!loading && aliasSuggestions.length > 0 ? (
        <div className="mb-8 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800 p-4 space-y-3">
          <p className="text-sm font-semibold text-brand-text">Navrhované prepojenia</p>
          <p className="text-xs text-brand-muted">
            Zložený názov a samostatné časti vyzerajú ako jeden tím, ale bez spoločného telefónu ich nezlučujeme
            automaticky. Potvrď len tie, o ktorých vieš, že sú tí istí ľudia.
          </p>
          {aliasSuggestions.map((suggestion) => (
            <div
              key={`${suggestion.compoundName}:${suggestion.partNames.join("|")}`}
              className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-xl border border-brand-border bg-brand-card px-3 py-3"
            >
              <div className="min-w-0 text-sm text-brand-text">
                <span className="font-semibold">{suggestion.compoundName}</span>
                {suggestion.compoundVenue ? (
                  <span className="text-brand-muted"> ({suggestion.compoundVenue})</span>
                ) : null}
                <span className="text-brand-muted"> ↔ </span>
                <span>{suggestion.partNames.join(", ")}</span>
              </div>
              <button
                type="button"
                disabled={suggestionBusy === suggestion.compoundName}
                onClick={() => void applyAliasSuggestion(suggestion)}
                className="text-sm font-semibold px-3 py-2 rounded-xl bg-brand-orange text-black disabled:opacity-50 shrink-0"
              >
                {suggestionBusy === suggestion.compoundName ? "Prepojujem..." : "Prepojiť pre kvízy"}
              </button>
            </div>
          ))}
          {suggestionError ? <p className="text-sm text-red-600">{suggestionError}</p> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 mb-8">
        <input
          className="input text-sm w-full sm:max-w-xs"
          placeholder="Hľadať tím, alias, podnik alebo číslo..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="text-brand-muted text-sm">{teamCountLabel(filteredRows.length)}</span>
      </div>

      {linkingId ? (
        <div className="mb-6 rounded-2xl border border-brand-border bg-brand-card p-4 space-y-3">
          <p className="text-sm text-brand-text font-semibold">
            {linkMode === "full" ? "Úplne prepojiť" : "Prepojiť"} „
            {teams.find((team) => team.id === linkingId)?.teamName}“
          </p>
          <p className="text-xs text-brand-muted">
            {linkMode === "full"
              ? "Nájdi druhý názov kdekoľvek. V lige ostane len tento tím a body z druhého názvu sa k nemu pripočítajú."
              : "Rovnakí ľudia pod iným názvom. Kvíz, ktorý už hral jeden názov, nedostane ani druhý — aj naprieč podnikmi."}
          </p>
          <input
            className="input text-sm"
            placeholder="Názov tímu alebo podniku"
            value={linkQuery}
            onChange={(event) => setLinkQuery(event.target.value)}
            autoFocus
          />
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {teams
              .filter((team) => {
                if (team.id === linkingId) return false;
                const current = teams.find((entry) => entry.id === linkingId);
                if (current?.linkId && team.linkId === current.linkId) return false;
                const query = linkQuery.trim().toLowerCase();
                if (query.length < 1) return false;
                return (
                  team.teamName.toLowerCase().includes(query) || team.venue.toLowerCase().includes(query)
                );
              })
              .slice(0, 20)
              .map((team) => (
                <button
                  key={team.id}
                  type="button"
                  disabled={linkingBusy}
                  onClick={() => void saveLink(linkMode === "full" ? "merge" : "link", linkingId, team.id)}
                  className="w-full text-left rounded-xl border border-brand-border px-3 py-2 hover:border-brand-orange"
                >
                  <span className="font-semibold text-brand-text">{team.teamName}</span>
                  <span className="text-brand-muted text-sm"> — {team.venue}</span>
                </button>
              ))}
          </div>
          {linkError ? <p className="text-sm text-red-600">{linkError}</p> : null}
        </div>
      ) : null}

      {loading && <p className="text-brand-muted text-sm">Načítavam...</p>}
      {!loading && filteredRows.length === 0 && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-12 text-center">
          <p className="text-brand-muted">
            {filter.trim() ? "Žiadny tím nezodpovedá hľadaniu." : "Zatiaľ žiadne uložené tímy."}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {filteredRows.map((row) => {
          const team = displayTeam(row);
          const venuesLabel =
            row.venues.length > 0
              ? row.venues.length === 1
                ? `Podnik: ${row.venues[0]}`
                : `Podniky: ${row.venues.join(", ")}`
              : undefined;
          return (
            <VenueTeamRow
              key={row.key}
              team={team}
              aliases={row.aliases}
              deleting={false}
              showAttendance={false}
              venuesLabel={venuesLabel}
              linking={linkingId === team.id && linkMode === "quiz"}
              linkingFull={linkingId === team.id && linkMode === "full"}
              onLink={() => openLink(team.id, "quiz")}
              onFullLink={() => openLink(team.id, "full")}
              onMergeLeague={
                row.aliases.length > 0 && !team.leagueMerge
                  ? () => void saveLink("merge", team.id)
                  : undefined
              }
              onUseLeagueName={
                team.leagueMerge && teamKey(team.teamName) !== teamKey(team.leagueName ?? "")
                  ? () => void saveLink("league-name", team.id)
                  : undefined
              }
              onUnlink={row.aliases.length > 0 ? () => void saveLink("unlink", team.id) : undefined}
            />
          );
        })}
      </div>
    </div>
  );
}
