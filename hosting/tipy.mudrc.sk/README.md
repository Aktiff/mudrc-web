# tipy.mudrc.sk — HostCreators (nie Vercel)

Celebrity tipovačka (gin). **DNS A → `193.163.77.169`** (rovnaké IP ako `fin.mudrc.sk`). Deploy = FTP do `public_html` subdomény, PHP + static.

**Auth:** registrácia (meno + e-mail + heslo) a login (e-mail + heslo). Heslá cez `password_hash`. Session cookie (~1 rok).

## Čo Ľuboš nastaví na HostCreators

1. **DNS:** `A tipy.mudrc.sk → 193.163.77.169` (nie Vercel CNAME).
2. **WebAdmin** → Subdomény: `tipy` → document root.
3. **FTP upload** tohto priečinka.
4. Skopírovať na server (FTP, mimo git):
   - `tipy-config.sample.php` → `tipy-config.php`
   - `mail-config.sample.php` → `mail-config.php`
5. Doplniť `session_secret`, `cron_secret`, SMTP heslo.
6. `data/` writable; crontab každých 6 h → `cron/wikipedia.php`.
7. Seed: `data/celebrities.json` (+ Wikidata IDs).

## Config (FTP only)

### `tipy-config.php`

| Key | Purpose |
|-----|---------|
| `session_secret` | HMAC cookie |
| `cron_secret` | crontab / `?key=` |
| `allow_dev_tools` | `false` v produkcii (simulate death) |
| `public_base` | `https://tipy.mudrc.sk` |

### `mail-config.php`

HostCreators SMTP `smtp.hostcreators.sk:465` — username/password/from doménovej schránky.

## Local smoke

```bash
cd hosting/tipy.mudrc.sk
cp tipy-config.sample.php tipy-config.php
# optionally allow_dev_tools => true
php -S 127.0.0.1:8088
```

Open http://127.0.0.1:8088/ → meno + e-mail → 3 tipy → lock.

## Routes

| Path | Role |
|------|------|
| `/` | UI |
| `/api/auth-register.php` | POST `{name,email,password}` → create + session |
| `/api/auth-login.php` | POST `{email,password}` → session cookie |
| `/api/auth-logout.php` | POST logout |
| `/api/state.php` | contest + board |
| `/api/picks.php` | PUT picks |
| `/api/lock.php` | POST lock |
| `/cron/wikipedia.php` | Wikidata poll + e-mail |
