import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { del, get, head, list, put } from "@vercel/blob";
import type { QuizEvent, LeagueEntry, PastResult, PastResultTeam } from "@/lib/data";
import { sortEventsByDate, sortLeagueTable } from "@/lib/data";
import { isValidStoredEvent } from "@/lib/event-normalize";
import { rebuildLeagueFromPastResults } from "@/lib/league-rebuild";
import seedEventsBundle from "@/data/events.json";
import { writeAppStorageBlob, readAppStorageBlob, readAppStorageBlobHistory } from "@/lib/blob-app-storage";
import { decodeQuizParam, findQuizResult, mergePastResults, normalizeDateKey, quizResultKey } from "@/lib/quiz-result-key";
import { replaceTeamLabel } from "@/lib/poll";
import { splitVenueQuizType } from "@/lib/quiz-type";
import { registrationMatchesEvent } from "@/lib/registration-utils";

const QUIZZES_APP_BLOB = "quizzes";

const LEGACY_EVENTS_KEY = "mudrc/events.json";
const LEGACY_REGS_KEY = "mudrc/registrations.json";
const REGS_MANIFEST_KEY = "mudrc/registrations/_manifest.json";
const EVENTS_MANIFEST_KEY = "mudrc/events/_manifest.json";
const eventBlobKey = (slug: string) => `mudrc/events/${slug}.json`;
const regBlobKey = (id: string) => `mudrc/registrations/${id}.json`;
const REGS_VERSION_PREFIX = "mudrc/registrations/versions/";
const REGS_CURRENT_KEY = "mudrc/registrations/current.json";
const EVENTS_VERSION_PREFIX = "mudrc/events/versions/";
const EVENTS_CURRENT_KEY = "mudrc/events/current.json";

const eventsPath = path.join(process.cwd(), "src/data/events.json");
const eventsLocalPath = path.join(process.cwd(), "src/data/events.local.json");
const quizzesLocalPath = path.join(process.cwd(), "src/data/quizzes.local.json");
const regsPath = path.join(process.cwd(), "src/data/registrations.json");
const regsLocalPath = path.join(process.cwd(), "src/data/registrations.local.json");

const isVercel = !!process.env.VERCEL;

function hasBlobStorage(): boolean {
  return !!(
    process.env.BLOB_READ_WRITE_TOKEN ||
    process.env.VERCEL_BLOB_READ_WRITE_TOKEN ||
    process.env.BLOB_STORE_ID
  );
}

function shouldReadBlob(): boolean {
  return hasBlobStorage();
}

export function shouldWriteBlob(): boolean {
  return hasBlobStorage();
}

export function getStorageDiagnostics() {
  return {
    vercel: isVercel,
    blobStoreId: !!process.env.BLOB_STORE_ID,
    blobReadWriteToken: !!process.env.BLOB_READ_WRITE_TOKEN,
    vercelOidcToken: !!process.env.VERCEL_OIDC_TOKEN,
    envKeys: Object.keys(process.env).filter(
      (key) => key.includes("BLOB") || key === "VERCEL_OIDC_TOKEN"
    ),
  };
}

export function hasPersistentStorage(): boolean {
  return hasBlobStorage();
}

export { hasBlobStorage };

/** @deprecated use getStorageDiagnostics */
export const getBlobStorageDiagnostics = getStorageDiagnostics;

type BlobAuthOptions = {
  token?: string;
  storeId?: string;
  oidcToken?: string;
};

export function blobAuthOptions(): BlobAuthOptions {
  const token = process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL_BLOB_READ_WRITE_TOKEN;
  if (token) return { token };

  const storeId = process.env.BLOB_STORE_ID;
  const oidcToken = process.env.VERCEL_OIDC_TOKEN;
  if (storeId && oidcToken) return { storeId, oidcToken };
  if (storeId) return { storeId };

  return {};
}

/** Private stores (default on Vercel) require access: "private"; public store → BLOB_ACCESS=public */
export function blobStoreAccess(): "public" | "private" {
  const raw = process.env.BLOB_ACCESS?.trim().toLowerCase();
  if (raw === "public") return "public";
  return "private";
}

export type Registration = {
  id: string;
  eventSlug: string;
  venue: string;
  teamName: string;
  players: string;
  phone: string;
  createdAt: string;
  /** SK dátum aktívneho termínu podniku (event.date). Prázdne = aktívny termín. */
  quizDate?: string;
};

/** Rovnako ako registrácie — výsledky kvízov v Blobe. */
export type StoredQuiz = {
  id: string;
  eventSlug: string;
  date: string;
  winnerTeam: string;
  points: number;
  teams: PastResultTeam[];
  libraryQuizId?: string;
  quizType?: string;
  /** Kto uložil výsledkovú tabuľku (owner / moderátor). */
  savedBy?: string;
  /** ISO čas uloženia výsledkovej tabuľky. */
  savedAt?: string;
};

export type WriteOptions = {
  destructive?: boolean;
};

type EventsManifest = { slugs: string[] };

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function archiveRegistrationContacts(regs: Registration[]): Promise<void> {
  if (!regs.length) return;
  try {
    const { rememberTeamsFromRegistrations } = await import("@/lib/venue-teams");
    await rememberTeamsFromRegistrations(regs);
  } catch (error) {
    console.error("venue team archive failed:", error);
  }
}

function isBlobNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string; status?: number; message?: string };
  if (err.name === "BlobNotFoundError") return true;
  if (err.status === 404) return true;
  const msg = String(err.message ?? "").toLowerCase();
  return msg.includes("not found") || msg.includes("404");
}

function readLocalEvents(): { events: QuizEvent[] } {
  const file = fs.existsSync(eventsLocalPath) ? eventsLocalPath : eventsPath;
  let raw = fs.readFileSync(file, "utf-8");
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  return JSON.parse(raw);
}

function readLocalRegistrations(): { registrations: Registration[] } {
  try {
    const file = fs.existsSync(regsLocalPath) ? regsLocalPath : regsPath;
    let raw = fs.readFileSync(file, "utf-8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    const data = JSON.parse(raw);
    return {
      registrations: (data.registrations ?? []).map((r: Registration & { eventSlug?: string }) => ({
        ...r,
        eventSlug: r.eventSlug ?? "",
      })),
    };
  } catch {
    return { registrations: [] };
  }
}

function writeLocalEvents(events: QuizEvent[]) {
  fs.writeFileSync(eventsLocalPath, JSON.stringify({ events }, null, 2), "utf-8");
}

function writeLocalRegistrations(registrations: Registration[]) {
  fs.writeFileSync(regsLocalPath, JSON.stringify({ registrations }, null, 2), "utf-8");
}

async function readBlobJsonViaGet<T>(pathname: string): Promise<T | null> {
  const auth = blobAuthOptions();
  const result = await get(pathname, {
    access: blobStoreAccess(),
    useCache: false,
    ...auth,
  });
  if (!result) return null;
  if (result.statusCode !== 200 || !result.stream) {
    throw new Error(`Blob get failed (${pathname}): incomplete response`);
  }
  if (result.statusCode === 200 && result.stream) {
    const raw = await new Response(result.stream).text();
    return JSON.parse(raw) as T;
  }
  throw new Error(`Blob get failed (${pathname}): unexpected blob response`);
}

async function readBlobOnce<T>(key: string): Promise<T | null> {
  if (!shouldReadBlob()) return null;
  const auth = blobAuthOptions();

  try {
    const direct = await readBlobJsonViaGet<T>(key);
    if (direct !== null) return direct;
  } catch (error) {
    if (!isBlobNotFound(error)) throw error;
  }

  try {
    const result = await list({ prefix: key, limit: 10, ...auth });
    const blob = result.blobs.find((entry) => entry.pathname === key);
    if (!blob) return null;
    return readBlobJsonViaGet<T>(blob.pathname);
  } catch (error) {
    if (isBlobNotFound(error)) return null;
    throw error;
  }
}

async function readBlob<T>(key: string): Promise<T | null> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await readBlobOnce<T>(key);
    } catch (error) {
      lastError = error;
      if (attempt < 4) await sleep(200 * (attempt + 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Blob read failed");
}

export async function optionalReadBlob<T>(key: string): Promise<T | null> {
  try {
    return await readBlobOnce<T>(key);
  } catch {
    return null;
  }
}

export async function readBlobJsonFresh<T>(pathname: string): Promise<T | null> {
  const auth = blobAuthOptions();
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await get(pathname, {
        access: blobStoreAccess(),
        useCache: false,
        abortSignal: AbortSignal.timeout(6000),
        ...auth,
      });
      if (!result) {
        lastError = new Error("not found");
      } else if (result.statusCode !== 200 || !result.stream) {
        lastError = new Error(`Blob get failed (${pathname}): incomplete response`);
      } else {
        const raw = await new Response(result.stream).text();
        return JSON.parse(raw) as T;
      }
    } catch (error) {
      if (isBlobNotFound(error)) return null;
      lastError = error;
    }
    await sleep(250 * (attempt + 1));
  }
  if (lastError instanceof Error && isBlobNotFound(lastError)) return null;
  if (lastError instanceof Error) throw lastError;
  return null;
}

