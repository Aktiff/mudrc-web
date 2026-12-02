# Tipovačka (tipy.mudrc.sk)

## Produkcia = HostCreators (nie Vercel)

- **DNS:** `A tipy.mudrc.sk → 193.163.77.169` (rovnaké IP ako `fin.mudrc.sk`)
- **Kód:** `hosting/tipy.mudrc.sk/` — PHP API + static UI, FTP do `public_html`
- **Auth:** registrácia (meno + e-mail + heslo) / login (e-mail + heslo). Heslá hashované. Session cookie ~1 rok.
- **Cron:** HostCreators crontab → `cron/wikipedia.php` (Wikidata P570)
- **SMTP:** `smtp.hostcreators.sk:465` cez `mail-config.php`

Next.js `/tipy` je len lokálny UX prototyp.

## Product

- Register (name + email + password) then tip; returning users log in with email + password.
- Each user picks **exactly 3** celebrities, then **locks**.
- Earliest Wikidata death among locked tips wins.
- Announcement email to every registered user.

## Ľuboš checklist

1. DNS A record
2. Subdomain + FTP upload `hosting/tipy.mudrc.sk/`
3. `tipy-config.php` + `mail-config.php`
4. Crontab every 6h
5. Real `data/celebrities.json` + Wikidata IDs
6. `allow_dev_tools` = false in production
