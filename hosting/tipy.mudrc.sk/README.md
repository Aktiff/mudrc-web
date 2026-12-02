# tipy.mudrc.sk — HostCreators (nie Vercel)

Celebrity tipovačka (gin). **DNS A → `193.163.77.169`**. Deploy = FTP, PHP + static.

**Súťaž #1:** „Ktorá celebrita umrie prvá?“ — 3 tipy cez Wikidata autocomplete, exclusive lock, board po zámku. Cena: fľaša ginu.

## Auth (Google povinný)

- **Len Google OAuth** — bez Google je tipovačka nedostupná (žiadna e-mail/heslo registrácia)
- Session cookie `tipy_session`: Max-Age ~400 dní + slide-refresh pri každom API hite
- Po logine editovateľná prezývka → `POST /api/nickname.php`

### Google Cloud Console

1. Credentials → OAuth 2.0 Client ID (typ **Web application**)
2. **Authorized redirect URI** (presne):
   `https://tipy.mudrc.sk/api/auth-callback.php`
3. Authorized JavaScript origins: `https://tipy.mudrc.sk`
4. Skopíruj Client ID + Client secret do `tipy-config.php` na FTP

### Čo Ľuboš musí dať do `tipy-config.php`

Skopíruj `tipy-config.sample.php` → `tipy-config.php` (len cez FTP, **nie do gitu**) a vyplň:

| Kľúč | Hodnota |
|------|---------|
| `google_client_id` | OAuth Client ID z Google Cloud |
| `google_client_secret` | OAuth Client secret |
| `session_secret` | dlhý náhodný reťazec (cookie HMAC) |
| `cron_secret` | secret pre `cron/wikipedia.php?secret=` |
| `public_base` | `https://tipy.mudrc.sk` |
| `allow_dev_login` | `false` (produkcia) |
| `allow_dev_tools` | `false` (produkcia) |
| `pick_count` | `3` |

Redirect URI musí sedieť s `public_base` + `/api/auth-callback.php`.

## Tips

- 3 textové polia + autocomplete `GET /api/celebrity-search.php?q=`
- Len žijúci; illness filter best-effort
- Lock: cudzie ID → **„už obsadené“** (bez mena kto)
- Board: vlastné tipy vždy; cudzie mená až po vlastnom locku

## Deploy

1. DNS A `tipy.mudrc.sk` → `193.163.77.169`
2. FTP upload tohto priečinka — **skip live `data/tipy-store.json`**
3. `tipy-config.php` + `mail-config.php` (FTP only; neprepisovať store)
4. `data/` writable; crontab → `cron/wikipedia.php`

## Routes

| Path | Role |
|------|------|
| `/` | UI |
| `/api/auth-google.php` | redirect → Google |
| `/api/auth-callback.php` | OAuth callback → session |
| `/api/auth-logout.php` | POST |
| `/api/auth-dev-login.php` | POST (len `allow_dev_login`) |
| `/api/nickname.php` | POST/PUT `{name}` |
| `/api/state.php` | contest + board + me |
| `/api/celebrity-search.php` | GET `?q=` |
| `/api/picks.php` | PUT picks |
| `/api/lock.php` | POST lock |
| `/cron/wikipedia.php` | death poll + mail |

## Local smoke

```bash
cd hosting/tipy.mudrc.sk
cp tipy-config.sample.php tipy-config.php
# allow_dev_login => true pre lokál bez Google
php -S 127.0.0.1:8088
```
