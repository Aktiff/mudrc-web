"use client";
import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { ChevronLeft, Trash2, Pencil, X, Plus, Save } from "lucide-react";
import type { QuizEvent, PastResultTeam } from "@/lib/data";
import { TeamAutocomplete } from "@/components/TeamAutocomplete";
import { AdminDatePicker } from "@/components/AdminDatePicker";
import LibraryQuizPicker from "@/components/LibraryQuizPicker";
import { CANVAS_LIBRARY_QUIZ_ID, isCanvasLibraryQuiz } from "@/lib/quiz-result-library";
import { decodeQuizParam } from "@/lib/quiz-result-key";
import { useAdminSession } from "@/hooks/useAdminSession";

type ResultDetail = {
  date: string;
  winnerTeam: string;
  points: number;
  teams: PastResultTeam[];
  libraryQuizId?: string;
  savedBy?: string;
  savedAt?: string;
};

type EditRow = { name: string; scores: number[]; players: number };

function GuestFromTeam({
  host,
  guests,
  suggestions,
  onChange,
}: {
  host: string;
  guests: string[];
  suggestions: string[];
  onChange: (guestTeams: string[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const hostKey = host.trim().toLowerCase();
  const taken = new Set(guests.map((name) => name.trim().toLowerCase()));

  const add = async () => {
    const name = draft.trim();
    if (!name || name.toLowerCase() === hostKey || taken.has(name.toLowerCase())) return;
    setSaving(true);
    try {
      await onChange([...guests, name]);
      setDraft("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-1.5">
      {guests.map((name) => (
        <div key={name} className="flex items-center gap-2 text-xs text-brand-muted">
          <span>hráč z {name}</span>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onChange(guests.filter((guest) => guest !== name));
              } finally {
                setSaving(false);
              }
            }}
            className="text-red-400 hover:text-red-500 disabled:opacity-50"
          >
            zmazať
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <TeamAutocomplete
          className="input text-xs py-1.5 w-44"
          value={draft}
          onChange={setDraft}
          suggestions={suggestions.filter(
            (name) => name.trim().toLowerCase() !== hostKey && !taken.has(name.trim().toLowerCase())
          )}
          placeholder="Hráč z iného tímu"
          onEnter={() => {
            void add();
          }}
        />
        <button
          type="button"
          onClick={() => {
            void add();
          }}
          disabled={saving || !draft.trim()}
          className="text-xs font-semibold text-brand-orange-readable hover:underline disabled:opacity-40"
        >
          Pridať
        </button>
      </div>
    </div>
  );
}

async function loadQuizDetail(slug: string, quizParam: string) {
  const encodedParam = encodeURIComponent(decodeQuizParam(quizParam));
  const res = await fetch(
    `/api/admin/events/${encodeURIComponent(slug)}/kviz/${encodedParam}?_=${Date.now()}`,
    { cache: "no-store", credentials: "same-origin" }
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    return {
      data: null,
      error:
        typeof body?.error === "string" && body.error.trim()
          ? body.error
          : null,
    };
  }
  const data = (await res.json()) as { event: QuizEvent; result: ResultDetail & { teams: PastResultTeam[] } };
  return { data, error: null };
}

export default function AdminQuizDetailPage({ params }: { params: { slug: string; date: string } }) {
  const { session, isOwner, isModerator } = useAdminSession();
  const [result, setResult] = useState<ResultDetail | null>(null);
  const [knownTeams, setKnownTeams] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [rounds, setRounds] = useState(4);
  const quizKey = decodeQuizParam(params.date);
  const canEditScores =
    isOwner ||
    (!!isModerator &&
      !!session?.username?.trim() &&
      !!result?.savedBy?.trim() &&
      result.savedBy.trim().toLowerCase() === session.username.trim().toLowerCase());
  const resultTeamNames = useMemo(
    () => (result ? result.teams.map((team) => team.teamName) : []),
    [result]
  );
  const pickerExcludeUsage = useMemo(
    () => ({ eventSlug: params.slug, quizResultId: quizKey }),
    [params.slug, quizKey]
  );

  const [editDate, setEditDate] = useState("");
  const [editTeams, setEditTeams] = useState<EditRow[]>([]);
  const [assignmentLibraryQuizId, setAssignmentLibraryQuizId] = useState(CANVAS_LIBRARY_QUIZ_ID);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [assignmentMsg, setAssignmentMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const loadData = async () => {
    setLoadError("");
    const { data, error } = await loadQuizDetail(params.slug, params.date);
    if (!data?.result?.teams?.length) {
      setLoadError(error ?? "Kvíz nebol nájdený. Skús ho pridať znova cez „Pridať kvíz“.");
      setLoading(false);
      return;
    }
    setKnownTeams((current) =>
      Array.from(new Set([...current, ...data.event.leagueTable.map((entry) => entry.teamName)]))
    );
    setRounds(data.event.rounds || 4);
    setResult(data.result as ResultDetail);
    setAssignmentLibraryQuizId(data.result.libraryQuizId ?? CANVAS_LIBRARY_QUIZ_ID);
    setLoading(false);
  };

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [params.slug, params.date]);

  useEffect(() => {
    fetch(`/api/admin/venue-teams?_=${Date.now()}`, { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const names = ((data?.teams ?? []) as { teamName?: string }[])
          .map((team) => team.teamName?.trim() ?? "")
          .filter(Boolean);
        if (!names.length) return;
        setKnownTeams((current) => Array.from(new Set([...current, ...names])));
      })
      .catch(() => undefined);
  }, []);

  const saveGuests = async (teamName: string, guestTeams: string[]) => {
    setSaveError("");
    const res = await fetch(`/api/admin/events/${params.slug}/kviz/${encodeURIComponent(quizKey)}`, {
      method: "PATCH",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guestUpdate: { teamName, guestTeams } }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSaveError(data.error ?? "Hráča z iného tímu sa nepodarilo uložiť.");
      throw new Error(data.error ?? "save failed");
    }
    setResult((current) => (current ? { ...current, teams: data.teams } : current));
  };

  const startEdit = () => {
    if (!result) return;
    setEditDate(result.date);
    setEditTeams(
      [...result.teams]
        .sort((a, b) => b.total - a.total)
        .map((t) => ({
          name: t.teamName,
          scores: t.rounds?.length ? [...t.rounds] : Array(rounds).fill(0),
          players: t.players && t.players > 0 ? t.players : 0,
        }))
    );
    setEditing(true);
  };

  const getTotal = (scores: number[]) => scores.reduce((a, b) => a + (Number(b) || 0), 0);

  const updateRow = (i: number, field: "name" | "players" | number, val: string | number) =>
    setEditTeams((rows) => rows.map((r, idx) => {
      if (idx !== i) return r;
      if (field === "name") return { ...r, name: val as string };
      if (field === "players") {
        const players = parseInt(String(val), 10);
        return { ...r, players: Number.isFinite(players) && players > 0 ? players : 0 };
      }
      const scores = [...r.scores];
      scores[field as number] = Number(val);
      return { ...r, scores };
    }));

  const addRow = () => setEditTeams((r) => [...r, { name: "", scores: Array(rounds).fill(0), players: 0 }]);
  const removeRow = (i: number) => setEditTeams((r) => r.filter((_, idx) => idx !== i));

  const saveEdit = async () => {
    const valid = editTeams.filter((t) => t.name.trim());
    if (valid.length < 2) return;
    setSaving(true);
    setSaveError("");
    const res = await fetch(`/api/admin/events/${params.slug}/kviz/${encodeURIComponent(quizKey)}`, {
      method: "PUT",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: editDate, teams: valid }),
    });
    if (res.ok) {
      setEditing(false);
      setLoading(true);
      await loadData();
    } else {
      const data = await res.json().catch(() => ({}));
      setSaveError(data.error ?? "Počty hráčov sa nepodarilo uložiť. Skús znova.");
    }
    setSaving(false);
  };

  const saveAssignment = async () => {
    if (!assignmentLibraryQuizId) {
      setAssignmentMsg({ text: "Vyber hotový kvíz alebo „Kvíz v Canve“.", ok: false });
      return;
    }
    setSavingAssignment(true);
    setAssignmentMsg(null);
    const res = await fetch(`/api/admin/events/${params.slug}/kviz/${encodeURIComponent(quizKey)}`, {
      method: "PATCH",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ libraryQuizId: assignmentLibraryQuizId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAssignmentMsg({ text: data.error ?? "Chyba pri ukladaní.", ok: false });
      setSavingAssignment(false);
      return;
    }
    const released = data.releasedLibraryQuizId as string | undefined;
    setAssignmentMsg({
      text: released
        ? "Priradenie uložené. Hotový kvíz z knižnice je znova voľný."
        : isCanvasLibraryQuiz(assignmentLibraryQuizId)
          ? "Uložené — kvíz v Canve (bez knižnice)."
          : "Priradenie hotového kvízu uložené.",
      ok: true,
    });
    await loadData();
    setSavingAssignment(false);
  };

  const deleteQuiz = async () => {
    if (!confirm("Naozaj zmazať tento kvíz? Odstránia sa aj ligové body.")) return;
    setDeleting(true);
    await fetch(`/api/admin/events/${params.slug}/kviz/${encodeURIComponent(quizKey)}`, {
      method: "DELETE",
      cache: "no-store",
    });
    window.location.href = `/admin/udalosti/${params.slug}`;
  };

  if (loading) return <div className="p-8 text-brand-muted">Načítavam...</div>;

  if (!result) return (
    <div className="p-8">
      <Link href={`/admin/udalosti/${params.slug}`} className="text-brand-orange hover:underline text-sm">← Späť na udalosť</Link>
      <p className="mt-4 text-brand-muted">{loadError || "Kvíz nebol nájdený alebo nemá detailné dáta."}</p>
    </div>
  );

  const sorted = [...result.teams].sort((a, b) => b.total - a.total);
  const backUrl = `/admin/udalosti/${params.slug}`;
  const fmtNum = (v: number) => v % 1 === 0 ? v : Number(v.toFixed(2));

  return (
    <div className="max-w-2xl w-full min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <Link href={backUrl} className="text-brand-muted hover:text-brand-text transition-colors shrink-0">
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <p className="text-xs text-brand-muted font-medium uppercase tracking-wider mb-0.5">Kvíz</p>
            <h1 className="font-display text-3xl text-brand-text tracking-wide">{result.date}</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/udalosti/${encodeURIComponent(params.slug)}/kviz/${encodeURIComponent(quizKey)}/prezentacia`}
            className="text-sm font-semibold bg-yellow-400 hover:bg-yellow-300 text-black px-4 py-2 rounded-xl transition-colors"
          >
            Prezentácia
          </Link>
          {!editing && canEditScores && (
            <button
              onClick={startEdit}
              className="btn-outline text-sm py-2 px-3"
            >
              <Pencil className="w-4 h-4" /> Upraviť
            </button>
          )}
          {isOwner && (
            <button
              onClick={deleteQuiz}
              disabled={deleting}
              className="flex items-center gap-1.5 text-sm text-red-500 dark:text-red-400 hover:text-red-600 dark:hover:text-red-300 px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? "Mažem..." : "Zmazať"}
            </button>
          )}
        </div>
      </div>

      {editing && (
        <div className="bg-brand-card rounded-2xl border border-brand-orange/30 p-4 sm:p-6 mb-5 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-brand-text">Upraviť kvíz</h2>
            <button onClick={() => setEditing(false)} className="text-brand-muted hover:text-brand-text">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mb-4">
            <label className="label">Dátum</label>
            <div className="max-w-xs"><AdminDatePicker value={editDate} onChange={setEditDate} /></div>
          </div>
          <div className="admin-scroll-x mb-4">
            <table className="w-full min-w-[32rem] text-sm">
              <thead>
                <tr className="text-xs text-brand-muted uppercase tracking-wider border-b border-brand-border">
                  <th className="text-left pb-2 pr-3 font-medium">Tím</th>
                  {Array.from({ length: rounds }, (_, i) => (
                    <th key={i} className="text-center pb-2 px-2 font-medium w-16">K{i + 1}</th>
                  ))}
                  <th className="text-center pb-2 px-2 font-medium w-20 text-brand-orange">Celkovo</th>
                  <th className="text-center pb-2 px-2 font-medium w-16">Hráči</th>
                  <th className="w-6" />
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {editTeams.map((team, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-3">
                      <TeamAutocomplete
                        className="input text-sm py-1.5"
                        value={team.name}
                        onChange={(v) => updateRow(i, "name", v)}
                        suggestions={knownTeams}
                        placeholder={`Tim ${i + 1}`}
                      />
                    </td>
                    {Array.from({ length: rounds }, (_, k) => (
                      <td key={k} className="py-2 px-2">
                        <input
                          className="input text-sm py-1.5 text-center w-16"
                          type="number" step="0.01" min="0"
                          value={team.scores[k] ?? 0}
                          onChange={(e) => updateRow(i, k, e.target.value)}
                        />
                      </td>
                    ))}
                    <td className="py-2 px-2 text-center">
                      <span className="font-display text-xl text-brand-orange">{getTotal(team.scores)}</span>
                    </td>
                    <td className="py-2 px-2">
                      <input
                        className="input text-sm py-1.5 text-center w-16"
                        type="number"
                        min="0"
                        max="99"
                        value={team.players || ""}
                        onChange={(e) => updateRow(i, "players", e.target.value)}
                      />
                    </td>
                    <td className="py-2 pl-1">
                      <button onClick={() => removeRow(i)} className="text-brand-muted-light hover:text-red-400 transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={addRow} className="btn-outline text-sm py-2 px-4">
              <Plus className="w-4 h-4" /> Tím
            </button>
            <button onClick={saveEdit} disabled={saving} className="btn-primary text-sm py-2 px-5">
              <Save className="w-4 h-4" />
              {saving ? "Ukladám..." : "Uložiť zmeny"}
            </button>
          </div>
          {saveError && <p className="text-sm text-red-500 mt-3">{saveError}</p>}
        </div>
      )}

      {canEditScores && (
        <div className="bg-brand-card rounded-2xl border border-brand-border p-4 sm:p-6 mb-5 min-w-0">
          <h2 className="font-semibold text-brand-text mb-1">Hotový kvíz</h2>
          <LibraryQuizPicker
            value={assignmentLibraryQuizId}
            onChange={setAssignmentLibraryQuizId}
            teamNames={resultTeamNames}
            eventSlug={params.slug}
            excludeUsage={pickerExcludeUsage}
            variant="editResult"
          />
          {assignmentMsg && (
            <p className={`text-sm mb-3 ${assignmentMsg.ok ? "text-green-600 dark:text-green-400" : "text-red-500"}`}>
              {assignmentMsg.text}
            </p>
          )}
          <button
            onClick={saveAssignment}
            disabled={savingAssignment || assignmentLibraryQuizId === (result.libraryQuizId ?? CANVAS_LIBRARY_QUIZ_ID)}
            className="btn-primary text-sm py-2 px-5"
          >
            <Save className="w-4 h-4" />
            {savingAssignment ? "Ukladám..." : "Uložiť priradenie"}
          </button>
        </div>
      )}

      <div className="bg-brand-card rounded-2xl border border-brand-border overflow-hidden">
        <div className="px-6 py-4 border-b border-brand-border bg-brand-surface">
          <p className="text-sm text-brand-muted">
            Víťaz: <span className="font-semibold text-brand-orange">{result.winnerTeam}</span>
            {" · "}{result.teams.length} tímov
          </p>
          {canEditScores && (
            <p className="text-xs text-brand-muted mt-2">
              Hráč z iného tímu ostane len ako interná poznámka. Pri ďalšom použití tohto kvízu sa zablokuje aj jeho tím.
            </p>
          )}
          {saveError && <p className="text-sm text-red-500 mt-2">{saveError}</p>}
        </div>
        <div className="admin-scroll-x">
        <table className="w-full min-w-[20rem]">
          <thead>
            <tr className="border-b border-brand-border">
              <th className="text-left px-6 py-3 text-xs text-brand-muted uppercase tracking-wider font-medium w-10">#</th>
              <th className="text-left px-2 py-3 text-xs text-brand-muted uppercase tracking-wider font-medium">Tím</th>
              <th className="text-right px-6 py-3 text-xs text-brand-muted uppercase tracking-wider font-medium">Body</th>
              <th className="text-right px-6 py-3 text-xs text-brand-orange uppercase tracking-wider font-semibold">Liga +</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border">
            {sorted.map((team, i) => (
              <tr key={i} className={`${i === 0 ? "bg-brand-tint/30" : "hover:bg-brand-hover/50"}`}>
                <td className="px-6 py-3.5">
                  <span className={`text-sm font-medium ${i === 0 ? "text-brand-orange font-bold" : "text-brand-muted"}`}>{i + 1}</span>
                </td>
                <td className="px-2 py-3.5">
                  <span className={`font-semibold text-sm ${i === 0 ? "text-brand-orange" : "text-brand-text"}`}>{team.teamName}</span>
                  {canEditScores && (
                    <GuestFromTeam
                      host={team.teamName}
                      guests={team.guestTeams ?? []}
                      suggestions={knownTeams}
                      onChange={(guestTeams) => saveGuests(team.teamName, guestTeams)}
                    />
                  )}
                </td>
                <td className="px-6 py-3.5 text-right">
                  <span className={`font-display text-xl ${i === 0 ? "text-brand-orange" : "text-brand-text"}`}>{fmtNum(team.total)}</span>
                </td>
                <td className="px-6 py-3.5 text-right">
                  <span className={`text-sm font-bold ${team.ligaPoints > 0 ? "text-brand-orange" : "text-brand-muted-light"}`}>
                    +{fmtNum(team.ligaPoints)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
