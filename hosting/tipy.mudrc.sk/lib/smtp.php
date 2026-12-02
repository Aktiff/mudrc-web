<?php
declare(strict_types=1);

/**
 * Minimal SSL SMTP client for HostCreators (smtp.hostcreators.sk:465).
 * Prefer this over PHP mail() / FormSubmit.
 */

function tipy_smtp_configured(): bool {
  $c = tipy_load_mail_config();
  return trim((string) ($c["username"] ?? "")) !== ""
    && trim((string) ($c["password"] ?? "")) !== ""
    && trim((string) ($c["password"] ?? "")) !== "HESLO_SCHRANKY"
    && trim((string) ($c["from"] ?? $c["username"] ?? "")) !== "";
}

function tipy_smtp_diagnostics(): array {
  $c = tipy_load_mail_config();
  return [
    "configured" => tipy_smtp_configured(),
    "host" => $c["host"] ?? "smtp.hostcreators.sk",
    "port" => (int) ($c["port"] ?? 465),
    "secure" => (bool) ($c["secure"] ?? true),
    "userSet" => trim((string) ($c["username"] ?? "")) !== "",
    "passSet" => tipy_smtp_configured(),
    "from" => $c["from"] ?? null,
  ];
}

function tipy_smtp_extract_email(string $from): string {
  if (preg_match('/<([^>]+)>/', $from, $m)) {
    return trim($m[1]);
  }
  return trim($from);
}

function tipy_smtp_expect($fp, string $prefix): void {
  $line = "";
  while (($chunk = fgets($fp, 515)) !== false) {
    $line .= $chunk;
    if (isset($chunk[3]) && $chunk[3] === " ") {
      break;
    }
  }
  if (strpos($line, $prefix) !== 0) {
    throw new RuntimeException("SMTP unexpected reply: " . trim($line));
  }
}

function tipy_smtp_cmd($fp, string $cmd, string $expect): void {
  fwrite($fp, $cmd . "\r\n");
  tipy_smtp_expect($fp, $expect);
}

/**
 * @return array{ok:bool, skipped?:bool, error?:string}
 */
function tipy_smtp_send(string $to, string $subject, string $text, ?string $html = null): array {
  if (!tipy_smtp_configured()) {
    return [
      "ok" => false,
      "skipped" => true,
      "error" => "SMTP nie je nakonfigurované (mail-config.php).",
    ];
  }

  $c = tipy_load_mail_config();
  $host = (string) ($c["host"] ?? "smtp.hostcreators.sk");
  $port = (int) ($c["port"] ?? 465);
  $user = (string) $c["username"];
  $pass = (string) $c["password"];
  $fromHeader = (string) ($c["from"] ?? $user);
  if (strpos($fromHeader, "<") === false) {
    $fromHeader = "Tipy Mudrc <{$fromHeader}>";
  }
  $fromEmail = tipy_smtp_extract_email($fromHeader);

  $boundary = "b_" . bin2hex(random_bytes(8));
  $headers = [
    "From: " . $fromHeader,
    "To: " . $to,
    "Subject: =?UTF-8?B?" . base64_encode($subject) . "?=",
    "MIME-Version: 1.0",
    "Content-Type: multipart/alternative; boundary=\"{$boundary}\"",
  ];
  $body = "--{$boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n{$text}\r\n";
  if ($html) {
    $body .= "--{$boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n{$html}\r\n";
  }
  $body .= "--{$boundary}--\r\n";
  $data = implode("\r\n", $headers) . "\r\n\r\n" . $body;

  try {
    $fp = stream_socket_client(
      "ssl://{$host}:{$port}",
      $errno,
      $errstr,
      30,
      STREAM_CLIENT_CONNECT
    );
    if (!$fp) {
      throw new RuntimeException("SMTP connect failed: {$errstr} ({$errno})");
    }
    stream_set_timeout($fp, 30);
    tipy_smtp_expect($fp, "220");
    tipy_smtp_cmd($fp, "EHLO tipy.mudrc.sk", "250");
    tipy_smtp_cmd($fp, "AUTH LOGIN", "334");
    tipy_smtp_cmd($fp, base64_encode($user), "334");
    tipy_smtp_cmd($fp, base64_encode($pass), "235");
    tipy_smtp_cmd($fp, "MAIL FROM:<{$fromEmail}>", "250");
    tipy_smtp_cmd($fp, "RCPT TO:<{$to}>", "250");
    tipy_smtp_cmd($fp, "DATA", "354");
    fwrite($fp, $data . "\r\n.\r\n");
    tipy_smtp_expect($fp, "250");
    tipy_smtp_cmd($fp, "QUIT", "221");
    fclose($fp);
    return ["ok" => true];
  } catch (Throwable $e) {
    return ["ok" => false, "error" => $e->getMessage()];
  }
}
