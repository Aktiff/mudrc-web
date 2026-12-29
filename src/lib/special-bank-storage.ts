import fs from "fs";
import path from "path";
import { writeAppStorageWithFallback } from "@/lib/app-storage-fallback";
import { readLatestAppStorageBlobStrict } from "@/lib/blob-app-storage";
import { readStoredCustomBankQuestions } from "@/lib/custom-bank-storage";
import { isQuizQuestionFilled, type QuizQuestionItem } from "@/lib/quiz-library";
import {
  addToSpecialBank,
  normalizeSpecialBankQuestion,
  parseSpecialBankList,
  type SpecialBankAddResult,
  type SpecialBankItem,
  type SpecialBankSource,
} from "@/lib/special-bank";
import { hasBlobStorage } from "@/lib/storage";

const localPath = path.join(process.cwd(), "src/data/special-bank.local.json");
const BLOB_NAME = "special-bank";

type BankFile = { items?: unknown };

export async function readStoredSpecialBank(): Promise<SpecialBankItem[]> {
  if (hasBlobStorage()) {
    const data = await readLatestAppStorageBlobStrict<BankFile>(BLOB_NAME);
    return parseSpecialBankList(data?.items);
  }
  if (!fs.existsSync(localPath)) return [];
  return parseSpecialBankList((JSON.parse(fs.readFileSync(localPath, "utf-8")) as BankFile).items);
}

async function writeStoredSpecialBank(items: SpecialBankItem[]): Promise<void> {
  if (!hasBlobStorage() && process.env.VERCEL) {
    throw new Error("Špeciálnu banku sa nepodarilo uložiť — Blob nie je nastavený.");
  }
  const payload = { items };
  await writeAppStorageWithFallback({
    label: "special-bank",
    blobName: BLOB_NAME,
    payload,
    writeLocal: () => {
      fs.mkdirSync(path.dirname(localPath), { recursive: true });
      fs.writeFileSync(localPath, JSON.stringify(payload, null, 2), "utf-8");
    },
  });
}

let writeQueue: Promise<void> = Promise.resolve();

function mutate<T>(job: (current: SpecialBankItem[]) => { next: SpecialBankItem[] | null; result: T }): Promise<T> {
  const run = writeQueue.then(async () => {
    const { next, result } = job(await readStoredSpecialBank());
    if (next) await writeStoredSpecialBank(next);
    return result;
  });
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Staršie otázky majú poznámku len v bežnej banke. Kópia si ju vezme so sebou. */
async function withBankNotes(sources: SpecialBankSource[]): Promise<SpecialBankSource[]> {
  const needsNote = (q: QuizQuestionItem) => !q.hostNote && Boolean(q.bankQuestionId?.startsWith("custom-"));
  if (!sources.some((source) => source.questions.some(needsNote))) return sources;
  const bank = await readStoredCustomBankQuestions().catch(() => []);
  const notes = new Map(bank.map((q) => [q.id, q.note?.trim()]));
  return sources.map((source) => ({
    ...source,
    questions: source.questions.map((q) =>
      needsNote(q) && notes.get(q.bankQuestionId!) ? { ...q, hostNote: notes.get(q.bankQuestionId!) } : q
    ),
  }));
}

export async function addStoredSpecialBankItems(sources: SpecialBankSource[]): Promise<SpecialBankAddResult> {
  const prepared = await withBankNotes(sources);
  return mutate((current) => {
    const result = addToSpecialBank(current, prepared);
    return { next: result.added.length ? [...result.added, ...current] : null, result };
  });
}

export async function updateStoredSpecialBankItem(id: string, raw: unknown): Promise<SpecialBankItem> {
  const question =
    raw && typeof raw === "object"
      ? normalizeSpecialBankQuestion({ ...raw, id, roundNumber: 1, questionNumber: 1, order: undefined, bankQuestionId: undefined })
      : null;
  if (!question || !isQuizQuestionFilled(question)) throw new Error("Otázka nemôže byť prázdna.");
  return mutate((current) => {
    const existing = current.find((item) => item.id === id);
    if (!existing) throw new Error("NOT_FOUND");
    const updated: SpecialBankItem = { ...existing, question, updatedAt: Date.now() };
    return { next: current.map((item) => (item.id === id ? updated : item)), result: updated };
  });
}

export async function removeStoredSpecialBankItem(id: string): Promise<void> {
  await mutate((current) => {
    const next = current.filter((item) => item.id !== id);
    return { next: next.length === current.length ? null : next, result: undefined };
  });
}
