import fs from "fs";
import path from "path";
import { readAppStorageBlob, writeAppStorageBlob } from "@/lib/blob-app-storage";
import { findModeratorByUsername } from "@/lib/admin-auth";
import { isAssignedLibraryQuiz } from "@/lib/quiz-result-library";
import { shouldWriteBlob } from "@/lib/storage";

export type ModeratorGrant = {
  username: string;
  eventSlug: string;
  grantedAt: string;
  grantedBy: string;
};

export type ModeratorQuizGrant = {
  username: string;
  quizId: string;
  grantedAt: string;
  grantedBy: string;
};

type Store = {
  grants: ModeratorGrant[];
  quizGrants: ModeratorQuizGrant[];
};

const BLOB_NAME = "moderator-grants";
const localPath = path.join(process.cwd(), "src/data/moderator-grants.local.json");

function normalizeStore(raw: unknown): Store {
  if (!raw || typeof raw !== "object") return { grants: [], quizGrants: [] };
  const data = raw as { grants?: unknown; quizGrants?: unknown };
  const grants = Array.isArray(data.grants)
    ? (data.grants.map(normalizeGrant).filter(Boolean) as ModeratorGrant[])
    : [];
  const quizGrants = Array.isArray(data.quizGrants)
    ? (data.quizGrants.map(normalizeQuizGrant).filter(Boolean) as ModeratorQuizGrant[])
    : [];
  return { grants, quizGrants };
}

function readLocal(): Store {
  try {
    if (!fs.existsSync(localPath)) return { grants: [], quizGrants: [] };
    const data = JSON.parse(fs.readFileSync(localPath, "utf-8")) as unknown;
    return normalizeStore(data);
  } catch {
    return { grants: [], quizGrants: [] };
  }
}

function writeLocal(store: Store) {
  fs.writeFileSync(localPath, JSON.stringify(store, null, 2), "utf-8");
}

function normalizeGrant(raw: unknown): ModeratorGrant | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const username = String(row.username ?? "").trim();
  const eventSlug = String(row.eventSlug ?? "").trim();
  const grantedAt = String(row.grantedAt ?? "").trim();
  const grantedBy = String(row.grantedBy ?? "owner").trim() || "owner";
  if (!username || !eventSlug || !grantedAt) return null;
  if (!findModeratorByUsername(username)) return null;
  return { username, eventSlug, grantedAt, grantedBy };
}

function normalizeQuizGrant(raw: unknown): ModeratorQuizGrant | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const username = String(row.username ?? "").trim();
  const quizId = String(row.quizId ?? "").trim();
  const grantedAt = String(row.grantedAt ?? "").trim();
  const grantedBy = String(row.grantedBy ?? "owner").trim() || "owner";
  if (!username || !quizId || !grantedAt) return null;
  if (!findModeratorByUsername(username)) return null;
  return { username, quizId, grantedAt, grantedBy };
}

async function loadStore(): Promise<Store> {
  const fromBlob = await readAppStorageBlob<Store>(BLOB_NAME);
  if (fromBlob && (Array.isArray(fromBlob.grants) || Array.isArray(fromBlob.quizGrants))) {
    return normalizeStore(fromBlob);
  }
  return readLocal();
}

async function saveStore(store: Store): Promise<void> {
  if (shouldWriteBlob()) {
    await writeAppStorageBlob(BLOB_NAME, store);
    return;
  }
  if (process.env.VERCEL) {
    throw new Error("BLOB_NOT_CONFIGURED");
  }
  writeLocal(store);
}

export async function readModeratorGrants(): Promise<ModeratorGrant[]> {
  return (await loadStore()).grants;
}

export async function readModeratorQuizGrants(): Promise<ModeratorQuizGrant[]> {
  return (await loadStore()).quizGrants;
}

export async function readAllModeratorAccess(): Promise<Store> {
  return loadStore();
}

export async function listGrantsForEvent(eventSlug: string): Promise<ModeratorGrant[]> {
  const slug = eventSlug.trim();
  return (await readModeratorGrants()).filter((grant) => grant.eventSlug === slug);
}

export async function listGrantedEventSlugs(username: string): Promise<string[]> {
  const key = username.trim().toLowerCase();
  const slugs = (await readModeratorGrants())
    .filter((grant) => grant.username.toLowerCase() === key)
    .map((grant) => grant.eventSlug);
  return Array.from(new Set(slugs));
}

