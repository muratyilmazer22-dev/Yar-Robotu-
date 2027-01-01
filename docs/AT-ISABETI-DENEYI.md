# At isabeti deneyi: kart işaretleri — ölçüm kaydı, 2027-01-01

**Sonuç.** Bültende yazan ama modelin kullanmadığı bilgiler olasılığı kanıtlı biçimde iyileştirdi (log kaybı z 7,1). Birinci atın isabeti az arttı ve tek başına kanıtlı değildir; en belirgin kazanç ilk-2'de ve iki kuponlu kartın 6/6 sayısındadır. Son üç ayda kupon başa baştır. Kâr yoktur.
Uygulama biçimi: `lib/card-signals.js` (41 sütun, yalnız yerli) ve `scripts/long-history/train.py`.

## Ne eklendi
| Bilgi | Nasıl okunur |
|---|---|
| **Cinsiyet** | Karma koşuda dişi atlar, AGF'nin ve modelin beklediğinden az kazanıyor. Temmuz 2024 – Aralık 2026: 1.780 galibiyet; AGF 2.078, v370 modeli 2.018 bekliyordu. 2022-07'den beri dokuz yarıyılın dokuzunda aynı yönde. Ay, pist, mesafe, yaş, ara ve pay kırılımıyla girer. |
| **Aynı sahibin ikinci atı** | Para birinci ata yazılıyor, ikinci at beklenenden çok kazanıyor (z 5,3 / 3,9). |
| **Ara** | 75+ gün aradan sonraki kaçıncı koşu; yaş, antrenör ve baba kırılımıyla (z 3,8 / 5,9). |
| **Yer** | Hipodrom ve pistte favori sıralarının gerçekten ne kadar tuttuğu (z 3,3 / 4,5). |
| **Atın kendisi** | Bu hipodrom, mevsim ve jokeyle geçmişi; son galibiyeti, son koşudaki geç para, en yüksek payı, takı değişimi. |

Parantezdeki z: yeni sütunun tek başına v370 olasılığının üstüne etkisi, seçim / doğrulama.

**Eğitim.** Ağaçlar artık yalnız kazanandan değil, 0,3 ve 0,09 ağırlıkla ikinci ve üçüncüden de öğrenir; 300 tur, 15 yaprak, yaprakta en az 600 satır, doğrusal ceza 500.

## Yöntem
- 25 Ağustos 2021 – 29 Aralık 2026 resmî TJK dosyaları, 31.476 koşu. Model üç ayda bir yalnız geçmişle yeniden eğitilir.
- **Seçim** Temmuz 2022 – Haziran 2024 (11.649 koşu): sütunlar ve ayarlar yalnız burada seçildi. **Doğrulama** Temmuz 2024 – Aralık 2026 (15.182 koşu): dönem, ölçüt ve aday sonuçtan önce yazıldı.
- Doğrulama iki kez görüldü: önce deney biçimi, sonra sadeleştirilmiş uygulama biçimi. Aynı dönem eski deneylerde de kullanılmıştı; hiç görülmemiş veri değildir.
- **Sızıntı denetimi.** 12 Ocak 2024 ve sonrasının bitişi, derecesi ve ganyanı karıştırıldı; o güne kadarki 35.615 at satırının 154 sütununda fark 0. Modül, ayrı yazılmış Python sürümüyle aynı değerleri verdi.

## Sıralama (v375 → v376)
| | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim, 11.649 koşu | 1,7487 → 1,7425 (z 5,5) | 35,82 → 35,99 (z 0,8) | 56,72 → 57,06 (z 1,6) | 70,88 → 71,09 (z 1,1) |
| **Doğrulama, 15.182 koşu** | **1,7472 → 1,7407 (z 7,1)** | **35,96 → 36,10 (z 0,8)** | **56,90 → 57,36 (z 2,7)** | **70,72 → 70,87 (z 0,9)** |
| Resmî kör kapı, 1.536 koşu | — | 34,2 → 34,2 (525 → 526) | 53,5 → 54,2 | 67,3 → 67,7 |

