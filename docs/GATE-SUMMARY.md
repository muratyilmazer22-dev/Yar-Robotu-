# Kapı özeti (otomatik)

Bu dosya `npm run gate:summary` tarafından üretilir. Arşiv büyüdükçe (yeni `data/archive-domestic.json.gz`) zamanlanmış iş yeniden çalışır ve yalnızca ölçümler değişince yeni bir geçmiş satırı ekler. Elle düzenlemeyin.

- Üretildi: 2026-12-31T12:49:25.578Z
- Arşiv: 2008 satır · 2008 puanlanan koşu · 471 havuz · 2026-09-01 → 2026-12-26
- Parmak izi: `bcac15f1e08735a1`
- Özet: model piyasayı geçmiyor · canlı 5/6+ tüm arşiv %32.27 · test %32.35 · kupon değişikliği gerekçesiz · sinyal kapsamı hazır 3/3

## Model vs piyasa

| | top-1 | top-3 |
| --- | --- | --- |
| Model | 30.72% | 61.34% |
| Piyasa | 31.73% | 64.33% |

Eşleşmiş McNemar: top-1 p=0.123 · top-3 p=0.0001 · hüküm: **model piyasayı geçmiyor**

## Kupon (canlı vs adaylar)

| Politika | Tüm arşiv 4/6+ · 5/6+ · 6/6 | Test 4/6+ · 5/6+ · 6/6 |
| --- | --- | --- |
| live | 63.06% · 32.27% · 9.98% | 63.87% · 32.35% · 12.18% |
| union | 52% · 22.12% · 5.65% | 47.39% · 19.91% · 6.16% |
| market | 50.48% · 21.88% · 6.25% | 47.06% · 19.61% · 6.37% |
| break | 54.78% · 23.57% · 5.52% | 54.62% · 22.69% · 6.3% |

Eşleşmiş test: union-vs-live 5/6+ p=0 · market-vs-live p=0 · break-vs-live p=0.0008

Kupon adayı: **hazır değil (in-sample fark dış örnekleme taşınmıyor)** · gizleme doğrulandı

## Sinyal kapsamı (KGS / form / En İyi D.)

| Sinyal | At | Koşu | Gün | Hazır | Hüküm |
| --- | --- | --- | --- | --- | --- |
| kgs → restFit | 20194 | — | — | evet | KANIT YOK: ağırlık 0’da / mevcut ağırlıkta kalır |
| form → form | 20194 | — | — | evet | KANIT YOK: ağırlık 0’da / mevcut ağırlıkta kalır |
| bestTime → bestTimeFit | 11954 | — | — | evet | kapsam var, walk-forward sonucu yok |

## Geçmiş (yalnızca ölçüm değişince büyür)

| Tarih | Satır | Havuz | Model top-3 | Piyasa top-3 | Canlı 5/6+ | Test canlı 5/6+ | Aday |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-31 | 2008 | 471 | 61.34% | 64.33% | 32.27% | 32.35% | hayır |
| 2026-12-28 | 2008 | 471 | 61.34% | 64.33% | 25.48% | 23.95% | hayır |
| 2026-12-27 | 2008 | 471 | 61.34% | 64.33% | 25.48% | 23.95% | hayır |
| 2026-12-26 | 2008 | 471 | 61.34% | 64.33% | 21.87% | 21.43% | HAZIR |
| 2026-12-26 | 2008 | 471 | 61.65% | 64.33% | 22.08% | 21.43% | HAZIR |
| 2026-12-26 | 1349 | 290 | 61.09% | 63% | 19.31% | 15.03% | hayır |
| 2026-12-25 | 1349 | 290 | 61.09% | 63% | 20.29% | 16.67% | hayır |
| 2026-12-23 | 1349 | 290 | 61.01% | 63% | 20.73% | 18.88% | hayır |
| 2026-12-18 | 1349 | 290 | 61.01% | 63% | 19.93% | 17.36% | hayır |
| 2026-12-17 | 1349 | 290 | 61.01% | 63% | 19.57% | 18.06% | hayır |
| 2026-12-17 | 1349 | 290 | 61.01% | 63% | 17.71% | 17.02% | hayır |
| 2026-12-17 | 1349 | 290 | 61.01% | 63% | 18.59% | 15.83% | hayır |
| 2026-12-16 | 1349 | 290 | 60.54% | 63% | 17.71% | 15.6% | hayır |
| 2026-12-16 | 1349 | 290 | 60.54% | 63% | 17.34% | 14.89% | hayır |
| 2026-12-14 | 1349 | 290 | 61.49% | 63% | 20.34% | 17.65% | hayır |
