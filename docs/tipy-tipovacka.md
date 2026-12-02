# Tipovačka (tipy.mudrc.sk)

## Produkcia = HostCreators (nie Vercel)

- **DNS:** `A tipy.mudrc.sk → 193.163.77.169` (rovnaké IP ako `fin.mudrc.sk`)
- **Kód:** `hosting/tipy.mudrc.sk/` — PHP API + static UI, FTP do `public_html`
- **Vzor:** ako `media.mudrc.sk` / `fin.mudrc.sk` (off-Vercel), nie ako `pay.mudrc.sk`
- **Cron:** HostCreators crontab → `cron/wikipedia.php` (Wikidata P570)
- **SMTP:** `smtp.hostcreators.sk:465` cez `mail-config.php` (nie PHP `mail()`)

Next.js route `/tipy` v tomto repo je **lokálny UX prototyp / referencia**. Do produkcie sa nenasadzuje na Vercel domain.

## Product

- Sign in with Google (Gmail).
- Each user picks **exactly 3** celebrities, then **locks** (immutable).
- Earliest Wikidata death among locked tips wins; default remíza = all who locked that celeb win.
- Announcement email to every registered user.

## Code map

| Area | Path |
|------|------|
| **Production app** | `hosting/tipy.mudrc.sk/` |
| Deploy notes | `hosting/tipy.mudrc.sk/README.md` |
| Local Next prototype | `src/app/tipy/*`, `src/lib/tipy-*.ts` (optional) |

## Ľuboš checklist

1. DNS A record
2. Subdomain document root + FTP upload
3. `tipy-config.php` + `mail-config.php` (FTP only)
4. Google OAuth redirect `https://tipy.mudrc.sk/api/auth-callback.php`
5. Crontab every 6h
6. Real `data/celebrities.json` + Wikidata IDs
7. `allow_dev_login` = false in production
