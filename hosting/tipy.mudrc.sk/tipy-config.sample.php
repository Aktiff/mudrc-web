<?php
/**
 * Copy to tipy-config.php on HostCreators via FTP — never commit real secrets.
 * Auth is simple name + email (no Google, no mailbox verification).
 */
return [
  "session_secret" => "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  "cron_secret" => "VYGENERUJ_CRON_SECRET",
  /** Simulate-death UI/API — keep false in production. */
  "allow_dev_tools" => false,
  "public_base" => "https://tipy.mudrc.sk",
  "pick_count" => 3,
];
