# raiffeisen.mudrc.sk — osobný prehľad účtu

Statický osobný dashboard (Slovak UI) pre zostatky, trvalé prevody a pohyby.
Údaje sa ukladajú **len v `localStorage`** prehliadača — žiadne bankové API ani serverový backend.

### Seed / localStorage

- Predvolený stav v `app.js` obsahuje **Bežný účet** a dva príjmy z **9. 12. 2026** (+435,40 € a +548,50 €). Zostatok účtu = súčet týchto príjmov (983,90 €), lebo Prehľad sčítava `accounts[].balance`, nie pohyby.
- Pri **prvom načítaní** (prázdny `localStorage`) sa seed uloží automaticky.
- Ak už `localStorage` existuje, **používateľské záznamy majú prednosť**. Chýbajúce seed pohyby (stabilné `id`) sa doplnia pri loade a zostatok cieľového bežného účtu sa zvýši len o novo pridané sumy.
- Ak v prehliadači ostávajú staré údaje bez týchto príjmov a migrácia neprebehla (veľmi starý cache/súbor), stačí hard refresh; prípadne **Vymazať všetko** / reimport JSON v Nastaveniach.

Rovnaký hostingový vzor ako `hosting/media.mudrc.sk`: súbory idú na HostCreators (FTP → `public_html` subdomény).

## Súbory na upload

Nahrajte obsah tohto priečinka do document rootu subdomény `raiffeisen.mudrc.sk`
(typicky `/sub/raiffeisen/` na HostCreators FTP):

| Súbor | Povinný |
|-------|---------|
| `index.html` | áno |
| `styles.css` | áno |
| `app.js` | áno |
| `README.md` | nie (nemusí ísť na FTP) |

## DNS (HostCreators)

1. WebAdmin → Domény / Subdomény → vytvoriť **`raiffeisen`** na `mudrc.sk`.
2. Počkajte na propagáciu DNS a SSL (Let’s Encrypt v paneli, ak je k dispozícii).
3. FTP: nahrajte `index.html`, `styles.css`, `app.js` do `/sub/raiffeisen/`.
4. Overte: `https://raiffeisen.mudrc.sk/`

## Lokálne

Otvorte `index.html` priamo v prehliadači, alebo spustite jednoduchý server z tohto priečinka:

```bash
cd hosting/raiffeisen.mudrc.sk
python3 -m http.server 8765
```

Potom: [http://127.0.0.1:8765/](http://127.0.0.1:8765/).

## Použitie

1. Po prihlásení sa otvorí priamo **Prehľad** (bez hero brány).
2. **Prehľad / Účty / Pohyby** — len na čítanie.
3. **Prevody** — zobrazenie + tlačidlo **Pridať prevod**.
4. **Nastavenia** — identita + Upraviť / Zmazať pre účty, prevody a pohyby (pridať len trvalé prevody).
5. Platobné karty sú skryté (nav aj sekcia).
6. Export / import JSON v nastaveniach na zálohu medzi zariadeniami.

Toto **nie je** oficiálna aplikácia Raiffeisen Bank — ide o súkromný manuálny prehľad bez ochranných známok / oficiálnych assetov banky.
