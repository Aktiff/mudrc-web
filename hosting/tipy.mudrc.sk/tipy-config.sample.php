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
 * Bez google_client_id + google_client_secret je tipovačka nedostupná.
 */
return [
  "google_client_id" => "",
  "google_client_secret" => "",
  "session_secret" => "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  "cron_secret" => "VYGENERUJ_CRON_SECRET",
  /** Local/dev only — never true in production. */
  "allow_dev_login" => false,
  /** Simulate-death UI/API — keep false in production. */
  "allow_dev_tools" => false,
  "public_base" => "https://tipy.mudrc.sk",
  "pick_count" => 3,
];
