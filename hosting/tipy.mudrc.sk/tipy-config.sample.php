<?php
/**
 * Copy to tipy-config.php on HostCreators via FTP — never commit real secrets.
 *
 * Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client (Web):
 *   Authorized redirect URI (povinné):
 *     https://tipy.mudrc.sk/api/auth-callback.php
 *   Authorized JavaScript origins (odporúčané):
 *     https://tipy.mudrc.sk
 *
 * Admin (Ľuboš): pridaj svoj Google e-mail do admin_emails — potom vidíš
 * Admin panel (kredity +/−, kurzy tipov).
 *
 * Bez google_client_id + google_client_secret je tipovačka nedostupná.
 */
return [
  "google_client_id" => "",
  "google_client_secret" => "",
  "session_secret" => "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  "cron_secret" => "VYGENERUJ_CRON_SECRET",
  /** Google e-maily adminov (Ľuboš). Normalizované lowercase. */
  "admin_emails" => [
    // "lubos@example.com",
  ],
  /** Kredity pre nového používateľa (a migrácia ak v store chýbajú). */
  "starting_credits" => 10,
  /** Predvolené kurzy Tip 1 / Tip 2 / Tip 3 (admin môže zmeniť v UI). */
  "default_odds" => [2.0, 3.5, 5.0],
  /** Predvolená stávka kreditov pri zamknutí tipov. */
  "lock_stake" => 3,
  /** Local/dev only — never true in production. */
  "allow_dev_login" => false,
  /** Simulate-death UI/API — keep false in production. */
  "allow_dev_tools" => false,
  "public_base" => "https://tipy.mudrc.sk",
  "pick_count" => 3,
];
