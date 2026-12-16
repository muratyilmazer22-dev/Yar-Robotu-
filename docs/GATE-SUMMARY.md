# Kapı özeti (otomatik)

Bu dosya `npm run gate:summary` tarafından üretilir. Arşiv büyüdükçe (yeni `data/archive-domestic.json.gz`) zamanlanmış iş yeniden çalışır ve yalnızca ölçümler değişince yeni bir geçmiş satırı ekler. Elle düzenlemeyin.

- Üretildi: 2026-12-16T15:42:59.406Z
- Arşiv: 1349 satır · 1349 puanlanan koşu · 290 havuz · 2026-09-06 → 2026-12-06
- Parmak izi: `3a5d8173009daffc`
- Özet: model piyasayı geçmiyor · canlı 5/6+ tüm arşiv %17.71 · test %15.6 · kupon değişikliği gerekçesiz · sinyal kapsamı hazır 0/3

## Model vs piyasa

| | top-1 | top-3 |
| --- | --- | --- |
| Model | 29.95% | 60.54% |
| Piyasa | 30.27% | 63% |

Eşleşmiş McNemar: top-1 p=0.762 · top-3 p=0.0215 · hüküm: **model piyasayı geçmiyor**

## Kupon (canlı vs adaylar)

| Politika | Tüm arşiv 4/6+ · 5/6+ · 6/6 | Test 4/6+ · 5/6+ · 6/6 |
| --- | --- | --- |
| live | 47.23% · 17.71% · 3.32% | 43.97% · 15.6% · 3.55% |
| union | 45.17% · 19.31% · 4.25% | 39.57% · 17.27% · 4.32% |
| market | 45.7% · 18.75% · 3.91% | 38.97% · 16.91% · 3.68% |
| break | 47.24% · 18.97% · 3.45% | 41.83% · 18.3% · 3.92% |

Eşleşmiş test: union-vs-live 5/6+ p=1 · market-vs-live p=1 · break-vs-live p=0.7905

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
| 2026-12-16 | 1349 | 290 | 60.54% | 63% | 17.71% | 15.6% | hayır |
| 2026-12-16 | 1349 | 290 | 60.54% | 63% | 17.34% | 14.89% | hayır |
| 2026-12-14 | 1349 | 290 | 61.49% | 63% | 20.34% | 17.65% | hayır |
