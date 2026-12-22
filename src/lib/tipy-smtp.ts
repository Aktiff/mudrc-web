/**
 * HostCreators SMTP for mudrc.sk family mail.
 * Defaults match WebAdmin domain mailbox pattern (ssl://smtp.hostcreators.sk:465).
 *
 * Required env (never commit values):
 * - TIPY_SMTP_USER / TIPY_SMTP_PASS — mailbox login
 * - TIPY_SMTP_FROM — From address (usually same as user)
 * Optional: TIPY_SMTP_HOST (default smtp.hostcreators.sk), TIPY_SMTP_PORT (465)
 */

import nodemailer from "nodemailer";

export type TipyMailMessage = {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
};

function stripEnvQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function tipySmtpConfig() {
  const host = stripEnvQuotes(process.env.TIPY_SMTP_HOST ?? "smtp.hostcreators.sk");
  const portRaw = stripEnvQuotes(process.env.TIPY_SMTP_PORT ?? "465");
  const port = Number(portRaw) || 465;
  const user = process.env.TIPY_SMTP_USER ? stripEnvQuotes(process.env.TIPY_SMTP_USER) : "";
  const pass = process.env.TIPY_SMTP_PASS ? stripEnvQuotes(process.env.TIPY_SMTP_PASS) : "";
  const fromRaw = process.env.TIPY_SMTP_FROM ? stripEnvQuotes(process.env.TIPY_SMTP_FROM) : user;
  const from = fromRaw.includes("<") ? fromRaw : fromRaw ? `Tipy Mudrc <${fromRaw}>` : "";
  return { host, port, user, pass, from, secure: port === 465 };
}

export function tipySmtpConfigured(): boolean {
  const c = tipySmtpConfig();
  return !!(c.host && c.user && c.pass && c.from);
}

export function getTipySmtpDiagnostics() {
  const c = tipySmtpConfig();
  return {
    configured: tipySmtpConfigured(),
    host: c.host,
    port: c.port,
    secure: c.secure,
    userSet: !!c.user,
    passSet: !!c.pass,
    from: c.from || null,
  };
}

/**
 * Send via HostCreators SMTP. Returns skipped when secrets are missing (scaffold-safe).
 */
export async function smtpSend(
  message: TipyMailMessage
): Promise<{ ok: boolean; skipped?: boolean; error?: string; messageId?: string }> {
  const c = tipySmtpConfig();
  if (!c.user || !c.pass || !c.from) {
    console.warn("[tipy-smtp] missing TIPY_SMTP_USER / TIPY_SMTP_PASS / TIPY_SMTP_FROM — skip send");
    return {
      ok: false,
      skipped: true,
      error: "SMTP nie je nakonfigurované (TIPY_SMTP_USER / TIPY_SMTP_PASS / TIPY_SMTP_FROM).",
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: c.host,
      port: c.port,
      secure: c.secure,
      auth: { user: c.user, pass: c.pass },
    });

    const info = await transporter.sendMail({
      from: c.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });

    return { ok: true, messageId: info.messageId };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "SMTP send failed";
    console.error("[tipy-smtp]", msg);
    return { ok: false, error: msg };
  }
}
