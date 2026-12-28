"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, Check, MonitorPlay, RotateCcw, Save, Search, ShieldCheck } from "lucide-react";
import type { QuizEvent } from "@/lib/data";
import { formatEventDateLabel, sortEventsForAdminOverview } from "@/lib/data";
import { questionCountLabel } from "@/lib/quiz-library";
import { venueQuizLabel } from "@/lib/quiz-type";

type EventGrant = {
  username: string;
  eventSlug: string;
  grantedAt: string;
  grantedBy: string;
};

type QuizGrant = {
  username: string;
  quizId: string;
  grantedAt: string;
  grantedBy: string;
};

type QuizSummaryItem = {
  id: string;
  title: string;
  notes?: string;
  updatedAt?: string;
  filledCount?: number;
};

type ModeratorDraft = {
  eventSlugs: string[];
  quizIds: string[];
};

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((item) => setB.has(item));
}

function venueCountLabel(count: number): string {
  if (count === 1) return "1 podnik";
  if (count >= 2 && count <= 4) return `${count} podniky`;
  return `${count} podnikov`;
}

function quizCountLabel(count: number): string {
  if (count === 1) return "1 kvíz";
  if (count >= 2 && count <= 4) return `${count} kvízy`;
  return `${count} kvízov`;
}

export default function ModeratorsManager() {
  const [moderators, setModerators] = useState<string[]>([]);
  const [grants, setGrants] = useState<EventGrant[]>([]);
  const [quizGrants, setQuizGrants] = useState<QuizGrant[]>([]);
  const [events, setEvents] = useState<QuizEvent[]>([]);
  const [quizzes, setQuizzes] = useState<QuizSummaryItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ModeratorDraft>>({});
  const [eventSearch, setEventSearch] = useState<Record<string, string>>({});
  const [quizSearch, setQuizSearch] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingUser, setSavingUser] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { text: string; ok: boolean } | null>>({});

  const buildDrafts = useCallback(
    (modList: string[], eventGrantList: EventGrant[], quizGrantList: QuizGrant[]) => {
      const next: Record<string, ModeratorDraft> = {};
      for (const username of modList) {
        const key = username.toLowerCase();
        next[username] = {
          eventSlugs: Array.from(
            new Set(
              eventGrantList
                .filter((g) => g.username.toLowerCase() === key)
                .map((g) => g.eventSlug)
            )
          ),
          quizIds: Array.from(
            new Set(
              quizGrantList
                .filter((g) => g.username.toLowerCase() === key)
                .map((g) => g.quizId)
            )
          ),
        };
      }
      return next;
    },
    []
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const stamp = Date.now();
      const [modRes, eventRes, quizRes] = await Promise.all([
        fetch(`/api/admin/moderators?_=${stamp}`, { cache: "no-store", credentials: "same-origin" }),
        fetch(`/api/admin/events?_=${stamp}`, { cache: "no-store", credentials: "same-origin" }),
        fetch(`/api/admin/quiz-library?_=${stamp}`, { cache: "no-store", credentials: "same-origin" }),
      ]);
      if (!modRes.ok) {
        const err = await modRes.json().catch(() => ({}));
        throw new Error(err.error ?? "Nepodarilo sa načítať moderátorov.");
      }
      const modData = (await modRes.json()) as {
        moderators?: string[];
        grants?: EventGrant[];
        quizGrants?: QuizGrant[];
      };
      const eventData = eventRes.ok
        ? ((await eventRes.json()) as { events?: QuizEvent[] })
        : { events: [] };
      const quizData = quizRes.ok
        ? ((await quizRes.json()) as { quizzes?: QuizSummaryItem[] })
        : { quizzes: [] };

      const modList = modData.moderators ?? [];
      const eventGrantList = modData.grants ?? [];
      const quizGrantList = modData.quizGrants ?? [];
      setModerators(modList);
      setGrants(eventGrantList);
      setQuizGrants(quizGrantList);
      setEvents(eventData.events ?? []);
      setQuizzes(quizData.quizzes ?? []);
      setDrafts(buildDrafts(modList, eventGrantList, quizGrantList));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Nepodarilo sa načítať prístupy moderátorov.");
    } finally {
      setLoading(false);
    }
  }, [buildDrafts]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const sortedEvents = useMemo(() => sortEventsForAdminOverview(events), [events]);

  const savedForUser = (username: string): ModeratorDraft => {
    const key = username.toLowerCase();
    return {
      eventSlugs: Array.from(
        new Set(grants.filter((g) => g.username.toLowerCase() === key).map((g) => g.eventSlug))
      ),
      quizIds: Array.from(
        new Set(quizGrants.filter((g) => g.username.toLowerCase() === key).map((g) => g.quizId))
      ),
    };
  };

  const toggleEvent = (username: string, slug: string) => {
    setFeedback((prev) => ({ ...prev, [username]: null }));
    setDrafts((prev) => {
      const current = prev[username] ?? { eventSlugs: [], quizIds: [] };
      const exists = current.eventSlugs.includes(slug);
      return {
        ...prev,
        [username]: {
          ...current,
          eventSlugs: exists
            ? current.eventSlugs.filter((item) => item !== slug)
            : [...current.eventSlugs, slug],
        },
      };
    });
  };

  const toggleQuiz = (username: string, quizId: string) => {
    setFeedback((prev) => ({ ...prev, [username]: null }));
    setDrafts((prev) => {
      const current = prev[username] ?? { eventSlugs: [], quizIds: [] };
      const exists = current.quizIds.includes(quizId);
      return {
        ...prev,
        [username]: {
          ...current,
          quizIds: exists
            ? current.quizIds.filter((item) => item !== quizId)
            : [...current.quizIds, quizId],
        },
      };
    });
  };

  const setAllQuizzes = (username: string, ids: string[]) => {
    setFeedback((prev) => ({ ...prev, [username]: null }));
    setDrafts((prev) => {
      const current = prev[username] ?? { eventSlugs: [], quizIds: [] };
      return {
        ...prev,
        [username]: {
          ...current,
          quizIds: ids,
        },
      };
    });
  };

  const resetDraft = (username: string) => {
    setFeedback((prev) => ({ ...prev, [username]: null }));
    setDrafts((prev) => ({
      ...prev,
      [username]: savedForUser(username),
    }));
  };

  const saveModerator = async (username: string) => {
    const draft = drafts[username];
    if (!draft) return;
    setSavingUser(username);
    setFeedback((prev) => ({ ...prev, [username]: null }));
    try {
      const validEventSlugs = new Set(events.map((e) => e.slug));
      const validQuizIds = new Set(quizzes.map((q) => q.id));
      const res = await fetch("/api/admin/moderators", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          username,
          eventSlugs: draft.eventSlugs.filter((slug) => validEventSlugs.has(slug)),
          quizIds: draft.quizIds.filter((id) => validQuizIds.has(id)),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        grants?: EventGrant[];
        quizGrants?: QuizGrant[];
      };
      if (!res.ok) {
        setFeedback((prev) => ({
          ...prev,
          [username]: { text: data.error ?? "Nepodarilo sa uložiť zmeny.", ok: false },
        }));
        return;
      }
      const nextGrants = data.grants ?? grants;
      const nextQuizGrants = data.quizGrants ?? quizGrants;
      setGrants(nextGrants);
      setQuizGrants(nextQuizGrants);
      setDrafts((prev) => ({
        ...prev,
        [username]: buildDrafts([username], nextGrants, nextQuizGrants)[username],
      }));
      setFeedback((prev) => ({
        ...prev,
        [username]: { text: `Prístupy pre ${username} boli uložené.`, ok: true },
      }));
    } catch {
      setFeedback((prev) => ({
        ...prev,
        [username]: { text: "Sieťová chyba pri ukladaní prístupov.", ok: false },
      }));
    } finally {
      setSavingUser(null);
    }
  };

  if (loading) {
    return <p className="text-brand-muted text-sm">Načítavam prístupy moderátorov…</p>;
  }

  if (loadError) {
    return (
      <div className="bg-brand-card rounded-2xl border border-brand-border p-6 space-y-3">
        <p className="text-sm text-red-500">{loadError}</p>
        <button type="button" onClick={() => void loadAll()} className="btn-primary text-sm py-2 px-4">
          Skúsiť znova
        </button>
      </div>
    );
  }

  if (moderators.length === 0) {
    return (
      <div className="bg-brand-card rounded-2xl border border-brand-border p-8 text-center text-brand-muted text-sm">
        V systéme zatiaľ nie je žiadny moderátorský účet.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {moderators.map((username) => {
        const draft = drafts[username] ?? { eventSlugs: [], quizIds: [] };
        const saved = savedForUser(username);
        const validEventSlugs = new Set(events.map((e) => e.slug));
        const validQuizIds = new Set(quizzes.map((q) => q.id));
        const activeDraftEvents = draft.eventSlugs.filter((s) => validEventSlugs.has(s));
        const activeDraftQuizzes = draft.quizIds.filter((id) => validQuizIds.has(id));
        const activeSavedEvents = saved.eventSlugs.filter((s) => validEventSlugs.has(s));
        const activeSavedQuizzes = saved.quizIds.filter((id) => validQuizIds.has(id));
        const isDirty =
          !sameSet(activeDraftEvents, activeSavedEvents) ||
          !sameSet(activeDraftQuizzes, activeSavedQuizzes);
        const isSaving = savingUser === username;

        const eQuery = (eventSearch[username] ?? "").trim().toLowerCase();
        const filteredEvents = eQuery
          ? sortedEvents.filter(
              (e) =>
                e.venue.toLowerCase().includes(eQuery) ||
                e.city.toLowerCase().includes(eQuery) ||
                e.slug.toLowerCase().includes(eQuery)
            )
          : sortedEvents;

        const qQuery = (quizSearch[username] ?? "").trim().toLowerCase();
        const filteredQuizzes = qQuery
          ? quizzes.filter(
              (q) =>
                q.title.toLowerCase().includes(qQuery) ||
                (q.notes ?? "").toLowerCase().includes(qQuery)
            )
          : quizzes;

        const grantBySlug = new Map(
          grants
            .filter((g) => g.username.toLowerCase() === username.toLowerCase())
            .map((g) => [g.eventSlug, g])
        );
        const selectedEventSet = new Set(activeDraftEvents);
        const selectedQuizSet = new Set(activeDraftQuizzes);
        const msg = feedback[username];

        return (
          <section
            key={username}
            className="bg-brand-card rounded-2xl border border-brand-border p-6 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-brand-border pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-tint flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-brand-orange" />
                </div>
                <div>
                  <h2 className="font-display text-2xl text-brand-text tracking-wide">{username}</h2>
                  <p className="text-xs text-brand-muted">Moderátorský účet</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="px-3 py-1 rounded-full bg-brand-surface border border-brand-border text-brand-text">
                  {venueCountLabel(activeDraftEvents.length)}
                </span>
                <span
                  className={`px-3 py-1 rounded-full border ${
                    activeDraftQuizzes.length > 0
                      ? "bg-green-50 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800"
                      : "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                  }`}
                >
                  {activeDraftQuizzes.length > 0
                    ? `${quizCountLabel(activeDraftQuizzes.length)} z ${quizzes.length}`
                    : "Žiadne povolené kvízy"}
                </span>
                {isDirty && (
                  <span className="px-3 py-1 rounded-full bg-brand-tint text-brand-orange-readable">
                    Neuložené zmeny
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {/* Venues / events */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-brand-text flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-brand-orange" />
                      Povolené podniky (udalosti)
                    </h3>
                    <p className="text-xs text-brand-muted mt-0.5">
                      Moderátor uvidí len označené podniky a môže na nich ukladať vlastné výsledky.
                    </p>
                  </div>
                </div>

                {sortedEvents.length > 6 && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      className="input pl-9 py-2 text-sm"
                      placeholder="Hľadať podnik alebo mesto…"
                      value={eventSearch[username] ?? ""}
                      onChange={(e) =>
                        setEventSearch((prev) => ({ ...prev, [username]: e.target.value }))
                      }
                    />
                  </div>
                )}

                {filteredEvents.length === 0 ? (
                  <p className="text-sm text-brand-muted py-3">Žiadny podnik nezodpovedá hľadaniu.</p>
                ) : (
                  <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                    {filteredEvents.map((event) => {
                      const checked = selectedEventSet.has(event.slug);
                      const existingGrant = grantBySlug.get(event.slug);
                      return (
                        <label
                          key={event.slug}
                          className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-colors ${
                            checked
                              ? "border-brand-orange bg-brand-tint/30"
                              : "border-brand-border hover:bg-brand-hover/50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-1 accent-brand-orange w-4 h-4 shrink-0"
                            checked={checked}
                            onChange={() => toggleEvent(username, event.slug)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-sm text-brand-text">
                              {venueQuizLabel(event.venue, event.quizType)}
                            </div>
                            <div className="text-xs text-brand-muted">
                              {event.city}
                              {event.date ? ` · ${formatEventDateLabel(event.date)}` : ""}
                              {existingGrant
                                ? ` · pridelené ${new Date(existingGrant.grantedAt).toLocaleDateString("sk-SK")}`
                                : ""}
                            </div>
                          </div>
                          {checked && <Check className="w-4 h-4 text-brand-orange shrink-0 mt-0.5" />}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quiz allowlist */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-brand-text flex items-center gap-2">
                      <MonitorPlay className="w-4 h-4 text-brand-orange" />
                      Povolené kvízy
                    </h3>
                    <p className="text-xs text-brand-muted mt-0.5">
                      Moderátor uvidí v sekcii Kvízy, spustí na projektore a vyberie pri výsledkoch len
                      označené hotové kvízy.
                    </p>
                  </div>
                  {quizzes.length > 0 && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setAllQuizzes(
                            username,
                            quizzes.map((q) => q.id)
                          )
                        }
                        className="font-semibold text-brand-orange-readable hover:underline"
                      >
                        Vybrať všetky
                      </button>
                      <span className="text-brand-muted">·</span>
                      <button
                        type="button"
                        onClick={() => setAllQuizzes(username, [])}
                        className="font-semibold text-brand-muted hover:text-brand-text hover:underline"
                      >
                        Zrušiť všetky
                      </button>
                    </div>
                  )}
                </div>

                {quizzes.length > 0 && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      className="input pl-9 py-2 text-sm"
                      placeholder="Hľadať kvíz podľa názvu…"
                      value={quizSearch[username] ?? ""}
                      onChange={(e) =>
                        setQuizSearch((prev) => ({ ...prev, [username]: e.target.value }))
                      }
                    />
                  </div>
                )}

                {quizzes.length === 0 ? (
                  <div className="rounded-xl border border-brand-border bg-brand-surface px-4 py-4 text-sm text-brand-muted">
                    Knižnica kvízov je zatiaľ prázdna.{" "}
                    <Link href="/admin/hotove-kvizy" className="text-brand-orange-readable underline">
                      Otvoriť Kvízy
                    </Link>
                  </div>
                ) : filteredQuizzes.length === 0 ? (
                  <p className="text-sm text-brand-muted py-3">Žiadny kvíz nezodpovedá hľadaniu.</p>
                ) : (
                  <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                    {filteredQuizzes.map((quiz) => {
                      const checked = selectedQuizSet.has(quiz.id);
                      return (
                        <label
                          key={quiz.id}
                          className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-colors ${
                            checked
                              ? "border-brand-orange bg-brand-tint/30"
                              : "border-brand-border hover:bg-brand-hover/50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-1 accent-brand-orange w-4 h-4 shrink-0"
                            checked={checked}
                            onChange={() => toggleQuiz(username, quiz.id)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-sm text-brand-text">{quiz.title}</div>
                            <div className="text-xs text-brand-muted">
                              {questionCountLabel(quiz.filledCount ?? 0)}
                              {quiz.notes ? ` · ${quiz.notes}` : ""}
                            </div>
                          </div>
                          {checked && <Check className="w-4 h-4 text-brand-orange shrink-0 mt-0.5" />}
                        </label>
                      );
                    })}
                  </div>
                )}

                {quizzes.length > 0 && activeDraftQuizzes.length === 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-3.5 py-2.5">
                    Žiadny kvíz nie je povolený — {username} neuvidí žiadny hotový kvíz, kým mu nejaký
                    neoznačíš a neuložíš.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-brand-border">
              <div className="min-h-[1.25rem]">
                {msg && (
                  <p
                    className={`text-sm font-medium ${
                      msg.ok ? "text-green-600 dark:text-green-400" : "text-red-500"
                    }`}
                  >
                    {msg.text}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isDirty && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => resetDraft(username)}
                    className="btn-outline text-sm py-2 px-4 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Zrušiť zmeny
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSaving || !isDirty}
                  onClick={() => void saveModerator(username)}
                  className="btn-primary text-sm py-2.5 px-5 inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? "Ukladám…" : "Uložiť prístupy"}
                </button>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
