<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}

$body = tipy_read_json_body();
$name = (string) ($body["name"] ?? "");
$email = (string) ($body["email"] ?? "");

try {
  $user = tipy_upsert_user_by_name($name, $email);
  $token = tipy_create_session_token([
    "userId" => $user["id"],
    "email" => $user["email"],
    "name" => $user["name"],
  ]);
  tipy_set_cookie(TIPY_SESSION_COOKIE, $token, TIPY_SESSION_MAX_AGE);
  tipy_json(["ok" => true, "user" => $user]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
