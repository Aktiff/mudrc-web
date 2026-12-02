# tipy.mudrc.sk — HostCreators (nie Vercel)

Celebrity tipovačka (gin). **DNS A → `193.163.77.169`**. Deploy = FTP, PHP + static.

**Súťaž #1:** „Ktorá celebrita umrie prvá?“ — 3 tipy cez Wikidata autocomplete, exclusive lock, board po zámku.

## Auth + prezývka

- Registrácia: prezývka + e-mail + heslo
- Login: e-mail + heslo
- Session cookie `tipy_session`: Max-Age ~400 dní (browser max) + slide-refresh pri každom API hite
- Po logine vždy editovateľná prezývka → `POST /api/nickname.php`

## Tips

- 3 textové polia + autocomplete `GET /api/celebrity-search.php?q=`
- Len žijúci (bez P570); vek z P569
- Illness filter best-effort (P1050 + keywords) — incomplete coverage
- Lock: ak je ID v cudzom locked sete → **„už obsadené“** (bez mena kto)
- Board: vlastné tipy vždy; cudzie až po locku

## Čo Ľuboš / coordinator nastaví

1. DNS A `tipy.mudrc.sk` → `193.163.77.169`
2. FTP upload tohto priečinka
3. `tipy-config.php` + `mail-config.php` zo sample (FTP only)
4. `data/` writable; crontab → `cron/wikipedia.php`

## Routes

| Path | Role |
|------|------|
| `/` | UI |
| `/api/auth-register.php` | POST create + session |
| `/api/auth-login.php` | POST session |
| `/api/auth-logout.php` | POST |
| `/api/nickname.php` | POST/PUT `{name}` |
| `/api/state.php` | contest + board + me |
| `/api/celebrity-search.php` | GET `?q=` autocomplete |
| `/api/picks.php` | PUT `{picks:[{wikidataId,name,age,birthDate}]}` |
| `/api/lock.php` | POST lock (exclusive) |
| `/cron/wikipedia.php` | death poll + mail |

## Local smoke

```bash
cd hosting/tipy.mudrc.sk
cp tipy-config.sample.php tipy-config.php
php -S 127.0.0.1:8088
```
