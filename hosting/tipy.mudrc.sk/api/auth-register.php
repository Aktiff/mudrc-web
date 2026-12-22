<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

tipy_json([
  "error" => "Registrácia e-mailom je vypnutá. Prihlás sa cez Google: /api/auth-google.php",
  "auth" => "google",
], 410);
