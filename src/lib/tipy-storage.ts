import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { readAppStorageWithFallback, writeAppStorageWithFallback } from "@/lib/app-storage-fallback";
import { readLatestAppStorageBlob } from "@/lib/blob-app-storage";
import { hasBlobStorage } from "@/lib/storage";
import {
  tipyHashPassword,
  tipyNormalizeName,
  tipyValidEmail,
  tipyVerifyPassword,
} from "@/lib/tipy-auth";
import {
  applyDeathToCelebrity,
  emptyTipyStore,
  normalizeCelebrityIds,
  settleContestIfNeeded,
  validatePickSet,
  type TipyCelebrity,
  type TipyEntry,
  type TipyStore,
  type TipyUser,
} from "@/lib/tipy-domain";

const localPath = path.join(process.cwd(), "src/data/tipy-store.local.json");
const seedPath = path.join(process.cwd(), "src/data/tipy-store.json");
const celebritiesSeedPath = path.join(process.cwd(), "src/data/tipy-celebrities.json");
const BLOB_NAME = "tipy-store";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readCelebritiesSeed(): TipyCelebrity[] {
  try {
    if (!fs.existsSync(celebritiesSeedPath)) return [];
    const raw = JSON.parse(fs.readFileSync(celebritiesSeedPath, "utf-8")) as TipyCelebrity[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function readLocalStore(): TipyStore {
  try {
    const file = fs.existsSync(localPath) ? localPath : seedPath;
    if (!fs.existsSync(file)) {
      return { ...emptyTipyStore(), celebrities: readCelebritiesSeed() };
    }
    const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as TipyStore;
    return normalizeStore(raw);
  } catch {
    return { ...emptyTipyStore(), celebrities: readCelebritiesSeed() };
  }
}

function writeLocalStore(store: TipyStore): void {
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, JSON.stringify(store, null, 2), "utf-8");
}

function normalizeStore(data: TipyStore | null | undefined): TipyStore {
  const seedCelebs = readCelebritiesSeed();
  const celebrities =
    Array.isArray(data?.celebrities) && data!.celebrities.length > 0
      ? data!.celebrities
      : seedCelebs;
  const users = Array.isArray(data?.users) ? data!.users : [];
  const entries = Array.isArray(data?.entries) ? data!.entries : [];
  const contest = data?.contest ?? { status: "open" as const, winnerUserIds: [] };
  return settleContestIfNeeded({
    celebrities,
    users,
    entries,
    contest: {
      status: contest.status === "settled" ? "settled" : "open",
      winnerCelebrityId: contest.winnerCelebrityId ?? null,
      winnerUserIds: Array.isArray(contest.winnerUserIds) ? contest.winnerUserIds : [],
      settledAt: contest.settledAt ?? null,
      announcementSentAt: contest.announcementSentAt ?? null,
      lastPollAt: contest.lastPollAt ?? null,
    },
  });
}

async function loadStore(): Promise<TipyStore> {
  if (hasBlobStorage()) {
    try {
      const latest = await readLatestAppStorageBlob<TipyStore>(BLOB_NAME);
      if (latest) return normalizeStore(latest);
    } catch (error) {
      console.error("tipy-store latest read failed:", error);
    }
  }

  const data = await readAppStorageWithFallback({
    label: "tipy-store",
    blobName: BLOB_NAME,
    readLocal: readLocalStore,
    empty: { ...emptyTipyStore(), celebrities: readCelebritiesSeed() },
  });
  return normalizeStore(data);
}

async function persistStore(store: TipyStore): Promise<void> {
  await writeAppStorageWithFallback({
    label: "tipy-store",
    blobName: BLOB_NAME,
    payload: store,
    writeLocal: () => writeLocalStore(store),
  });
}

async function updateStore(mutator: (store: TipyStore) => TipyStore): Promise<TipyStore> {
  let last = emptyTipyStore();
  for (let attempt = 0; attempt < 6; attempt++) {
    const current = await loadStore();
    let next: TipyStore;
    try {
      next = mutator(current);
    } catch (error) {
      // User/validation errors must not be retried as storage races.
      throw error;
    }
    try {
      await persistStore(next);
      last = next;
      if (hasBlobStorage()) {
        await sleep(100 * (attempt + 1));
        return await loadStore();
      }
      return next;
    } catch (error) {
      if (attempt === 5) throw error;
      await sleep(150 * (attempt + 1));
    }
  }
  return last;
}

export async function getTipyStore(): Promise<TipyStore> {
  return loadStore();
}

export function tipyPublicUser(user: TipyUser): Omit<TipyUser, "passwordHash"> {
  return {
    id: user.id,
    nameKey: user.nameKey,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
  };
}

export async function registerTipyUser(input: {
  email: string;
  name: string;
  password: string;
}): Promise<Omit<TipyUser, "passwordHash">> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const nameKey = tipyNormalizeName(name);
  const email = input.email.trim().toLowerCase();
  if (!name || !nameKey) throw new Error("Zadaj meno.");
  if (!tipyValidEmail(email)) throw new Error("Zadaj platný e-mail.");
  if (!input.password) throw new Error("Zadaj heslo.");

  const passwordHash = tipyHashPassword(input.password);
  let saved: TipyUser | null = null;
  await updateStore((store) => {
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      throw new Error("Tento e-mail už má účet — prihlás sa.");
    }
    saved = {
      id: randomUUID(),
      nameKey,
      email,
      name,
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    return { ...store, users: [...store.users, saved] };
  });
  if (!saved) throw new Error("register failed");
  return tipyPublicUser(saved);
}

export async function loginTipyUser(input: {
  email: string;
  password: string;
}): Promise<Omit<TipyUser, "passwordHash">> {
  const email = input.email.trim().toLowerCase();
  if (!tipyValidEmail(email)) throw new Error("Zadaj platný e-mail.");
  if (!input.password) throw new Error("Zadaj heslo.");

  const store = await loadStore();
  const found = store.users.find((u) => u.email.toLowerCase() === email);
  if (!found?.passwordHash || !tipyVerifyPassword(input.password, found.passwordHash)) {
    throw new Error("Nesprávny e-mail alebo heslo.");
  }
  return tipyPublicUser(found);
}

class TipyUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TipyUserError";
  }
}