export async function writeBlob(
  key: string,
  data: unknown,
  options?: { cacheControlMaxAge?: number }
): Promise<{ url: string; pathname: string }> {
  if (!shouldWriteBlob()) {
    throw new Error("BLOB_NOT_CONFIGURED");
  }

  const auth = blobAuthOptions();
  if (!auth.token && !auth.storeId) {
    throw new Error("BLOB_NOT_CONFIGURED");
  }

  const payload = JSON.stringify(data, null, 2);
  try {
    const stored = await put(key, payload, {
      access: blobStoreAccess(),
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: options?.cacheControlMaxAge ?? 60,
      contentType: "application/json",
      ...auth,
    });
    return { url: stored.url, pathname: stored.pathname };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Blob write failed";
    throw new Error(`Blob write failed (${key}): ${message}`);
  }
}

async function deleteBlob(key: string): Promise<void> {
  if (!shouldWriteBlob()) return;
  try {
    await del(key, blobAuthOptions());
  } catch (error) {
    if (!isBlobNotFound(error)) throw error;
  }
}

function countQuizzes(events: QuizEvent[]): number {
  return events.reduce((sum, event) => sum + (event.pastResults?.length ?? 0), 0);
}

function mergeEventPreserve(stored: QuizEvent, incoming: QuizEvent): QuizEvent {
  const prevPR = stored.pastResults ?? [];
  const incPR = incoming.pastResults ?? [];
  const prevLT = stored.leagueTable ?? [];
  const incLT = incoming.leagueTable ?? [];

  const pastResults = incPR.length >= prevPR.length
    ? mergePastResults(prevPR, incPR)
    : mergePastResults(incPR, prevPR);

  let leagueTable = prevLT;
  if (incLT.length >= prevLT.length) {
    leagueTable = incLT;
  } else if (prevPR.length === 0 && incPR.length === 0) {
    leagueTable = incLT;
  }

  return {
    ...stored,
    ...incoming,
    slug: stored.slug,
    pastResults,
    leagueTable,
  };
}

function assertEventsNotRegressed(before: QuizEvent[], after: QuizEvent[], destructive?: boolean) {
  if (destructive) return;
  const beforeQuizzes = countQuizzes(before);
  const afterQuizzes = countQuizzes(after);
  if (afterQuizzes < beforeQuizzes) {
    throw new Error(
      `Zapis zablokovany: pocet kvizov by klesol z ${beforeQuizzes} na ${afterQuizzes}. Obnov stranku a skus znova.`
    );
  }
  if (after.length < before.length) {
    throw new Error("Zapis zablokovany: zmazanie udalosti nie je povolene v tomto ulozeni.");
  }
}

function assertRegsNotRegressed(before: Registration[], after: Registration[], destructive?: boolean) {
  if (destructive) return;
  if (after.length < before.length) {
    throw new Error(
      `Zapis zablokovany: pocet registracii by klesol z ${before.length} na ${after.length}. Obnov stranku a skus znova.`
    );
  }
}

/** Per-slug súbory majú prednosť pred monolitom — pri paralelnom ukladaní podnikov sa nestratia fotky. */
async function loadLegacyEventsFromBlob(): Promise<QuizEvent[] | null> {
  if (!shouldReadBlob()) return null;

  const legacy = await readPathFresh<{ events?: QuizEvent[] }>(LEGACY_EVENTS_KEY);
  const manifest = await readPathFresh<EventsManifest>(EVENTS_MANIFEST_KEY);

  const splitEvents: QuizEvent[] = [];
  if (manifest?.slugs?.length) {
    const loaded = await Promise.all(
      manifest.slugs.map(async (slug) => readPathFresh<QuizEvent>(eventBlobKey(slug)))
    );
    for (const event of loaded) {
      if (event?.slug) splitEvents.push(event);
    }
  }

  const bySlug = new Map<string, QuizEvent>();
  for (const event of legacy?.events ?? []) {
    if (event.slug) bySlug.set(event.slug, event);
  }
  for (const event of splitEvents) {
    bySlug.set(event.slug, event);
  }

  if (bySlug.size === 0) return null;
  return Array.from(bySlug.values());
}

/** Nový súbor pri každom zápise. Prepísaná cesta ostáva v cache a po refreshi vráti starý checklist. */
async function readPointedJson<T>(pointer: { pathname?: string; url?: string }, label: string): Promise<T | null> {
  const targets = [pointer.pathname, pointer.url].filter((value): value is string => Boolean(value));
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const target of targets) {
      try {
        const data = await fetchBlobJson<T>(target, pointer.pathname || label);
        if (data !== null) return data;
      } catch (error) {
        lastError = error;
      }
    }
    await sleep(250);
  }
  if (lastError) console.error(`${label} pointer read failed:`, lastError);
  return null;
}

const pointedPayloads = new Map<string, { at: number; data: unknown }>();

function recallPointed<T>(key: string, maxAgeMs: number): T | undefined {
  const row = pointedPayloads.get(key);
  if (!row) return undefined;
  if (Date.now() - row.at > maxAgeMs) return undefined;
  return row.data as T;
}

function rememberPointed(key: string, data: unknown) {
  pointedPayloads.set(key, { at: Date.now(), data });
}

type EventsSnapshot = {
  events?: QuizEvent[];
  pathname?: string;
  url?: string;
  savedAt?: number;
  /** Verzia, z ktorej tento zápis vychádzal. */
  base?: string;
};

type EventsBase = {
  events: QuizEvent[];
  /** Súbor verzie, z ktorého sa vychádza. Prázdne = lokálny súbor alebo staré úložisko. */
  pathname?: string;
  /** Verzie, ktoré už boli v zozname pri čítaní. */
  known: Set<string>;
};

const EVENTS_UNAVAILABLE = "Udalosti sa nepodarilo načítať z úložiska, preto sa nič neuložilo. Skús to o chvíľu znova.";

function eventsVersionStamp(pathname: string): number {
  const match = pathname.slice(EVENTS_VERSION_PREFIX.length).match(/^(\d{13})-/);
  return match ? Number(match[1]) : 0;
}

/** Zoznam ide z API, nie z CDN, preto v ňom nová verzia je hneď. `null` = zoznam sa nepodarilo načítať. */
async function listEventVersions(): Promise<BlobVersion[] | null> {
  const versions = await listRegistrationVersions(EVENTS_VERSION_PREFIX);
  if (!versions) return null;
  return versions.sort(
    (a, b) =>
      eventsVersionStamp(b.pathname) - eventsVersionStamp(a.pathname) ||
      b.uploadedAt - a.uploadedAt ||
      b.pathname.localeCompare(a.pathname)
  );
}

async function readEventsVersion(blob: { pathname: string; url: string }): Promise<EventsSnapshot | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(200 * attempt);
    try {
      const data = await fetchBlobJson<EventsSnapshot>(blob.url || blob.pathname, blob.pathname);
      if (data && Array.isArray(data.events)) return data;
    } catch {
      /* nový súbor ešte nemusí byť na prvý pokus čitateľný */
    }
  }
  return null;
}

async function newestEventsSnapshot(): Promise<QuizEvent[] | null> {
  const versions = await listEventVersions();
  for (const blob of versions?.slice(0, 3) ?? []) {
    const data = await readEventsVersion(blob);
    if (data?.events) return data.events;
  }
  return null;
}

