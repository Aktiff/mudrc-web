/**
 * Unit checks for the special (recycling) question bank.
 * Run: node scripts/check-special-bank.mjs
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const runner = path.join(root, "scripts/.run-special-bank-checks.ts");

fs.writeFileSync(
  runner,
  `
import assert from "node:assert/strict";
import { DEFAULT_MUSIC_QUESTION_BODY, musicIdentityFromQuestionFields } from "../src/lib/music-bank";
import { soundIdentityFromQuestionFields } from "../src/lib/sound-bank";
import { videoIdentityFromQuestionFields } from "../src/lib/video-bank";
import { collectUsedBankQuestionIdsFromQuiz, collectUsedQuestionBodyKeys, normalizeLibraryQuiz, type QuizQuestionItem } from "../src/lib/quiz-library";
import { addToSpecialBank, insertSpecialBankItem, parseSpecialBankList, SPECIAL_BANK_APPEND, specialBankCategory } from "../src/lib/special-bank";

const q = (id: string, n: number, extra: Partial<QuizQuestionItem> = {}): QuizQuestionItem => ({
  id, roundNumber: 1, questionNumber: n, order: n - 1, kind: "normal", body: "", answer: "", imageDuringQuestion: false, ...extra,
});
const source = normalizeLibraryQuiz({ id: "old", title: "Starý", questions: [
  q("a", 1, { body: "Koľko je $\\\\frac{1}{2}$?", answer: "$0{,}5$", options: ["$0{,}5$", "1"], tags: ["matematika"], bankQuestionId: "custom-1" }),
  q("b", 2, { body: "Čo je na fotke?", answer: "Hrad", imageUrl: "https://x/i.jpg", imageBeforeQuestion: true }),
  q("c", 3, { kind: "sound", body: "Čí je to hlas?", answer: "ABBA — SOS", mediaLabel: "ABBA — SOS", audioUrl: "https://x/a.mp3", audioEdgeFade: true, bankQuestionId: "music-bank-1" }),
  q("d", 4, { kind: "music", body: DEFAULT_MUSIC_QUESTION_BODY, answer: "Queen — One Vision", audioUrl: "https://x/b.mp3" }),
  q("e", 5, { kind: "video", body: "Film?", answer: "Matrix", videoUrl: "https://x/v.mp4", videoDuringQuestion: true, videoQuestionSeconds: 12 }),
  q("f", 6),
] });
const before = JSON.stringify(source);
const from = (questions = source.questions, quizId = "old") => [{ quizId, quizTitle: "Starý", questions }];

const first = addToSpecialBank([], from());
assert.equal(first.added.length, 5);
assert.equal(JSON.stringify(source), before);
const bank = parseSpecialBankList(JSON.parse(JSON.stringify(first.added)));
assert.equal(bank.length, 5);
assert.equal(bank[0].question.body, source.questions[0].body);
assert.equal(bank[0].question.bankQuestionId, undefined);
assert.equal(bank[1].question.imageBeforeQuestion, true);
assert.equal(bank[2].question.body, DEFAULT_MUSIC_QUESTION_BODY);
assert.equal(bank[2].question.audioEdgeFade, true);
assert.equal(bank[4].question.videoQuestionSeconds, 12);
assert.deepEqual(bank.map((i) => specialBankCategory(i.question)), ["text", "photo", "audio", "audio", "video"]);

// Resending, also after editing the copy, keeps one copy.
const edited = bank.map((i) => ({ ...i, question: { ...i.question, body: "Iné", answer: "Iné" } }));
assert.deepEqual(addToSpecialBank(edited, from()), { added: [], duplicates: 5 });
// Same content from another quiz is a duplicate; a reused slot with new content is not.
assert.equal(addToSpecialBank(bank, from([q("z", 1, { body: "Čo je na fotke?", answer: "Hrad", imageUrl: "https://x/i.jpg" })], "other")).duplicates, 1);
assert.equal(addToSpecialBank(bank, from([q("b", 2, { body: "Hlavné mesto?", answer: "Paríž" })])).added.length, 1);

// Insert into a slot and append; the bank and ordinary tracking stay untouched.
const bankBefore = JSON.stringify(bank);
let target = [q("t1", 1, { tags: ["staré"], hostNote: "staré" })];
target = insertSpecialBankItem(target, bank[0], "t1", 1)!.questions;
for (const item of bank.slice(1)) target = insertSpecialBankItem(target, item, SPECIAL_BANK_APPEND, 1)!.questions;
target = insertSpecialBankItem(target, bank[0], SPECIAL_BANK_APPEND, 1)!.questions;
assert.equal(JSON.stringify(bank), bankBefore);
assert.equal(target[0].id, "t1");
assert.equal(target[0].hostNote, undefined);
assert.deepEqual(target.map((t) => t.bankQuestionId), [...bank.map((i) => i.id), bank[0].id]);
const saved = normalizeLibraryQuiz({ id: "new", title: "Nový", questions: target });
assert.equal(saved.questions[2].audioUrl, "https://x/a.mp3");
assert.deepEqual(collectUsedBankQuestionIdsFromQuiz(saved), []);
assert.deepEqual(collectUsedQuestionBodyKeys([saved]), []);
for (const t of saved.questions) {
  assert.equal(musicIdentityFromQuestionFields(t), null);
  assert.equal(soundIdentityFromQuestionFields(t), null);
  assert.equal(videoIdentityFromQuestionFields(t), null);
}
assert.equal(addToSpecialBank(bank, from(saved.questions, "new")).added.length, 0);

// Ordinary behaviour is unchanged.
assert.deepEqual(collectUsedBankQuestionIdsFromQuiz(source), ["custom-1", "music-bank-1"]);
assert.equal(collectUsedQuestionBodyKeys([source]).length, 1);
assert.ok(musicIdentityFromQuestionFields(source.questions[2]));
assert.ok(videoIdentityFromQuestionFields(source.questions[4]));
console.log("All special-bank checks passed.");
`,
  "utf8"
);

const result = spawnSync("npx", ["--yes", "tsx", runner], { cwd: root, encoding: "utf8", stdio: "inherit", env: process.env });
fs.unlinkSync(runner);
process.exit(result.status ?? 1);
