/**
 * Unit checks for moderator venue + quiz allowlist scoping.
 * Run: node scripts/check-moderator-quizzes.mjs
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const runner = path.join(root, "scripts/.run-moderator-quizzes-checks.ts");

fs.writeFileSync(
  runner,
  `
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { moderatorApiAllowed, moderatorPageAllowed } from "../src/lib/admin-auth";
import {
  getGrant,
  grantModeratorAccess,
  grantModeratorQuizAccess,
  listGrantedEventSlugs,
  listGrantedQuizIds,
  moderatorCanAccessEvent,
  moderatorCanAccessQuiz,
  moderatorCanEditSavedScores,
  moderatorCanViewSavedResult,
  revokeModeratorAccess,
  revokeModeratorQuizAccess,
  revokeQuizGrantsForDeletedQuiz,
  setModeratorPermissions,
} from "../src/lib/moderator-grants";

const localPath = path.join(process.cwd(), "src/data/moderator-grants.local.json");
const hadBackup = fs.existsSync(localPath);
const backupContent = hadBackup ? fs.readFileSync(localPath, "utf-8") : null;

async function run() {
  // Force local file store during test
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.VERCEL;

  if (fs.existsSync(localPath)) fs.unlinkSync(localPath);

  // 1. Default safe state: Simona has no venue and no quiz access
  assert.deepEqual(await listGrantedEventSlugs("Simona"), []);
  assert.deepEqual(await listGrantedQuizIds("Simona"), []);
  assert.equal(await moderatorCanAccessEvent("Simona", "novella-pizza"), false);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-1"), false);

  // 2. Legacy store format (grants only, no quizGrants field) -> loads cleanly with empty quiz allowlist
  const legacyTimestamp = "2026-11-19T12:00:00.000Z";
  fs.writeFileSync(
    localPath,
    JSON.stringify({
      grants: [
        {
          username: "Simona",
          eventSlug: "novella-pizza",
          grantedAt: legacyTimestamp,
          grantedBy: "owner",
        },
      ],
    }),
    "utf-8"
  );
  assert.deepEqual(await listGrantedEventSlugs("Simona"), ["novella-pizza"]);
  assert.deepEqual(await listGrantedQuizIds("Simona"), []);
  assert.equal(await moderatorCanAccessEvent("Simona", "novella-pizza"), true);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-1"), false);

  // 3. Granting quiz access does not drop venue grants, and revoking venue grant preserves quiz grants
  await grantModeratorQuizAccess({ username: "Simona", quizId: "quiz-a", grantedBy: "owner" });
  await grantModeratorQuizAccess({ username: "simona", quizId: "quiz-b", grantedBy: "owner" });
  assert.deepEqual(await listGrantedQuizIds("Simona"), ["quiz-a", "quiz-b"]);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-a"), true);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-c"), false);
  assert.deepEqual(await listGrantedEventSlugs("Simona"), ["novella-pizza"]);

  await revokeModeratorAccess("Simona", "novella-pizza");
  assert.deepEqual(await listGrantedEventSlugs("Simona"), []);
  assert.deepEqual(await listGrantedQuizIds("Simona"), ["quiz-a", "quiz-b"]);

  // 4. Re-grant with legacy timestamp, then setModeratorPermissions preserves grantedAt on unchanged grants
  fs.writeFileSync(
    localPath,
    JSON.stringify({
      grants: [
        {
          username: "Simona",
          eventSlug: "novella-pizza",
          grantedAt: legacyTimestamp,
          grantedBy: "owner",
        },
      ],
      quizGrants: [
        {
          username: "Simona",
          quizId: "quiz-a",
          grantedAt: legacyTimestamp,
          grantedBy: "owner",
        },
      ],
    }),
    "utf-8"
  );

  await setModeratorPermissions({
    username: "Simona",
    eventSlugs: ["novella-pizza", "alipub"],
    quizIds: ["quiz-a", "quiz-d"],
    grantedBy: "owner",
  });

  const novellaGrant = await getGrant("Simona", "novella-pizza");
  assert.equal(novellaGrant?.grantedAt, legacyTimestamp);
  assert.equal(
    await moderatorCanEditSavedScores("Simona", "novella-pizza", "Simona", "2026-11-20T18:00:00.000Z"),
    true
  );
  assert.deepEqual((await listGrantedEventSlugs("Simona")).sort(), ["alipub", "novella-pizza"]);
  assert.deepEqual((await listGrantedQuizIds("Simona")).sort(), ["quiz-a", "quiz-d"]);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-b"), false);

  // 5. Revoke single quiz and delete-quiz cleanup
  assert.equal(await revokeModeratorQuizAccess("Simona", "quiz-a"), true);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-a"), false);
  assert.equal(await moderatorCanAccessQuiz("Simona", "quiz-d"), true);

  await revokeQuizGrantsForDeletedQuiz("quiz-d");
  assert.deepEqual(await listGrantedQuizIds("Simona"), []);
  assert.deepEqual((await listGrantedEventSlugs("Simona")).sort(), ["alipub", "novella-pizza"]);

  // 6. Unknown moderator rejected
  await assert.rejects(
    () => grantModeratorQuizAccess({ username: "Neznamy", quizId: "quiz-a" }),
    /UNKNOWN_MODERATOR/
  );
  await assert.rejects(
    () => grantModeratorAccess({ username: "Neznamy", eventSlug: "novella-pizza" }),
    /UNKNOWN_MODERATOR/
  );

  // 7. Page & API guard rules
  assert.equal(moderatorPageAllowed("/admin/hotove-kvizy"), true);
  assert.equal(moderatorPageAllowed("/admin/hotove-kvizy/abc123/prehrat"), true);
  assert.equal(moderatorPageAllowed("/admin/hotove-kvizy/abc123"), false);
  assert.equal(moderatorPageAllowed("/admin/hotove-kvizy/banka"), false);
  assert.equal(moderatorPageAllowed("/admin/moderatori"), false);

  assert.equal(moderatorApiAllowed("/api/admin/quiz-library", "GET"), true);
  assert.equal(moderatorApiAllowed("/api/admin/quiz-library", "POST"), false);
  assert.equal(moderatorApiAllowed("/api/admin/quiz-library/abc123", "GET"), true);
  assert.equal(moderatorApiAllowed("/api/admin/quiz-library/abc123", "PUT"), false);
  assert.equal(moderatorApiAllowed("/api/admin/quiz-library/abc123", "DELETE"), false);
  assert.equal(moderatorApiAllowed("/api/admin/quiz-library/abc123/offline", "GET"), true);
  assert.equal(moderatorApiAllowed("/api/admin/quiz-library/abc123/backup", "GET"), false);
  assert.equal(moderatorApiAllowed("/api/admin/events/novella-pizza/kviz/30-11-2026", "GET"), true);
  assert.equal(moderatorApiAllowed("/api/admin/events/novella-pizza/kviz/30-11-2026/", "GET"), true);
  assert.equal(moderatorApiAllowed("/api/admin/events/novella-pizza/kviz/30-11-2026", "DELETE"), false);
  assert.equal(moderatorApiAllowed("/api/admin/moderators", "GET"), false);
  assert.equal(moderatorApiAllowed("/api/admin/moderators", "PUT"), false);

  // 8. Result detail visibility: granted venue + own save (savedBy-only); fail-closed otherwise
  await setModeratorPermissions({
    username: "Simona",
    eventSlugs: ["novella-pizza"],
    quizIds: ["quiz-granted"],
    grantedBy: "owner",
  });

  // Own saved result with granted quiz -> allowed
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "Simona",
      libraryQuizId: "quiz-granted",
    }),
    true
  );
  // Own saved result (case/whitespace normalized) even if library quiz grant was later revoked -> allowed
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "  simona  ",
      libraryQuizId: "quiz-revoked",
    }),
    true
  );
  // Own saved Canva result -> allowed
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "Simona",
      libraryQuizId: "__canvas__",
    }),
    true
  );
  // Granted library quiz saved by owner on granted venue -> denied (savedBy-only)
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "owner",
      libraryQuizId: "quiz-granted",
    }),
    false
  );
  // Granted library quiz saved by another moderator on granted venue -> denied
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "InyModerator",
      libraryQuizId: "quiz-granted",
    }),
    false
  );
  // Granted library quiz with missing savedBy on granted venue -> denied
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: undefined,
      libraryQuizId: "quiz-granted",
    }),
    false
  );
  // Ungranted library quiz saved by owner on granted venue -> denied (fail-closed)
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "owner",
      libraryQuizId: "quiz-ungranted",
    }),
    false
  );
  // Owner Canva result on granted venue -> denied (fail-closed)
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "novella-pizza", {
      savedBy: "owner",
      libraryQuizId: "__canvas__",
    }),
    false
  );
  // Ungranted venue -> denied even if savedBy matches or quiz is granted
  assert.equal(
    await moderatorCanViewSavedResult("Simona", "alipub", {
      savedBy: "Simona",
      libraryQuizId: "quiz-granted",
    }),
    false
  );

  console.log("All moderator quiz allowlist checks passed.");
}

run()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (hadBackup && backupContent !== null) {
      fs.writeFileSync(localPath, backupContent, "utf-8");
    } else if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  });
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
