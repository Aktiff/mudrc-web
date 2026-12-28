"use client";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, ChevronLeft, Save, PauseCircle, PlayCircle, Upload, ImageIcon, Users, Clock, RefreshCw, Vote, ExternalLink, UserPlus, UserX, Armchair } from "lucide-react";
import Link from "next/link";
import type { QuizEvent, LeagueEntry, PastResult } from "@/lib/data";
import { eventTeamNameSuggestions, formatEventDateLabel, sortLeagueTable } from "@/lib/data";
import { eventExternalUrl, isExternalEvent, normalizeExternalUrl } from "@/lib/event-normalize";
import { teamKey } from "@/lib/poll";
import { collapseLeagueTable, leagueMergeGroups, type LeagueMergeGroup, type TeamLinkRecord } from "@/lib/team-links";
import { hasSeedLeagueBackup } from "@/lib/league-seed";
import { formatPollOptionLabel, pollOptionsMatch } from "@/lib/poll";
import { findQuizResult, mergePastResults, normalizeDateKey, quizResultKey } from "@/lib/quiz-result-key";
import { mediaUrlForBrowser } from "@/lib/media-url";
import { REGION_OPTIONS } from "@/lib/regions";
import { isPayRegistration, isPayRegistrationId, type AdminRegistrationView } from "@/lib/pay-admin";
import { estimatedEntryRevenue, formatEuroAmount, parseRegistrationPlayerCount } from "@/lib/registration-utils";
import { AdminDatePicker, AdminTimePicker } from "@/components/AdminDatePicker";
import { PollAdminMultiDatePicker } from "@/components/PollAdminMultiDatePicker";
import { TeamAutocomplete } from "@/components/TeamAutocomplete";
import LibraryQuizPicker from "@/components/LibraryQuizPicker";
import { fetchLibraryQuizList } from "@/lib/quiz-library-client";
import AdminRegistrationRow from "@/components/admin/AdminRegistrationRow";
import RegistrationShareList from "@/components/admin/RegistrationShareList";
import TermRegistrationsBulkDelete from "@/components/admin/TermRegistrationsBulkDelete";
import QuizTypeField from "@/components/admin/QuizTypeField";
import { DEFAULT_QUIZ_TYPE, normalizeQuizTypeLabel, quizTypeFromLibraryTitle, quizTypeOrDefault, rememberQuizTypes, STANDARD_QUIZ_TYPES, splitVenueQuizType, venueQuizLabel } from "@/lib/quiz-type";
import FacebookEventPostButton from "@/components/admin/FacebookEventPostButton";
import AdminNotePanel from "@/components/admin/AdminNotePanel";
import ModeratorGrantsPanel from "@/components/admin/ModeratorGrantsPanel";
import { futureQuizMatchesDate, groupRegistrationsByTerm, nearestUpcomingNight, registrationGroupsForTerm, registrationGroupsWithTeams, registrationMoveTargets, type RegistrationTermGroup } from "@/lib/future-quizzes";
import { RuleListEditor } from "@/components/admin/RuleListEditor";
import { normalizeQuizRules } from "@/lib/quiz-rules";
import {
  CANVAS_LIBRARY_QUIZ_ID,
  isAssignedLibraryQuiz,
  isCanvasLibraryQuiz,
  playedQuizLabel,
} from "@/lib/quiz-result-library";
import { useAdminSession } from "@/hooks/useAdminSession";

type Tab = "info" | "liga" | "vysledky" | "pravidla" | "pridat" | "registracie" | "anketa" | "moderatori";

const VALID_TABS: Tab[] = ["info", "liga", "vysledky", "pravidla", "pridat", "registracie", "anketa", "moderatori"];
const MODERATOR_TABS: Tab[] = ["pridat", "vysledky"];

function parseTab(value: string | null, moderator = false): Tab {
  if (value && VALID_TABS.includes(value as Tab)) {
    if (moderator && !MODERATOR_TABS.includes(value as Tab)) return "pridat";
    return value as Tab;
  }
  return moderator ? "pridat" : "info";
}

type PollAdminState = {
  config: { active: boolean; title: string } | null;
  votes: { id: string; teamName: string; optionDates: string[]; updatedAt: string }[];
  teamCount: number;
  upcomingOptions: string[];
  configOptions: string[];
  publicPath: string;
  storage: "blob" | "local" | "unconfigured";
  publicVisible: boolean;
};

const DURATION_OPTIONS = [60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 210, 225, 240];

function normalizeEvent(ev: QuizEvent): QuizEvent {
  return {
    ...ev,
    durationMinutes: ev.durationMinutes ?? 120,
    leagueActive: ev.leagueActive === false ? false : true,
    registrationOpen: ev.registrationOpen === false ? false : true,
    externalUrl: normalizeExternalUrl(ev.externalUrl),
    leagueTable: sortLeagueTable(ev.leagueTable ?? []),
    rules: normalizeQuizRules(ev.rules),
    specialRules: normalizeQuizRules(ev.specialRules),
    adminNote: typeof ev.adminNote === "string" ? ev.adminNote : "",
  };
}

async function fetchFreshEvent(slug: string): Promise<QuizEvent | null> {
  const fresh = await fetch(`/api/admin/events?_=${Date.now()}`, { cache: "no-store" }).then((r) => r.json());
  return fresh.events?.find((e: QuizEvent) => e.slug === slug) ?? null;
}

