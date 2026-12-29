import { resolveMediaSrc } from "@/lib/media-url";
import {
  DEFAULT_MUSIC_QUESTION_BODY,
  ensureMusicQuestionBody,
  isMusicBankId,
  parseMusicHostNote,
  songFromAudioSample,
} from "@/lib/music-bank";
import {
  isQuizQuestionFilled,
  normalizeQuestion,
  questionCountLabel,
  quizQuestionAnswerKey,
  quizQuestionBodyKey,
  type QuizQuestionItem,
} from "@/lib/quiz-library";
import { matchPairsFromQuiz } from "@/lib/quiz-question-options";
import { displayQuestionNumber, insertQuestionAfter, sortQuizQuestions } from "@/lib/quiz-template";
import { DEFAULT_SOUND_QUESTION_BODY } from "@/lib/sound-bank";
import { isSpecialBankId, SPECIAL_BANK_ID_PREFIX } from "@/lib/special-bank-id";
import { DEFAULT_VIDEO_QUESTION_BODY } from "@/lib/video-bank";

export { isSpecialBankId };

export const SPECIAL_BANK_PAGE = "/admin/hotove-kvizy/specialna-banka";
/** Cieľ vloženia: nová otázka na konci otvoreného kola. */
export const SPECIAL_BANK_APPEND = "__append__";

/** Samostatná kópia otázky z kvízu vrátane médií a nastavení zobrazenia. */
export type SpecialBankItem = {
  id: string;
  question: QuizQuestionItem;
  sourceQuizId: string;
  sourceQuizTitle: string;
  sourceQuestionId: string;
  sourceRound?: number;
  sourceNumber?: number;
  /** ID z bežnej banky, len na rozpoznanie duplicity. */
  sourceBankId?: string;
  /** Odtlačky obsahu v čase skopírovania. Úprava kópie ich nemení. */
  sourceContentKey: string;
  sourceBodyKey?: string;
  sourceAnswerKey?: string;
  sourceMediaKey?: string;
  createdAt: number;
  updatedAt?: number;
};

export type SpecialBankSource = {
  quizId: string;
  quizTitle: string;
  questions: QuizQuestionItem[];
};

export type SpecialBankAddResult = {
  added: SpecialBankItem[];
  duplicates: number;
};

export type SpecialBankCategory = "text" | "photo" | "audio" | "video";

const STRING_FIELDS = [
  "body",
  "answer",
  "musicArtist",
  "musicTitle",
  "bankQuestionId",
  "imageUrl",
  "audioUrl",
  "videoUrl",
  "mediaLabel",
  "hostNote",
] as const;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Normalizuje otázku rovnako ako pri ukladaní kvízu. Výsledok je nový objekt. */
export function normalizeSpecialBankQuestion(raw: unknown): QuizQuestionItem | null {
  if (!raw || typeof raw !== "object") return null;
  const input = { ...(raw as Record<string, unknown>) };
  for (const field of STRING_FIELDS) {
    if (typeof input[field] !== "string") delete input[field];
  }
  return normalizeQuestion(input as Partial<QuizQuestionItem>);
}

function snapshot(question: QuizQuestionItem, id: string): QuizQuestionItem {
  const body = isMusicBankId(question.bankQuestionId ?? "")
    ? ensureMusicQuestionBody("music", question.body)
    : question.body;
  return {
    ...question,
    id,
    roundNumber: 1,
    questionNumber: 1,
    order: undefined,
    body,
    bankQuestionId: undefined,
    options: question.options ? [...question.options] : undefined,
    matchRight: question.matchRight ? [...question.matchRight] : undefined,
    tags: question.tags ? [...question.tags] : undefined,
  };
}

export function normalizeSpecialBankItem(raw: unknown): SpecialBankItem | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = text(row.id);
  if (!isSpecialBankId(id) || !row.question || typeof row.question !== "object") return null;
  const question = normalizeSpecialBankQuestion({
    ...(row.question as object),
    id,
    roundNumber: 1,
    questionNumber: 1,
    bankQuestionId: undefined,
  });
  if (!question) return null;
  return {
    id,
    question: snapshot(question, id),
    sourceQuizId: text(row.sourceQuizId),
    sourceQuizTitle: text(row.sourceQuizTitle),
    sourceQuestionId: text(row.sourceQuestionId),
    sourceRound: optionalNumber(row.sourceRound),
    sourceNumber: optionalNumber(row.sourceNumber),
    sourceBankId: text(row.sourceBankId) || undefined,
    sourceContentKey: text(row.sourceContentKey) || specialBankContentKey(question),
    sourceBodyKey: text(row.sourceBodyKey) || undefined,
    sourceAnswerKey: text(row.sourceAnswerKey) || undefined,
    sourceMediaKey: text(row.sourceMediaKey) || undefined,
    createdAt: typeof row.createdAt === "number" ? row.createdAt : 0,
    updatedAt: optionalNumber(row.updatedAt),
  };
}

