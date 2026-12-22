<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa."], 401);
}
if (!tipy_is_admin($session)) {
  tipy_json(["error" => "Len admin."], 403);
}

$body = tipy_read_json_body();
$userId = trim((string) ($body["userId"] ?? ""));
$delta = (int) ($body["delta"] ?? 0);
if ($userId === "") {
  tipy_json(["error" => "Chýba userId."], 400);
}
if ($delta === 0) {
  tipy_json(["error" => "Delta musí byť nenulová."], 400);
}
if ($delta > 1000 || $delta < -1000) {
  tipy_json(["error" => "Delta mimo rozsah ±1000."], 400);
}

try {
  $user = null;
  tipy_with_store_lock(static function (array $store) use ($userId, $delta, &$user) {
    $store = tipy_adjust_credits($store, $userId, $delta);
    $idx = tipy_find_user_index($store, $userId);
    $user = tipy_public_user($store["users"][$idx]);
    return $store;
  });
  tipy_json(["ok" => true, "user" => $user]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