function plainEtag(etag: string | undefined): string {
  return (etag ?? "").replace(/^W\//, "").replace(/"/g, "");
}

async function currentEventsEtag(): Promise<string> {
  const meta = await head(EVENTS_CURRENT_KEY, { abortSignal: AbortSignal.timeout(8000), ...blobAuthOptions() });
  return plainEtag(meta.etag);
}

/**
 * CDN vracia prepísaný current.json ešte do 60 sekúnd v starej verzii a parameter v adrese ignoruje.
 * Pravý ETag dáva len head() z API, preto sa telo s iným ETagom berie ako zastarané.
 */
async function currentEventsSnapshot(): Promise<{ events: QuizEvent[]; etag: string; stale: boolean } | null> {
  const [etag, result] = await Promise.all([
    currentEventsEtag().catch(() => ""),
    get(EVENTS_CURRENT_KEY, {
      access: blobStoreAccess(),
      abortSignal: AbortSignal.timeout(8000),
      ...blobAuthOptions(),
    }),
  ]);
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const pointer = JSON.parse(await new Response(result.stream).text()) as EventsSnapshot;
  const stale = !etag || plainEtag(result.blob.etag) !== etag;
  if (Array.isArray(pointer.events)) return { events: pointer.events, etag, stale };
  if (!pointer.pathname) return null;
  const pointed = await readEventsVersion({ pathname: pointer.pathname, url: pointer.url ?? "" });
  return pointed?.events ? { events: pointed.events, etag, stale } : null;
}

const PUBLIC_EVENTS_TTL_MS = 20_000;

/**
 * Čítanie ide cez current pointer. Zoznam verzií sa načíta len vtedy, keď pointer chýba
 * alebo je z CDN zastaraný, teda najviac minútu po uložení.
 */
async function readEventsPointer(): Promise<QuizEvent[] | null> {
  const fromCurrent = await currentEventsSnapshot().catch((error) => {
    if (!isBlobNotFound(error)) console.error("events pointer read failed:", error);
    return null;
  });
  const events =
    fromCurrent && !fromCurrent.stale ? fromCurrent.events : (await newestEventsSnapshot()) ?? fromCurrent?.events;
  if (events) {
    rememberPointed(EVENTS_CURRENT_KEY, events);
    return events;
  }
  return recallPointed<QuizEvent[]>(EVENTS_CURRENT_KEY, 10 * 60_000) ?? null;
}

/**
 * Základ pre zápis. Zápis prepíše celý zoznam, takže zo zastaraného základu by zmizol
 * práve pridaný podnik. Preto vždy najnovšia verzia zo zoznamu, inak radšej chyba.
 */
async function loadEventsBaseForWrite(): Promise<EventsBase> {
  if (!shouldReadBlob()) return { events: splitQuizTypes(readBundledSeedEvents()), known: new Set() };
  const versions = await listEventVersions();
  if (!versions) throw new Error(EVENTS_UNAVAILABLE);
  const known = new Set(versions.map((blob) => blob.pathname));
  if (!versions.length) return { events: splitQuizTypes(await loadEventsFromFallbackSources()), known };
  const newest = await readEventsVersion(versions[0]);
  if (!newest?.events) throw new Error(EVENTS_UNAVAILABLE);
  return { events: splitQuizTypes(newest.events), pathname: versions[0].pathname, known };
}

function splitQuizTypes(events: QuizEvent[]): QuizEvent[] {
  return events.map((event) => {
    const next = splitVenueQuizType(event.venue, event.quizType);
    if (next.venue === (event.venue ?? "").trim() && next.quizType === (event.quizType ?? "").trim()) return event;
    return { ...event, venue: next.venue, quizType: next.quizType || event.quizType };
  });
}

let eventsWriteQueue: Promise<unknown> = Promise.resolve();

/** Obsahuje najnovšia cudzia verzia aj náš zápis? Ide po reťazci `base` späť k našim súborom. */
async function buildsOnOurs(newest: EventsSnapshot, foreign: BlobVersion[], ours: Set<string>): Promise<boolean> {
  let snapshot: EventsSnapshot | null = newest;
  for (let step = 0; snapshot?.base && step < 8; step++) {
    const parent: string = snapshot.base;
    if (ours.has(parent)) return true;
    const blob = foreign.find((entry) => entry.pathname === parent);
    snapshot = blob ? await readEventsVersion(blob) : null;
  }
  return false;
}

/**
 * Jediná cesta, ktorou sa mení zoznam udalostí. Ak medzitým uložil niekto iný z inej inštancie,
 * zmena sa zopakuje nad jeho verziou, aby jeden zápis nezahodil druhý.
 */
async function changeEvents(change: (base: QuizEvent[]) => Promise<QuizEvent[]>): Promise<void> {
  const run = async () => {
    const ours = new Set<string>();
    let base = await loadEventsBaseForWrite();
    for (let attempt = 0; attempt < 4; attempt++) {
      const key = await persistEvents(await change(base.events), base.pathname);
      if (!key) return;
      ours.add(key);
      const versions = await listEventVersions();
      const foreign = (versions ?? []).filter((blob) => !base.known.has(blob.pathname) && !ours.has(blob.pathname));
      const newest = foreign.length ? await readEventsVersion(foreign[0]) : null;
      if (!newest?.events || (await buildsOnOurs(newest, foreign, ours))) return;
      base = {
        events: splitQuizTypes(newest.events),
        pathname: foreign[0].pathname,
        known: new Set((versions ?? []).map((blob) => blob.pathname)),
      };
    }
  };
  const result = eventsWriteQueue.then(run);
  eventsWriteQueue = result.catch(() => undefined);
  return result;
}

async function loadVersionedEvents(): Promise<QuizEvent[] | null> {
  const events = await readEventsPointer();
  if (events) return events;
  const versions = await listEventVersions();
  if (versions && !versions.length) return null;
  throw new Error("Udalosti sa nepodarilo načítať. Skús obnoviť stránku.");
}

async function loadEventsFromBlobOptional(): Promise<QuizEvent[] | null> {
  if (!shouldReadBlob()) return null;
  const versioned = await loadVersionedEvents();
  if (versioned !== null) return versioned;
  return loadLegacyEventsFromBlob();
}

async function persistEventsBlob(events: QuizEvent[], base?: string): Promise<string> {
  const prepared = events.map(eventForEventsKey);
  const savedAt = Date.now();
  const key = `${EVENTS_VERSION_PREFIX}${savedAt}-${randomUUID()}.json`;
  const stored = await writeBlob(key, { events: prepared, savedAt, ...(base ? { base } : {}) });
  await writeBlob(
    EVENTS_CURRENT_KEY,
    { pathname: stored.pathname || key, url: stored.url, savedAt },
    { cacheControlMaxAge: 0 }
  );
  rememberPointed(EVENTS_CURRENT_KEY, prepared);
  eventsMemory = null;
  void pruneEventsVersions(key);
  return key;
}

async function pruneEventsVersions(keepKey: string): Promise<void> {
  if (!shouldReadBlob()) return;
  try {
    const blobs = await listBlobsByPrefix(EVENTS_VERSION_PREFIX);
    const newest = [...blobs]
      .sort((a, b) => b.uploadedAt - a.uploadedAt || b.pathname.localeCompare(a.pathname))
      .slice(0, 8)
      .map((blob) => blob.pathname);
    const keep = new Set([keepKey, ...newest]);
    const stale = blobs
      .filter((blob) => !keep.has(blob.pathname))
      .sort((a, b) => a.uploadedAt - b.uploadedAt)
      .slice(0, 12);
    await Promise.all(
      stale.map(async (blob) => {
        try {
          await del(blob.pathname, blobAuthOptions());
        } catch {
          /* starý súbor už nemusí byť */
        }
      })
    );
  } catch {
    /* prune nesmie zhodiť zápis */
  }
}

async function listRegistrationBlobIds(): Promise<string[]> {
  if (!shouldReadBlob()) return [];
  try {
    const result = await list({ prefix: "mudrc/registrations/", limit: 1000, ...blobAuthOptions() });
    return result.blobs
      .map((blob) => blob.pathname)
      .filter((pathname) => pathname.startsWith("mudrc/registrations/") && pathname.endsWith(".json"))
      .filter((pathname) => !pathname.endsWith("/_manifest.json"))
      .map((pathname) => pathname.slice("mudrc/registrations/".length, -".json".length))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readBundledSeedEvents(): QuizEvent[] {
  // Local overrides (gitignored) win for offline/dev without Blob.
  try {
    if (fs.existsSync(eventsLocalPath)) {
      const local = readLocalEvents().events;
      if (local.length) return local;
    }
  } catch (error) {
    console.error("readLocalEvents override failed:", error);
  }
  const imported = (seedEventsBundle as { events?: QuizEvent[] }).events;
  if (imported?.length) return imported;
  try {
    return readLocalEvents().events;
  } catch (error) {
    console.error("readBundledSeedEvents error:", error);
    return [];
  }
}

async function loadEventsFromFallbackSources(): Promise<QuizEvent[]> {
  const fromBlob = await loadEventsFromBlobOptional();
  if (fromBlob !== null) return fromBlob;
  return readBundledSeedEvents();
}

function pastResultToStoredQuiz(eventSlug: string, result: PastResult): StoredQuiz {
  return {
    id: quizResultKey(result),
    eventSlug,
    date: result.date,
    winnerTeam: result.winnerTeam,
    points: result.points,
    teams: result.teams ?? [],
    libraryQuizId: result.libraryQuizId,
    ...(result.quizType?.trim() ? { quizType: result.quizType.trim() } : {}),
    ...(result.savedBy?.trim() ? { savedBy: result.savedBy.trim() } : {}),
    ...(result.savedAt?.trim() ? { savedAt: result.savedAt.trim() } : {}),
  };
}

function storedQuizToPastResult(quiz: StoredQuiz): PastResult {
  return {
    id: quiz.id,
    date: quiz.date,
    winnerTeam: quiz.winnerTeam,
    points: quiz.points,
    teams: quiz.teams,
    libraryQuizId: quiz.libraryQuizId,
    ...(quiz.quizType?.trim() ? { quizType: quiz.quizType.trim() } : {}),
    ...(quiz.savedBy?.trim() ? { savedBy: quiz.savedBy.trim() } : {}),
    ...(quiz.savedAt?.trim() ? { savedAt: quiz.savedAt.trim() } : {}),
  };
}

function normalizeStoredQuiz(quiz: StoredQuiz): StoredQuiz {
  const id = quiz.id || normalizeDateKey(quiz.date);
  return {
    ...quiz,
    id,
    eventSlug: quiz.eventSlug,
    teams: quiz.teams ?? [],
  };
}

export function enrichEventsWithQuizzes(events: QuizEvent[], quizzes: StoredQuiz[]): QuizEvent[] {
  if (!quizzes.length) return events;
  return events.map((event) => {
    const eventQuizzes = quizzes
      .filter((q) => q.eventSlug === event.slug)
      .map(storedQuizToPastResult);
    if (!eventQuizzes.length) return event;
    const storedByKey = new Map(eventQuizzes.map((result) => [quizResultKey(result), result]));
    const merged = mergePastResults(event.pastResults ?? [], eventQuizzes);
    return {
      ...event,
      pastResults: merged.map((result) => {
        const stored = storedByKey.get(quizResultKey(result));
        if (!stored) return result;
        const storedPlayers = (stored.teams ?? []).reduce((sum, team) => sum + (team.players ?? 0), 0);
        const resultPlayers = (result.teams ?? []).reduce((sum, team) => sum + (team.players ?? 0), 0);
        // Prefer the copy that still carries per-team player counts (latest save / recovery).
        const teams =
          storedPlayers > 0
            ? stored.teams
            : resultPlayers > 0
              ? result.teams
              : stored.teams?.length
                ? stored.teams
                : result.teams;
        const playerCount =
          (teams ?? []).reduce((sum, team) => sum + (team.players ?? 0), 0) ||
          storedPlayers ||
          result.playerCount ||
          0;
        return {
          ...result,
          ...(teams?.length ? { teams } : {}),
          ...(playerCount > 0 ? { playerCount } : {}),
          ...(stored.savedBy?.trim() ? { savedBy: stored.savedBy.trim() } : {}),
          ...(stored.savedAt?.trim() ? { savedAt: stored.savedAt.trim() } : {}),
        };
      }),
    };
  });
}

/** Prepočet ligy z uložených kvízov v Blobe a súhrnných výsledkov v udalostiach. */
export async function rebuildLeagueTableForEvent(event: QuizEvent): Promise<{
  leagueTable: LeagueEntry[];
  pastResults: PastResult[];
}> {
  const quizzes = await loadQuizzes();
  const eventQuizzes = quizzes
    .filter((quiz) => quiz.eventSlug === event.slug)
    .map(storedQuizToPastResult);
  const mergedResults = mergePastResults(event.pastResults ?? [], eventQuizzes);
  const rebuilt = rebuildLeagueFromPastResults(mergedResults, event.slug);

  for (const result of rebuilt.pastResults) {
    if (!result.teams?.length) continue;
    await upsertStoredQuiz(pastResultToStoredQuiz(event.slug, result));
  }

  return rebuilt;
}

function readLocalQuizzes(): StoredQuiz[] | null {
  try {
    if (!fs.existsSync(quizzesLocalPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(quizzesLocalPath, "utf-8")) as { quizzes?: StoredQuiz[] };
    if (!Array.isArray(parsed.quizzes)) return null;
    return parsed.quizzes.map(normalizeStoredQuiz);
  } catch (error) {
    console.error("readLocalQuizzes error:", error);
    return null;
  }
}

function writeLocalQuizzes(quizzes: StoredQuiz[]) {
  fs.writeFileSync(quizzesLocalPath, JSON.stringify({ quizzes }, null, 2), "utf-8");
}

function quizzesFromSeedEvents(): StoredQuiz[] {
  const events = readBundledSeedEvents();
  const extracted: StoredQuiz[] = [];
  for (const event of events) {
    for (const result of event.pastResults ?? []) {
      if ((result.teams?.length ?? 0) > 0) {
        extracted.push(pastResultToStoredQuiz(event.slug, result));
      }
    }
  }
  return extracted;
}

async function loadQuizzesRaw(): Promise<StoredQuiz[]> {
  const fromBlob = await readAppStorageBlob<{ quizzes?: StoredQuiz[] }>(QUIZZES_APP_BLOB);
  if (fromBlob && Array.isArray(fromBlob.quizzes)) {
    return fromBlob.quizzes.map(normalizeStoredQuiz);
  }

  const fromLocal = readLocalQuizzes();
  if (fromLocal) return fromLocal;
  return quizzesFromSeedEvents();
}

const QUIZ_PLAYER_RECOVERY = 1;

function quizIdentity(quiz: Pick<StoredQuiz, "id" | "date">): string {
  return quiz.id || normalizeDateKey(quiz.date);
}

function mergeMissingTeamPlayers(current: StoredQuiz[], history: { quizzes?: StoredQuiz[] }[]): StoredQuiz[] {
  return current.map((quiz) => {
    const teams = (quiz.teams ?? []).map((team) => {
      if ((team.players ?? 0) > 0) return team;
      const name = team.teamName.trim().toLowerCase();
      for (const snap of history) {
        const older = (snap.quizzes ?? []).find(
          (item) => item.eventSlug === quiz.eventSlug && quizIdentity(item) === quizIdentity(quiz)
        );
        const match = older?.teams?.find((row) => row.teamName.trim().toLowerCase() === name);
        if ((match?.players ?? 0) > 0) return { ...team, players: match!.players };
      }
      return team;
    });
    return { ...quiz, teams };
  });
}

/** Raz doplní počty hráčov, ktoré novší zápis kvízu zahodil. */
export async function recoverQuizTeamPlayers(): Promise<void> {
  if (!shouldWriteBlob()) return;
  const raw = await readAppStorageBlob<{ quizzes?: StoredQuiz[]; playerRecovery?: number }>(QUIZZES_APP_BLOB);
  if (!raw || raw.playerRecovery === QUIZ_PLAYER_RECOVERY) return;
  const current = (raw.quizzes ?? []).map(normalizeStoredQuiz);
  const history = await readAppStorageBlobHistory<{ quizzes?: StoredQuiz[] }>(QUIZZES_APP_BLOB);
  const recovered = mergeMissingTeamPlayers(current, history);
  await writeAppStorageBlob(QUIZZES_APP_BLOB, { quizzes: recovered, playerRecovery: QUIZ_PLAYER_RECOVERY });
}

/** Prepíše názov tímu vo všetkých uložených výsledkoch kvízov. */
export async function renameTeamInStoredQuizzes(fromKey: string, nextName: string): Promise<number> {
  const quizzes = await loadQuizzes();
  let changed = 0;
  const next = quizzes.map((quiz) => {
    const winnerTeam = replaceTeamLabel(quiz.winnerTeam ?? "", fromKey, nextName);
    let teamsChanged = false;
    const teams = (quiz.teams ?? []).map((team) => {
      const teamName = replaceTeamLabel(team.teamName, fromKey, nextName);
      const guestTeams = team.guestTeams?.map((guest) => replaceTeamLabel(guest, fromKey, nextName));
      const guestChanged = guestTeams?.some((guest, index) => guest !== team.guestTeams?.[index]) ?? false;
      if (teamName === team.teamName && !guestChanged) return team;
      teamsChanged = true;
      return { ...team, teamName, ...(guestTeams ? { guestTeams } : {}) };
    });
    if (winnerTeam === (quiz.winnerTeam ?? "") && !teamsChanged) return quiz;
    changed += 1;
    return { ...quiz, winnerTeam, teams };
  });
  if (changed > 0) await persistQuizzes(next);
  return changed;
}

async function persistQuizzes(quizzes: StoredQuiz[]): Promise<void> {
  if (shouldWriteBlob()) {
    const raw = await readAppStorageBlob<{ playerRecovery?: number }>(QUIZZES_APP_BLOB);
    await writeAppStorageBlob(QUIZZES_APP_BLOB, {
      quizzes,
      ...(raw?.playerRecovery ? { playerRecovery: raw.playerRecovery } : {}),
    });
    return;
  }
  if (isVercel) {
    throw new Error("Úložisko nie je dostupné. Vo Verceli nastav BLOB_STORE_ID / token.");
  }
  writeLocalQuizzes(quizzes);
}

async function migrateQuizzesFromLegacy(events: QuizEvent[]): Promise<StoredQuiz[]> {
  const extracted: StoredQuiz[] = [];

  for (const event of events) {
    for (const result of event.pastResults ?? []) {
      if ((result.teams?.length ?? 0) > 0) {
        extracted.push(pastResultToStoredQuiz(event.slug, result));
      }
    }
  }

  if (extracted.length > 0) {
    try {
      await persistQuizzes(extracted);
    } catch (error) {
      console.error("migrateQuizzesFromLegacy persist error:", error);
    }
  }
  return extracted;
}

async function loadQuizzes(): Promise<StoredQuiz[]> {
  return loadQuizzesRaw();
}

export async function readAllStoredQuizzes(): Promise<StoredQuiz[]> {
  return loadQuizzes();
}

export async function upsertStoredQuiz(quiz: StoredQuiz): Promise<void> {
  const normalized = normalizeStoredQuiz(quiz);

  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadQuizzes();
    const idx = current.findIndex(
      (existing) => existing.eventSlug === normalized.eventSlug && existing.id === normalized.id
    );
    const next =
      idx === -1
        ? [...current, normalized]
        : current.map((existing, i) => (i === idx ? normalized : existing));

    try {
      await persistQuizzes(next);
      return;
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(250 * (attempt + 1));
    }
  }
}

export async function deleteStoredQuizzesForEvent(eventSlug: string): Promise<number> {
  const current = await loadQuizzes();
  const next = current.filter((quiz) => quiz.eventSlug !== eventSlug);
  const removed = current.length - next.length;
  if (removed > 0) await persistQuizzes(next);
  return removed;
}

export async function deleteStoredQuiz(eventSlug: string, quizParam: string): Promise<boolean> {
  const key = normalizeDateKey(quizParam);
  let removed = false;

  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadQuizzes();
    const next = current.filter((quiz) => {
      if (quiz.eventSlug !== eventSlug) return true;
      const matches =
        quiz.id === key ||
        normalizeDateKey(quiz.date) === key ||
        quiz.id === quizParam ||
        quiz.date.trim() === quizParam;
      if (matches) removed = true;
      return !matches;
    });
    if (!removed) return false;

    try {
      await persistQuizzes(next);
      return true;
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(250 * (attempt + 1));
    }
  }
  return removed;
}

export async function readStoredQuiz(eventSlug: string, quizParam: string): Promise<StoredQuiz | null> {
  const decoded = decodeQuizParam(quizParam);
  const key = normalizeDateKey(decoded);
  const quizzes = await loadQuizzes();
  return (
    quizzes.find(
      (quiz) =>
        quiz.eventSlug === eventSlug &&
        (quiz.id === key ||
          normalizeDateKey(quiz.date) === key ||
          quiz.id === decoded ||
          quiz.date.trim() === decoded)
    ) ?? null
  );
}

export async function hasQuizForDate(eventSlug: string, date: string): Promise<boolean> {
  const key = normalizeDateKey(date);
  const stored = await readStoredQuiz(eventSlug, key);
  if (stored) return true;

  const { events } = await readEvents({ fresh: true });
  const event = events.find((entry) => entry.slug === eventSlug);
  if (!event) return false;
  return !!findQuizResult(event.pastResults ?? [], key);
}

async function loadEventsBase(): Promise<QuizEvent[]> {
  return loadEventsFromFallbackSources();
}

/** Vráti názov uloženej verzie. Lokálny súbor verzie nemá. */
export async function persistEvents(events: QuizEvent[], base?: string): Promise<string | null> {
  if (shouldWriteBlob()) return persistEventsBlob(events, base);
  if (isVercel) {
    throw new Error("Úložisko nie je dostupné. Vo Verceli nastav BLOB_STORE_ID / token.");
  }
  writeLocalEvents(events);
  eventsMemory = null;
  return null;
}

let eventsMemory: { at: number; etag: string; events: QuizEvent[] } | null = null;

function recallEventsMemory(maxAgeMs: number): QuizEvent[] | null {
  if (!eventsMemory) return null;
  if (Date.now() - eventsMemory.at > maxAgeMs) return null;
  return eventsMemory.events;
}

async function loadEvents(options?: { fresh?: boolean }): Promise<QuizEvent[]> {
  const etag = shouldReadBlob() ? await currentEventsEtag().catch(() => "") : "";
  if (!options?.fresh) {
    const cached = recallEventsMemory(PUBLIC_EVENTS_TTL_MS);
    // Inú verziu mohla medzitým uložiť iná inštancia servera.
    if (cached && eventsMemory?.etag === etag) return cached;
  }
  const base = splitQuizTypes(await loadEventsBase());
  let quizzes: StoredQuiz[] = [];
  try {
    quizzes = await loadQuizzes();
  } catch (error) {
    console.error("loadQuizzes failed:", error);
  }
  const enriched = enrichEventsWithQuizzes(base, quizzes);
  eventsMemory = { at: Date.now(), etag, events: enriched };
  return enriched;
}

function normalizeRegistration(reg: Registration & { eventSlug?: string }): Registration {
  const quizDate = typeof reg.quizDate === "string" ? reg.quizDate.trim() : "";
  return { ...reg, eventSlug: reg.eventSlug ?? "", ...(quizDate ? { quizDate } : {}) };
}

async function loadRegsFromSplitFiles(): Promise<Registration[]> {
  const ids = await listRegistrationBlobIds();
  if (ids.length === 0) return [];

  const regs = await Promise.all(
    ids.map(async (id) => optionalReadBlob<Registration>(regBlobKey(id)))
  );
  return regs.filter((reg): reg is Registration => !!reg).map(normalizeRegistration);
}

async function listBlobsByPrefix(prefix: string): Promise<{ pathname: string; uploadedAt: number; url: string }[]> {
  if (!shouldReadBlob()) return [];
  const all: { pathname: string; uploadedAt: number; url: string }[] = [];
  let cursor: string | undefined;
  try {
    do {
      const result = await list({
        prefix,
        limit: 1000,
        cursor,
        abortSignal: AbortSignal.timeout(8000),
        ...blobAuthOptions(),
      });
      for (const blob of result.blobs) {
        const uploadedAt = new Date(blob.uploadedAt).getTime();
        all.push({
          pathname: blob.pathname,
          url: blob.url,
          uploadedAt: Number.isFinite(uploadedAt) ? uploadedAt : 0,
        });
      }
      cursor = result.hasMore ? result.cursor : undefined;
    } while (cursor);
  } catch {
    return all;
  }
  return all;
}

async function fetchBlobJson<T>(urlOrPathname: string, pathname: string): Promise<T | null> {
  const result = await get(urlOrPathname, {
    access: blobStoreAccess(),
    headers: { "cache-control": "no-cache", pragma: "no-cache" },
    abortSignal: AbortSignal.timeout(8000),
    ...blobAuthOptions(),
  });
  if (!result) return null;
  if (result.statusCode !== 200 || !result.stream) {
    throw new Error(`Blob get failed (${pathname}): incomplete response`);
  }
  const raw = await new Response(result.stream).text();
  return JSON.parse(raw) as T;
}

async function readListedBlobJson<T>(blob: { pathname: string; url: string }): Promise<T | null> {
  const freshUrl = `${blob.url}${blob.url.includes("?") ? "&" : "?"}v=${Date.now()}`;
  try {
    const fresh = await fetchBlobJson<T>(freshUrl, blob.pathname);
    if (fresh !== null) return fresh;
  } catch {
    // cache-bust URL sa niekedy nepodarí, skúsime pôvodnú adresu
  }
  return fetchBlobJson<T>(blob.url, blob.pathname);
}

type RegistrationSnapshot = {
  registrations?: Registration[];
  pathname?: string;
  url?: string;
  savedAt?: number;
};

type BlobVersion = { pathname: string; uploadedAt: number; url: string };

/** Prepísaný current.json CDN drží starú kópiu. Čítame adresu z API a telo s cache-bust parametrom. */
async function readBlobUrlUncached<T>(pathname: string): Promise<T | null> {
  const auth = blobAuthOptions();
  try {
    const meta = await head(pathname, {
      abortSignal: AbortSignal.timeout(8000),
      ...auth,
    });
    if (!meta?.url) return null;
    const freshUrl = `${meta.url}${meta.url.includes("?") ? "&" : "?"}v=${Date.now()}`;
    return await fetchBlobJson<T>(freshUrl, pathname);
  } catch (error) {
    if (isBlobNotFound(error)) return null;
    throw error;
  }
}

function recentRegistrationPrefix(): string {
  return `${REGS_VERSION_PREFIX}${String(Date.now()).slice(0, 4)}`;
}

async function listRegistrationVersions(prefix: string): Promise<BlobVersion[] | null> {
  if (!shouldReadBlob()) return [];
  const all: BlobVersion[] = [];
  let cursor: string | undefined;
  try {
    do {
      const result = await list({
        prefix,
        limit: 1000,
        cursor,
        abortSignal: AbortSignal.timeout(8000),
        ...blobAuthOptions(),
      });
      for (const blob of result.blobs) {
        const uploadedAt = new Date(blob.uploadedAt).getTime();
        all.push({
          pathname: blob.pathname,
          url: blob.url,
          uploadedAt: Number.isFinite(uploadedAt) ? uploadedAt : 0,
        });
      }
      cursor = result.hasMore ? result.cursor : undefined;
    } while (cursor);
    return all;
  } catch {
    return null;
  }
}

async function readVersionSnapshot(
  blob: BlobVersion
): Promise<{ registrations: Registration[]; savedAt: number } | null> {
  const data = await readListedBlobJson<RegistrationSnapshot>(blob);
  if (!data || !Array.isArray(data.registrations)) return null;
  return {
    registrations: data.registrations.map(normalizeRegistration),
    savedAt: typeof data.savedAt === "number" ? data.savedAt : blob.uploadedAt,
  };
}

async function newestVersionSnapshot(): Promise<{ registrations: Registration[]; savedAt: number } | null> {
  const versions = await listRegistrationVersions(recentRegistrationPrefix());
  if (!versions?.length) return null;
  versions.sort((a, b) => b.uploadedAt - a.uploadedAt || b.pathname.localeCompare(a.pathname));
  for (const blob of versions.slice(0, 3)) {
    try {
      const snapshot = await readVersionSnapshot(blob);
      if (snapshot) return snapshot;
    } catch {
      /* ďalší súbor */
    }
  }
  return null;
}

async function currentRegistrationSnapshot(): Promise<{ registrations: Registration[]; savedAt: number } | null> {
  const current = await readBlobUrlUncached<RegistrationSnapshot>(REGS_CURRENT_KEY);
  if (!current) return null;
  if (Array.isArray(current.registrations)) {
    return {
      registrations: current.registrations.map(normalizeRegistration),
      savedAt: typeof current.savedAt === "number" ? current.savedAt : 0,
    };
  }
  const target = current.pathname || current.url;
  if (!target) return null;
  const pointed = await readBlobUrlUncached<RegistrationSnapshot>(target);
  if (!pointed || !Array.isArray(pointed.registrations)) return null;
  return {
    registrations: pointed.registrations.map(normalizeRegistration),
    savedAt: typeof pointed.savedAt === "number" ? pointed.savedAt : 0,
  };
}

/** Najnovší súbor verzie. Prepísaný pointer sa nepoužije, ak je starší. */
async function readRegistrationsPointer(): Promise<Registration[] | null> {
  const [fromVersion, fromCurrent] = await Promise.all([
    newestVersionSnapshot().catch(() => null),
    currentRegistrationSnapshot().catch(() => null),
  ]);
  if (fromVersion && fromCurrent) {
    return (fromVersion.savedAt >= fromCurrent.savedAt ? fromVersion : fromCurrent).registrations;
  }
  if (fromVersion) return fromVersion.registrations;
  if (fromCurrent) return fromCurrent.registrations;
  return null;
}

async function pruneRegistrationVersions(keepPath: string): Promise<void> {
  const versions = await listRegistrationVersions(recentRegistrationPrefix());
  if (!versions || versions.length <= 5) return;
  versions.sort((a, b) => b.uploadedAt - a.uploadedAt || b.pathname.localeCompare(a.pathname));
  const remove = versions.filter((blob) => blob.pathname !== keepPath).slice(5, 35);
  await Promise.all(remove.map((blob) => deleteBlob(blob.url || blob.pathname).catch(() => undefined)));
}

async function latestRegistrationVersion(): Promise<BlobVersion | null> {
  const blobs = await listRegistrationVersions(REGS_VERSION_PREFIX);
  if (!blobs?.length) return null;
  blobs.sort((a, b) => b.uploadedAt - a.uploadedAt || b.pathname.localeCompare(a.pathname));
  return blobs[0];
}

async function loadVersionedRegistrations(): Promise<Registration[] | null> {
  const fromPointer = await readRegistrationsPointer();
  if (fromPointer) return fromPointer;

  const latest = await latestRegistrationVersion();
  if (!latest) return null;
  const snapshot = await readVersionSnapshot(latest);
  return snapshot ? snapshot.registrations : null;
}

async function readPathFresh<T>(pathname: string): Promise<T | null> {
  const blobs = await listBlobsByPrefix(pathname);
  const exact = blobs.find((blob) => blob.pathname === pathname);
  if (!exact) return null;
  try {
    return await readListedBlobJson<T>(exact);
  } catch {
    return null;
  }
}

/** `null` = v Blobe ešte nie je úložisko registrácií. Prázdne pole = zámerne žiadne registrácie. */
async function loadRegsFromBlob(): Promise<Registration[] | null> {
  if (!shouldReadBlob()) return null;

  const versioned = await loadVersionedRegistrations();
  if (versioned !== null) return versioned;

  const manifest = await readPathFresh<{ ids: string[] }>(REGS_MANIFEST_KEY);
  if (manifest && Array.isArray(manifest.ids)) {
    if (manifest.ids.length === 0) return [];
    const loaded = await Promise.all(
      manifest.ids.map(async (id) => optionalReadBlob<Registration>(regBlobKey(id)))
    );
    return loaded.filter((reg): reg is Registration => !!reg).map(normalizeRegistration);
  }

  const monolithic = await readPathFresh<{ registrations?: Registration[] }>(LEGACY_REGS_KEY);
  if (monolithic && Array.isArray(monolithic.registrations)) {
    return monolithic.registrations.map(normalizeRegistration);
  }

  const split = await loadRegsFromSplitFiles();
  return split.length ? split : null;
}

async function persistRegistrationsBlob(registrations: Registration[]): Promise<void> {
  const normalized = registrations.map(normalizeRegistration);
  const savedAt = Date.now();
  const key = `${REGS_VERSION_PREFIX}${savedAt}-${randomUUID()}.json`;
  const payload = { registrations: normalized, savedAt };
  const stored = await writeBlob(key, payload, { cacheControlMaxAge: 0 });
  await writeBlob(
    REGS_CURRENT_KEY,
    { ...payload, pathname: stored.pathname || key, url: stored.url },
    { cacheControlMaxAge: 0 }
  );
  await pruneRegistrationVersions(stored.pathname || key);
}

export async function persistRegistrations(registrations: Registration[]): Promise<void> {
  const normalized = registrations.map(normalizeRegistration);
  if (shouldWriteBlob()) {
    await persistRegistrationsBlob(normalized);
  } else if (isVercel) {
    throw new Error("STORAGE_NOT_CONFIGURED");
  } else {
    writeLocalRegistrations(normalized);
  }
  rememberPointed(REGS_CURRENT_KEY, normalized);
}

async function loadRegistrations(): Promise<Registration[]> {
  if (shouldReadBlob()) {
    const fromBlob = await loadRegsFromBlob();
    if (fromBlob !== null) return fromBlob;
  }

  return readLocalRegistrations().registrations;
}

function eventForEventsKey(event: QuizEvent): QuizEvent {
  return {
    ...event,
    pastResults: (event.pastResults ?? []).map((r) => ({
      id: r.id,
      date: r.date,
      winnerTeam: r.winnerTeam,
      points: r.points,
      ...(typeof r.playerCount === "number" && r.playerCount > 0 ? { playerCount: r.playerCount } : {}),
      ...(r.quizType?.trim() ? { quizType: r.quizType.trim() } : {}),
    })),
  };
}

export async function updateEvents(
  mutator: (events: QuizEvent[]) => QuizEvent[] | Promise<QuizEvent[]>,
  options?: WriteOptions
): Promise<{ events: QuizEvent[] }> {
  const quizzes = await loadQuizzes();
  let nextEnriched: QuizEvent[] = [];

  await changeEvents(async (base) => {
    const current = enrichEventsWithQuizzes(base, quizzes);
    nextEnriched = await mutator(structuredClone(current));
    assertEventsNotRegressed(current, nextEnriched, options?.destructive);

    const nextBySlug = new Map(nextEnriched.map((event) => [event.slug, event]));
    const nextBase = base.map((stored) => {
      const updated = nextBySlug.get(stored.slug);
      return updated ? eventForEventsKey(updated) : stored;
    });
    for (const event of nextEnriched) {
      if (!base.some((stored) => stored.slug === event.slug)) {
        nextBase.push(eventForEventsKey(event));
      }
    }
    return options?.destructive ? nextBase.filter((event) => nextBySlug.has(event.slug)) : nextBase;
  });

  return { events: nextEnriched };
}

/** Priame ulozenie jednej udalosti — rovnaky vzor ako addRegistration. */
export async function patchEvent(
  slug: string,
  patch: Partial<QuizEvent>,
  options?: { includeLeagueData?: boolean }
): Promise<QuizEvent> {
  let saved: QuizEvent | undefined;

  await changeEvents(async (base) => {
    const idx = base.findIndex((event) => event.slug === slug);
    if (idx === -1) throw new Error("NOT_FOUND");

    const stored = base[idx];
    let updated: QuizEvent;

    if (options?.includeLeagueData) {
      const quizzes = await loadQuizzes();
      const existing = enrichEventsWithQuizzes(base, quizzes).find((event) => event.slug === slug)!;
      updated = {
        ...existing,
        ...patch,
        slug,
        leagueTable: patch.leagueTable ?? existing.leagueTable ?? [],
        pastResults: patch.pastResults
          ? mergePastResults(existing.pastResults ?? [], patch.pastResults)
          : existing.pastResults ?? [],
        leagueActive: patch.leagueActive ?? existing.leagueActive,
      };
    } else {
      updated = {
        ...stored,
        ...patch,
        slug,
        leagueTable: stored.leagueTable ?? [],
        pastResults: stored.pastResults ?? [],
        leagueActive: stored.leagueActive,
      };
    }

    const nextDate = typeof patch.date === "string" ? patch.date.trim() : "";
    const prevDate = (stored.date ?? "").trim();
    if (nextDate && nextDate !== prevDate && stored.registrationOpen === false) {
      updated = { ...updated, registrationOpen: true };
    }

    saved = eventForEventsKey(updated);
    const next = [...base];
    next[idx] = saved;
    return next;
  });

  if (!saved) throw new Error("PATCH_EVENT_FAILED");
  return enrichEventsWithQuizzes([saved], await loadQuizzes())[0];
}

export function getSeedEvents(): QuizEvent[] {
  try {
    let raw = fs.readFileSync(eventsPath, "utf-8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    const data = JSON.parse(raw) as { events?: QuizEvent[] };
    return data.events ?? [];
  } catch {
    return [];
  }
}

export async function listMissingSeedEvents(): Promise<QuizEvent[]> {
  const seed = getSeedEvents();
  const base = await loadEventsBase();
  const slugs = new Set(base.map((event) => event.slug));
  return seed.filter((event) => !slugs.has(event.slug));
}

export async function restoreEventsFromSeed(slugs?: string[]): Promise<{ restored: string[]; skipped: string[] }> {
  const seed = getSeedEvents();
  const wanted = slugs?.length ? new Set(slugs) : null;
  const candidates = wanted ? seed.filter((event) => wanted.has(event.slug)) : seed;

  const base = await loadEventsBase();
  const existing = new Set(base.map((event) => event.slug));

  const restored: string[] = [];
  const skipped: string[] = [];
  const toAdd: QuizEvent[] = [];

  for (const event of candidates) {
    if (existing.has(event.slug)) {
      skipped.push(event.slug);
      continue;
    }
    toAdd.push({ ...event, leagueActive: event.leagueActive !== false });
    restored.push(event.slug);
  }

  if (toAdd.length > 0) {
    await updateEvents((events) => [...events, ...toAdd]);
  }

  return { restored, skipped };
}

export async function getEventsStorageMeta(): Promise<{
  source: string;
  configured: boolean;
  eventCount: number;
}> {
  if (shouldReadBlob()) {
    const cached = recallEventsMemory(PUBLIC_EVENTS_TTL_MS);
    return {
      source: "blob",
      configured: true,
      eventCount: cached?.length ?? 0,
    };
  }
  return { source: "local", configured: !isVercel, eventCount: readLocalEvents().events.length };
}

function registrationSnapshotFingerprint(regs: Registration[]): string {
  return regs
    .map(
      (reg) =>
        [
          reg.id,
          reg.eventSlug,
          reg.venue,
          reg.teamName,
          reg.players,
          reg.phone,
          reg.quizDate ?? "",
          reg.createdAt,
        ].join("\u0001")
    )
    .sort()
    .join("\n");
}

export async function updateRegistrations(
  mutator: (registrations: Registration[]) => Registration[] | Promise<Registration[]>,
  options?: WriteOptions
): Promise<{ registrations: Registration[] }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadRegistrations();
    const next = await mutator(structuredClone(current));
    assertRegsNotRegressed(current, next, options?.destructive);
    // Avoid no-op blob rewrites (admin list used to rewrite on every GET and race with signups).
    if (registrationSnapshotFingerprint(current) === registrationSnapshotFingerprint(next)) {
      return { registrations: current };
    }
    try {
      await persistRegistrations(next);
      return { registrations: next };
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(250 * (attempt + 1));
    }
  }
  throw new Error("Nepodarilo sa ulozit registracie.");
}

export async function readEvents(options?: { fresh?: boolean }): Promise<{ events: QuizEvent[] }> {
  try {
    const loaded = sortEventsByDate(await loadEvents(options));
    return { events: loaded.filter(isValidStoredEvent) };
  } catch (error) {
    console.error("readEvents error:", error);
    const fallback = sortEventsByDate(readBundledSeedEvents().filter(isValidStoredEvent));
    if (fallback.length) return { events: fallback };
    throw error instanceof Error ? error : new Error("Nepodarilo sa nacitat udalosti.");
  }
}

/** Všetky záznamy vrátane neúplných — pre admin a kontrolu slug. */
export async function readAllEventsRaw(): Promise<{ events: QuizEvent[] }> {
  try {
    return { events: sortEventsByDate(await loadEvents({ fresh: true })) };
  } catch (error) {
    console.error("readAllEventsRaw error:", error);
    const fallback = sortEventsByDate(readBundledSeedEvents());
    if (fallback.length) return { events: fallback };
    throw error instanceof Error ? error : new Error("Nepodarilo sa nacitat udalosti.");
  }
}

export async function storedEventSlugExists(slug: string): Promise<boolean> {
  const base = await loadEventsBase();
  return base.some((event) => event.slug === slug);
}

export async function writeEvents(data: { events: QuizEvent[] }, options?: WriteOptions): Promise<void> {
  await updateEvents((current) => {
    const incomingBySlug = new Map(data.events.map((event) => [event.slug, event]));
    const merged = current.map((stored) => {
      const inc = incomingBySlug.get(stored.slug);
      if (!inc) return stored;
      incomingBySlug.delete(stored.slug);
      return options?.destructive ? { ...stored, ...inc, slug: stored.slug } : mergeEventPreserve(stored, inc);
    });
    merged.push(...Array.from(incomingBySlug.values()));
    if (options?.destructive && data.events.length < current.length) {
      const keep = new Set(data.events.map((event) => event.slug));
      return merged.filter((event) => keep.has(event.slug));
    }
    return merged;
  }, options);
}

function registrationsFromUnknown(data: unknown): Registration[] {
  if (!data || typeof data !== "object") return [];
  const record = data as { registrations?: Registration[]; teamName?: string; phone?: string };
  if (Array.isArray(record.registrations)) return record.registrations.map(normalizeRegistration);
  if (record.teamName) return [normalizeRegistration(record as Registration)];
  return [];
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Staršie súbory registrácií, z ktorých sa dajú vrátiť telefóny zmazané zo zoznamu tímov. */
export async function readArchivedRegistrations(): Promise<Registration[]> {
  if (!shouldReadBlob()) return readLocalRegistrations().registrations;

  const prefixes = ["mudrc/registrations/", LEGACY_REGS_KEY];
  const blobs: { pathname: string; uploadedAt: number; url: string }[] = [];
  for (const prefix of prefixes) {
    let cursor: string | undefined;
    do {
      const result = await list({ prefix, limit: 1000, cursor, ...blobAuthOptions() });
      for (const blob of result.blobs) {
        const uploadedAt = new Date(blob.uploadedAt).getTime();
        blobs.push({
          pathname: blob.pathname,
          url: blob.url,
          uploadedAt: Number.isFinite(uploadedAt) ? uploadedAt : 0,
        });
      }
      cursor = result.hasMore ? result.cursor : undefined;
    } while (cursor);
  }

  const unique = Array.from(new Map(blobs.map((blob) => [blob.pathname, blob])).values()).filter(
    (blob) => blob.pathname.endsWith(".json") && !blob.pathname.endsWith("_manifest.json")
  );
  const groups = await mapPool(unique, 6, async (blob) => {
    try {
      const data = await readListedBlobJson<unknown>(blob);
      return registrationsFromUnknown(data);
    } catch {
      return [];
    }
  });
  return groups.flat();
}

export async function readRegistrations(): Promise<{ registrations: Registration[] }> {
  try {
    return { registrations: await loadRegistrations() };
  } catch (error) {
    console.error("readRegistrations error:", error);
    throw new Error("Nepodarilo sa nacitat registracie. Skus obnovit stranku.");
  }
}

export async function writeRegistrations(
  data: { registrations: Registration[] },
  options?: WriteOptions
): Promise<void> {
  await updateRegistrations((current) => {
    if (options?.destructive) return data.registrations;
    const byId = new Map(current.map((reg) => [reg.id, reg]));
    for (const reg of data.registrations) byId.set(reg.id, reg);
    return Array.from(byId.values());
  }, options);
}

export async function addRegistration(reg: Registration): Promise<void> {
  const normalized = normalizeRegistration(reg);

  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadRegistrations();
    if (current.some((existing) => existing.id === normalized.id)) return;

    const next = [...current, normalized];

    try {
      await persistRegistrations(next);
      await archiveRegistrationContacts([normalized]);
      return;
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(250 * (attempt + 1));
    }
  }
}

/**
 * Same team name + venue + event/term → replace the previous row (keep one id).
 * Also collapses any other duplicates for that slot (newest id kept as base).
 * Read-after-write: if a concurrent stale persist dropped the row, re-apply onto latest.
 */
export async function upsertRegistration(
  reg: Registration,
  options?: { nearestDate?: string }
): Promise<{ registration: Registration; replaced: boolean; removedIds: string[] }> {
  const { applyRegistrationUpsert, registrationUpsertVisible } = await import("@/lib/registration-utils");
  const normalized = normalizeRegistration(reg);
  const nearestDate = (options?.nearestDate ?? normalized.quizDate ?? "").trim();
  let lastError: unknown;

  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const current = await loadRegistrations();
      const applied = applyRegistrationUpsert(current, normalized, nearestDate);
      let nextRow = normalizeRegistration({
        ...applied.registration,
        // Re-registration is the current row; refresh timestamp.
        createdAt: normalized.createdAt,
      });
      let next = applied.registrations.map((row) =>
        normalizeRegistration((row.id === nextRow.id ? nextRow : row) as Registration)
      );
      let replaced = applied.replaced;
      let removedIds = applied.removedIds;

      await persistRegistrations(next);

      // Confirm the row survived concurrent writers (admin GET used to rewrite blob and could drop it).
      for (let verify = 0; verify < 4; verify++) {
        if (verify > 0) await sleep(120 * verify);
        const latest = await loadRegistrations();
        if (registrationUpsertVisible(latest, nextRow, nearestDate)) {
          await archiveRegistrationContacts([nextRow]);
          return { registration: nextRow, replaced, removedIds };
        }
        const recovered = applyRegistrationUpsert(latest, nextRow, nearestDate);
        nextRow = normalizeRegistration({
          ...recovered.registration,
          createdAt: normalized.createdAt,
        });
        next = recovered.registrations.map((row) =>
          normalizeRegistration((row.id === nextRow.id ? nextRow : row) as Registration)
        );
        replaced = replaced || recovered.replaced;
        removedIds = Array.from(new Set([...removedIds, ...recovered.removedIds]));
        await persistRegistrations(next);
      }

      const finalCheck = await loadRegistrations();
      if (registrationUpsertVisible(finalCheck, nextRow, nearestDate)) {
        await archiveRegistrationContacts([nextRow]);
        return { registration: nextRow, replaced, removedIds };
      }
      lastError = new Error(
        "Registracia sa ulozila, ale hned potom zmizla z uloziska (konflikt zapisu). Skus znova."
      );
    } catch (error) {
      lastError = error;
    }
    await sleep(250 * (attempt + 1));
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Nepodarilo sa ulozit registraciu.");
}

