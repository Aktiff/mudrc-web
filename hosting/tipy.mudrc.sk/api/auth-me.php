<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

tipy_json([
  "user" => tipy_current_session(),
  "auth" => tipy_auth_diagnostics(),
  "smtp" => tipy_smtp_diagnostics(),
  "hosting" => "hostcreators",
]);
