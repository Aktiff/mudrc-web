import type { TipyCelebrity, TipyStore, TipyUser } from "@/lib/tipy-domain";
import { smtpSend, tipySmtpConfigured } from "@/lib/tipy-smtp";
import { markAnnouncementSent } from "@/lib/tipy-storage";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function winnersLabel(users: TipyUser[]): string {
  if (!users.length) return "nikto (?)";
  if (users.length === 1) return users[0].name || users[0].email;
  return users.map((u) => u.name || u.email).join(", ");
}

export function buildWinnerAnnouncement(store: TipyStore): {
  subject: string;
  text: string;
  html: string;
  winners: TipyUser[];
  celebrity: TipyCelebrity | null;
} | null {
  if (store.contest.status !== "settled" || !store.contest.winnerCelebrityId) return null;
  const celebrity =
    store.celebrities.find((c) => c.id === store.contest.winnerCelebrityId) ?? null;
  const winners = store.users.filter((u) => store.contest.winnerUserIds.includes(u.id));
  const celebName = celebrity?.name ?? "neznáma celebrita";
  const death = celebrity?.deathDate ?? "neznámy dátum";
  const who = winnersLabel(winners);

  const subject = `Tipovačka: vyhráva ${who} — ${celebName}`;
  const text = [
    "Ahoj,",
    "",
    "Wikipedia/Wikidata hlási úmrtie celebrity z našej tipovačky.",
    "",
    `Celebrita: ${celebName}`,
    `Dátum úmrtia: ${death}`,
    `Vyhráva fľašu ginu: ${who}`,
    "",
    "Gratulácia / sústrasť — podľa nálady.",
    "",
    "— tipy.mudrc.sk",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="sk">
<body style="font-family:Arial,sans-serif;line-height:1.5;color:#141414;background:#f5f5f5;padding:24px;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #d8d8d4;border-radius:12px;padding:24px;">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a6400;">tipy.mudrc.sk</p>
    <h1 style="margin:0 0 16px;font-size:28px;">Fľaša ginu má majiteľa</h1>
    <p>Medzi zamknutými tipmi zomrela ako prvá <strong>${escapeHtml(celebName)}</strong>
      (${escapeHtml(death)}).</p>
    <p style="font-size:18px;"><strong>Vyhráva: ${escapeHtml(who)}</strong></p>
    <p style="color:#606060;font-size:13px;margin-top:24px;">Automatická správa tipovačky — HostCreators SMTP.</p>
  </div>
</body>
</html>`;

  return { subject, text, html, winners, celebrity };
}

/**
 * Email everyone in the contest when a winner is settled.
 * Idempotent via contest.announcementSentAt.
 */
export async function sendWinnerAnnouncementIfNeeded(
  store: TipyStore
): Promise<{
  attempted: boolean;
  sent: number;
  skipped?: boolean;
  error?: string;
  alreadySent?: boolean;
}> {
  if (store.contest.status !== "settled") {
    return { attempted: false, sent: 0 };
  }
  if (store.contest.announcementSentAt) {
    return { attempted: false, sent: 0, alreadySent: true };
  }

  const content = buildWinnerAnnouncement(store);
  if (!content) return { attempted: false, sent: 0, error: "Chýba winner payload" };

  if (!tipySmtpConfigured()) {
    console.warn("[tipy-email] SMTP not configured — announcement deferred");
    return {
      attempted: true,
      sent: 0,
      skipped: true,
      error: "SMTP nie je nakonfigurované",
    };
  }

  const recipients = store.users.map((u) => u.email).filter(Boolean);
  if (!recipients.length) {
    return { attempted: true, sent: 0, error: "Žiadni príjemcovia" };
  }

  let sent = 0;
  const errors: string[] = [];
  for (const to of recipients) {
    const result = await smtpSend({
      to,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
    if (result.ok) sent += 1;
    else if (result.error) errors.push(`${to}: ${result.error}`);
  }

  if (sent > 0) {
    await markAnnouncementSent();
  }

  return {
    attempted: true,
    sent,
    error: errors.length ? errors.slice(0, 3).join("; ") : undefined,
  };
}
