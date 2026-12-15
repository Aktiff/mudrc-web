# Zrušenie „Ďalší kvíz v tomto podniku“

## Čo sa zmenilo

- V admine už nie je blok **Ďalší kvíz v tomto podniku** (špeciálne termíny dopredu).
- Namiesto toho je **Súkromná poznámka** (napr. „filmový kvíz 15.1“) — len v admine, nikdy na webe, nevytvára registračný termín.
- Verejný web a registrácia majú **jeden aktívny termín na podnik** (`event.date`). Žiadne paralelné špeciálne karty ani `?termin=`.
- V Registráciách zmizol „Prepnúť termín / ešte N registrácií na inom termíne“ z leftover ďalších kvízov. Zostáva jeden jasný zoznam pre aktuálny termín; staršie dátumy (ak ešte existujú) sú označené a dajú sa presunúť na aktuálny termín.

## Jednorazová migrácia na produkcii

Po nasadení (owner session / admin cookie) spusti:

```http
POST /api/admin/migrate-retire-future-quizzes
```

Čo urobí:

1. Vymaže `futureQuizzes` zo všetkých podnikov.
2. Ak je `adminNote` prázdna, vyplní ju z bývalých ďalších termínov (typ + dátum).
3. Registrácie, ktoré sedeli na klasickom aj špecialnom termíne **v ten istý deň**, zlúči na aktuálny `event.date` (duplicitné tímy nechá najnovšie — nič sa nemaže bez zlúčenia).

Kontrola: v admine otvor Novellu / problematický podnik → tab Registrácie → jeden zoznam pre aktuálny piatok; na webe jedna karta podniku.
