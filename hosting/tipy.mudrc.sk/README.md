# tipy.mudrc.sk — celebrity tipovačka

Friends contest: tip which celebrity dies first; prize is a bottle of gin. Same Next.js / Vercel deployment as mudrc.sk; host rewrite serves `/tipy/*` at the subdomain root.

## What Ľuboš must do (DNS + Vercel + secrets)

1. **DNS** for `mudrc.sk`:
   - Add `CNAME` (or Vercel-recommended record) for `tipy` → `cname.vercel-dns.com`
2. **Vercel project** (same as www.mudrc.sk):
   - Settings → Domains → **Add** `tipy.mudrc.sk`
   - Wait for HTTPS certificate
3. **Google Cloud Console** (OAuth 2.0 Web client):
   - Authorized JavaScript origins: `https://tipy.mudrc.sk`, `http://localhost:3000`
   - Redirect URIs:
     - `https://tipy.mudrc.sk/api/tipy/auth/callback`
     - `http://localhost:3000/api/tipy/auth/callback`
4. **HostCreators mailbox** (SMTP):
   - Prefer domain mailbox e.g. `tipy@mudrc.sk` or reuse `info@` / `kontakt@`
   - WebAdmin → E-maily → Prístupové údaje → password into Vercel env (never commit)
5. **Env** on the Vercel project (then Redeploy):

| Name | Purpose |
|------|---------|
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `TIPY_SESSION_SECRET` | HMAC secret for `tipy_session` cookie (long random) |
| `TIPY_SMTP_HOST` | default `smtp.hostcreators.sk` |
| `TIPY_SMTP_PORT` | default `465` |
| `TIPY_SMTP_USER` | mailbox username |
| `TIPY_SMTP_PASS` | mailbox password |
| `TIPY_SMTP_FROM` | From header, e.g. `Tipy Mudrc <tipy@mudrc.sk>` |
| `TIPY_CRON_SECRET` or `CRON_SECRET` | Bearer for `/api/tipy/cron/wikipedia` (Vercel Cron) |
| `TIPY_ALLOW_DEV_LOGIN` | set `0` in production (dev login off) |
| `NEXT_PUBLIC_TIPY_URL` | optional absolute origin override |

Blob storage is shared with the main site (`tipy-store` app-storage document).

6. **Celebrity seed**: edit `src/data/tipy-celebrities.json` (name + `wikidataId` for death watch) and redeploy / or patch Blob store later.

## Local run

```bash
npm install
npm run dev
```

Open [http://localhost:3000/tipy](http://localhost:3000/tipy). Without Google env, use **Dev login**.

Optional subdomain simulation: `tipy.localhost` + `TIPY_FORCE_HOST=1`.

## Routes

| Path on main site | On tipy.mudrc.sk |
|-------------------|------------------|
| `/tipy` | `/` |
| `/api/tipy/*` | `/api/tipy/*` (no rewrite) |

Cron: `GET /api/tipy/cron/wikipedia` every 6 hours (`vercel.json`).
