<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (!tipy_google_configured()) {
  if (tipy_allow_dev_login()) {
    header("Location: /?devLogin=1");
    exit;
  }
  header("Location: /?authError=" . rawurlencode("Google OAuth nie je nastavené (tipy-config.php). Tipovačka je bez Google nedostupná."));
  exit;
}

$state = bin2hex(random_bytes(16));
tipy_set_cookie(TIPY_OAUTH_STATE_COOKIE, $state, 900);
header("Location: " . tipy_google_auth_url($state));
exit;