export function parseSpecialBankList(raw: unknown): SpecialBankItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeSpecialBankItem).filter((item): item is SpecialBankItem => item !== null);
}

const GENERIC_BODIES = new Set(
  [DEFAULT_MUSIC_QUESTION_BODY, "Napíš meno interpreta a názov skladby", DEFAULT_SOUND_QUESTION_BODY, DEFAULT_VIDEO_QUESTION_BODY].map(
    quizQuestionBodyKey
  )
);

function bodyKey(question: QuizQuestionItem): string {
  const body = isMusicBankId(question.bankQuestionId ?? "")
    ? ensureMusicQuestionBody("music", question.body)
    : question.body;
  return quizQuestionBodyKey(body);
}

function answerKey(question: QuizQuestionItem): string {
  if (question.isMatchQuestion) {
    const pairs = matchPairsFromQuiz(question.options ?? [], question.matchRight ?? [], question.answer);
    if (pairs.length) {
      return pairs.map((pair) => quizQuestionAnswerKey(`${pair.left}→${pair.right}`)).sort().join("|");
    }
  }
  const answer = question.answer.trim() || [question.musicArtist, question.musicTitle].filter(Boolean).join(" — ");
  return answer
    .split(/\n+/)
    .map(quizQuestionAnswerKey)
    .filter(Boolean)
    .sort()
    .join("|");
}

function mediaKey(question: QuizQuestionItem): string {
  return [question.imageUrl, question.audioUrl, question.videoUrl]
    .map((url) => resolveMediaSrc(url) ?? "")
    .filter(Boolean)
    .join("|");
}

