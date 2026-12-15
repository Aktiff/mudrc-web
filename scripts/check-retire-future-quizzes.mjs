/**
 * Checks for retiring special/next-quiz terms and consolidating same-day registrations.
 * Run: node scripts/check-retire-future-quizzes.mjs
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const runner = path.join(root, "scripts/.run-retire-future-quizzes-checks.ts");

fs.writeFileSync(
  runner,
  `
import assert from "node:assert/strict";
import {
  adminNoteFromFutureQuizzes,
  consolidateRegistrationsOntoActiveTerm,
  retireFutureQuizzesInMemory,
} from "../src/lib/retire-future-quizzes";
import { groupRegistrationsByTerm, publicQuizCards, registrationTermChoices } from "../src/lib/future-quizzes";

const event = {
  slug: "novella-pizza",
  venue: "Novella Pizza",
  city: "Prievidza",
  address: "Hlavna 1",
  date: "19.12.2026",
  time: "19:00",
  entryFee: 4,
  maxPlayers: 8,
  minPlayers: 2,
  rounds: 4,
  questions: 55,
  durationMinutes: 120,
  active: true,
  leagueTable: [],
  pastResults: [],
  futureQuizzes: [
    { id: "2026-12-19", date: "19.12.2026", time: "19:00", quizType: "Filmový kvíz" },
    { id: "2027-01-15", date: "15.01.2027", time: "19:00", quizType: "Filmový kvíz" },
  ],
};

// 1. Public listing: one card, no special termQuery
{
  const cards = publicQuizCards([event as never]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].listingKey, "novella-pizza");
  assert.equal(cards[0].termQuery, undefined);
}

// 2. Admin registration choices: single active term
{
  const choices = registrationTermChoices(event);
  assert.equal(choices.length, 1);
  assert.equal(choices[0].date, "19.12.2026");
}

// 3. Same-day classic + special registrations consolidate onto event.date
{
  const regs = [
    {
      id: "a",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "Alpha",
      quizDate: "19.12.2026",
      createdAt: "1. 12. 2026, 10:00:00",
    },
    {
      id: "b",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "Beta",
      // same calendar day as active term (classic vs special leftover)
      quizDate: "19.12.2026",
      createdAt: "1. 12. 2026, 11:00:00",
    },
    {
      id: "c",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "Gamma",
      quizDate: "15.01.2027",
      createdAt: "1. 12. 2026, 12:00:00",
    },
  ];
  const consolidated = consolidateRegistrationsOntoActiveTerm(regs, event);
  assert.equal(consolidated.movedIds.length, 0);
  const groups = groupRegistrationsByTerm(consolidated.registrations, {
    date: event.date,
    quizType: "Všeobecný kvíz",
  });
  assert.equal(groups[0].registrations.length, 2);
  assert.equal(groups.slice(1).reduce((n, g) => n + g.registrations.length, 0), 1);
}

// 4. Duplicate same team on classic + special same day → keep newest
{
  const regs = [
    {
      id: "old",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "Novella Test",
      quizDate: "",
      players: "3",
      createdAt: "1. 12. 2026, 9:00:00",
    },
    {
      id: "new",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "Novella Test",
      quizDate: "19.12.2026",
      players: "6",
      createdAt: "3. 12. 2026, 21:00:00",
    },
  ];
  const consolidated = consolidateRegistrationsOntoActiveTerm(regs, event);
  assert.deepEqual(consolidated.removedDuplicateIds, ["old"]);
  assert.equal(consolidated.registrations.length, 1);
  assert.equal(consolidated.registrations[0].id, "new");
  assert.equal(consolidated.registrations[0].players, "6");
}

// 5. Full retire: clear extras, seed note, keep other-date regs
{
  const regs = [
    {
      id: "1",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "A",
      quizDate: "19.12.2026",
    },
    {
      id: "2",
      eventSlug: "novella-pizza",
      venue: "Novella Pizza",
      teamName: "B",
      quizDate: "15.01.2027",
    },
  ];
  const retired = retireFutureQuizzesInMemory([event as never], regs);
  assert.equal(retired.events[0].futureQuizzes, undefined);
  assert.ok((retired.events[0].adminNote ?? "").includes("Filmový kvíz"));
  assert.equal(retired.registrations.length, 2);
  const note = adminNoteFromFutureQuizzes(event.futureQuizzes as never);
  assert.ok(note.includes("15") && note.includes("2027"));
}

console.log("All retire-future-quizzes checks passed.");
`,
  "utf8"
);

const result = spawnSync("npx", ["--yes", "tsx", runner], {
  cwd: root,
  encoding: "utf8",
  stdio: "inherit",
  env: process.env,
});

fs.unlinkSync(runner);
process.exit(result.status ?? 1);
