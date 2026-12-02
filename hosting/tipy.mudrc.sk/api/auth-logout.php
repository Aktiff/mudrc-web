<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}
tipy_clear_cookie(TIPY_SESSION_COOKIE);
tipy_clear_cookie(TIPY_OAUTH_STATE_COOKIE);
tipy_json(["ok" => true]);
