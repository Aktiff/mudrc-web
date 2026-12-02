# Tipovačka (tipy.mudrc.sk)

## Product

- Sign in with Google (Gmail).
- Each user picks **exactly 3** celebrities, then **locks** (immutable).
- Wikidata **P570** poll (Vercel Cron) detects death among locked picks.
- Earliest death date among locked tips wins; all users who locked that celebrity are winners.
- Announcement email to every registered user via **HostCreators SMTP** (`smtp.hostcreators.sk:465`).

## Code map

| Area | Path |
|------|------|
| UI | `src/app/tipy/*`, `src/components/tipy/TipyApp.tsx` |
| APIs | `src/app/api/tipy/**` |
| Domain / storage | `src/lib/tipy-*.ts` |
| Celebrity seed | `src/data/tipy-celebrities.json` |
| Host rewrite | `src/middleware.ts` (`tipy.mudrc.sk` → `/tipy`) |
| Cron | `vercel.json` → `/api/tipy/cron/wikipedia` |
| Deploy notes | `hosting/tipy.mudrc.sk/README.md` |

## Dev without secrets

- `TIPY_ALLOW_DEV_LOGIN` defaults on when Google OAuth env is missing (non-production).
- Dev login + `[dev] simulovať úmrtie` exercise lock → settle → SMTP skip path.
- Local store: `src/data/tipy-store.local.json` (gitignored).

## Production checklist

1. DNS + Vercel domain `tipy.mudrc.sk`
2. Google OAuth client + redirect URIs
3. SMTP mailbox password in Vercel env
4. `TIPY_SESSION_SECRET` + `CRON_SECRET` / `TIPY_CRON_SECRET`
5. Real celebrity list with Wikidata IDs
6. `TIPY_ALLOW_DEV_LOGIN=0`
