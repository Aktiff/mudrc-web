/**
 * Regression checks for classic registration upsert / dedupe / stale-write recovery.
 * Run: node scripts/check-registration-upsert.mjs
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const runner = path.join(root, "scripts/.run-registration-upsert-checks.ts");

fs.writeFileSync(
  runner,
  `
import assert from "node:assert/strict";
import {
  applyRegistrationUpsert,
  dedupeRegistrationsPreferNewest,
  recoverRegistrationAfterStaleWrite,
  registrationUpsertVisible,
  sameRegistrationSlot,
} from "../src/lib/registration-utils";

type Reg = {
  id: string;
  eventSlug?: string;
  venue?: string;
  teamName: string;
  players?: string;
  phone?: string;
  quizDate?: string;
  createdAt?: string;
};

const base = (overrides: Partial<Reg> & Pick<Reg, "id">): Reg => ({
  teamName: "Novella Test Tím",
  eventSlug: "novella-pizza",
  venue: "Novella Pizza",
  players: "4",
  phone: "+421900000001",
  quizDate: "17.12.2026",
  createdAt: "1. 12. 2026, 10:00:00",
  ...overrides,
});

// 1. Same team + venue + term overwrites (keeps prior id)
{
  const existing = base({ id: "old", players: "3", createdAt: "1. 12. 2026, 9:00:00" });
  const incoming = base({ id: "new", players: "6", createdAt: "3. 12. 2026, 21:00:00" });
  const other = base({ id: "other", teamName: "Iný tím", players: "2" });
  const applied = applyRegistrationUpsert([existing, other], incoming, "17.12.2026");
  assert.equal(applied.replaced, true);
  assert.deepEqual(applied.removedIds, []);
  assert.equal(applied.registration.id, "old");
  assert.equal(applied.registration.players, "6");
  assert.equal(applied.registrations.length, 2);
  assert.ok(applied.registrations.some((row) => row.id === "other"));
  assert.ok(registrationUpsertVisible(applied.registrations, applied.registration, "17.12.2026"));
}

// 2. Different quiz dates stay separate (multi-term)
{
  const a = base({ id: "a", quizDate: "03.12.2026" });
  const b = base({ id: "b", quizDate: "17.12.2026", players: "5" });
  assert.equal(sameRegistrationSlot(a, b, "17.12.2026"), false);
  const applied = applyRegistrationUpsert([a], b, "17.12.2026");
  assert.equal(applied.replaced, false);
  assert.equal(applied.registrations.length, 2);
}

// 3. Dedupe collapses true duplicates, newest wins
{
  const older = base({ id: "1", players: "2", createdAt: "1. 12. 2026, 8:00:00" });
  const newer = base({ id: "2", players: "8", createdAt: "3. 12. 2026, 20:00:00" });
  const { kept, removedIds } = dedupeRegistrationsPreferNewest([older, newer], "17.12.2026");
  assert.deepEqual(removedIds, ["1"]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].id, "2");
  assert.equal(kept[0].players, "8");
}

// 4. Stale overwrite recovery: concurrent snapshot lost the new team — re-apply restores it
{
  const stable = base({ id: "keep", teamName: "Jeseter", players: "5" });
  const missing = base({
    id: "lost",
    teamName: "Zmiznutý tím",
    players: "4",
    phone: "+421911111111",
    createdAt: "3. 12. 2026, 22:00:00",
  });
  // Admin GET (or another writer) persisted an older snapshot without \`missing\`.
  const staleLatest = [stable];
  const recovered = recoverRegistrationAfterStaleWrite(staleLatest, missing, "17.12.2026");
  assert.equal(recovered.length, 2);
  assert.ok(registrationUpsertVisible(recovered, missing, "17.12.2026"));
  assert.ok(recovered.some((row) => row.id === "keep"));
}

// 5. Case/whitespace-insensitive team name still overwrites
{
  const existing = base({ id: "x", teamName: "Tipos Bingo", players: "3" });
  const incoming = base({ id: "y", teamName: "  tipos   bingo ", players: "7" });
  assert.equal(sameRegistrationSlot(existing, incoming, "17.12.2026"), true);
  const applied = applyRegistrationUpsert([existing], incoming, "17.12.2026");
  assert.equal(applied.registration.id, "x");
  assert.equal(applied.registration.players, "7");
  assert.equal(applied.registrations.length, 1);
}

// 6. Visibility fails when the row was dropped (the Novella failure mode)
{
  const expected = base({ id: "gone", teamName: "Nový tím" });
  assert.equal(registrationUpsertVisible([base({ id: "other", teamName: "Iný" })], expected, "17.12.2026"), false);
}

console.log("All registration-upsert checks passed.");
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
