# Kapı özeti (otomatik)

Bu dosya `npm run gate:summary` tarafından üretilir. Arşiv büyüdükçe (yeni `data/archive-domestic.json.gz`) zamanlanmış iş yeniden çalışır ve yalnızca ölçümler değişince yeni bir geçmiş satırı ekler. Elle düzenlemeyin.

- Üretildi: 2026-12-14T10:22:57.727Z
- Arşiv: 1349 satır · 1349 puanlanan koşu · 290 havuz · 2026-09-06 → 2026-12-06
- Parmak izi: `7c6f64f12e4847ff`
- Özet: model piyasayı geçmiyor · canlı 5/6+ tüm arşiv %20.34 · test %17.65 · kupon değişikliği gerekçesiz · sinyal kapsamı hazır 0/3

## Model vs piyasa

| | top-1 | top-3 |
| --- | --- | --- |
| Model | 30.03% | 61.49% |
| Piyasa | 30.27% | 63% |

Eşleşmiş McNemar: top-1 p=0.8323 · top-3 p=0.1532 · hüküm: **model piyasayı geçmiyor**

## Kupon (canlı vs adaylar)

| Politika | Tüm arşiv 4/6+ · 5/6+ · 6/6 | Test 4/6+ · 5/6+ · 6/6 |
| --- | --- | --- |
| live | 56.55% · 20.34% · 4.14% | 52.29% · 17.65% · 3.27% |
| union | 56.9% · 26.21% · 4.83% | 49.02% · 20.26% · 4.58% |
| market | 57.24% · 25.52% · 4.83% | 50.33% · 19.61% · 3.27% |
| break | 60% · 28.62% · 5.52% | 50.98% · 22.88% · 4.58% |

Eşleşmiş test: union-vs-live 5/6+ p=0.3438 · market-vs-live p=0.5078 · break-vs-live p=0.0963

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
| 2026-12-14 | 1349 | 290 | 61.49% | 63% | 20.34% | 17.65% | hayır |
