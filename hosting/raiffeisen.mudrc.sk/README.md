# raiffeisen.mudrc.sk — osobný prehľad účtu

Statický osobný dashboard (Slovak UI) pre zostatky, trvalé prevody, pohyby a karty.
Údaje sa ukladajú **len v `localStorage`** prehliadača — žiadne bankové API ani serverový backend.

Rovnaký hostingový vzor ako `hosting/media.mudrc.sk`: súbory idú na HostCreators (FTP → `public_html` subdomény).

## Súbory na upload

Nahrajte obsah tohto priečinka do document rootu subdomény `raiffeisen.mudrc.sk`
(typicky `public_html` alebo `raiffeisen.mudrc.sk/public_html` podľa WebAdmin):

| Súbor | Povinný |
|-------|---------|
| `index.html` | áno |
| `styles.css` | áno |
| `app.js` | áno |
| `README.md` | nie (nemusí ísť na FTP) |

## DNS (HostCreators)

1. WebAdmin → Domény / Subdomény → vytvoriť **`raiffeisen`** na `mudrc.sk`.
2. Počkajte na propagáciu DNS a SSL (Let’s Encrypt v paneli, ak je k dispozícii).
3. FTP: nahrajte `index.html`, `styles.css`, `app.js` do rootu tejto subdomény.
4. Overte: `https://raiffeisen.mudrc.sk/`

## Lokálne

Otvorte `index.html` priamo v prehliadači, alebo spustite jednoduchý server z tohto priečinka:

```bash
cd hosting/raiffeisen.mudrc.sk
python3 -m http.server 8765
```

Potom: [http://127.0.0.1:8765/](http://127.0.0.1:8765/).

## Použitie

1. **Prehľad / Účty / Prevody / Pohyby / Karty** — len na čítanie (ako banková appka).
2. **Nastavenia** — identita účtu + všetky CRUD akcie (pridať / upraviť / zmazať účty, prevody, pohyby, karty).
3. Export / import JSON v nastaveniach na zálohu medzi zariadeniami.
4. „Vymazať všetko“ resetuje lokálne dáta.

Toto **nie je** oficiálna aplikácia Raiffeisen Bank — ide o súkromný manuálny prehľad bez ochranných známok / oficiálnych assetov banky.
