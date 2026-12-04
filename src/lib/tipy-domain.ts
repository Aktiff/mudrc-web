import { TIPY_PICK_COUNT } from "@/lib/tipy-config";

export type TipyCelebrity = {
  id: string;
  name: string;
  wikipediaTitle?: string | null;
  wikidataId?: string | null;
  imageUrl?: string | null;
  note?: string | null;
  alive: boolean;
  deathDate?: string | null;
  deathConfirmedAt?: string | null;
};

export type TipyUser = {
  id: string;
  nameKey: string;
  email: string;
  name: string;
  /** Never expose via API. */
  passwordHash: string;
  createdAt: string;
};

export type TipyEntry = {
  userId: string;
  celebrityIds: string[];
  locked: boolean;
  lockedAt?: string | null;
  updatedAt: string;
};

export type TipyContestState = {
  status: "open" | "settled";
  winnerCelebrityId?: string | null;
  winnerUserIds: string[];
  settledAt?: string | null;
  announcementSentAt?: string | null;
  lastPollAt?: string | null;
};

export type TipyStore = {
  celebrities: TipyCelebrity[];
  users: TipyUser[];
  entries: TipyEntry[];
  contest: TipyContestState;
};

export function emptyTipyStore(): TipyStore {
  return {
    celebrities: [],
    users: [],
    entries: [],
    contest: { status: "open", winnerUserIds: [] },
  };
}

export function normalizeCelebrityIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = String(raw ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function validatePickSet(
  celebrityIds: string[],
  celebrities: TipyCelebrity[]
): { ok: true; ids: string[] } | { ok: false; error: string } {
  const ids = normalizeCelebrityIds(celebrityIds);
  if (ids.length !== TIPY_PICK_COUNT) {
    return { ok: false, error: `Vyber presne ${TIPY_PICK_COUNT} celebrity.` };
  }
  const byId = new Map(celebrities.map((c) => [c.id, c]));
  for (const id of ids) {
    const c = byId.get(id);
    if (!c) return { ok: false, error: `Neznáma celebrita: ${id}` };
    if (!c.alive) return { ok: false, error: `${c.name} už nie je v hre.` };
  }
  return { ok: true, ids };
}

/**
 * Earliest confirmed death among locked picks wins the bottle.
 * All users who locked that celebrity are winners.
 */
export function settleContestIfNeeded(store: TipyStore): TipyStore {
  if (store.contest.status === "settled") return store;

  const lockedCelebrityIds = new Set<string>();
  for (const entry of store.entries) {
    if (!entry.locked) continue;
    for (const id of entry.celebrityIds) lockedCelebrityIds.add(id);
  }

  const dead = store.celebrities
    .filter((c) => lockedCelebrityIds.has(c.id) && !c.alive && c.deathDate)
    .slice()
    .sort((a, b) => String(a.deathDate).localeCompare(String(b.deathDate)));

  if (!dead.length) return store;

  const winner = dead[0];
  const winnerUserIds = store.entries
    .filter((e) => e.locked && e.celebrityIds.includes(winner.id))
    .map((e) => e.userId);

  return {
    ...store,
    contest: {
      ...store.contest,
      status: "settled",
      winnerCelebrityId: winner.id,
      winnerUserIds,
      settledAt: new Date().toISOString(),
    },
  };
}

export function applyDeathToCelebrity(
  store: TipyStore,
  celebrityId: string,
  deathDate: string,
  confirmedAt = new Date().toISOString()
): TipyStore {
  const celebrities = store.celebrities.map((c) =>
    c.id === celebrityId
      ? {
          ...c,
          alive: false,
          deathDate,
          deathConfirmedAt: confirmedAt,
        }
      : c
  );
  return settleContestIfNeeded({ ...store, celebrities });
}