/** Krátky odtlačok, aby sa text otázky neukladal dvakrát. */
function fingerprint(value: string): string {
  if (!value) return "";
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

export function specialBankContentKey(question: QuizQuestionItem): string {
  return fingerprint([bodyKey(question), answerKey(question), mediaKey(question)].join("\n"));
}

type Identity = { content: string; body: string; answer: string; media: string };

function identityOf(question: QuizQuestionItem): Identity {
  const body = bodyKey(question);
  return {
    content: specialBankContentKey(question),
    body: GENERIC_BODIES.has(body) ? "" : fingerprint(body),
    answer: fingerprint(answerKey(question)),
    media: fingerprint(mediaKey(question)),
  };
}

type IndexedItem = { item: SpecialBankItem; current: Identity };

const same = (a: string | undefined, b: string) => Boolean(a) && a === b;

function isDuplicate(entry: IndexedItem, quizId: string, question: QuizQuestionItem, identity: Identity): boolean {
  const { item, current } = entry;
  const bankId = question.bankQuestionId?.trim();
  if (bankId && (bankId === item.id || bankId === item.sourceBankId)) return true;
  if (identity.content === item.sourceContentKey || identity.content === current.content) return true;
  if (item.sourceQuizId !== quizId || item.sourceQuestionId !== question.id) return false;
  // Ten istý slot sa dá neskôr prepísať inou otázkou, preto musí sedieť aspoň časť obsahu.
  if (bankId && item.sourceBankId) return false;
  return (
    same(item.sourceBodyKey, identity.body) ||
    same(current.body, identity.body) ||
    same(item.sourceAnswerKey, identity.answer) ||
    same(current.answer, identity.answer) ||
    same(item.sourceMediaKey, identity.media) ||
    same(current.media, identity.media)
  );
}

/** Nájde kópiu otázky z kvízu v špeciálnej banke. */
export function createSpecialBankLookup(items: SpecialBankItem[]) {
  const byKey = new Map<string, IndexedItem[]>();
  const put = (key: string, entry: IndexedItem) => {
    const list = byKey.get(key);
    if (list) list.push(entry);
    else byKey.set(key, [entry]);
  };
  const add = (item: SpecialBankItem) => {
    const entry = { item, current: identityOf(item.question) };
    put(`id:${item.id}`, entry);
    if (item.sourceBankId) put(`id:${item.sourceBankId}`, entry);
    put(`c:${item.sourceContentKey}`, entry);
    put(`c:${entry.current.content}`, entry);
    put(`s:${item.sourceQuizId}/${item.sourceQuestionId}`, entry);
  };
  items.forEach(add);
  const find = (quizId: string, question: QuizQuestionItem): SpecialBankItem | undefined => {
    const identity = identityOf(question);
    const keys = [`c:${identity.content}`, `s:${quizId}/${question.id}`];
    if (question.bankQuestionId) keys.unshift(`id:${question.bankQuestionId.trim()}`);
    for (const key of keys) {
      const hit = byKey.get(key)?.find((entry) => isDuplicate(entry, quizId, question, identity));
      if (hit) return hit.item;
    }
    return undefined;
  };
  return { find, add };
}

export function addToSpecialBank(existing: SpecialBankItem[], sources: SpecialBankSource[]): SpecialBankAddResult {
  const lookup = createSpecialBankLookup(existing);
  const added: SpecialBankItem[] = [];
  let duplicates = 0;
  const now = Date.now();
  for (const source of sources) {
    for (const question of sortQuizQuestions(source.questions)) {
      if (!isQuizQuestionFilled(question)) continue;
      if (lookup.find(source.quizId, question)) {
        duplicates += 1;
        continue;
      }
      const id = `${SPECIAL_BANK_ID_PREFIX}${now.toString(36)}-${added.length.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const identity = identityOf(question);
      const bankId = question.bankQuestionId?.trim();
      const item: SpecialBankItem = {
        id,
        question: snapshot(question, id),
        sourceQuizId: source.quizId,
        sourceQuizTitle: source.quizTitle.trim(),
        sourceQuestionId: question.id,
        sourceRound: question.roundNumber,
        sourceNumber: displayQuestionNumber(question),
        sourceBankId: bankId && !isSpecialBankId(bankId) ? bankId : undefined,
        sourceContentKey: identity.content,
        sourceBodyKey: identity.body || undefined,
        sourceAnswerKey: identity.answer || undefined,
        sourceMediaKey: identity.media || undefined,
        createdAt: now,
      };
      lookup.add(item);
      added.push(item);
    }
  }
  return { added, duplicates };
}

/** Vloží kópiu do slotu. Pozícia v kvíze ostáva slotu, obsah je celý z banky. */
export function fillSlotFromSpecialBank(slot: QuizQuestionItem, item: SpecialBankItem): QuizQuestionItem {
  return {
    ...snapshot(item.question, slot.id),
    roundNumber: slot.roundNumber,
    questionNumber: slot.questionNumber,
    order: slot.order,
    bankQuestionId: item.id,
  };
}

export function insertSpecialBankItem(
  questions: QuizQuestionItem[],
  item: SpecialBankItem,
  targetId: string,
  round: number
): { questions: QuizQuestionItem[]; slotId: string } | null {
  let next = questions;
  let slotId = targetId;
  if (targetId === SPECIAL_BANK_APPEND) {
    const before = new Set(questions.map((q) => q.id));
    const inRound = questions.filter((q) => q.roundNumber === round);
    const contentCount = inRound.filter((q) => q.kind !== "music").length;
    // Keď kolo končí starou hudobnou ukážkou, nová otázka ide až za ňu.
    const last = sortQuizQuestions(inRound).pop();
    next =
      last?.kind === "music"
        ? insertQuestionAfter(questions, round, "music", inRound.length - contentCount)
        : insertQuestionAfter(questions, round, "normal", contentCount);
    slotId = next.find((q) => !before.has(q.id))?.id ?? "";
  }
  if (!next.some((q) => q.id === slotId)) return null;
  return {
    slotId,
    questions: next.map((q) => (q.id === slotId ? fillSlotFromSpecialBank(q, item) : q)),
  };
}

export function specialBankCategory(question: QuizQuestionItem): SpecialBankCategory {
  if (question.videoUrl?.trim() || question.kind === "video") return "video";
  if (question.audioUrl?.trim() || question.kind === "sound" || question.kind === "music") return "audio";
  return question.imageUrl?.trim() ? "photo" : "text";
}

export function isSpecialBankSong(question: QuizQuestionItem): boolean {
  if (specialBankCategory(question) !== "audio") return false;
  return (
    question.kind === "music" ||
    Boolean(parseMusicHostNote(question.hostNote ?? "")) ||
    Boolean(
      songFromAudioSample({
        answer: question.answer,
        label: question.mediaLabel,
        musicArtist: question.musicArtist,
        musicTitle: question.musicTitle,
      })
    )
  );
}

export function specialBankSampleLabel(question: QuizQuestionItem): string {
  const song = [question.musicArtist?.trim(), question.musicTitle?.trim()].filter(Boolean).join(" — ");
  return question.mediaLabel?.trim() || song || question.answer.trim();
}

export function specialBankAddMessage(result: { added: unknown[]; duplicates: number }, single = false): string {
  const added = result.added.length;
  if (single) {
    return added
      ? "Kópia je v špeciálnej banke. V tomto kvíze otázka ostala."
      : "Táto otázka už v špeciálnej banke je. Druhá kópia nepribudla.";
  }
  if (!added && !result.duplicates) return "Nie je čo skopírovať — kvíz nemá vyplnené otázky.";
  if (!added) return `Všetko už v špeciálnej banke je (${questionCountLabel(result.duplicates)}). Nič nové nepribudlo.`;
  const skipped = result.duplicates ? ` Preskočené, lebo tam už boli: ${result.duplicates}.` : "";
  return `Do špeciálnej banky pribudlo: ${questionCountLabel(added)}.${skipped} V pôvodnom kvíze sa nič nezmenilo.`;
}