export async function listGrantedQuizIds(username: string): Promise<string[]> {
  const key = username.trim().toLowerCase();
  const ids = (await readModeratorQuizGrants())
    .filter((grant) => grant.username.toLowerCase() === key)
    .map((grant) => grant.quizId);
  return Array.from(new Set(ids));
}

export async function listQuizGrantsForQuiz(quizId: string): Promise<ModeratorQuizGrant[]> {
  const id = quizId.trim();
  return (await readModeratorQuizGrants()).filter((grant) => grant.quizId === id);
}

export async function getGrant(username: string, eventSlug: string): Promise<ModeratorGrant | null> {
  const key = username.trim().toLowerCase();
  const slug = eventSlug.trim();
  return (
    (await readModeratorGrants()).find(
      (grant) => grant.username.toLowerCase() === key && grant.eventSlug === slug
    ) ?? null
  );
}

export async function getQuizGrant(username: string, quizId: string): Promise<ModeratorQuizGrant | null> {
  const key = username.trim().toLowerCase();
  const id = quizId.trim();
  if (!key || !id) return null;
  return (
    (await readModeratorQuizGrants()).find(
      (grant) => grant.username.toLowerCase() === key && grant.quizId === id
    ) ?? null
  );
}

export async function grantModeratorAccess(input: {
  username: string;
  eventSlug: string;
  grantedBy?: string;
}): Promise<ModeratorGrant> {
  const user = findModeratorByUsername(input.username);
  if (!user) {
    throw new Error("UNKNOWN_MODERATOR");
  }
  const eventSlug = input.eventSlug.trim();
  if (!eventSlug) {
    throw new Error("MISSING_EVENT");
  }

  const store = await loadStore();
  const existing = store.grants.find(
    (grant) =>
      grant.username.toLowerCase() === user.username.toLowerCase() && grant.eventSlug === eventSlug
  );
  if (existing) return existing;

  const grant: ModeratorGrant = {
    username: user.username,
    eventSlug,
    grantedAt: new Date().toISOString(),
    grantedBy: input.grantedBy?.trim() || "owner",
  };
  store.grants.push(grant);
  await saveStore(store);
  return grant;
}

export async function revokeModeratorAccess(username: string, eventSlug: string): Promise<boolean> {
  const key = username.trim().toLowerCase();
  const slug = eventSlug.trim();
  const store = await loadStore();
  const next = store.grants.filter(
    (grant) => !(grant.username.toLowerCase() === key && grant.eventSlug === slug)
  );
  if (next.length === store.grants.length) return false;
  await saveStore({ ...store, grants: next });
  return true;
}

export async function grantModeratorQuizAccess(input: {
  username: string;
  quizId: string;
  grantedBy?: string;
}): Promise<ModeratorQuizGrant> {
  const user = findModeratorByUsername(input.username);
  if (!user) {
    throw new Error("UNKNOWN_MODERATOR");
  }
  const quizId = input.quizId.trim();
  if (!quizId) {
    throw new Error("MISSING_QUIZ");
  }

  const store = await loadStore();
  const existing = store.quizGrants.find(
    (grant) =>
      grant.username.toLowerCase() === user.username.toLowerCase() && grant.quizId === quizId
  );
  if (existing) return existing;

  const grant: ModeratorQuizGrant = {
    username: user.username,
    quizId,
    grantedAt: new Date().toISOString(),
    grantedBy: input.grantedBy?.trim() || "owner",
  };
  store.quizGrants.push(grant);
  await saveStore(store);
  return grant;
}

export async function revokeModeratorQuizAccess(username: string, quizId: string): Promise<boolean> {
  const key = username.trim().toLowerCase();
  const id = quizId.trim();
  const store = await loadStore();
  const next = store.quizGrants.filter(
    (grant) => !(grant.username.toLowerCase() === key && grant.quizId === id)
  );
  if (next.length === store.quizGrants.length) return false;
  await saveStore({ ...store, quizGrants: next });
  return true;
}

export async function revokeQuizGrantsForDeletedQuiz(quizId: string): Promise<void> {
  const id = quizId.trim();
  if (!id) return;
  const store = await loadStore();
  const next = store.quizGrants.filter((grant) => grant.quizId !== id);
  if (next.length === store.quizGrants.length) return;
  await saveStore({ ...store, quizGrants: next });
}

/**
 * Atomically replace a moderator's event slugs and/or quiz allowlist while
 * preserving existing grant timestamps so score-edit eligibility stays intact.
 */