/**
 * One-shot cleanup: collapse existing duplicate team+venue+event+term rows (newest wins).
 * No blob write when already unique (safe for repair jobs; do not call from read-only GET).
 */
export async function dedupeStoredRegistrations(nearestDate?: string): Promise<number> {
  const { dedupeRegistrationsPreferNewest } = await import("@/lib/registration-utils");
  const current = await loadRegistrations();
  const { kept, removedIds } = dedupeRegistrationsPreferNewest(current, nearestDate);
  if (removedIds.length === 0) return 0;
  await updateRegistrations(() => kept, { destructive: true });
  return removedIds.length;
}

export async function deleteRegistrationById(id: string): Promise<boolean> {
  let removed = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await updateRegistrations(async (regs) => {
        const dropping = regs.filter((reg) => reg.id === id);
        await archiveRegistrationContacts(dropping);
        const next = regs.filter((reg) => reg.id !== id);
        removed = next.length !== regs.length;
        return next;
      }, { destructive: true });
      if (removed && shouldWriteBlob()) {
        await deleteBlob(regBlobKey(id));
      }
      return removed;
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(400 * (attempt + 1));
    }
  }
  return removed;
}

export async function updateRegistrationById(
  id: string,
  patch: Partial<Pick<Registration, "players" | "quizDate" | "phone" | "teamName" | "venue">>
): Promise<Registration | null> {
  let updated: Registration | null = null;
  await updateRegistrations((regs) => {
    const idx = regs.findIndex((reg) => reg.id === id);
    if (idx === -1) return regs;
    const next = [...regs];
    next[idx] = normalizeRegistration({ ...next[idx], ...patch });
    updated = next[idx];
    return next;
  }, { destructive: true });
  return updated;
}

