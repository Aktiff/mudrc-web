<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}

$body = tipy_read_json_body();
$email = (string) ($body["email"] ?? "");
$password = (string) ($body["password"] ?? "");

try {
  $user = tipy_login_user($email, $password);
  tipy_issue_session_for_user([
    "id" => $user["id"],
    "email" => $user["email"],
    "name" => $user["name"],
  ]);
  tipy_json([
    "ok" => true,
    "created" => false,
    "user" => $user,
    "me" => [
      "userId" => $user["id"],
      "email" => $user["email"],
      "name" => $user["name"],
      "entry" => null,
    ],
  ]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