export async function saveTipyPicks(userId: string, celebrityIds: string[]): Promise<TipyEntry> {
  const current = await loadStore();
  if (current.contest.status === "settled") {
    throw new TipyUserError("Súťaž je už uzavretá.");
  }
  const existing = current.entries.find((e) => e.userId === userId);
  if (existing?.locked) {
    throw new TipyUserError("Tipy sú zamknuté — už ich nemôžeš meniť.");
  }
  const validated = validatePickSet(celebrityIds, current.celebrities);
  if (!validated.ok) throw new TipyUserError(validated.error);

  let saved: TipyEntry | null = null;
  try {
    await updateStore((store) => {
      if (store.contest.status === "settled") {
        throw new TipyUserError("Súťaž je už uzavretá.");
      }
      const row = store.entries.find((e) => e.userId === userId);
      if (row?.locked) {
        throw new TipyUserError("Tipy sú zamknuté — už ich nemôžeš meniť.");
      }
      const again = validatePickSet(celebrityIds, store.celebrities);
      if (!again.ok) throw new TipyUserError(again.error);

      const entry: TipyEntry = {
        userId,
        celebrityIds: again.ids,
        locked: false,
        lockedAt: null,
        updatedAt: new Date().toISOString(),
      };
      saved = entry;
      const entries = row
        ? store.entries.map((e) => (e.userId === userId ? entry : e))
        : [...store.entries, entry];
      return { ...store, entries };
    });
  } catch (error) {
    if (error instanceof TipyUserError) throw error;
    throw error;
  }
  if (!saved) throw new Error("save picks failed");
  return saved;
}

export async function lockTipyPicks(userId: string): Promise<TipyEntry> {
  const current = await loadStore();
  if (current.contest.status === "settled") {
    throw new TipyUserError("Súťaž je už uzavretá.");
  }
  const existing = current.entries.find((e) => e.userId === userId);
  if (!existing) throw new TipyUserError("Najprv ulož 3 tipy.");
  if (existing.locked) return existing;
  const validated = validatePickSet(existing.celebrityIds, current.celebrities);
  if (!validated.ok) throw new TipyUserError(validated.error);

  let saved: TipyEntry | null = null;
  await updateStore((store) => {
    if (store.contest.status === "settled") {
      throw new TipyUserError("Súťaž je už uzavretá.");
    }
    const row = store.entries.find((e) => e.userId === userId);
    if (!row) throw new TipyUserError("Najprv ulož 3 tipy.");
    if (row.locked) {
      saved = row;
      return store;
    }
    const again = validatePickSet(row.celebrityIds, store.celebrities);
    if (!again.ok) throw new TipyUserError(again.error);
    const entry: TipyEntry = {
      ...row,
      celebrityIds: again.ids,
      locked: true,
      lockedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    saved = entry;
    return {
      ...store,
      entries: store.entries.map((e) => (e.userId === userId ? entry : e)),
    };
  });
  if (!saved) throw new Error("lock failed");
  return saved;
}

export async function markTipyDeath(input: {
  celebrityId: string;
  deathDate: string;
}): Promise<TipyStore> {
  return updateStore((store) => applyDeathToCelebrity(store, input.celebrityId, input.deathDate));
}

export async function mergeCelebrityDeaths(
  deaths: Array<{ celebrityId: string; deathDate: string }>
): Promise<TipyStore> {
  return updateStore((store) => {
    let next = store;
    for (const d of deaths) {
      next = applyDeathToCelebrity(next, d.celebrityId, d.deathDate);
    }
    return {
      ...next,
      contest: { ...next.contest, lastPollAt: new Date().toISOString() },
    };
  });
}

export async function markAnnouncementSent(at = new Date().toISOString()): Promise<TipyStore> {
  return updateStore((store) => ({
    ...store,
    contest: { ...store.contest, announcementSentAt: at },
  }));
}

export async function touchPollTimestamp(): Promise<void> {
  await updateStore((store) => ({
    ...store,
    contest: { ...store.contest, lastPollAt: new Date().toISOString() },
  }));
}

export function publicEntryView(entry: TipyEntry, revealUnlocked: boolean) {
  return {
    userId: entry.userId,
    locked: entry.locked,
    lockedAt: entry.lockedAt ?? null,
    celebrityIds: entry.locked || revealUnlocked ? normalizeCelebrityIds(entry.celebrityIds) : [],
    pickCount: normalizeCelebrityIds(entry.celebrityIds).length,
  };
}
