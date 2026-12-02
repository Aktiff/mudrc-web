# tipy.mudrc.sk — HostCreators (nie Vercel)

Celebrity tipovačka (gin). **DNS A → `193.163.77.169`**. Deploy = FTP, PHP + static.

**Súťaž #1:** „Ktorá celebrita umrie prvá?“ — 3 tipy + kurzy, exclusive lock, board po zámku. Cena: fľaša ginu.

## Auth (Google povinný)

- Len Google OAuth — bez Google tipovačka nedostupná
- Session cookie `tipy_session`: ~400 dní + slide-refresh
- Prezývka: `POST /api/nickname.php`

### Google Cloud

Redirect URI (presne): `https://tipy.mudrc.sk/api/auth-callback.php`

## Kredity, kurzy, admin

| Vec | Správanie |
|-----|-----------|
| Nový user | **10 kreditov** (`starting_credits`) |
| Existujúci bez `credits` | auto-migrácia na 10 pri load store |
| Zámok tipov | stojí `lockStake` kreditov (default 3) |
| Kurzy | Tip 1/2/3 — default `[2, 3.5, 5]`; výplata `(stake/3)×kurz` pri výhre |
| Admin | e-mail v `admin_emails` → panel **Kredity & kurzy** |

### Čo Ľuboš dá do `tipy-config.php`

| Kľúč | Hodnota |
|------|---------|
| `google_client_id` / `google_client_secret` | OAuth Web client |
| `session_secret` / `cron_secret` | náhodné reťazce |
| `admin_emails` | `["valachlubo@gmail.com"]` — **povinné pre admin panel** |
| `starting_credits` | `10` |
| `default_odds` | `[2.0, 3.5, 5.0]` |
| `lock_stake` | `3` |
| `public_base` | `https://tipy.mudrc.sk` |
| `allow_dev_*` | `false` |

## Návrhy

Prihlásený accordion **Návrhy**: (1) celkové zlepšenia tipovačky, (2) nápady na **nové súťaže**.
Každý môže **upraviť/zmazať** len svoje → `POST|PUT|DELETE /api/suggestions.php`.

## Vyhodnotenie súťaží

| Súťaž | Settle |
|-------|--------|
| **#1** celebrity death | **Auto** Wikidata P570 (`cron/wikipedia.php` + admin „poll teraz“) |
| Ďalšie súťaže | **Manuálne** admin → vyber zamknutý tip → Uzavrieť |

Admin endpoints: `admin-poll-deaths.php`, `admin-settle.php`, `admin-send-test-mail.php` (→ `valachlubo@gmail.com`).

### SMTP test / blocker

Live (2026-12-02): `smtp.userSet=true`, **`passSet=false`** — `mail-config.php` má username `tipy@mudrc.sk`, ale **password prázdne**.
Ľuboš musí doplniť heslo schránky cez FTP (WebAdmin → E-maily). Potom Admin → **Poslať testovací e-mail**.

## FTP deploy (opatrne so store)

1. Upload kódu (`api/`, `lib/`, `assets/`, `index.html`, samples)
2. **Neprepisuj** live `data/tipy-store.json` — PHP pri loade doplní `credits`, `suggestions`, `contest.odds` / `lockStake`
3. Do existujúceho `tipy-config.php` **pridaj** `admin_emails` (+ voliteľne starting_credits / default_odds / lock_stake)
4. `mail-config.php` nechaj; crontab beží ďalej

## Routes

| Path | Role |
|------|------|
| `/api/auth-google.php` | → Google |
| `/api/auth-callback.php` | OAuth callback |
| `/api/suggestions.php` | GET/POST návrhy |
| `/api/admin-credits.php` | POST `{userId, delta}` admin |
| `/api/admin-odds.php` | POST `{odds, lockStake}` admin |
| `/api/state.php` | contest + board + me + suggestions |
| `/api/lock.php` | lock + debit stake |
| `/cron/wikipedia.php` | death poll + payout credits |

## Local smoke

```bash
cd hosting/tipy.mudrc.sk
cp tipy-config.sample.php tipy-config.php
# allow_dev_login => true; admin_emails => ["dev@tipy.local"]
php -S 127.0.0.1:8088
```