export async function purgeRegistrationsForPlace(slug: string, venue?: string): Promise<number> {
  const venueLower = venue?.trim().toLowerCase();
  let removed = 0;

  await updateRegistrations((regs) => {
    const next = regs.filter((reg) => {
      if (slug && reg.eventSlug === slug) return false;
      if (venueLower && (reg.venue ?? "").trim().toLowerCase() === venueLower) return false;
      return true;
    });
    removed = regs.length - next.length;
    return next;
  }, { destructive: true });

  return removed;
}

export async function deleteRegistrationsForEvent(slug: string, venue?: string): Promise<number> {
  let removed = 0;

  await updateRegistrations(async (regs) => {
    const dropping = regs.filter((reg) => registrationMatchesEvent(reg, slug, venue ?? ""));
    await archiveRegistrationContacts(dropping);
    const next = regs.filter((reg) => !dropping.includes(reg));
    removed = regs.length - next.length;
    return next;
  }, { destructive: true });

  return removed;
}

export async function deleteRegistrationsByIds(ids: string[]): Promise<number> {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;

  let removed = 0;
  await updateRegistrations(async (regs) => {
    const dropping = regs.filter((reg) => idSet.has(reg.id));
    await archiveRegistrationContacts(dropping);
    const next = regs.filter((reg) => !idSet.has(reg.id));
    removed = regs.length - next.length;
    return next;
  }, { destructive: true });
  return removed;
}

export { mergeEventPreserve };

export async function readQuizResult(slug: string, quizParam: string) {
  try {
    await recoverQuizTeamPlayers();
  } catch (error) {
    console.error("quiz player recovery failed:", error);
  }
  const stored = await readStoredQuiz(slug, quizParam);
  if (stored?.teams?.length) {
    const base = await loadEventsBase();
    const event = base.find((e) => e.slug === slug);
    if (!event) return null;
    return {
      event: enrichEventsWithQuizzes([event], [stored])[0],
      result: storedQuizToPastResult(stored),
    };
  }

  const { events } = await readEvents({ fresh: true });
  const event = events.find((e) => e.slug === slug);
  if (!event) return null;
  const result = findQuizResult(event.pastResults ?? [], quizParam);
  if (!result?.teams?.length) return null;
  return { event, result };
}
