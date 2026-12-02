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
$defaultTo = "valachlubo@gmail.com";
$to = strtolower(trim((string) ($body["to"] ?? $defaultTo)));
if (!tipy_valid_email($to)) {
  tipy_json(["error" => "Neplatný e-mail."], 400);
}

$diag = tipy_smtp_diagnostics();
if (!tipy_smtp_configured()) {
  tipy_json([
    "ok" => false,
    "blocker" => true,
    "error" => "SMTP heslo chýba v mail-config.php (HostCreators). username/from sú OK, password treba doplniť cez FTP (WebAdmin → E-maily → Prístupové údaje).",
    "smtp" => $diag,
    "to" => $to,
  ], 503);
}

$when = gmdate("c");
$subject = "Tipovačka — test vyhodnotenia (SMTP)";
$text = "Ahoj Ľuboš,\n\n"
  . "Toto je testovací e-mail vyhodnotenia tipovačky tipy.mudrc.sk.\n"
  . "Ak ti dorazil, HostCreators SMTP (smtp.hostcreators.sk:465) funguje.\n\n"
  . "Odoslané: {$when}\n"
  . "Admin: " . ($session["email"] ?? "?") . "\n\n"
  . "— tipy.mudrc.sk\n";
$html = "<p>Testovací e-mail <strong>vyhodnotenia tipovačky</strong>.</p>"
  . "<p>HostCreators SMTP <code>smtp.hostcreators.sk:465</code> funguje.</p>"
  . "<p>Odoslané: {$when}</p>";

$res = tipy_smtp_send($to, $subject, $text, $html);
tipy_json([
  "ok" => !empty($res["ok"]),
  "to" => $to,
  "smtp" => $diag,
  "result" => $res,
]);