export async function setModeratorPermissions(input: {
  username: string;
  eventSlugs?: string[];
  quizIds?: string[];
  grantedBy?: string;
}): Promise<Store> {
  const user = findModeratorByUsername(input.username);
  if (!user) {
    throw new Error("UNKNOWN_MODERATOR");
  }
  const userKey = user.username.toLowerCase();
  const grantedBy = input.grantedBy?.trim() || "owner";
  const now = new Date().toISOString();
  const store = await loadStore();

  let nextGrants = store.grants;
  if (Array.isArray(input.eventSlugs)) {
    const uniqueSlugs = Array.from(new Set(input.eventSlugs.map((s) => s.trim()).filter(Boolean)));
    const existingBySlug = new Map(
      store.grants
        .filter((grant) => grant.username.toLowerCase() === userKey)
        .map((grant) => [grant.eventSlug, grant])
    );
    const otherGrants = store.grants.filter((grant) => grant.username.toLowerCase() !== userKey);
    const updatedForUser: ModeratorGrant[] = uniqueSlugs.map((eventSlug) => {
      const existing = existingBySlug.get(eventSlug);
      return (
        existing ?? {
          username: user.username,
          eventSlug,
          grantedAt: now,
          grantedBy,
        }
      );
    });
    nextGrants = [...otherGrants, ...updatedForUser];
  }

  let nextQuizGrants = store.quizGrants;
  if (Array.isArray(input.quizIds)) {
    const uniqueIds = Array.from(new Set(input.quizIds.map((id) => id.trim()).filter(Boolean)));
    const existingById = new Map(
      store.quizGrants
        .filter((grant) => grant.username.toLowerCase() === userKey)
        .map((grant) => [grant.quizId, grant])
    );
    const otherQuizGrants = store.quizGrants.filter((grant) => grant.username.toLowerCase() !== userKey);
    const updatedQuizForUser: ModeratorQuizGrant[] = uniqueIds.map((quizId) => {
      const existing = existingById.get(quizId);
      return (
        existing ?? {
          username: user.username,
          quizId,
          grantedAt: now,
          grantedBy,
        }
      );
    });
    nextQuizGrants = [...otherQuizGrants, ...updatedQuizForUser];
  }

  const nextStore: Store = { grants: nextGrants, quizGrants: nextQuizGrants };
  await saveStore(nextStore);
  return nextStore;
}

/** Moderator may act on this event only if an explicit grant exists. */
export async function moderatorCanAccessEvent(username: string, eventSlug: string): Promise<boolean> {
  return !!(await getGrant(username, eventSlug));
}

/** Moderator may view/play/assign a library quiz only if explicitly allowlisted. */
export async function moderatorCanAccessQuiz(username: string, quizId: string): Promise<boolean> {
  return !!(await getQuizGrant(username, quizId));
}

/**
 * Moderator may open a saved quiz result only on a granted venue AND when either:
 * - they saved the result themselves (kept accessible even if the library quiz grant is later revoked), OR
 * - the result is linked to a library quiz currently granted to them.
 */
export async function moderatorCanViewSavedResult(
  username: string,
  eventSlug: string,
  result: { savedBy?: string | null; libraryQuizId?: string | null }
): Promise<boolean> {
  if (!(await moderatorCanAccessEvent(username, eventSlug))) return false;
  const normalizedUser = username.trim().toLowerCase();
  if (!normalizedUser) return false;
  if (result.savedBy && result.savedBy.trim().toLowerCase() === normalizedUser) {
    return true;
  }
  if (isAssignedLibraryQuiz(result.libraryQuizId)) {
    return moderatorCanAccessQuiz(username, result.libraryQuizId!.trim());
  }
  return false;
}

/**
 * Moderator may create a new score table only on a granted event.
 * Edits require ownership of the save and that the save happened after the grant
 * (no retroactive edits of older quizzes).
 */
export async function moderatorCanSaveNewScores(username: string, eventSlug: string): Promise<boolean> {
  return moderatorCanAccessEvent(username, eventSlug);
}

export async function moderatorCanEditSavedScores(
  username: string,
  eventSlug: string,
  savedBy: string | undefined | null,
  savedAt: string | undefined | null
): Promise<boolean> {
  const grant = await getGrant(username, eventSlug);
  if (!grant) return false;
  if (!savedBy || savedBy.toLowerCase() !== username.trim().toLowerCase()) return false;
  if (!savedAt) return false;
  const savedMs = Date.parse(savedAt);
  const grantedMs = Date.parse(grant.grantedAt);
  if (!Number.isFinite(savedMs) || !Number.isFinite(grantedMs)) return false;
  return savedMs >= grantedMs;
}
