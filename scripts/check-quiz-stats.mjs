/**
 * Unit checks for admin headcounts: prefer latest saved quiz result over registrations.
 * Run: node scripts/check-quiz-stats.mjs
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const runner = path.join(root, "scripts/.run-quiz-stats-checks.ts");

fs.writeFileSync(
  runner,
  `
import assert from "node:assert/strict";
import type { QuizEvent } from "../src/lib/data";
import { mergePastResults } from "../src/lib/quiz-result-key";
import { eventHeadcountTotals, nextQuizRegistrationEstimate, quizStatFromResult } from "../src/lib/quiz-headcounts";

const baseEvent = (overrides: Partial<QuizEvent> = {}): QuizEvent => ({
  slug: "lili-cafe",
  venue: "Lili Cafe",
  city: "Oslany",
  address: "Namestie 1",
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
  ...overrides,
});

// 1. Saved result with per-team players is the source of truth (not registrations).
{
  const event = baseEvent({
    pastResults: [
      {
        id: "2026-11-20",
        date: "20.11.2026",
        winnerTeam: "A",
        points: 40,
        teams: [
          { teamName: "A", rounds: [10], total: 40, ligaPoints: 5, players: 5 },
          { teamName: "B", rounds: [8], total: 30, ligaPoints: 4, players: 3 },
        ],
        playerCount: 8,
      },
    ],
  });
  const regs = [
    {
      eventSlug: "lili-cafe",
      venue: "Lili Cafe",
      teamName: "OldReg",
      players: "20",
      quizDate: "20.11.2026",
    },
    {
      eventSlug: "lili-cafe",
      venue: "Lili Cafe",
      teamName: "Upcoming",
      players: "4",
      quizDate: "19.12.2026",
    },
  ];
  const totals = eventHeadcountTotals(event, regs);
  assert.equal(totals.teams, 3); // 2 from result + 1 upcoming reg
  assert.equal(totals.players, 12); // 8 from result + 4 from upcoming
  assert.equal(totals.earned, 48); // 8*4 + 4*4
  assert.equal(totals.fromResults, true);
  assert.equal(totals.fromRegistrations, true);
}

// 2. No result yet → fall back to registrations only.
{
  const event = baseEvent({ pastResults: [] });
  const totals = eventHeadcountTotals(event, [
    { eventSlug: "lili-cafe", venue: "Lili Cafe", teamName: "X", players: "6" },
    { eventSlug: "lili-cafe", venue: "Lili Cafe", teamName: "Y", players: "2" },
  ]);
  assert.equal(totals.teams, 2);
  assert.equal(totals.players, 8);
  assert.equal(totals.earned, 32);
  assert.equal(totals.fromResults, false);
  assert.equal(totals.fromRegistrations, true);
}

// 3. quizStatFromResult uses playerCount when team rows lack per-team players.
{
  const event = baseEvent();
  const row = quizStatFromResult(event, {
    id: "2026-11-13",
    date: "13.11.2026",
    winnerTeam: "Solo",
    points: 10,
    teams: [{ teamName: "Solo", rounds: [10], total: 10, ligaPoints: 5 }],
    playerCount: 7,
  });
  assert.equal(row.estimated, false);
  assert.equal(row.players, 7);
  assert.equal(row.earned, 28);
  assert.equal(row.teamCount, 1);
}

// 3b. Team count follows teams on the saved result, not registrations.
{
  const event = baseEvent({
    pastResults: [
      {
        id: "2026-11-20",
        date: "20.11.2026",
        winnerTeam: "A",
        points: 40,
        teams: [
          { teamName: "A", rounds: [10], total: 40, ligaPoints: 5, players: 5 },
          { teamName: "B", rounds: [8], total: 30, ligaPoints: 4, players: 3 },
          { teamName: "C", rounds: [4], total: 12, ligaPoints: 3, players: 4 },
        ],
        playerCount: 12,
      },
    ],
  });
  const row = quizStatFromResult(event, event.pastResults[0]);
  assert.equal(row.teamCount, 3);
  assert.equal(row.players, 12);
}

// 4. Editing/overwriting a result: merge keeps newer player counts.
{
  const older = {
    id: "2026-11-20",
    date: "20.11.2026",
    winnerTeam: "A",
    points: 40,
    teams: [
      { teamName: "A", rounds: [10], total: 40, ligaPoints: 5, players: 2 },
      { teamName: "B", rounds: [8], total: 30, ligaPoints: 4, players: 2 },
    ],
    playerCount: 4,
  };
  const newer = {
    id: "2026-11-20",
    date: "20.11.2026",
    winnerTeam: "A",
    points: 42,
    teams: [
      { teamName: "A", rounds: [12], total: 42, ligaPoints: 5, players: 6 },
      { teamName: "B", rounds: [9], total: 33, ligaPoints: 4, players: 5 },
    ],
    playerCount: 11,
  };
  const merged = mergePastResults([newer], [older]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].playerCount, 11);
  assert.equal(merged[0].teams?.[0].players, 6);
  assert.equal(merged[0].teams?.[1].players, 5);

  const event = baseEvent({ pastResults: merged });
  const totals = eventHeadcountTotals(event, [
    { eventSlug: "lili-cafe", venue: "Lili Cafe", teamName: "A", players: "99", quizDate: "20.11.2026" },
  ]);
  assert.equal(totals.players, 11);
  assert.equal(totals.earned, 44);
  assert.equal(totals.fromRegistrations, false);
}

// 5. Venue cards: next-quiz estimate uses only nearest upcoming registrations (not pastResults).
{
  const event = baseEvent({
    date: "19.12.2026",
    pastResults: [
      {
        id: "2026-11-20",
        date: "20.11.2026",
        winnerTeam: "A",
        points: 40,
        teams: [
          { teamName: "A", rounds: [10], total: 40, ligaPoints: 5, players: 5 },
          { teamName: "B", rounds: [8], total: 30, ligaPoints: 4, players: 3 },
        ],
        playerCount: 8,
      },
    ],
  });
  const next = nextQuizRegistrationEstimate(event, [
    {
      eventSlug: "lili-cafe",
      venue: "Lili Cafe",
      teamName: "OldReg",
      players: "20",
      quizDate: "20.11.2026",
    },
    {
      eventSlug: "lili-cafe",
      venue: "Lili Cafe",
      teamName: "UpcomingA",
      players: "4",
      quizDate: "19.12.2026",
    },
    {
      eventSlug: "lili-cafe",
      venue: "Lili Cafe",
      teamName: "UpcomingB",
      players: "3",
      // undated → nearest upcoming night
    },
  ]);
  assert.equal(next.teams, 2);
  assert.equal(next.players, 7);
  assert.equal(next.earned, 28); // 7*4
  assert.equal(next.date, "19.12.2026");
  assert.ok(next.title && next.title.includes("19.12.2026"));
}

console.log("All quiz-stats checks passed.");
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
