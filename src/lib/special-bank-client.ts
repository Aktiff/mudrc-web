import type { QuizQuestionItem } from "@/lib/quiz-library";
import {
  normalizeSpecialBankItem,
  parseSpecialBankList,
  type SpecialBankAddResult,
  type SpecialBankItem,
  type SpecialBankSource,
} from "@/lib/special-bank";

const API = "/api/admin/special-bank";

async function request(url: string, fallback: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : fallback);
  return data;
}

function addResult(data: { added?: unknown; duplicates?: unknown }): SpecialBankAddResult {
  return { added: parseSpecialBankList(data.added), duplicates: Number(data.duplicates) || 0 };
}

const COPY_FAILED = "Kopírovanie do špeciálnej banky zlyhalo.";

export async function fetchSpecialBank(): Promise<SpecialBankItem[]> {
  const data = await request(`${API}?_=${Date.now()}`, "Špeciálnu banku sa nepodarilo načítať.");
  return parseSpecialBankList(data.items);
}

export async function copyQuestionsToSpecialBank(source: SpecialBankSource): Promise<SpecialBankAddResult> {
  return addResult(await request(API, COPY_FAILED, "POST", source));
}

export async function copyQuizzesToSpecialBank(quizIds: string[]): Promise<SpecialBankAddResult> {
  return addResult(await request(API, COPY_FAILED, "POST", { quizIds }));
}

export async function updateSpecialBankItem(id: string, question: QuizQuestionItem): Promise<SpecialBankItem> {
  const data = await request(API, "Úpravu sa nepodarilo uložiť.", "PATCH", { id, question });
  const item = normalizeSpecialBankItem(data.item);
  if (!item) throw new Error("Úpravu sa nepodarilo uložiť.");
  return item;
}

export async function removeSpecialBankItem(id: string): Promise<void> {
  await request(`${API}?id=${encodeURIComponent(id)}`, "Vymazanie zlyhalo.", "DELETE");
}