Log kaybı altı yarıyılın altısında iyileşti (z 1,4 · 1,4 · 3,4 · 5,3 · 2,3 · 3,9); 2024'ün ikinci yarısında ilk-1 %36,2 → 35,7 düştü. Deney biçimi (45 sütun) doğrulamada biraz daha iyiydi: log 1,7400, ilk-1 36,25, ilk-3 70,92; büyük tablo isteyen anlamlar uygulamaya alınmadı.

## Kupon (v375 → v376, 6/6 · 5/6+)
İki kuponlu kartın kolon fiyatı (`PRICE`) yeni olasılıkla, yine yalnız seçim döneminde, ortalama harcama bütçeye eşit olacak biçimde yenilendi. Harcama iki sürümde aynıdır.

| Bütçe | Tek kupon, doğrulama (2.897) | İki kupon, doğrulama (2.897) | Tek kupon, kör kapı (362) | İki kupon, kör kapı (362) |
|---|---|---|---|---|
| 100 TL | 167→169 · 749→778 | 183→191 · 834→870 | 13→18 · 78→74 | 18→20 · 85→78 |
| 150 TL | 213→210 · 884→903 | 221→235 · 969→994 | 18→20 · 99→92 | 21→23 · 99→96 |
| 180 TL | 221→234 · 938→955 | 252→252 · 1.038→1.058 | 22→22 · 100→101 | 23→24 · 108→108 |
| 300 TL | 302→298 · 1.060→1.109 | 327→350 · 1.241→1.264 | 34→34 · 113→119 | 35→34 · 126→127 |
| 600 TL | 425→421 · 1.352→1.387 | 460→490 · 1.530→1.527 | 45→49 · 146→137 | 55→51 · 153→150 |
| 1200 TL | 555→578 · 1.648→1.683 | 661→679 · 1.835→1.828 | 58→59 · 178→171 | 69→70 · 183→188 |
| **Toplam** | **1.883→1.910 · 6.631→6.815** (z 0,8 / 3,1) | **2.104→2.197 · 7.447→7.541** (z 3,0 / 1,9) | 190→202 · 714→694 | 221→222 · 754→747 |

Seçim döneminde aynı yön: tek 1.396→1.460 · 5.286→5.444, iki kupon 1.620→1.694 · 5.729→5.834.

**Kapı kuralı takıldı.** Son üç ayda tek kuponun 5/6+ sayısı 100, 150, 600 ve 1200 TL'de, tek isabeti 100 TL (%44,4 → 43,5) ve 300 TL'de (%46,8 → 46,3) düştü; farkların hiçbiri tek başına anlamlı değil (p ≥ 0,12). Kullanıcı sayıları görüp bu istisnayı onayladı ("v376 canlıya al").

## Denenip alınmayanlar
- **Kapanış ganyanı:** v370 olasılığının üstüne doğrulamada hiçbir şey eklemedi (z 0,0).
- **Küçük sinir ağı:** tek başına v370'ten iyi değil, karışımda katkısı yok.
- **Anne ve kardeşler, don rengi, ithal at, çoğu takı kodu:** katkı yok; anne sütunları çıkarılınca sonuç iyileşti.
- **Bütün 105 sütun birden:** seçimde 1,7458; seçilmiş paketten kötü.
- **Yalnız yeni eğitim ayarı, yeni sütun yok:** doğrulamada log 1,7456 (z 3,6), ilk-1 36,01, ilk-3 70,76. Kazancın büyük kısmı yeni bilgiden gelir.

## Sınırlar
- Birinci atın isabetindeki artış küçüktür: 15.182 koşuda 21 kazanan. Yerlide 100 koşunun yaklaşık 64'ünde birinci sıradaki at yine kaybeder.
- Arşiv satırı v376'dan önce cinsiyeti saklamıyordu. Canlıda bültenden, kör kapıda sınav dosyasındaki `sexes` tablosundan okunur; ikisi de koşudan önce bilinen program bilgisidir.
