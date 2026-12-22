<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST" && ($_SERVER["REQUEST_METHOD"] ?? "") !== "PUT") {
  tipy_json(["error" => "POST or PUT"], 405);
}

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa."], 401);
}

$body = tipy_read_json_body();
$name = (string) ($body["name"] ?? $body["nickname"] ?? "");

try {
  $user = tipy_update_nickname($session["userId"], $name);
  tipy_json(["ok" => true, "user" => $user, "me" => array_merge($session, ["name" => $user["name"]])]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
