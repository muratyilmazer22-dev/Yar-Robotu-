# Kapı özeti (otomatik)

Bu dosya `npm run gate:summary` tarafından üretilir. Arşiv büyüdükçe (yeni `data/archive-domestic.json.gz`) zamanlanmış iş yeniden çalışır ve yalnızca ölçümler değişince yeni bir geçmiş satırı ekler. Elle düzenlemeyin.

- Üretildi: 2026-12-25T11:52:10.292Z
- Arşiv: 1349 satır · 1349 puanlanan koşu · 290 havuz · 2026-09-06 → 2026-12-06
- Parmak izi: `b1b452bc607c1cc1`
- Özet: model piyasayı geçmiyor · canlı 5/6+ tüm arşiv %20.29 · test %16.67 · kupon değişikliği gerekçesiz · sinyal kapsamı hazır 0/3

## Model vs piyasa

| | top-1 | top-3 |
| --- | --- | --- |
| Model | 29.32% | 61.09% |
| Piyasa | 30.27% | 63% |

Eşleşmiş McNemar: top-1 p=0.2853 · top-3 p=0.0739 · hüküm: **model piyasayı geçmiyor**

## Kupon (canlı vs adaylar)

| Politika | Tüm arşiv 4/6+ · 5/6+ · 6/6 | Test 4/6+ · 5/6+ · 6/6 |
| --- | --- | --- |
| live | 49.28% · 20.29% · 3.99% | 45.14% · 16.67% · 4.86% |
| union | 45% · 18.85% · 4.23% | 38.85% · 16.55% · 4.32% |
| market | 45.7% · 18.75% · 3.91% | 38.97% · 16.91% · 3.68% |
| break | 46.21% · 18.97% · 3.45% | 39.87% · 17.65% · 3.27% |

Eşleşmiş test: union-vs-live 5/6+ p=1 · market-vs-live p=1 · break-vs-live p=1

Kupon adayı: **hazır değil (in-sample fark dış örnekleme taşınmıyor)** · gizleme doğrulandı

## Sinyal kapsamı (KGS / form / En İyi D.)

| Sinyal | At | Koşu | Gün | Hazır | Hüküm |
| --- | --- | --- | --- | --- | --- |
| kgs → restFit | 0 | — | — | hayır | yetersiz (0 at / 0 koşu / 0 gün) |
| form → form | 0 | — | — | hayır | yetersiz (0 at / 0 koşu / 0 gün) |
| bestTime → bestTimeFit | 0 | — | — | hayır | yetersiz (0 at / 0 koşu / 0 gün) |

## Geçmiş (yalnızca ölçüm değişince büyür)

| Tarih | Satır | Havuz | Model top-3 | Piyasa top-3 | Canlı 5/6+ | Test canlı 5/6+ | Aday |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-25 | 1349 | 290 | 61.09% | 63% | 20.29% | 16.67% | hayır |
| 2026-12-23 | 1349 | 290 | 61.01% | 63% | 20.73% | 18.88% | hayır |
| 2026-12-18 | 1349 | 290 | 61.01% | 63% | 19.93% | 17.36% | hayır |
| 2026-12-17 | 1349 | 290 | 61.01% | 63% | 19.57% | 18.06% | hayır |
| 2026-12-17 | 1349 | 290 | 61.01% | 63% | 17.71% | 17.02% | hayır |
| 2026-12-17 | 1349 | 290 | 61.01% | 63% | 18.59% | 15.83% | hayır |
| 2026-12-16 | 1349 | 290 | 60.54% | 63% | 17.71% | 15.6% | hayır |
| 2026-12-16 | 1349 | 290 | 60.54% | 63% | 17.34% | 14.89% | hayır |
| 2026-12-14 | 1349 | 290 | 61.49% | 63% | 20.34% | 17.65% | hayır |
