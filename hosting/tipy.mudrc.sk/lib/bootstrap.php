<?php
declare(strict_types=1);

header("X-Content-Type-Options: nosniff");

$TIPY_ROOT = dirname(__DIR__);
$TIPY_DATA = $TIPY_ROOT . "/data";

function tipy_load_config(): array {
  global $TIPY_ROOT;
  $path = $TIPY_ROOT . "/tipy-config.php";
  if (!is_file($path)) {
    $path = $TIPY_ROOT . "/tipy-config.sample.php";
  }
  $cfg = require $path;
  return is_array($cfg) ? $cfg : [];
}

function tipy_load_mail_config(): array {
  global $TIPY_ROOT;
  $path = $TIPY_ROOT . "/mail-config.php";
  if (!is_file($path)) {
    $path = $TIPY_ROOT . "/mail-config.sample.php";
  }
  $cfg = require $path;
  return is_array($cfg) ? $cfg : [];
}

function tipy_json(array $payload, int $status = 200): void {
  http_response_code($status);
  header("Content-Type: application/json; charset=utf-8");
  header("Cache-Control: private, no-store, max-age=0, must-revalidate");
  echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function tipy_read_json_body(): array {
  $raw = file_get_contents("php://input");
  if ($raw === false || $raw === "") {
    return [];
  }
  $data = json_decode($raw, true);
  return is_array($data) ? $data : [];
}

function tipy_b64url_encode(string $bin): string {
  return rtrim(strtr(base64_encode($bin), "+/", "-_"), "=");
}

function tipy_b64url_decode(string $text): string {
  $pad = 4 - (strlen($text) % 4);
  if ($pad < 4) {
    $text .= str_repeat("=", $pad);
  }
  $out = base64_decode(strtr($text, "-_", "+/"), true);
  return $out === false ? "" : $out;
}

function tipy_http_default_ua(): string {
  return "mudrc-tipy/0.2 (https://tipy.mudrc.sk; tipy@mudrc.sk)";
}

function tipy_http_get_json(string $url, array $headers = [], int $timeout = 12): array {
  $headerLines = array_merge(["Accept: application/json"], $headers);
  if (function_exists("curl_init")) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_HTTPHEADER => $headerLines,
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => $timeout,
      CURLOPT_CONNECTTIMEOUT => 4,
      CURLOPT_USERAGENT => tipy_http_default_ua(),
      CURLOPT_ENCODING => "",
    ]);
    $raw = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
  } else {
    $ctx = stream_context_create([
      "http" => [
        "method" => "GET",
        "header" => implode("\r\n", $headerLines) . "\r\n",
        "timeout" => $timeout,
        "ignore_errors" => true,
      ],
    ]);
    $raw = file_get_contents($url, false, $ctx);
    $code = 0;
  }
  $data = json_decode((string) $raw, true);
  return ["code" => $code, "data" => is_array($data) ? $data : []];
}

/**
 * Parallel GET JSON. $keyedUrls = [key => url]. Returns [key => ['code'=>int,'data'=>array]].
 */
function tipy_http_get_json_multi(array $keyedUrls, array $headers = [], int $timeout = 10): array {
  $out = [];
  if (!$keyedUrls) {
    return $out;
  }
  $headerLines = array_merge(["Accept: application/json"], $headers);
  if (!function_exists("curl_multi_init")) {
    foreach ($keyedUrls as $key => $url) {
      $out[$key] = tipy_http_get_json((string) $url, $headers, $timeout);
    }
    return $out;
  }
  $mh = curl_multi_init();
  $handles = [];
  foreach ($keyedUrls as $key => $url) {
    $ch = curl_init((string) $url);
    curl_setopt_array($ch, [
      CURLOPT_HTTPHEADER => $headerLines,
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => $timeout,
      CURLOPT_CONNECTTIMEOUT => 4,
      CURLOPT_USERAGENT => tipy_http_default_ua(),
      CURLOPT_ENCODING => "",
    ]);
    curl_multi_add_handle($mh, $ch);
    $handles[$key] = $ch;
  }
  $running = null;
  do {
    $status = curl_multi_exec($mh, $running);
    if ($running) {
      curl_multi_select($mh, 0.5);
    }
  } while ($running && $status === CURLM_OK);

  foreach ($handles as $key => $ch) {
    $raw = curl_multi_getcontent($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $data = json_decode((string) $raw, true);
    $out[$key] = ["code" => $code, "data" => is_array($data) ? $data : []];
    curl_multi_remove_handle($mh, $ch);
    curl_close($ch);
  }
  curl_multi_close($mh);
  return $out;
}

require_once __DIR__ . "/auth.php";
require_once __DIR__ . "/admin.php";
require_once __DIR__ . "/store.php";
require_once __DIR__ . "/smtp.php";
require_once __DIR__ . "/wikipedia.php";
require_once __DIR__ . "/contest.php";