async function loadEventFromServer(slug: string): Promise<QuizEvent | null> {
  const res = await fetch(`/api/admin/events?_=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) return null;
  const data = await res.json();
  return data.events?.find((e: QuizEvent) => e.slug === slug) ?? null;
}

function mergeFormWithServer(local: QuizEvent, server: QuizEvent): QuizEvent {
  const merged: QuizEvent = { ...local };
  if ((server.leagueTable?.length ?? 0) >= (local.leagueTable?.length ?? 0)) {
    merged.leagueTable = server.leagueTable;
  }
  merged.pastResults = mergePastResults(local.pastResults ?? [], server.pastResults ?? []);
  merged.leagueActive = server.leagueActive;
  merged.active = server.active;
  if (local.imageUrl?.trim()) {
    merged.imageUrl = local.imageUrl;
  } else if (server.imageUrl?.trim()) {
    merged.imageUrl = server.imageUrl;
  }
  return normalizeEvent(merged);
}

function leagueRowsForEditor(table: LeagueEntry[], groups: LeagueMergeGroup[]) {
  const collapsed = collapseLeagueTable(table, groups);
  const used = new Set<number>();
  return collapsed.map((row) => {
    const group = groups.find((item) => teamKey(item.displayName) === teamKey(row.teamName));
    const indexes = table
      .map((entry, index) => {
        if (used.has(index)) return -1;
        const sameSpelling = teamKey(entry.teamName) === teamKey(row.teamName);
        const inGroup = group?.names.some((name) => teamKey(name) === teamKey(entry.teamName)) ?? false;
        return sameSpelling || inGroup ? index : -1;
      })
      .filter((index) => index >= 0);
    const sourceNames = Array.from(
      new Set(indexes.map((index) => table[index]?.teamName?.trim()).filter((name): name is string => Boolean(name)))
    );
    const sourceKeys = Array.from(new Set(sourceNames.map((name) => teamKey(name))));
    const mergedHere =
      sourceNames.length > 1 ||
      (sourceNames.length === 1 && teamKey(sourceNames[0]) !== teamKey(row.teamName));
    const linked = Boolean(group);
    const rowId = `${linked ? "link" : "spell"}:${sourceKeys.slice().sort().join("|")}`;
    if (mergedHere) {
      indexes.forEach((index) => used.add(index));
      const included = sourceNames.filter((name) => teamKey(name) !== teamKey(row.teamName));
      return { row, indexes, merged: true as const, included, linked, sourceNames, sourceKeys, rowId };
    }
    const index = table.findIndex((entry, itemIndex) => !used.has(itemIndex) && teamKey(entry.teamName) === teamKey(row.teamName));
    if (index >= 0) used.add(index);
    return {
      row,
      indexes: index >= 0 ? [index] : [],
      merged: false as const,
      included: [] as string[],
      linked: false,
      sourceNames,
      sourceKeys,
      rowId,
    };
  });
}

function applyMergedNameDrafts(
  event: QuizEvent,
  rows: ReturnType<typeof leagueRowsForEditor>,
  drafts: Record<string, string>
): { event: QuizEvent; linked: { teamName: string; leagueName: string }[] } {
  let leagueTable = (event.leagueTable ?? []).map((row) => ({ ...row }));
  let pastResults = (event.pastResults ?? []).map((result) => ({
    ...result,
    teams: result.teams?.map((team) => ({ ...team })),
  }));
  const linked: { teamName: string; leagueName: string }[] = [];

  for (const item of rows) {
    if (!item.merged) continue;
    const next = drafts[item.rowId]?.trim();
    if (!next || next === item.row.teamName.trim()) continue;
    if (item.linked) {
      const teamName = item.sourceNames[0];
      if (teamName) linked.push({ teamName, leagueName: next });
      continue;
    }
    const keys = new Set(item.sourceKeys);
    leagueTable = leagueTable.map((row) => (keys.has(teamKey(row.teamName)) ? { ...row, teamName: next } : row));
    pastResults = pastResults.map((result) => ({
      ...result,
      winnerTeam: keys.has(teamKey(result.winnerTeam ?? "")) ? next : result.winnerTeam,
      teams: result.teams?.map((team) => (keys.has(teamKey(team.teamName)) ? { ...team, teamName: next } : team)),
    }));
  }

  return { event: { ...event, leagueTable, pastResults }, linked };
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return `${h} hod.`;
  return `${h} hod. ${m} min.`;
}

export default function EditEventPage({ params }: { params: { slug: string } }) {
  const router = useRouter();
  const { session, loading: sessionLoading, isOwner, isModerator } = useAdminSession();
  const isNew = params.slug === "nova";
  const [tab, setTabState] = useState<Tab>("info");
  const [accessDenied, setAccessDenied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [quizDate, setQuizDate] = useState(() => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2,"0")}.${String(d.getMonth()+1).padStart(2,"0")}.${d.getFullYear()}`;
  });
  type QuizTeamRow = { name: string; scores: number[]; players: number };
  const emptyRow = (): QuizTeamRow => ({ name: "", scores: Array(4).fill(0), players: 0 });
  const [quizTeams, setQuizTeams] = useState<QuizTeamRow[]>(Array.from({ length: 10 }, emptyRow));
  const [quizResult, setQuizResult] = useState<{ winnerTeam: string; ligaPoints: {name:string;total:number;liga:number}[] } | null>(null);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizMsg, setQuizMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [libraryQuizId, setLibraryQuizId] = useState("");
  const [libraryQuizTitles, setLibraryQuizTitles] = useState<Record<string, string>>({});
  const [libraryTitlesReady, setLibraryTitlesReady] = useState(false);
  const [resultQuizType, setResultQuizType] = useState(DEFAULT_QUIZ_TYPE);
  const [knownQuizTypes, setKnownQuizTypes] = useState<string[]>(() => rememberQuizTypes([]));
  const [blockedQuizTypeKeys, setBlockedQuizTypeKeys] = useState<Set<string>>(() => new Set());
  const quizTypeChoices = useMemo(
    () => knownQuizTypes.filter((type) => !blockedQuizTypeKeys.has(type.toLocaleLowerCase("sk"))),
    [knownQuizTypes, blockedQuizTypeKeys]
  );
  const rememberQuizType = (type: string) => {
    setKnownQuizTypes((current) => rememberQuizTypes([...current, type]));
  };
  type EventRegistration = AdminRegistrationView;
  const [registrations, setRegistrations] = useState<EventRegistration[]>([]);
  const [regsLoading, setRegsLoading] = useState(false);
  const [deletingRegId, setDeletingRegId] = useState<string | null>(null);
  const [updatingPlayersRegId, setUpdatingPlayersRegId] = useState<string | null>(null);
  const [clearingRegs, setClearingRegs] = useState(false);
  const [clearingTermKey, setClearingTermKey] = useState<string | null>(null);
  const [newRegTeamName, setNewRegTeamName] = useState("");
  const [newRegPhone, setNewRegPhone] = useState("");
  const [movingRegId, setMovingRegId] = useState<string | null>(null);
  const [newRegPlayers, setNewRegPlayers] = useState<number | "">("");
  const [addingReg, setAddingReg] = useState(false);
  const [pollAdmin, setPollAdmin] = useState<PollAdminState | null>(null);
  const [pollLoading, setPollLoading] = useState(false);
  const [pollToggling, setPollToggling] = useState(false);
  const [pollResetting, setPollResetting] = useState(false);
  const [deletingPollTeam, setDeletingPollTeam] = useState<string | null>(null);
  const [pollSelectedDates, setPollSelectedDates] = useState<string[]>([]);
  const [leagueMerges, setLeagueMerges] = useState<LeagueMergeGroup[]>([]);
  const [leagueNameDrafts, setLeagueNameDrafts] = useState<Record<string, string>>({});
  const [savedTeamNames, setSavedTeamNames] = useState<string[]>([]);
  const [pollOptionsSaving, setPollOptionsSaving] = useState(false);

  useEffect(() => {
    setTabState(parseTab(new URLSearchParams(window.location.search).get("tab"), isModerator));
  }, [params.slug, isModerator]);

  useEffect(() => {
    if (sessionLoading || !isModerator || isNew) return;
    const allowed = session?.grantedEventSlugs ?? [];
    if (!allowed.includes(params.slug)) {
      setAccessDenied(true);
      router.replace("/admin/udalosti");
    }
  }, [sessionLoading, isModerator, isNew, session?.grantedEventSlugs, params.slug, router]);

  useEffect(() => {
    if (isModerator && isNew) {
      router.replace("/admin/udalosti");
    }
  }, [isModerator, isNew, router]);

  const setTab = useCallback(
    (next: Tab) => {
      const safe = isModerator && !MODERATOR_TABS.includes(next) ? "pridat" : next;
      setTabState(safe);
      const query = new URLSearchParams(window.location.search);
      if (safe === (isModerator ? "pridat" : "info")) query.delete("tab");
      else query.set("tab", safe);
      const qs = query.toString();
      router.replace(`/admin/udalosti/${params.slug}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [params.slug, router, isModerator]
  );

  const removedRegIds = useRef(new Set<string>());
  const registrationOpenLock = useRef<boolean | null>(null);
  const registrationsReopened = useRef(false);

  const loadRegistrations = () => {
    setRegsLoading(true);
    fetch(
      `/api/admin/registrations?slug=${encodeURIComponent(params.slug)}&venue=${encodeURIComponent(form.venue)}&_=${Date.now()}`,
      {
        cache: "no-store",
        credentials: "same-origin",
      }
    )
      .then(async (r) => {
        if (!r.ok) return;
        const d = await r.json();
        const list = (d.registrations ?? []) as EventRegistration[];
        setRegistrations(list.filter((entry) => !removedRegIds.current.has(entry.id)));
      })
      .finally(() => setRegsLoading(false));
  };

  const addQuizTeam = () => setQuizTeams((t) => [...t, emptyRow()]);
  const removeQuizTeam = (i: number) => setQuizTeams((t) => t.filter((_, idx) => idx !== i));
  const updateQuizTeam = (i: number, field: "name" | "players" | number, val: string | number) =>
    setQuizTeams((teams) =>
      teams.map((t, idx) => {
        if (idx !== i) return t;
        if (field === "name") return { ...t, name: val as string };
        if (field === "players") return { ...t, players: parseRegistrationPlayerCount(val) };
        const scores = [...t.scores];
        scores[field as number] = Number(val);
        return { ...t, scores };
      })
    );
  const getTotal = (scores: number[]) => scores.reduce((a, b) => a + (Number(b) || 0), 0);

  const loadTeamsFromRegistrations = async () => {
    const res = await fetch(
      `/api/register?slug=${encodeURIComponent(params.slug)}&venue=${encodeURIComponent(form.venue)}&_=${Date.now()}`,
      { cache: "no-store", credentials: "same-origin" }
    );
    if (!res.ok) {
      setQuizMsg({ text: "Registrácie sa nepodarilo načítať.", ok: false });
      return;
    }
    const data = await res.json();
    const regs = ((data.registrations ?? []) as EventRegistration[]).filter((reg) => {
      if (!reg.teamName?.trim()) return false;
      const regDate = reg.quizDate?.trim() ?? "";
      if (!regDate) return true;
      return futureQuizMatchesDate({ id: "", date: regDate }, form.date);
    });
    if (!regs.length) {
      setQuizMsg({ text: "Žiadne registrácie — pridaj tímy ručne.", ok: false });
      return;
    }
    setQuizTeams((rows) => {
      const next = [...rows];
      regs.forEach((reg, index) => {
        const players = parseRegistrationPlayerCount(reg.players);
        if (index < next.length) next[index] = { ...next[index], name: reg.teamName, players };
        else next.push({ name: reg.teamName, scores: Array(form.rounds || 4).fill(0), players });
      });
      return next;
    });
    setQuizMsg({ text: `Načítaných ${regs.length} tímov z registrácií. Teraz vyber kvíz.`, ok: true });
  };

  const submitQuiz = async () => {
    const validTeams = quizTeams.filter((t) => t.name.trim());
    const selectedLibraryQuizId = libraryQuizId.trim();
    if (!selectedLibraryQuizId) {
      const text = "Nevybral si kvíz. Je to povinné pole.";
      setQuizMsg({ text, ok: false });
      setMsg({ text, ok: false });
      return;
    }
    if (!quizDate || validTeams.length < 2) {
      setQuizMsg({ text: "Zadaj dátum a aspoň 2 tímy.", ok: false });
      return;
    }
    if (findQuizResult(form.pastResults ?? [], normalizeDateKey(quizDate))) {
      setQuizMsg({ text: "Kvíz s týmto dátumom je už vytvorený. Zvoľ iný dátum alebo ho uprav vo Výsledkoch.", ok: false });
      setMsg({ text: "Kvíz s týmto dátumom je už vytvorený.", ok: false });
      return;
    }

    setQuizSubmitting(true);
    setQuizResult(null);
    setQuizMsg(null);
    setMsg(null);
    try {
      if (isAssignedLibraryQuiz(selectedLibraryQuizId)) {
        const list = await fetchLibraryQuizList(validTeams.map((team) => team.name));
        const picked = list.find((quiz) => quiz.id === selectedLibraryQuizId);
        if (picked && !picked.isSafe) {
          const text = `Tieto tímy už hrali „${picked.title}“: ${picked.conflictingTeams.join(", ")}. Vyber iný kvíz.`;
          setQuizMsg({ text, ok: false });
          setMsg({ text, ok: false });
          return;
        }
      }
      const res = await fetch(`/api/admin/events/${params.slug}/kviz`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: quizDate,
          teams: validTeams,
          libraryQuizId: selectedLibraryQuizId,
          quizType: quizTypeOrDefault(resultQuizType),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuizMsg({ text: data.error ?? "Chyba pri ukladaní.", ok: false });
        setMsg({ text: data.error ?? "Chyba pri ukladaní.", ok: false });
        return;
      }

      const fresh = await loadEventFromServer(params.slug);
      const savedEvent = fresh ?? (data.event ? normalizeEvent(data.event as QuizEvent) : null);
      const savedQuiz = savedEvent
        ? findQuizResult(savedEvent.pastResults ?? [], normalizeDateKey(quizDate))
        : undefined;
      if (!savedEvent || !savedQuiz?.teams?.length) {
        setQuizMsg({ text: "Kvíz sa nepodarilo uložiť. Skús znova alebo obnov stránku.", ok: false });
        setMsg({ text: "Kvíz sa nepodarilo uložiť. Skús znova alebo obnov stránku.", ok: false });
        return;
      }

      const nextEventDate = typeof data.nextEventDate === "string" ? data.nextEventDate.trim() : "";
      if (nextEventDate) {
        registrationOpenLock.current = true;
        savedEvent.date = nextEventDate;
        savedEvent.registrationOpen = true;
      }
      setForm(normalizeEvent(savedEvent));
      setQuizResult(data);
      setQuizTeams(Array.from({ length: 10 }, emptyRow));
      setLibraryQuizId("");
      const savedText = isCanvasLibraryQuiz(selectedLibraryQuizId)
        ? "Kvíz uložený do ligy (Canva, bez knižnice)."
        : "Kvíz uložený do ligy.";
      setMsg({
        text: nextEventDate
          ? `${savedText} Ďalší termín je ${nextEventDate}, registrácie sú zapnuté.`
          : savedText,
        ok: true,
      });
      setTab("vysledky");
    } catch {
      setQuizMsg({ text: "Sieťová chyba. Skús znova.", ok: false });
      setMsg({ text: "Sieťová chyba. Skús znova.", ok: false });
    } finally {
      setQuizSubmitting(false);
    }
  };

  const [form, setForm] = useState<QuizEvent>({
    slug: "",
    venue: "",
    city: "",
    address: "",
    regionSlug: "prievidza",
    date: "",
    time: "19:00",
    entryFee: 4,
    maxPlayers: 8,
    minPlayers: 2,
    rounds: 4,
    questions: 55,
    durationMinutes: 120,
    active: true,
    leagueActive: true,
    registrationOpen: true,
    externalUrl: "",
    imageUrl: "",
    rules: [],
    thematic: false,
    specialRules: [],
    leagueTable: [],
    pastResults: [],
  });
  const [externalEventEnabled, setExternalEventEnabled] = useState(false);
  const isExternal = externalEventEnabled || isExternalEvent(form);

  const teamNameSuggestions = useMemo(
    () => eventTeamNameSuggestions({ leagueTable: form.leagueTable, pastResults: form.pastResults }),
    [form.leagueTable, form.pastResults]
  );
  const leagueNameSuggestions = useMemo(() => {
    const names = Array.from(new Set([...savedTeamNames, ...teamNameSuggestions]));
    names.sort((a, b) => a.localeCompare(b, "sk"));
    return names;
  }, [savedTeamNames, teamNameSuggestions]);

  const registrationGroups = useMemo(
    () => groupRegistrationsByTerm(registrations, form),
    [registrations, form]
  );
  const visibleRegistrationGroups = useMemo(
    () => registrationGroupsForTerm(registrationGroups, ""),
    [registrationGroups]
  );
  const strandedRegistrationGroups = useMemo(() => {
    const shown = new Set(visibleRegistrationGroups.map((group) => group.key));
    return registrationGroups.filter((group) => group.registrations.length > 0 && !shown.has(group.key));
  }, [registrationGroups, visibleRegistrationGroups]);
  const displayedRegistrationGroups = useMemo(
    () => [...visibleRegistrationGroups, ...strandedRegistrationGroups],
    [visibleRegistrationGroups, strandedRegistrationGroups]
  );
  const shareRegistrationGroups = useMemo(
    () => registrationGroupsWithTeams(registrationGroups),
    [registrationGroups]
  );
  const displayedRegistrationCount = useMemo(
    () => displayedRegistrationGroups.reduce((sum, group) => sum + group.registrations.length, 0),
    [displayedRegistrationGroups]
  );
  const nearestNight = useMemo(() => nearestUpcomingNight(form), [form]);
  const nearestRegsOpen = nearestNight ? nearestNight.registrationOpen : form.registrationOpen !== false;
  const nearestRegButton = nearestRegsOpen ? "Vypnúť registrácie" : "Zapnúť registrácie";

  useEffect(() => {
    if (!isNew) {
      loadEventFromServer(params.slug).then((ev) => {
        if (!ev) return;
        const locked = registrationOpenLock.current;
        setForm(() => {
          const next = normalizeEvent(locked === null ? ev : { ...ev, registrationOpen: locked });
          setExternalEventEnabled(isExternalEvent(next));
          return next;
        });
      });
    }
    fetch(`/api/admin/events?_=${Date.now()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const events = (data?.events ?? []) as QuizEvent[];
        const used = events.flatMap((event) => [
          splitVenueQuizType(event.venue, event.quizType).quizType || event.quizType,
          ...(event.pastResults ?? []).map((result) => result.quizType),
        ]);
        setKnownQuizTypes((current) => rememberQuizTypes([...current, ...used]));
      })
      .catch(() => undefined);
  }, [params.slug, isNew]);

  useEffect(() => {
    let cancelled = false;
    fetchLibraryQuizList()
      .then((list) => {
        if (cancelled) return;
        const titles: Record<string, string> = {};
        for (const quiz of list) {
          const title = quiz.title?.trim();
          if (quiz.id && title) titles[quiz.id] = title;
        }
        setLibraryQuizTitles(titles);
        const standardKeys = new Set(STANDARD_QUIZ_TYPES.map((type) => type.toLocaleLowerCase("sk")));
        const blocked = new Set<string>();
        for (const quiz of list) {
          const key = quizTypeFromLibraryTitle(quiz.title).toLocaleLowerCase("sk");
          if (!key || standardKeys.has(key)) continue;
          blocked.add(key);
        }
        setBlockedQuizTypeKeys(blocked);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLibraryTitlesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const next = normalizeQuizTypeLabel(form.quizType);
    if (!next) return;
    setResultQuizType((current) => (current === DEFAULT_QUIZ_TYPE ? next : current));
  }, [form.quizType]);

  useEffect(() => {
    if (isNew) return;
    fetch(`/api/admin/venue-teams?_=${Date.now()}`, { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : { teams: [] }))
      .then((data) => {
        const teams = Array.isArray(data.teams) ? (data.teams as TeamLinkRecord[]) : [];
        setLeagueMerges(leagueMergeGroups(teams));
        const names = Array.from(
          new Set(teams.map((team) => team.teamName.trim()).filter((name) => name.length > 0))
        );
        names.sort((a, b) => a.localeCompare(b, "sk"));
        setSavedTeamNames(names);
      })
      .catch(() => undefined);
  }, [isNew, tab]);

  const leagueEditorRows = useMemo(
    () => leagueRowsForEditor(form.leagueTable ?? [], leagueMerges),
    [form.leagueTable, leagueMerges]
  );

  useEffect(() => {
    if (isNew || (tab !== "liga" && tab !== "vysledky")) return;
    loadEventFromServer(params.slug).then((ev) => {
      if (ev) setForm((current) => mergeFormWithServer(current, normalizeEvent(ev)));
    });
  }, [tab, params.slug, isNew]);

  useEffect(() => {
    if (isNew || !form.venue || sessionLoading || isModerator) return;
    loadRegistrations();
  }, [params.slug, form.venue, isNew, sessionLoading, isModerator]);

  const applyPollAdminData = (data: Record<string, unknown>) => {
    const configOptions = (data.configOptions as string[]) ?? [];
    setPollAdmin({
      config: data.config ? { active: (data.config as { active: boolean; title: string }).active, title: (data.config as { active: boolean; title: string }).title } : null,
      votes: (data.votes as PollAdminState["votes"]) ?? [],
      teamCount: (data.teamCount as number) ?? 0,
      upcomingOptions: (data.upcomingOptions as string[]) ?? [],
      configOptions,
      publicPath: (data.publicPath as string) ?? "",
      storage: (data.storage as PollAdminState["storage"]) ?? "unconfigured",
      publicVisible: (data.publicVisible as boolean) ?? false,
    });
    setPollSelectedDates(configOptions);
  };

  const loadPollAdmin = () => {
    if (isNew || !form.venue) return;
    setPollLoading(true);
    fetch(
      `/api/admin/poll?slug=${encodeURIComponent(params.slug)}&venue=${encodeURIComponent(form.venue)}&_=${Date.now()}`,
      { cache: "no-store" }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) applyPollAdminData(data);
      })
      .finally(() => setPollLoading(false));
  };

  useEffect(() => {
    if (isNew || sessionLoading || isModerator) return;
    loadPollAdmin();
  }, [params.slug, isNew, form.venue, sessionLoading, isModerator]);

  useEffect(() => {
    if (isNew || sessionLoading || isModerator || tab !== "anketa") return;
    loadPollAdmin();
  }, [tab, params.slug, isNew, form.venue, sessionLoading, isModerator]);

  const togglePollActive = async () => {
    const nextActive = !(pollAdmin?.config?.active ?? false);
    const label = nextActive ? "Zapnúť anketu pre tento podnik?" : "Vypnúť anketu? Verejný odkaz a tlačidlo na stránke podniku zmiznú.";
    if (!confirm(label)) return;

    setPollToggling(true);
    try {
      const res = await fetch("/api/admin/poll", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: params.slug, venue: form.venue, active: nextActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Nepodarilo sa upraviť anketu.", ok: false });
        return;
      }
      applyPollAdminData(data);
      setMsg({ text: nextActive ? "Anketa zapnutá." : "Anketa vypnutá.", ok: true });
    } finally {
      setPollToggling(false);
    }
  };

  const resetPollVotes = async () => {
    if ((pollAdmin?.teamCount ?? 0) === 0) return;
    if (!confirm(`Naozaj vymazať všetky hlasy (${pollAdmin?.teamCount} tímov)? Anketa ostane zapnutá, termíny sa nezmenia.`)) return;

    setPollResetting(true);
    try {
      const res = await fetch(
        `/api/admin/poll?slug=${encodeURIComponent(params.slug)}&venue=${encodeURIComponent(form.venue)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Nepodarilo sa resetovať hlasy.", ok: false });
        return;
      }
      applyPollAdminData(data);
      setMsg({ text: `Vymazané hlasy ${data.removed ?? 0} tímov. Anketa ostáva aktívna.`, ok: true });
    } finally {
      setPollResetting(false);
    }
  };

  const savePollOptions = async (options: string[]) => {
    setPollOptionsSaving(true);
    try {
      const res = await fetch("/api/admin/poll", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: params.slug, venue: form.venue, options }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Nepodarilo sa uložiť termíny.", ok: false });
        return false;
      }
      applyPollAdminData(data);
      return true;
    } finally {
      setPollOptionsSaving(false);
    }
  };

  const saveSelectedPollDates = async () => {
    const ok = await savePollOptions(pollSelectedDates);
    if (ok) setMsg({ text: `Uložených ${pollSelectedDates.length} termínov.`, ok: true });
  };

  const removePollDate = async (option: string) => {
    const current = pollAdmin?.configOptions ?? [];
    const next = current.filter((entry) => !pollOptionsMatch(entry, option));
    const ok = await savePollOptions(next);
    if (ok) setMsg({ text: "Termín odstránený z ankety.", ok: true });
  };

  const deletePollTeam = async (voteId: string, teamName: string) => {
    if (!confirm(`Naozaj vymazať hlas tímu „${teamName}"?`)) return;
    setDeletingPollTeam(voteId);
    try {
      const res = await fetch(
        `/api/admin/poll?slug=${encodeURIComponent(params.slug)}&voteId=${encodeURIComponent(voteId)}&venue=${encodeURIComponent(form.venue)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        loadPollAdmin();
        setMsg({ text: "Hlas tímu vymazaný.", ok: true });
      } else {
        setMsg({ text: "Chyba pri mazaní hlasu.", ok: false });
      }
    } finally {
      setDeletingPollTeam(null);
    }
  };

  const deleteRegistration = async (id: string, teamName: string) => {
    const fromPay = isPayRegistrationId(id);
    if (
      !confirm(
        fromPay
          ? `Naozaj zrušiť predplatnú rezerváciu tímu „${teamName}"?`
          : `Naozaj zmazať registráciu tímu „${teamName}"?`
      )
    ) {
      return;
    }
    const previous = registrations;
    removedRegIds.current.add(id);
    setRegistrations((prev) => prev.filter((entry) => entry.id !== id));
    setDeletingRegId(id);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/registrations?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({
          text: fromPay ? "Predplatná rezervácia zrušená" : "Registrácia zmazaná",
          ok: true,
        });
      } else {
        removedRegIds.current.delete(id);
        setRegistrations(previous);
        setMsg({ text: data.error ?? "Chyba pri mazaní registrácie", ok: false });
      }
    } catch {
      removedRegIds.current.delete(id);
      setRegistrations(previous);
      setMsg({ text: "Sieťová chyba pri mazaní registrácie", ok: false });
    } finally {
      setDeletingRegId(null);
    }
  };

  const adjustRegistrationPlayers = async (id: string, delta: number) => {
    if (isPayRegistrationId(id)) return;
    const reg = registrations.find((entry) => entry.id === id);
    if (!reg) return;

    const minPlayers = Math.max(1, form.minPlayers ?? 2);
    const maxPlayers = Math.max(minPlayers, form.maxPlayers ?? 8, 20);
    const current = parseRegistrationPlayerCount(reg.players) || minPlayers;
    const next = Math.min(maxPlayers, Math.max(minPlayers, current + delta));
    if (next === current) return;

    setUpdatingPlayersRegId(id);
    try {
      const res = await fetch("/api/admin/registrations", {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, players: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Nepodarilo sa upraviť počet hráčov.", ok: false });
        return;
      }
      setRegistrations((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, players: String(next) } : entry))
      );
    } finally {
      setUpdatingPlayersRegId(null);
    }
  };

  const moveRegistration = async (id: string, teamName: string, quizDate: string, label: string) => {
    if (isPayRegistrationId(id)) {
      setMsg({ text: "Predplatnú rezerváciu nemožno presúvať z adminu.", ok: false });
      return;
    }
    const duplicate = registrations.some((entry) => {
      if (entry.id === id) return false;
      if (entry.teamName.trim().toLowerCase() !== teamName.trim().toLowerCase()) return false;
      return futureQuizMatchesDate({ id: "", date: entry.quizDate?.trim() || form.date }, quizDate);
    });
    if (duplicate) {
      setMsg({ text: `Tím „${teamName}" je už na termíne ${label}.`, ok: false });
      return;
    }

    setMovingRegId(id);
    try {
      const res = await fetch("/api/admin/registrations", {
        method: "PATCH",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, quizDate, eventDate: form.date }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Tím sa nepodarilo presunúť.", ok: false });
        return;
      }
      setRegistrations((prev) => prev.map((entry) => (entry.id === id ? { ...entry, quizDate } : entry)));
      setMsg({ text: `Tím „${teamName}" je presunutý na ${label}.`, ok: true });
    } catch {
      setMsg({ text: "Sieťová chyba pri presune tímu.", ok: false });
    } finally {
      setMovingRegId(null);
    }
  };

  const addRegistrationManual = async () => {
    const teamName = newRegTeamName.trim();
    const minPlayers = Math.max(1, form.minPlayers ?? 2);
    const defaultPlayers = Math.max(minPlayers, form.minPlayers ?? 4);
    const players =
      newRegPlayers === "" ? defaultPlayers : parseRegistrationPlayerCount(String(newRegPlayers)) || defaultPlayers;
    const maxPlayers = Math.max(minPlayers, form.maxPlayers ?? 8, 20);
    const clamped = Math.min(maxPlayers, Math.max(minPlayers, players));

    if (!teamName) {
      setMsg({ text: "Zadaj názov tímu.", ok: false });
      return;
    }

    setAddingReg(true);
    try {
      const res = await fetch("/api/admin/registrations", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventSlug: params.slug,
          venue: form.venue,
          teamName,
          players: clamped,
          phone: newRegPhone.trim() || "—",
          quizDate: form.date,
          eventDate: form.date,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Registráciu sa nepodarilo pridať.", ok: false });
        return;
      }
      setNewRegTeamName("");
      setNewRegPhone("");
      setNewRegPlayers("");
      const created = data.registration as EventRegistration | undefined;
      if (created?.id) {
        setRegistrations((prev) => {
          const withoutSameSlot = prev.filter((entry) => entry.id !== created.id);
          return [...withoutSameSlot, { ...created, source: "web" as const }];
        });
      } else {
        loadRegistrations();
      }
      setMsg({
        text: data.replaced
          ? `Tím „${teamName}" aktualizovaný (nahradil predchádzajúcu registráciu).`
          : `Tím „${teamName}" pridaný do registrácií.`,
        ok: true,
      });
    } finally {
      setAddingReg(false);
    }
  };

  const clearAllRegistrations = async () => {
    const classic = registrations.filter((entry) => !isPayRegistration(entry));
    if (classic.length === 0) return;
    if (
      !confirm(
        `Naozaj vymazať všetkých ${classic.length} klasických registrácií pre ${form.venue}? Predplatné rezervácie ostanú. Použi to pred novým kvízom — staré registrácie zmiznú.`
      )
    ) {
      return;
    }
    const previous = registrations;
    const ids = classic.map((entry) => entry.id);
    for (const id of ids) removedRegIds.current.add(id);
    setRegistrations((prev) => prev.filter((entry) => isPayRegistration(entry)));
    setClearingRegs(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/registrations", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({
          text:
            (data.removed ?? ids.length) > 0
              ? `Vymazané registrácie: ${data.removed ?? ids.length}`
              : "Žiadne registrácie na vymazanie (už boli prázdne).",
          ok: true,
        });
      } else {
        for (const id of ids) removedRegIds.current.delete(id);
        setRegistrations(previous);
        setMsg({ text: data.error ?? "Chyba pri mazaní registrácií", ok: false });
      }
    } catch {
      for (const id of ids) removedRegIds.current.delete(id);
      setRegistrations(previous);
      setMsg({ text: "Sieťová chyba pri mazaní registrácií", ok: false });
    } finally {
      setClearingRegs(false);
    }
  };

  const clearTermRegistrations = async (group: RegistrationTermGroup<EventRegistration>) => {
    if (group.registrations.length === 0) return;
    const ids = group.registrations.map((entry) => entry.id);
    const previous = registrations;
    for (const id of ids) removedRegIds.current.add(id);
    setRegistrations((prev) => prev.filter((entry) => !ids.includes(entry.id)));
    setClearingTermKey(group.key);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/registrations", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: params.slug,
          venue: form.venue,
          quizDate: group.date,
          eventDate: form.date,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({
          text:
            (data.removed ?? ids.length) > 0
              ? `Zmazané registrácie termínu ${group.title}: ${data.removed ?? ids.length}`
              : "Na tento termín už žiadne registrácie neboli.",
          ok: true,
        });
      } else {
        for (const id of ids) removedRegIds.current.delete(id);
        setRegistrations(previous);
        setMsg({ text: data.error ?? "Chyba pri mazaní registrácií termínu", ok: false });
      }
    } catch {
      for (const id of ids) removedRegIds.current.delete(id);
      setRegistrations(previous);
      setMsg({ text: "Sieťová chyba pri mazaní registrácií termínu", ok: false });
    } finally {
      setClearingTermKey(null);
    }
  };

  const set = (key: keyof QuizEvent, value: unknown) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const includeLeagueData = tab === "liga" || tab === "vysledky";
    const normalizedExternal = externalEventEnabled ? normalizeExternalUrl(form.externalUrl) : "";
    if (externalEventEnabled && !normalizedExternal) {
      setSaving(false);
      setMsg({ text: "Pri prázdnej udalosti vyplň platný externý odkaz (http/https).", ok: false });
      return;
    }
    let toSave: QuizEvent & { _includeLeagueData?: boolean; externalEvent?: boolean } = {
      ...form,
      externalUrl: normalizedExternal,
      ...(normalizedExternal ? { leagueActive: false } : {}),
      ...(externalEventEnabled ? { externalEvent: true } : {}),
    };
    if (includeLeagueData) {
      if (tab === "liga") {
        const renamed = applyMergedNameDrafts(toSave, leagueEditorRows, leagueNameDrafts);
        toSave = renamed.event;
        try {
          for (const item of renamed.linked) {
            const renameRes = await fetch("/api/admin/venue-teams", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "rename-league", teamName: item.teamName, leagueName: item.leagueName }),
            });
            const renameData = await renameRes.json().catch(() => ({}));
            if (!renameRes.ok) {
              setSaving(false);
              setMsg({ text: renameData.error ?? "Názov spoločného tímu sa nepodarilo uložiť.", ok: false });
              return;
            }
            setLeagueMerges(leagueMergeGroups(renameData.teams ?? []));
          }
        } catch {
          setSaving(false);
          setMsg({ text: "Sieťová chyba pri ukladaní názvu.", ok: false });
          return;
        }
      }
      toSave.leagueTable = sortLeagueTable(toSave.leagueTable ?? []);
      toSave._includeLeagueData = true;
    }
    try {
      const res = await fetch(
        isNew ? "/api/admin/events" : `/api/admin/events/${params.slug}`,
        {
          method: isNew ? "POST" : "PUT",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toSave),
        }
      );
      if (res.ok) {
        const saved = await res.json();
        if (isNew) {
          setMsg({ text: "Uložené!", ok: true });
          router.push(`/admin/udalosti/${saved.slug}`);
          return;
        }
        const savedEvent = normalizeEvent(saved as QuizEvent);
        if (registrationsReopened.current) registrationOpenLock.current = true;
        setLeagueNameDrafts({});
        setForm(savedEvent);
        setExternalEventEnabled(isExternalEvent(savedEvent));
        setMsg({
          text: registrationsReopened.current
            ? "Uložené. Registrácie sú znova zapnuté k novému termínu."
            : "Uložené!",
          ok: true,
        });
        registrationsReopened.current = false;
      } else {
        const err = await res.json();
        if (res.status === 409 && err.editUrl) {
          setMsg({
            text: `${err.error ?? "Slug už existuje."} Skús otvoriť /admin/udalosti/${err.slug ?? form.slug}`,
            ok: false,
          });
        } else {
          setMsg({ text: err.error ?? "Chyba pri ukladaní", ok: false });
        }
      }
    } catch {
      setMsg({ text: "Sieťová chyba pri ukladaní", ok: false });
    } finally {
      setSaving(false);
    }
  };

  const toggleQuizActive = async () => {
    const turningOff = form.active;
    const msg = turningOff
      ? "Naozaj vypnúť tento kvíz? Zmizne z verejného zoznamu kvízov a registrácie."
      : "Naozaj znova zapnúť tento kvíz? Zobrazí sa na webe v najbližších kvízoch.";
    if (!confirm(msg)) return;

    const newActive = !form.active;
    setForm((f) => ({ ...f, active: newActive }));
    if (!isNew) {
      const res = await fetch(`/api/admin/events/${params.slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: newActive, _quizToggle: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setForm(normalizeEvent(data));
        setMsg({ text: newActive ? "Kvíz aktivovaný" : "Kvíz vypnutý", ok: true });
      } else {
        setForm((f) => ({ ...f, active: !newActive }));
        setMsg({ text: "Chyba pri ukladaní", ok: false });
      }
    }
  };

  const toggleRegistrationOpen = async () => {
    const open = form.registrationOpen !== false;
    const newOpen = !open;
    const when = `${formatEventDateLabel(form.date)} · ${quizTypeOrDefault(form.quizType)}`;
    registrationOpenLock.current = newOpen;
    setForm((f) => ({ ...f, registrationOpen: newOpen }));
    setMsg({
      text: newOpen ? `Registrácie na ${when} sú zapnuté.` : `Registrácie na ${when} sú vypnuté — na webe sa zobrazí „Kvíz je plný“.`,
      ok: true,
    });
    if (!isNew) {
      const res = await fetch(`/api/admin/events/${params.slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationOpen: newOpen, _registrationToggle: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setForm(normalizeEvent({ ...data, registrationOpen: newOpen }));
      } else {
        registrationOpenLock.current = open;
        setForm((f) => ({ ...f, registrationOpen: open }));
        setMsg({ text: "Chyba pri ukladaní", ok: false });
      }
    }
  };

  const toggleLeagueActive = async () => {
    const leagueOn = form.leagueActive !== false;
    const msg = leagueOn
      ? "Naozaj vypnúť ligu? Zmizne z verejného zoznamu na /liga."
      : "Naozaj znova zapnúť ligu? Zobrazí sa hneď na /liga.";
    if (!confirm(msg)) return;

    const newActive = !leagueOn;
    setMsg(null);

    try {
      const serverEv = await fetchFreshEvent(params.slug);
      let workingForm = form;
      if (serverEv) {
        workingForm = mergeFormWithServer(form, normalizeEvent(serverEv));
        setForm(workingForm);
      }

      if (newActive && (workingForm.leagueTable.length > 0 || workingForm.pastResults.length > 0)) {
        const saveRes = await fetch(`/api/admin/events/${params.slug}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...workingForm, _includeLeagueData: true }),
        });
        if (saveRes.ok) {
          workingForm = normalizeEvent(await saveRes.json());
          setForm(workingForm);
        }
      }

      setForm((f) => ({ ...f, leagueActive: newActive }));

      const res = await fetch(`/api/admin/events/${params.slug}?_=${Date.now()}`, {
        method: "PUT",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          _leagueToggle: true,
          leagueActive: newActive,
          leagueTable: workingForm.leagueTable,
          pastResults: workingForm.pastResults,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setForm(normalizeEvent(data));
        setMsg({ text: newActive ? "Liga zapnutá" : "Liga vypnutá", ok: true });
      } else {
        setForm((f) => ({ ...f, leagueActive: leagueOn }));
        const err = await res.json().catch(() => ({}));
        const text = err.error ?? `Chyba ${res.status} pri ukladaní ligy`;
        setMsg({ text, ok: false });
      }
    } catch {
      setForm((f) => ({ ...f, leagueActive: leagueOn }));
      setMsg({ text: "Sieťová chyba pri prepínaní ligy", ok: false });
    }
  };

  const recalculateLeague = async (fromQuizzes = false) => {
    if (fromQuizzes) {
      if (
        !confirm(
          "Prepočítať ligu z kvízov? Súčet bodov sa vypočíta zo všetkých detailných kvízov a pripočíta k histórii zo zálohy. Včerajší kvíz zostane v zozname výsledkov."
        )
      ) {
        return;
      }
    } else if (
      !confirm(
        "Prepočítať poradie? Zoradí sa len existujúca tabuľka — body sa nepridávajú ani neodoberajú."
      )
    ) {
      return;
    }
    setRecalculating(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/events/${params.slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ _recalculateLeague: true, fromQuizzes }),
      });
      if (res.ok) {
        const data = await res.json();
        setForm(normalizeEvent(data));
        setMsg({ text: fromQuizzes ? "Liga prepočítaná z kvízov" : "Poradie zoradené (body sa nemenili)", ok: true });
      } else {
        const err = await res.json().catch(() => ({}));
        setMsg({ text: err.error ?? "Chyba pri prepočítaní", ok: false });
      }
    } catch {
      setMsg({ text: "Sieťová chyba pri prepočítaní", ok: false });
    } finally {
      setRecalculating(false);
    }
  };

  const restoreLeagueFromSeed = async () => {
    if (
      !confirm(
        "Obnoviť ligu zo zálohy v projekte? Prepíše aktuálnu ligovú tabuľku a súhrnné výsledky (napr. 14 tímov pre Lili Cafe)."
      )
    ) {
      return;
    }
    setRecalculating(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/events/${params.slug}/restore-league`, {
        method: "POST",
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setForm(normalizeEvent(data.event));
        setMsg({
          text: `Liga obnovená (${data.restoredTeams} tímov, ${data.restoredResults} výsledkov). Skontroluj tabuľku a klikni Uložiť zmeny, ak treba.`,
          ok: true,
        });
      } else {
        setMsg({ text: data.error ?? "Obnova ligy zlyhala.", ok: false });
      }
    } catch {
      setMsg({ text: "Sieťová chyba pri obnove ligy.", ok: false });
    } finally {
      setRecalculating(false);
    }
  };

  const resetLeague = async () => {
    if (!confirm("Naozaj resetovať ligu? Vymaže sa tabuľka aj výsledky a liga zmizne z verejného zoznamu na /liga.")) return;
    const updated = { ...form, leagueTable: [], pastResults: [], leagueActive: false };
    setForm(updated);
    if (!isNew) {
      const res = await fetch(`/api/admin/events/${params.slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...updated, _resetLeague: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setForm(normalizeEvent(data));
        setMsg({ text: "Liga resetovaná a skrytá z verejného zoznamu", ok: true });
      } else {
        setMsg({ text: "Chyba pri resetovaní ligy", ok: false });
      }
    }
  };

  const deleteQuiz = async (quizId: string) => {
    if (!confirm("Naozaj zmazať tento kvíz? Odstránia sa aj ligové body.")) return;
    const res = await fetch(`/api/admin/events/${params.slug}/kviz/${encodeURIComponent(quizId)}`, {
      method: "DELETE",
      cache: "no-store",
    });
    if (res.ok) {
      const ev = await loadEventFromServer(params.slug);
      if (ev) setForm(normalizeEvent(ev));
      setMsg({ text: "Kvíz zmazaný", ok: true });
    } else {
      setMsg({ text: "Chyba pri mazaní kvízu", ok: false });
    }
  };

  const deleteEvent = async () => {
    if (
      !confirm(
        `Naozaj navždy zmazať ${form.venue}? Zmizne podnik aj celá jeho história: registrácie, tímy, liga, výsledky, anketa a zasadací poriadok.`
      )
    ) {
      return;
    }
    const typed = prompt(`Pre potvrdenie napíš presne slug: ${params.slug}`);
    if (typed?.trim() !== params.slug) {
      setMsg({ text: "Zmazanie zrušené — slug nesedí.", ok: false });
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/events/${params.slug}`, { method: "DELETE" });
      if (!res.ok) {
        setMsg({ text: "Nepodarilo sa zmazať udalosť.", ok: false });
        return;
      }
      router.push("/admin/udalosti");
    } finally {
      setDeleting(false);
    }
  };

  const addLeagueRow = () =>
    set("leagueTable", [
      ...form.leagueTable,
      { rank: form.leagueTable.length + 1, teamName: "", points: 0, quizzesPlayed: 0 },
    ]);

  const updateLeagueRow = (i: number, key: keyof LeagueEntry, val: string | number) => {
    const updated = form.leagueTable.map((r, idx) => (idx === i ? { ...r, [key]: val } : r));
    set("leagueTable", key === "points" || key === "quizzesPlayed" ? sortLeagueTable(updated) : updated);
  };

  const updateMergedQuizzesPlayed = (indexes: number[], quizzesPlayed: number) => {
    const nextCount = Number.isFinite(quizzesPlayed) ? Math.max(0, quizzesPlayed) : 0;
    const primary = indexes[0];
    const updated = form.leagueTable.map((row, idx) => {
      if (!indexes.includes(idx)) return row;
      return { ...row, quizzesPlayed: idx === primary ? nextCount : 0 };
    });
    set("leagueTable", sortLeagueTable(updated));
  };

  const removeLeagueRow = (i: number) =>
    set("leagueTable", form.leagueTable.filter((_, idx) => idx !== i).map((r, idx) => ({ ...r, rank: idx + 1 })));

  const addResult = () =>
    set("pastResults", [...form.pastResults, { date: "", winnerTeam: "", points: 0 }]);

  const updateResult = (i: number, key: keyof PastResult, val: string | number) =>
    set("pastResults", form.pastResults.map((r, idx) => (idx === i ? { ...r, [key]: val } : r)));

  const removeResult = (i: number) =>
    set("pastResults", form.pastResults.filter((_, idx) => idx !== i));

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload?kind=cover", {
        method: "POST",
        body: fd,
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error ?? "Nepodarilo sa nahrať fotku.", ok: false });
        return;
      }
      if (data.url) {
        set("imageUrl", data.url);
        if (!isNew) {
          const saveRes = await fetch(`/api/admin/events/${params.slug}`, {
            method: "PUT",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageUrl: data.url }),
          });
          const saved = await saveRes.json().catch(() => null);
          if (saveRes.ok && saved) {
            setForm(normalizeEvent(saved as QuizEvent));
            setMsg({ text: "Fotka nahraná a uložená.", ok: true });
            return;
          }
        }
        setMsg({ text: "Fotka nahraná. Klikni Uložiť zmeny.", ok: true });
      }
    } catch {
      setMsg({ text: "Chyba pri nahrávaní fotky.", ok: false });
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const tabClass = (t: Tab) =>
    `px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
      tab === t ? "bg-brand-orange text-brand-btn-fg shadow-sm" : "text-brand-muted hover:text-brand-text hover:bg-brand-hover"
    }`;

  if (accessDenied || (isModerator && isNew)) {
    return <div className="p-8 text-brand-muted">Nemáš prístup k tejto udalosti.</div>;
  }

  return (
    <div className="w-full min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-6">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <Link href="/admin/udalosti" className="text-brand-muted-light hover:text-brand-text transition-colors">
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <h1 className="font-display text-3xl text-brand-text tracking-wide">
            {isNew ? "Nová udalosť" : venueQuizLabel(form.venue, form.quizType) || params.slug}
          </h1>
          {!isNew && !isModerator && (
            <>
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${form.active ? "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-300" : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"}`}>
                {form.active ? "Kvíz aktívny" : "Kvíz vypnutý"}
              </span>
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${form.leagueActive !== false ? "bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300" : "bg-brand-surface text-brand-muted border border-brand-border"}`}>
                {form.leagueActive !== false ? "Liga zapnutá" : "Liga vypnutá"}
              </span>
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${pollAdmin?.config?.active ? "bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300" : "bg-brand-surface text-brand-muted border border-brand-border"}`}>
                {pollAdmin?.config?.active ? "Anketa zapnutá" : "Anketa vypnutá"}
              </span>
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${nearestRegsOpen ? "bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300" : "bg-brand-surface text-brand-muted border border-brand-border"}`}>
                {isExternal
                  ? "Registrácia mimo mudrc.sk"
                  : nearestRegsOpen
                    ? "Registrácie otvorené"
                    : "Registrácie zatvorené"}
                {!isExternal && nearestNight?.extraId ? ` · ${nearestNight.date}` : ""}
              </span>
              {isExternal && (
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
                  Prázdna udalosť
                </span>
              )}
            </>
          )}
        </div>
        {!isNew && isOwner && (
          <div className="flex flex-col sm:flex-row flex-wrap gap-2 sm:shrink-0">
            <button
              onClick={() => void toggleRegistrationOpen()}
              className={`flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border transition-colors ${
                nearestRegsOpen
                  ? "border-brand-border text-brand-muted hover:bg-brand-hover"
                  : "border-teal-500/40 text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/30 hover:bg-teal-100 dark:hover:bg-teal-950/50"
              }`}
            >
              {nearestRegsOpen ? <UserX className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              {nearestRegButton}
            </button>
            <button
              onClick={toggleQuizActive}
              className={`flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border transition-colors ${
                form.active
                  ? "border-brand-orange/40 text-brand-orange-readable bg-brand-tint/40 hover:bg-brand-tint"
                  : "border-green-500/40 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50"
              }`}
            >
              {form.active ? <PauseCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
              {form.active ? "Vypnúť kvíz" : "Zapnúť kvíz"}
            </button>
          </div>
        )}
      </div>

      {!isNew && isOwner && (
        <div className="mb-6">
          <FacebookEventPostButton slug={params.slug} />
        </div>
      )}

      <div className="flex gap-1 bg-brand-surface p-1 rounded-xl mb-6 w-full max-w-full flex-wrap border border-brand-border">
        <button className={tabClass("pridat")} onClick={() => setTab("pridat")}>+ Pridať kvíz</button>
        {!isModerator && (
          <button className={tabClass("info")} onClick={() => setTab("info")}>Základné info</button>
        )}
        {!isModerator && (
          <button className={tabClass("liga")} onClick={() => setTab("liga")}>Liga ({leagueEditorRows.length})</button>
        )}
        <button className={tabClass("vysledky")} onClick={() => setTab("vysledky")}>
          Výsledky (
          {isModerator
            ? (() => {
                const moderatorKey = session?.username?.trim().toLowerCase() ?? "";
                if (!moderatorKey) return 0;
                return form.pastResults.filter(
                  (r) => r.savedBy?.trim().toLowerCase() === moderatorKey
                ).length;
              })()
            : form.pastResults.length}
          )
        </button>
        {!isModerator && (
          <button className={tabClass("registracie")} onClick={() => setTab("registracie")}>Registrácie ({displayedRegistrationCount})</button>
        )}
        {!isModerator && (
          <button className={tabClass("anketa")} onClick={() => setTab("anketa")}>Anketa ({pollAdmin?.teamCount ?? 0})</button>
        )}
        {!isModerator && (
          <button className={tabClass("pravidla")} onClick={() => setTab("pravidla")}>
            Pravidlá ({(form.rules ?? []).length + (form.thematic ? (form.specialRules ?? []).length : 0)})
          </button>
        )}
        {isOwner && (
          <button className={tabClass("moderatori")} onClick={() => setTab("moderatori")}>
            Moderátori
          </button>
        )}
      </div>

      {tab === "info" && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Podnik</label>
              <input className="input" value={form.venue} onChange={(e) => set("venue", e.target.value)} placeholder="Lili Cafe" />
            </div>
            <div>
              <label className="label">Mesto</label>
              <input className="input" value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="Oslany" />
            </div>
            <div className="sm:col-span-2 max-w-md min-w-0">
              <label className="label">Typ kvízu</label>
              <QuizTypeField
                id="event-quiz-type"
                value={form.quizType ?? ""}
                knownTypes={quizTypeChoices}
                onChange={(value) => set("quizType", value)}
                onRemember={rememberQuizType}
              />
              <p className="text-brand-muted text-xs mt-1.5">Na webe sa píše za podnik, napríklad Alipub - Hudobný kvíz. Vlastný typ dopíšeš cez Iné a po uložení ostane vo výbere.</p>
              <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-brand-text">
                <input
                  type="checkbox"
                  className="accent-brand-orange"
                  checked={form.thematic === true}
                  onChange={(e) => set("thematic", e.target.checked)}
                />
                Tematický kvíz
              </label>
            </div>
          </div>
          <div>
            <label className="label">Región (SEO)</label>
            <select className="input" value={form.regionSlug ?? "prievidza"} onChange={(e) => set("regionSlug", e.target.value)}>
              {REGION_OPTIONS.map((region) => (
                <option key={region.slug} value={region.slug}>
                  {region.name}
                </option>
              ))}
            </select>
            <p className="text-brand-muted text-xs mt-1">Určuje URL stránky kvízu, napr. /kvizy/prievidza/...</p>
          </div>
          <div>
            <label className="label">Adresa</label>
            <input className="input" value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="Namestie Slobody 7/13, Oslany" />
          </div>
          <div className="rounded-xl border border-brand-border bg-brand-surface/40 p-4 space-y-3">
            <label className="flex items-start gap-2 text-sm font-semibold text-brand-text">
              <input
                type="checkbox"
                className="mt-0.5 accent-brand-orange"
                checked={isExternal}
                onChange={(e) => {
                  const on = e.target.checked;
                  setExternalEventEnabled(on);
                  if (!on) set("externalUrl", "");
                  if (on) set("leagueActive", false);
                }}
              />
              <span>
                Prázdna udalosť (registrácia mimo mudrc.sk)
                <span className="block font-normal text-brand-muted text-xs mt-0.5">
                  Ukáže sa v zozname kvízov, ale CTA vedie na externý odkaz. Bez mudrc registrácie tímu a bez predplatného.
                </span>
              </span>
            </label>
            {isExternal && (
              <div>
                <label className="label">Externý odkaz</label>
                <input
                  className="input"
                  type="url"
                  value={form.externalUrl ?? ""}
                  onChange={(e) => set("externalUrl", e.target.value)}
                  placeholder="https://events.novella.sk/eventy/…"
                />
                <p className="text-brand-muted text-xs mt-1.5">
                  Povinné. Otvorí sa v novom okne. Príklad: Novella, Facebook event, vlastný formulár.
                </p>
                {eventExternalUrl(form) && (
                  <a
                    href={eventExternalUrl(form)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 mt-2 text-sm font-semibold text-brand-orange-readable hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Otvoriť externý odkaz
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Dátum kvízu</label>
              <AdminDatePicker
                value={form.date}
                onChange={(v) => {
                  const nextDate = v.trim();
                  const reopen =
                    nextDate.length > 0 &&
                    nextDate !== form.date.trim() &&
                    form.registrationOpen === false;
                  if (reopen) {
                    registrationOpenLock.current = true;
                    registrationsReopened.current = true;
                    setMsg({
                      text: "Nový termín. Registrácie sú znova zapnuté — ulož zmeny.",
                      ok: true,
                    });
                  }
                  setForm((current) =>
                    reopen ? { ...current, date: v, registrationOpen: true } : { ...current, date: v }
                  );
                }}
                placeholder="10.07.2026"
              />
            </div>
            <div>
              <label className="label">Čas</label>
              <AdminTimePicker value={form.time} onChange={(v) => set("time", v)} />
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm font-semibold text-brand-text">
            <input
              type="checkbox"
              className="mt-0.5 accent-brand-orange"
              checked={form.weeklyQuiz === true}
              onChange={(e) => set("weeklyQuiz", e.target.checked)}
            />
            <span>
              Každý týždeň
              <span className="block font-normal text-brand-muted text-xs mt-0.5">
                Po uložení výsledku sa ďalší bežný termín posunie o týždeň. Bez zaškrtnutia ostáva každý druhý týždeň.
              </span>
            </span>
          </label>
          <AdminNotePanel
            value={form.adminNote ?? ""}
            onChange={(adminNote) => set("adminNote", adminNote)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Min. hráčov v tíme</label>
              <input className="input" type="number" min="1" value={form.minPlayers} onChange={(e) => set("minPlayers", Number(e.target.value))} />
            </div>
            <div>
              <label className="label">Max. hráčov v tíme</label>
              <input className="input" type="number" min="1" value={form.maxPlayers} onChange={(e) => set("maxPlayers", Number(e.target.value))} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="label">Počet otázok</label>
              <input className="input" type="number" value={form.questions} onChange={(e) => set("questions", Number(e.target.value))} />
            </div>
            <div>
              <label className="label">Vstupné (EUR / hráč)</label>
              <input className="input" type="number" step="0.5" min="0" value={form.entryFee} onChange={(e) => set("entryFee", Number(e.target.value))} />
            </div>
            <div>
              <label className="label">Približná dĺžka</label>
              <select className="input" value={form.durationMinutes} onChange={(e) => set("durationMinutes", Number(e.target.value))}>
                {DURATION_OPTIONS.map((min) => (
                  <option key={min} value={min}>{formatDuration(min)}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">Fotka podniku</label>
            <div className="flex items-center gap-4">
              {mediaUrlForBrowser(form.imageUrl) ? (
                <div className="relative w-24 h-16 rounded-xl overflow-hidden border border-brand-border shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mediaUrlForBrowser(form.imageUrl)!}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-24 h-16 rounded-xl border-2 border-dashed border-brand-border flex items-center justify-center shrink-0">
                  <ImageIcon className="w-6 h-6 text-brand-muted-light" />
                </div>
              )}
              <label className="btn-outline text-sm py-2 px-4 cursor-pointer">
                <Upload className="w-4 h-4" />
                {uploading ? "Nahrávam..." : "Nahrať fotku"}
                <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploading} />
              </label>
              {form.imageUrl && (
                <button onClick={() => set("imageUrl", "")} className="text-sm text-brand-muted hover:text-red-400 transition-colors">Odstrániť</button>
              )}
            </div>
          </div>
          {isNew && (
            <div>
              <label className="label">Slug (URL identifikátor)</label>
              <input className="input" value={form.slug} onChange={(e) => set("slug", e.target.value)} placeholder="lili-cafe" />
              <p className="text-brand-muted text-xs mt-1">Nechaj prázdne — vygeneruje sa automaticky z názvu podniku</p>
            </div>
          )}
        </div>
      )}

      {tab === "liga" && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
          {!isNew && (
            <div className="flex flex-wrap gap-3 mb-6 pb-6 border-b border-brand-border">
              <button
                onClick={toggleLeagueActive}
                className={`flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border transition-colors ${
                  form.leagueActive !== false
                    ? "border-brand-orange/40 text-brand-orange-readable bg-brand-tint/40 hover:bg-brand-tint"
                    : "border-green-500/40 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50"
                }`}
              >
                {form.leagueActive !== false ? <PauseCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
                {form.leagueActive !== false ? "Vypnúť ligu" : "Zapnúť ligu"}
              </button>
              <button
                onClick={() => recalculateLeague(false)}
                disabled={recalculating || form.leagueTable.length === 0}
                className="flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-xl border border-brand-border text-brand-muted hover:bg-brand-hover transition-colors disabled:opacity-40"
              >
                <RefreshCw className={`w-4 h-4 ${recalculating ? "animate-spin" : ""}`} />
                Prepočítať poradie
              </button>
              {form.pastResults.length > 0 && (
                <button
                  onClick={() => recalculateLeague(true)}
                  disabled={recalculating}
                  className="flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-xl border border-brand-border text-brand-muted hover:bg-brand-hover transition-colors disabled:opacity-40"
                >
                  <RefreshCw className={`w-4 h-4 ${recalculating ? "animate-spin" : ""}`} />
                  Prepočítať z kvízov
                </button>
              )}
              <button
                onClick={resetLeague}
                className="flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Resetovať ligu
              </button>
              {!isNew && hasSeedLeagueBackup(params.slug) && (
                <button
                  onClick={restoreLeagueFromSeed}
                  disabled={recalculating}
                  className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-green-500/40 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50 transition-colors disabled:opacity-40"
                >
                  <RefreshCw className={`w-4 h-4 ${recalculating ? "animate-spin" : ""}`} />
                  Obnoviť ligu zo zálohy
                </button>
              )}
            </div>
          )}
          {leagueEditorRows.length === 0 && (
            <p className="text-brand-muted text-sm py-4 text-center mb-4">
              Zatiaľ žiadne tímy v lige. Použi zelené tlačidlo „Obnoviť ligu zo zálohy“ vyššie.
            </p>
          )}
          <div className="md:hidden space-y-2 mb-4">
            {leagueEditorRows.map((item) =>
              item.merged ? (
                <div key={`m-${item.rowId}`} className="rounded-xl border border-brand-border p-3 space-y-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-brand-muted text-sm w-6 shrink-0">{item.row.rank}.</span>
                    <div className="min-w-0 flex-1">
                    <TeamAutocomplete
                      className="input text-sm py-2 min-w-0"
                      value={leagueNameDrafts[item.rowId] ?? item.row.teamName}
                      onChange={(value) =>
                        setLeagueNameDrafts((current) => ({ ...current, [item.rowId]: value }))
                      }
                      suggestions={leagueNameSuggestions}
                      placeholder="Názov tímu"
                    />
                    </div>
                  </div>
                  {item.included.length > 0 ? (
                    <p className="text-xs text-brand-muted">Body z {item.included.join(", ")} sú už v tomto riadku.</p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="label">Body</span>
                      <div className="text-sm font-semibold text-brand-text py-2">{item.row.points}</div>
                    </div>
                    <label className="block">
                      <span className="label">Kvízy</span>
                      <input
                        className="input text-sm py-2 text-center"
                        type="number"
                        min={0}
                        value={item.row.quizzesPlayed}
                        onChange={(e) => updateMergedQuizzesPlayed(item.indexes, Number(e.target.value))}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div key={`m-${item.indexes[0] ?? item.row.teamName}`} className="rounded-xl border border-brand-border p-3 space-y-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-brand-muted text-sm w-6 shrink-0">{item.row.rank}.</span>
                    <div className="min-w-0 flex-1">
                    <TeamAutocomplete
                      className="input text-sm py-2 min-w-0"
                      value={form.leagueTable[item.indexes[0]]?.teamName ?? item.row.teamName}
                      onChange={(value) => updateLeagueRow(item.indexes[0], "teamName", value)}
                      suggestions={leagueNameSuggestions}
                      placeholder="Názov tímu"
                    />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLeagueRow(item.indexes[0])}
                      className="text-brand-muted-light hover:text-red-400 transition-colors p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
                      aria-label="Zmazať tím z ligy"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="label">Body</span>
                      <input className="input text-sm py-2 text-center" type="number" value={form.leagueTable[item.indexes[0]]?.points ?? item.row.points} onChange={(e) => updateLeagueRow(item.indexes[0], "points", Number(e.target.value))} />
                    </label>
                    <label className="block">
                      <span className="label">Kvízy</span>
                      <input className="input text-sm py-2 text-center" type="number" value={form.leagueTable[item.indexes[0]]?.quizzesPlayed ?? item.row.quizzesPlayed} onChange={(e) => updateLeagueRow(item.indexes[0], "quizzesPlayed", Number(e.target.value))} />
                    </label>
                  </div>
                </div>
              )
            )}
          </div>
          <div className="hidden md:block admin-scroll-x mb-4">
          <div className="min-w-[32rem]">
          {leagueEditorRows.length > 0 && (
            <div className="grid grid-cols-[2rem_1fr_6rem_6rem_2rem] gap-2 text-xs text-brand-muted mb-2 px-0.5">
              <span>#</span>
              <span>Názov tímu</span>
              <span className="text-center">Body</span>
              <span className="text-center">Kvízy</span>
              <span />
            </div>
          )}
          <div className="space-y-2 mb-4">
            {leagueEditorRows.map((item) =>
              item.merged ? (
                <div key={item.rowId} className="grid grid-cols-[2rem_1fr_6rem_6rem_2rem] gap-2 items-center">
                  <span className="text-brand-muted text-sm text-center">{item.row.rank}.</span>
                  <div className="min-w-0">
                    <TeamAutocomplete
                      className="input text-sm py-2"
                      value={leagueNameDrafts[item.rowId] ?? item.row.teamName}
                      onChange={(value) =>
                        setLeagueNameDrafts((current) => ({ ...current, [item.rowId]: value }))
                      }
                      suggestions={leagueNameSuggestions}
                      placeholder="Názov tímu"
                    />
                    {item.included.length > 0 ? (
                      <p className="text-xs text-brand-muted mt-1">Body z {item.included.join(", ")} sú už v tomto riadku.</p>
                    ) : null}
                  </div>
                  <div className="text-center text-sm font-semibold text-brand-text">{item.row.points}</div>
                  <input
                    className="input text-sm py-2 text-center"
                    type="number"
                    min={0}
                    value={item.row.quizzesPlayed}
                    onChange={(e) => updateMergedQuizzesPlayed(item.indexes, Number(e.target.value))}
                  />
                  <span />
                </div>
              ) : (
                <div key={item.indexes[0] ?? item.row.teamName} className="grid grid-cols-[2rem_1fr_6rem_6rem_2rem] gap-2 items-center">
                  <span className="text-brand-muted text-sm text-center">{item.row.rank}.</span>
                  <TeamAutocomplete
                    className="input text-sm py-2"
                    value={form.leagueTable[item.indexes[0]]?.teamName ?? item.row.teamName}
                    onChange={(value) => updateLeagueRow(item.indexes[0], "teamName", value)}
                    suggestions={leagueNameSuggestions}
                    placeholder="Názov tímu"
                  />
                  <input className="input text-sm py-2 text-center" type="number" value={form.leagueTable[item.indexes[0]]?.points ?? item.row.points} onChange={(e) => updateLeagueRow(item.indexes[0], "points", Number(e.target.value))} />
                  <input className="input text-sm py-2 text-center" type="number" value={form.leagueTable[item.indexes[0]]?.quizzesPlayed ?? item.row.quizzesPlayed} onChange={(e) => updateLeagueRow(item.indexes[0], "quizzesPlayed", Number(e.target.value))} />
                  <button onClick={() => removeLeagueRow(item.indexes[0])} className="text-brand-muted-light hover:text-red-400 transition-colors p-2">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )
            )}
          </div>
          </div>
          </div>
          <button onClick={addLeagueRow} className="btn-outline text-sm py-2 px-4 w-full justify-center">
            <Plus className="w-4 h-4" /> Pridať tím
          </button>
        </div>
      )}

      {tab === "pridat" && !isNew && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
          <p className="text-brand-muted text-sm mb-4">
            Najprv načítaj tímy z registrácií, potom vyber kvíz. Bez vybraného kvízu sa výsledok neuloží.
          </p>
          <button
            type="button"
            onClick={() => void loadTeamsFromRegistrations()}
            className="btn-primary text-sm py-2.5 px-5 mb-6"
          >
            <Users className="w-4 h-4" /> Načítať tímy z registrácií
          </button>
          <div className="grid gap-4 sm:grid-cols-2 mb-6">
            <div>
              <label className="label">Dátum kvízu</label>
              <AdminDatePicker value={quizDate} onChange={setQuizDate} />
            </div>
            <div>
              <label className="label">Typ kvízu</label>
              <QuizTypeField
                id="result-quiz-type"
                value={resultQuizType}
                knownTypes={quizTypeChoices}
                onChange={setResultQuizType}
                onRemember={rememberQuizType}
              />
            </div>
          </div>
          <div className="md:hidden space-y-3 mb-6">
            {quizTeams.map((team, i) => (
              <div key={`m-${i}`} className="rounded-xl border border-brand-border p-3 space-y-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                  <TeamAutocomplete
                    className="input py-2.5 min-w-0"
                    value={team.name}
                    onChange={(v) => updateQuizTeam(i, "name", v)}
                    suggestions={teamNameSuggestions}
                    placeholder={`Tím ${i + 1}`}
                  />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeQuizTeam(i)}
                    className="text-brand-muted-light hover:text-red-400 transition-colors p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
                    aria-label={`Zmazať tím ${i + 1}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {Array.from({ length: form.rounds || 4 }, (_, k) => (
                    <label key={k} className="block min-w-0">
                      <span className="label">K{k + 1}</span>
                      <input
                        className="input py-2.5 text-center"
                        type="number"
                        step="0.01"
                        min="0"
                        value={team.scores[k] ?? 0}
                        onChange={(e) => updateQuizTeam(i, k, e.target.value)}
                      />
                    </label>
                  ))}
                  <div>
                    <span className="label">Body</span>
                    <div className="font-display text-2xl text-brand-orange py-1">{getTotal(team.scores)}</div>
                  </div>
                  <label className="block min-w-0">
                    <span className="label">Hráči</span>
                    <input
                      className="input py-2.5 text-center"
                      type="number"
                      min="0"
                      max="99"
                      value={team.players || ""}
                      placeholder="0"
                      onChange={(e) => updateQuizTeam(i, "players", e.target.value)}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden md:block admin-scroll-x mb-6">
          <div className="min-w-[36rem]">
          <div className="grid gap-3 mb-2 pr-9" style={{ gridTemplateColumns: `1fr repeat(${form.rounds || 4}, 5rem) 4.5rem 4.5rem` }}>
            <span className="text-xs text-brand-muted uppercase tracking-wider font-medium">Tím</span>
            {Array.from({ length: form.rounds || 4 }, (_, i) => (
              <span key={i} className="text-xs text-brand-muted uppercase tracking-wider font-medium text-center">K{i + 1}</span>
            ))}
            <span className="text-xs text-brand-orange uppercase tracking-wider font-semibold text-center">Body</span>
            <span className="text-xs text-brand-muted uppercase tracking-wider font-medium text-center">Hráči</span>
          </div>
          <div className="space-y-2 mb-6">
            {quizTeams.map((team, i) => (
              <div key={i} className="grid gap-3 items-center" style={{ gridTemplateColumns: `1fr repeat(${form.rounds || 4}, 5rem) 4.5rem 4.5rem 2rem` }}>
                <TeamAutocomplete
                  className="input py-2.5"
                  value={team.name}
                  onChange={(v) => updateQuizTeam(i, "name", v)}
                  suggestions={teamNameSuggestions}
                  placeholder={`Tím ${i + 1}`}
                />
                {Array.from({ length: form.rounds || 4 }, (_, k) => (
                  <input
                    key={k}
                    className="input py-2.5 text-center"
                    type="number" step="0.01" min="0"
                    value={team.scores[k] ?? 0}
                    onChange={(e) => updateQuizTeam(i, k, e.target.value)}
                  />
                ))}
                <div className="text-center">
                  <span className="font-display text-2xl text-brand-orange">{getTotal(team.scores)}</span>
                </div>
                <input
                  className="input py-2.5 text-center"
                  type="number"
                  min="0"
                  max="99"
                  value={team.players || ""}
                  placeholder="0"
                  onChange={(e) => updateQuizTeam(i, "players", e.target.value)}
                />
                <button onClick={() => removeQuizTeam(i)} className="text-brand-muted-light hover:text-red-400 transition-colors flex justify-center p-2">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          </div>
          </div>
          {(() => {
            const quizPlayers = quizTeams.reduce((sum, team) => sum + (team.name.trim() ? team.players : 0), 0);
            if (!quizPlayers) return null;
            return (
              <p className="text-sm text-brand-muted mb-4">
                Hráčov celkom {quizPlayers} · príjem {formatEuroAmount(estimatedEntryRevenue(form.entryFee, quizPlayers))}
              </p>
            );
          })()}
          <div className="flex gap-3 mb-4 flex-wrap">
            <button onClick={addQuizTeam} className="btn-outline text-sm py-2.5 px-5">
              <Plus className="w-4 h-4" /> Pridať tím
            </button>
          </div>
          <LibraryQuizPicker
            value={libraryQuizId}
            onChange={setLibraryQuizId}
            teamNames={quizTeams.map((team) => team.name)}
            eventSlug={params.slug}
            invalid={!libraryQuizId && quizMsg?.ok === false}
          />
          {quizMsg && (
            <div className={`mb-4 px-4 py-3 rounded-xl text-sm font-medium ${quizMsg.ok ? "bg-green-50 text-green-700 border border-green-200" : "bg-red-50 text-red-600 border border-red-200"}`}>
              {quizMsg.text}
            </div>
          )}
          {quizResult && (
            <div className="bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-800 rounded-xl p-5">
              <div className="font-semibold text-green-700 dark:text-green-300 mb-3">Kvíz uložený! Víťaz: {quizResult.winnerTeam}</div>
              <div className="space-y-1.5">
                {quizResult.ligaPoints.sort((a, b) => b.total - a.total).map((t, i) => (
                  <div key={i} className="flex items-center gap-3 text-sm">
                    <span className="text-brand-muted w-5 text-right font-medium">{i + 1}.</span>
                    <span className="flex-1 font-semibold text-brand-text">{t.name}</span>
                    <span className="text-brand-muted">{t.total} bodov</span>
                    <span className="text-brand-orange font-bold">+{t.liga} lig. b.</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "registracie" && !isNew && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
          {isExternal ? (
            <div className="mb-6 pb-6 border-b border-brand-border space-y-3">
              <p className="text-sm text-brand-muted">
                Táto udalosť je <strong className="text-brand-text">prázdna / externá</strong> — tímy sa neregistrujú cez mudrc.sk.
                CTA na webe vedie na{" "}
                {eventExternalUrl(form) ? (
                  <a
                    href={eventExternalUrl(form)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-brand-orange-readable hover:underline"
                  >
                    externý odkaz
                  </a>
                ) : (
                  "externý odkaz"
                )}
                .
              </p>
              <p className="text-xs text-brand-muted">
                Zoznam nižšie môže byť prázdny — to je v poriadku. Predplatné a mudrc registrácia sa pre túto udalosť neponúkajú.
              </p>
            </div>
          ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-6 border-b border-brand-border">
            <div className="text-brand-muted text-sm space-y-2">
              <p>
                {nearestRegsOpen
                  ? `Registrácie na ${formatEventDateLabel(form.date)} · ${quizTypeOrDefault(form.quizType)} sú otvorené — nové tímy sa môžu prihlásiť cez web.`
                  : `Registrácie na ${formatEventDateLabel(form.date)} · ${quizTypeOrDefault(form.quizType)} sú zatvorené — na webe sa zobrazí „Kvíz je plný“.`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/admin/zasadacie?event=${params.slug}`}
                className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-brand-border text-brand-text hover:border-brand-orange transition-colors"
              >
                <Armchair className="w-4 h-4" />
                Zasadací poriadok
              </Link>
              <button
                onClick={() => void toggleRegistrationOpen()}
                className={`flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border transition-colors ${
                  nearestRegsOpen
                    ? "border-brand-border text-brand-muted hover:bg-brand-hover"
                    : "border-teal-500/40 text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/30"
                }`}
              >
                {nearestRegsOpen ? <UserX className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                {nearestRegButton}
              </button>
            </div>
          </div>
          )}

          {!isExternal && (
          <div className="mb-6 pb-6 border-b border-brand-border space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-muted">Pridať tím (telefón / na mieste)</p>
            <div className="grid gap-3 sm:grid-cols-[1fr_minmax(7rem,9rem)_minmax(9rem,11rem)_auto] sm:items-end">
              <div>
                <label className="label">Názov tímu</label>
                <TeamAutocomplete
                  className="input"
                  value={newRegTeamName}
                  onChange={setNewRegTeamName}
                  suggestions={teamNameSuggestions}
                  placeholder="napr. Nováčikovia"
                  onEnter={() => void addRegistrationManual()}
                />
              </div>
              <div>
                <label className="label">Počet hráčov</label>
                <input
                  className="input"
                  type="number"
                  min={Math.max(1, form.minPlayers ?? 2)}
                  max={Math.max(form.minPlayers ?? 2, form.maxPlayers ?? 8, 20)}
                  value={newRegPlayers}
                  onChange={(e) =>
                    setNewRegPlayers(e.target.value === "" ? "" : Number(e.target.value))
                  }
                  placeholder={String(Math.max(form.minPlayers ?? 2, 4))}
                />
              </div>
              <div>
                <label className="label">Telefón (voliteľné)</label>
                <input
                  className="input"
                  value={newRegPhone}
                  onChange={(e) => setNewRegPhone(e.target.value)}
                  placeholder="090x…"
                />
              </div>
              <button
                type="button"
                onClick={() => void addRegistrationManual()}
                disabled={addingReg || !newRegTeamName.trim()}
                className="btn-primary text-sm py-2.5 px-4 inline-flex items-center justify-center gap-2 sm:mb-0 disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                {addingReg ? "Pridávam…" : "Pridať tím"}
              </button>
            </div>
            <p className="text-brand-muted text-xs">
              Funguje aj keď sú registrácie na webe vypnuté. Zoznam nižšie je pre aktuálny termín podniku.
            </p>
          </div>
          )}

          <RegistrationShareList
            venue={form.venue}
            city={form.city}
            groups={shareRegistrationGroups.map((group) => ({
              key: group.key,
              whenLabel: group.title,
              teams: group.registrations,
            }))}
          />
          {registrations.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-6 border-b border-brand-border">
              <div className="text-brand-muted text-sm space-y-1">
                {displayedRegistrationGroups.map((group) => {
                  const players = group.registrations.reduce(
                    (sum, reg) => sum + (parseRegistrationPlayerCount(reg.players) || Math.max(1, form.minPlayers ?? 2)),
                    0
                  );
                  const paid = group.registrations.reduce((sum, reg) => sum + (reg.paidSeats ?? 0), 0);
                  const pending = group.registrations.reduce((sum, reg) => sum + (reg.pendingSeats ?? 0), 0);
                  const payNote =
                    paid > 0 || pending > 0
                      ? ` · predplatné ${paid} zaplatené${pending > 0 ? ` · ${pending} čaká` : ""}`
                      : "";
                  return (
                    <p key={group.key}>
                      <span className="text-brand-text font-semibold">{group.title}</span>
                      {" · "}
                      {group.registrations.length}{" "}
                      {group.registrations.length === 1
                        ? "registrácia"
                        : group.registrations.length < 5
                          ? "registrácie"
                          : "registrácií"}
                      {" · "}
                      {players} hráčov
                      {payNote}
                      {" · "}
                      príjem {formatEuroAmount(estimatedEntryRevenue(form.entryFee, players))}
                    </p>
                  );
                })}
              </div>
              {registrations.some((entry) => !isPayRegistration(entry)) ? (
                <button
                  onClick={clearAllRegistrations}
                  disabled={clearingRegs}
                  className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  {clearingRegs ? "Mažem..." : "Vymazať klasické registrácie"}
                </button>
              ) : null}
            </div>
          )}
          {strandedRegistrationGroups.length > 0 && (
            <p className="text-sm text-brand-muted mb-4">
              Nižšie sú staršie prihlášky na iný dátum (po zrušení ďalších termínov). Presuň ich na aktuálny termín alebo ich vymaž — nie sú otvorené na webe.
            </p>
          )}
          {regsLoading && <p className="text-brand-muted text-sm">Načítavam...</p>}
          {!regsLoading && registrations.some((entry) => !isPayRegistration(entry)) && (
            <p className="text-brand-muted text-xs mb-4">
              Počet hráčov pri klasických registráciách upravíš tlačidlami <strong className="text-brand-text">− / +</strong> —
              uloží sa hneď. Predplatné tímy ukazujú rezervované / zaplatené miesta.
            </p>
          )}
          {!regsLoading && (
            <div className="space-y-8">
            {displayedRegistrationGroups.map((group) => (
              <section key={group.key}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between mb-3">
                  <h3 className="font-semibold text-brand-text min-w-0">{group.title}</h3>
                  {group.registrations.length > 0 ? (
                    <TermRegistrationsBulkDelete
                      termLabel={group.title}
                      count={group.registrations.length}
                      busy={clearingTermKey === group.key}
                      onDelete={() => void clearTermRegistrations(group)}
                    />
                  ) : null}
                </div>
                {group.registrations.length === 0 ? (
                  <p className="text-brand-muted text-sm">Na tento termín zatiaľ nikto nie je prihlásený.</p>
                ) : (
                  <div className="space-y-3">
                    {group.registrations.map((r) => {
                      const minPlayers = Math.max(1, form.minPlayers ?? 2);
                      const maxPlayers = Math.max(minPlayers, form.maxPlayers ?? 8, 20);
                      const moveTargets = registrationMoveTargets(form, r.quizDate?.trim() || form.date);
                      return (
                        <AdminRegistrationRow
                          key={r.id}
                          reg={r}
                          minPlayers={minPlayers}
                          maxPlayers={maxPlayers}
                          busy={updatingPlayersRegId === r.id}
                          deleting={deletingRegId === r.id}
                          moving={movingRegId === r.id}
                          moves={moveTargets.map((target) => ({
                            key: target.date,
                            label: "Presunúť na aktuálny termín",
                            onMove: () => void moveRegistration(r.id, r.teamName, target.date, target.label),
                          }))}
                          onAdjust={(delta) => void adjustRegistrationPlayers(r.id, delta)}
                          onDelete={() => void deleteRegistration(r.id, r.teamName)}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
          )}
        </div>
      )}

      {tab === "anketa" && !isNew && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-brand-border">
            <div>
              <h2 className="font-display text-2xl text-brand-text tracking-wide">Letná anketa</h2>
              <p className="text-brand-muted text-sm mt-2 max-w-xl">
                Nezáväžné hlasovanie o termín. Zapni len u podnikov, kde chceš zisťovať letný záujem. U ostatných nechaj vypnuté.
              </p>
            </div>
            <button
              onClick={togglePollActive}
              disabled={pollToggling}
              className={`flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border transition-colors disabled:opacity-50 ${
                pollAdmin?.config?.active
                  ? "border-brand-orange/40 text-brand-orange-readable bg-brand-tint/40 hover:bg-brand-tint"
                  : "border-green-500/40 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50"
              }`}
            >
              {pollAdmin?.config?.active ? <PauseCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
              {pollToggling ? "Ukladám…" : pollAdmin?.config?.active ? "Vypnúť anketu" : "Zapnúť anketu"}
            </button>
          </div>

          {pollLoading && <p className="text-brand-muted text-sm">Načítavam…</p>}

          {!pollLoading && pollAdmin && (
            <>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-brand-border bg-brand-surface/50 p-4">
                  <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Stav</div>
                  <div className="font-semibold text-brand-text">
                    {pollAdmin.config?.active ? "Anketa je zapnutá" : "Anketa je vypnutá"}
                  </div>
                </div>
                <div className="rounded-xl border border-brand-border bg-brand-surface/50 p-4">
                  <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Hlasy</div>
                  <div className="font-semibold text-brand-text">
                    {pollAdmin.teamCount} {pollAdmin.teamCount === 1 ? "tím" : "tímov"}
                  </div>
                </div>
                <div className="rounded-xl border border-brand-border bg-brand-surface/50 p-4">
                  <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Uložisko</div>
                  <div className="font-semibold text-brand-text">
                    {pollAdmin.storage === "blob"
                      ? "Vercel Blob"
                      : pollAdmin.storage === "local"
                        ? "Lokálny súbor (dev)"
                        : "Nenastavené"}
                  </div>
                </div>
                <div className="rounded-xl border border-brand-border bg-brand-surface/50 p-4">
                  <div className="text-brand-muted text-xs uppercase tracking-wider mb-1">Verejná stránka</div>
                  <div className={`font-semibold ${pollAdmin.publicVisible ? "text-green-700 dark:text-green-300" : "text-amber-700 dark:text-amber-300"}`}>
                    {pollAdmin.publicVisible ? "Viditeľná" : "Skrytá"}
                  </div>
                </div>
              </div>

              {!pollAdmin.publicVisible && pollAdmin.config?.active && (
                <p className="text-amber-700 dark:text-amber-300 text-sm rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3">
                  {pollAdmin.teamCount > 0
                    ? "Hlasy sú uložené v admin rozhraní, ale verejná anketa nie je viditeľná. Pridaj aspoň jeden budúci termín v kalendári nižšie."
                    : "Anketa je zapnutá, ale verejná stránka sa zobrazí až po pridaní aspoň jedného budúceho termínu v kalendári."}
                </p>
              )}

              <div className="rounded-2xl border border-brand-border p-5 space-y-4">
                <div>
                  <h3 className="font-display text-xl text-brand-text tracking-wide">Termíny v ankete</h3>
                  <p className="text-brand-muted text-sm mt-2">
                    Otvor kalendár, označ viac termínov naraz (napr. všetky piatky) a potom klikni „Uložiť termíny“.
                  </p>
                </div>

                <PollAdminMultiDatePicker
                  selected={pollSelectedDates}
                  onChange={setPollSelectedDates}
                  onSave={saveSelectedPollDates}
                  saving={pollOptionsSaving}
                />

                {pollAdmin.configOptions.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-brand-border">
                    <p className="text-brand-muted text-xs uppercase tracking-wider">Uložené termíny</p>
                    {pollAdmin.configOptions.map((option) => {
                      const isPast = !pollAdmin.upcomingOptions.some((entry) => pollOptionsMatch(entry, option));
                      return (
                        <div
                          key={option}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-brand-border px-4 py-3"
                        >
                          <div>
                            <div className="font-medium text-brand-text">{formatPollOptionLabel(option)}</div>
                            {isPast && (
                              <div className="text-xs text-brand-muted mt-1">
                                Minulý termín — na verejnej stránke sa nezobrazí.
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removePollDate(option)}
                            disabled={pollOptionsSaving}
                            className="shrink-0 flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-4 h-4" />
                            Odstrániť
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-brand-muted text-sm py-4 text-center border border-dashed border-brand-border rounded-xl">
                    Zatiaľ žiadne uložené termíny. Vyber dátumy v kalendári a ulož ich naraz.
                  </p>
                )}
              </div>

              {pollAdmin.config?.active && pollAdmin.publicPath && (
                <a
                  href={pollAdmin.publicPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-brand-orange-readable hover:underline"
                >
                  <ExternalLink className="w-4 h-4" />
                  Otvoriť verejnú anketu
                </a>
              )}

              {pollAdmin.config?.active && pollAdmin.upcomingOptions.length > 0 && (
                <p className="text-brand-muted text-sm">
                  Aktívne termíny na webe: {pollAdmin.upcomingOptions.map(formatPollOptionLabel).join(" · ")}
                </p>
              )}

              {pollAdmin.teamCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <p className="text-brand-muted text-sm">Zoznam tímov, ktoré už hlasovali</p>
                  <button
                    onClick={resetPollVotes}
                    disabled={pollResetting}
                    className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    {pollResetting ? "Mažem…" : "Resetovať hlasy"}
                  </button>
                </div>
              )}

              {pollAdmin.teamCount === 0 && !pollLoading && (
                <p className="text-brand-muted text-sm py-6 text-center">Zatiaľ žiadne hlasy.</p>
              )}

              <div className="space-y-3">
                {pollAdmin.votes.map((vote) => (
                  <div
                    key={vote.id}
                    className="rounded-xl border border-brand-border p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="font-display text-xl text-brand-text">{vote.teamName}</div>
                      <div className="text-brand-muted text-sm mt-2">
                        {vote.optionDates.map(formatPollOptionLabel).join(", ")}
                      </div>
                      <div className="text-brand-muted text-xs mt-1 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {vote.updatedAt}
                      </div>
                    </div>
                    <button
                      onClick={() => deletePollTeam(vote.id, vote.teamName)}
                      disabled={deletingPollTeam === vote.id}
                      className="shrink-0 flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      {deletingPollTeam === vote.id ? "..." : "Zmazať hlas"}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "pravidla" && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6 space-y-8">
          {form.thematic && (
            <div>
              <h2 className="font-semibold text-brand-text mb-1">Špeciálne pravidlá</h2>
              <p className="text-brand-muted text-sm mb-4">Platia len pre najbližší tematický kvíz a na webe sú nad bežnými pravidlami. Pravidlá ďalšieho termínu, napríklad filmového, sa píšu pri tom termíne v základných info. Poradie zmeníš šípkami alebo pretiahnutím. Skryté pravidlo na webe nie je, kým ho znova nezapneš.</p>
              <RuleListEditor
                rules={normalizeQuizRules(form.specialRules)}
                onChange={(specialRules) => set("specialRules", specialRules)}
                placeholder="Špeciálne pravidlo..."
                addLabel="Pridať špeciálne pravidlo"
                emptyLabel="Zatiaľ žiadne špeciálne pravidlá."
              />
            </div>
          )}
          <div>
          <p className="text-brand-muted text-sm mb-4">Bežné pravidlá. Poradie zmeníš šípkami alebo pretiahnutím. Skryté pravidlo na webe nie je, kým ho znova nezapneš.</p>
          <RuleListEditor
            rules={normalizeQuizRules(form.rules)}
            onChange={(rules) => set("rules", rules)}
            placeholder="Text pravidla..."
            addLabel="Pridať pravidlo"
            emptyLabel="Žiadne pravidlá. Pridaj prvé."
          />
          </div>
        </div>
      )}

      {tab === "moderatori" && !isNew && isOwner && (
        <ModeratorGrantsPanel eventSlug={params.slug} />
      )}

      {tab === "vysledky" && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-6">
          <div className="space-y-2 mb-4">
            {(() => {
              const moderatorKey = session?.username?.trim().toLowerCase() ?? "";
              const visibleResults = isModerator
                ? moderatorKey
                  ? form.pastResults.filter(
                      (r) => r.savedBy?.trim().toLowerCase() === moderatorKey
                    )
                  : []
                : form.pastResults;
              if (visibleResults.length === 0) {
                return (
                  <p className="text-brand-muted text-sm py-4 text-center">
                    {isModerator
                      ? "Zatiaľ nemáš uložené žiadne vlastné výsledkové tabuľky."
                      : "Zatiaľ žiadne výsledky."}
                  </p>
                );
              }
              return [...visibleResults].reverse().map((r, i) => {
              const hasDetail = !!(r.teams && r.teams.length > 0);
              const quizKey = encodeURIComponent(quizResultKey(r));
              const originalIndex = form.pastResults.findIndex((row) => quizResultKey(row) === quizResultKey(r));
              return (
                <div key={`${quizResultKey(r)}-${i}`} className={`flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 rounded-xl border transition-colors ${hasDetail ? "border-brand-border hover:border-brand-orange hover:bg-brand-warm group" : "border-brand-border bg-brand-surface"}`}>
                  {hasDetail ? (
                    <>
                      <a
                        href={`/admin/udalosti/${encodeURIComponent(params.slug)}/kviz/${quizKey}`}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 flex-1 min-w-0"
                      >
                        <span className="font-semibold text-brand-text text-sm">{r.date}</span>
                        <span className="text-brand-muted text-sm">víťaz</span>
                        <span className="font-semibold text-brand-orange text-sm break-words">{r.winnerTeam}</span>
                        <span className="text-brand-text text-sm font-medium">
                          {playedQuizLabel(r, libraryQuizTitles, libraryTitlesReady)}
                        </span>
                        <span className="sm:ml-auto text-brand-muted text-sm">{r.points} bodov</span>
                        <ChevronLeft className="w-4 h-4 text-brand-muted-light group-hover:text-brand-orange rotate-180 transition-all" />
                      </a>
                      {isOwner && (
                        <button
                          onClick={() => deleteQuiz(quizResultKey(r))}
                          className="text-brand-muted-light hover:text-red-500 transition-colors shrink-0 p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center self-end sm:self-auto"
                          title="Zmazať kvíz"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 flex-1 min-w-0">
                      <span className="font-semibold text-brand-muted text-sm">{r.date}</span>
                      <span className="text-brand-muted text-sm">víťaz</span>
                      <span className="font-semibold text-brand-muted text-sm break-words">{r.winnerTeam}</span>
                      <span className="sm:ml-auto text-brand-muted text-sm">{r.points} bodov</span>
                      </div>
                      {isOwner && (
                        <button
                          onClick={() => {
                            if (!confirm("Naozaj zmazať tento výsledok?")) return;
                            removeResult(originalIndex >= 0 ? originalIndex : form.pastResults.length - 1 - i);
                          }}
                          className="text-brand-muted-light hover:text-red-500 transition-colors shrink-0 p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center self-end sm:self-auto"
                          title="Zmazať výsledok"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            });
            })()}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-6">
        <div>
          {!isNew && isOwner && (
            <button
              onClick={deleteEvent}
              disabled={deleting}
              className="text-sm text-red-400 hover:text-red-600 transition-colors flex items-center gap-1.5 min-h-[44px] py-2"
              title="Natrvalo zmazať celý podnik z databázy"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? "Mažem..." : "Zmazať celú udalosť (podnik)"}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {msg && (
            <span className={`text-sm font-medium ${msg.ok ? "text-green-600 dark:text-green-400" : "text-red-500 dark:text-red-400"}`}>
              {msg.text}
            </span>
          )}
          {tab === "pridat" && !isNew ? (
            <button onClick={submitQuiz} disabled={quizSubmitting} className="btn-primary text-sm py-2.5 px-6">
              <Save className="w-4 h-4" />
              {quizSubmitting ? "Ukladám..." : "Uložiť kvíz"}
            </button>
          ) : tab !== "moderatori" && !isModerator ? (
            <button onClick={save} disabled={saving} className="btn-primary text-sm py-2.5 px-6">
              <Save className="w-4 h-4" />
              {saving ? "Ukladám..." : "Uložiť zmeny"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
