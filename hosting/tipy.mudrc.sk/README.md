# tipy.mudrc.sk — HostCreators (nie Vercel)

Celebrity tipovačka (gin). **DNS A → `193.163.77.169`** (rovnaké IP ako `fin.mudrc.sk`). Deploy = FTP do `public_html` subdomény, PHP + static — rovnaký model ako `media.mudrc.sk`.

Next.js `/tipy` v monorepe je len lokálny prototyp; produkcia je tento priečinok.

## Čo Ľuboš nastaví na HostCreators

1. **DNS** (HostCreators / registrar):
   - `A tipy.mudrc.sk → 193.163.77.169`
   - **Nie** CNAME na Vercel.
2. **WebAdmin** → Subdomény: `tipy` → document root (typicky `…/tipy.mudrc.sk/public_html` alebo alias).
3. **FTP upload** celého obsahu tohto priečinka do document rootu tipy.
4. Skopírovať na server (FTP, mimo git):
   - `tipy-config.sample.php` → `tipy-config.php`
   - `mail-config.sample.php` → `mail-config.php`
5. Doplniť secrets v `tipy-config.php` / `mail-config.php` (nižšie).
6. `data/` musí byť zapisovateľné PHP procesom (`chmod 750` / owner podľa hostingu).
7. **Crontab** (WebAdmin → Cron):
   ```
   0 */6 * * * /usr/bin/php /CESTA/K/tipy/cron/wikipedia.php
   ```
   Alebo HTTP s kľúčom:
   ```
   0 */6 * * * wget -q -O- "https://tipy.mudrc.sk/cron/wikipedia.php?key=TVOJ_CRON_SECRET"
   ```
8. **Google Cloud OAuth** Web client:
   - Origin: `https://tipy.mudrc.sk`
   - Redirect: `https://tipy.mudrc.sk/api/auth-callback.php`
9. Seed: uprav `data/celebrities.json` (mená + `wikidataId`).

## Config (FTP only — never commit)

### `tipy-config.php`

| Key | Purpose |
|-----|---------|
| `google_client_id` / `google_client_secret` | Google OAuth |
| `session_secret` | HMAC cookie |
| `cron_secret` | crontab / `?key=` / Bearer |
| `allow_dev_login` | `false` v produkcii |
| `public_base` | `https://tipy.mudrc.sk` |

### `mail-config.php` (HostCreators SMTP)

| Key | Default / notes |
|-----|-----------------|
| `host` | `smtp.hostcreators.sk` |
| `port` | `465` SSL |
| `username` / `password` | doménová schránka (WebAdmin → E-maily) |
| `from` | napr. `Tipy Mudrc <tipy@mudrc.sk>` |

Nepoužívať PHP `mail()` ani FormSubmit.

## Local smoke (PHP built-in server)

```bash
cd hosting/tipy.mudrc.sk
cp tipy-config.sample.php tipy-config.php
# allow_dev_login => true
php -S 127.0.0.1:8088
```

Open http://127.0.0.1:8088/ → Dev login → 3 tipy → lock → simulate.

## Routes

| Path | Role |
|------|------|
| `/` | UI |
| `/api/state.php` | contest + board |
| `/api/auth-google.php` | OAuth start |
| `/api/auth-callback.php` | OAuth callback |
| `/api/picks.php` | PUT picks |
| `/api/lock.php` | POST lock |
| `/cron/wikipedia.php` | Wikidata poll + e-mail |
