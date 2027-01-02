# Parçalı kupon ölçümü, 2027-01-01

**Sonuç: aynı para ve aynı olasılıkla parçalı kupon daha çok altılı tuttu; kâr ettirmez.** v374.0'da tek kuponun yanında ikinci kart olarak yayınlandı; tek kupon değişmedi. **v375.0'dan beri en çok iki kupon yazar ve yerlide toplam tutarı kendisi seçer** (aşağıda "İki kupon ve otomatik tutar"). Bu bölüme kadarki tablolar üç kuponlu, sabit tutarlı v374.0 kuralınındır.

## Nasıl ölçüldü
- **Kural.** Aynı bütçe, bir ayaktan bölünen en çok üç kupon, ortak kolon yok, her kupon en az 20 TL (`lib/split-coupon.js`). Sonuç, en çok ayak bilen kuponundur.
- **Uzun dönem (yerli).** v370.0 modelinin tarifi, üç ayda bir yalnız geçmişle yeniden eğitildi. Olasılık da tek kupon da canlı kuralla aynıdır. Ham arşiv depoda yoktur, bu bölüm depodan tekrarlanamaz.
- **Kör kapı (yerli ve yabancı).** `npm run split:gate`: 1 Ekim 2026 sonrası, kazanan iki kupon kurulduktan sonra okunur.
- Kural daha önce (31 Aralık 2026, v366.0 motoruyla) aynı yılların bir bölümünde denenmişti; uzun dönem ilk kez görülen veri değildir. Bu ölçümde önceden yazılan aday beş kupona kadar bölmekti; 6/6 eşiğini (z ≥ 2) 1,8 ile kaçırdı ve üç kupondan iyi çıkmadı. Üç kupon eşiği geçti.

## Uzun dönem, yerli (tek → parçalı)

| Bütçe | 6/6, Tem 2022 – Haz 2024 (2.334) | 5/6+ | 6/6, Tem 2024 – Eyl 2026 (2.897) | 5/6+ | 1 TL'ye dönen |
|---|---|---|---|---|---|
| 100 TL | 128 → 134 | 573 → 627 | 167 → 170 | 749 → 808 | 0,89 → 0,70 |
| 150 TL | 159 → 166 | 693 → 746 | 213 → 216 | 884 → 948 | 0,85 → 0,70 |
| 180 TL | 170 → 189 | 761 → 800 | 221 → 241 | 938 → 1.024 | 0,73 → 0,72 |
| 300 TL | 208 → 252 | 869 → 958 | 302 → 323 | 1.060 → 1.227 | 0,75 → 0,78 |
| 600 TL | 306 → 342 | 1.082 → 1.168 | 425 → 446 | 1.352 → 1.519 | 0,67 → 0,70 |
| 1200 TL | 425 → 505 | 1.308 → 1.434 | 555 → 629 | 1.648 → 1.817 | 0,56 → 0,69 |

Gün bazında toplam: ilk dönem z 5,6 (6/6) ve 8,3 (5/6+), ikinci dönem z 4,0 ve 11,4. 100 ve 150 TL'de 6/6 farkı küçüktür (ikinci dönemde üçer altılı); oradaki kazanç 5/6+ sayısındadır. 100-150 TL'de dönen para azaldı: tek kuponun tuttuğu birkaç yüksek ikramiyeyi parçalı kaçırdı.

## Kör kapı, 1 Ekim – 29 Aralık 2026 (tek → parçalı)

| Bütçe | Yerli 6/6 (362) | 5/6+ | Yabancı 6/6 (794) | 5/6+ |
|---|---|---|---|---|
| 100 TL | 13 → 16 | 78 → 83 | 44 → 46 | 195 → 197 |
| 150 TL | 18 → 19 | 99 → 99 | 52 → 56 | 219 → 241 |
| 180 TL | 22 → 23 | 100 → 107 | 53 → 61 | 239 → 264 |
| 300 TL | 34 → 35 | 113 → 121 | 73 → 82 | 287 → 310 |
| 600 TL | 45 → 54 | 146 → 151 | 109 → 116 | 367 → 396 |
| 1200 TL | 58 → 68 | 178 → 187 | 159 → 173 | 447 → 484 |

Toplam z: yerli 1,9 (6/6) ve 1,8 (5/6+), yabancı 2,8 ve 4,8. Yabancıda uzun dönem bu motorla ölçülmedi.

## Denenip alınmayan kural: ortak tek sınırı
Bir ayakta bütün kuponlar aynı ata tek güveniyorsa o at kaybedince hepsi birden yatar. 120 TL'de kupon başına ortalama 1,4 ortak tek vardır, altılıların %59'u buradan yatar. İki kural önceden yazılıp ölçüldü (aynı para, en çok üç kupon; 6/6 · 5/6+):

| Kural | 120 TL, Tem 2022 – Haz 2024 | 120 TL, Tem 2024 – Eyl 2026 | 180 TL, Tem 2022 – Haz 2024 | 180 TL, Tem 2024 – Eyl 2026 |
|---|---|---|---|---|
| **Sınır yok (canlı)** | 147 · 694 | 197 · 866 | 189 · 800 | 241 · 1.024 |
| En çok bir ortak tek | 142 · 679 | 192 · 865 | 186 · 806 | 239 · 1.028 |
| Hiç ortak tek yok | 140 · 682 | 187 · 876 | 179 · 803 | 241 · 1.029 |

İkisi de 6/6 sayısını artırmadı (ikinci dönem z -0,9 ve -1,0; eşik z ≥ 2 idi). Ortak teke eklenen ikinci atın parası öteki ayaklardan çıkar, kupon bu kez oralardan yatar.

## İki kupon ve otomatik tutar (v375.0, canlı kural)
Soru kullanıcıdan geldi: üçüncü kupona gerek kalmasın, 120 TL yazınca sistem 90 ya da 150 TL seçebilsin.

- **Tutar.** Bütçenin 0,75 · 0,83 · 0,92 · 1 · 1,08 · 1,17 · 1,25 katından `ihtimal − λ × kolon` en yüksek olan. λ bütçeye göre tek tablodur (`PRICE`); yalnız Temmuz 2022 – Haziran 2024 yerli altılılarında, ortalama harcama bütçeye eşit olacak biçimde bulundu. Sonraki dönemler ve yabancı kullanılmadı.
- **Ön kayıt.** Kural, λ dönemi ve yabancı ölçütü sonuçlardan önce yazıldı.

Yerli, 6/6 · 5/6+ (ortalama harcama):

| Bütçe | Tek kupon, Tem 2024 – Eyl 2026 (2.897) | v374.0 | **v375.0** | v374.0, Tem 2022 – Haz 2024 (2.334) | **v375.0** |
|---|---|---|---|---|---|
| 100 TL | 167 · 749 (98) | 170 · 808 (100) | **183 · 834 (104)** | 134 · 627 | 133 · 633 |
| 150 TL | 213 · 884 (149) | 216 · 948 (150) | **221 · 969 (156)** | 166 · 746 | 168 · 746 |
| 180 TL | 221 · 938 (180) | 241 · 1.024 (180) | **252 · 1.038 (187)** | 189 · 800 | 196 · 792 |
| 300 TL | 302 · 1.060 (298) | 323 · 1.227 (300) | **327 · 1.241 (312)** | 252 · 958 | 249 · 954 |
| 600 TL | 425 · 1.352 (596) | 446 · 1.519 (600) | **460 · 1.530 (623)** | 342 · 1.168 | 369 · 1.194 |
| 1200 TL | 555 · 1.648 (1.191) | 629 · 1.817 (1.199) | **661 · 1.835 (1.237)** | 505 · 1.434 | 505 · 1.410 |

Kazancın bir kısmı ortalama %4 fazla harcamadandır. 120 ve 180 TL'de v374.0 aynı ortalama harcamayla kurulunca 6/6 farkı z 2,6, 5/6+ farkı z -0,5: 6/6 biraz artar, 5/6+ aynı kalır. Dönen para değişmez (180 TL'de %72 → %70).

Kör kapı, 1 Ekim – 29 Aralık 2026 (`npm run split:gate`, tek → v375.0):

| Bütçe | Yerli 6/6 (362) | 5/6+ | Harcama | Yabancı 6/6 (794) | 5/6+ |
|---|---|---|---|---|---|
| 100 TL | 13 → 18 | 78 → 85 | 97 → 97 | 44 → 43 | 195 → 195 |
| 150 TL | 18 → 21 | 99 → 99 | 148 → 144 | 52 → 59 | 219 → 230 |
| 180 TL | 22 → 23 | 100 → 108 | 179 → 173 | 53 → 61 | 239 → 263 |
| 300 TL | 34 → 35 | 113 → 126 | 296 → 286 | 73 → 82 | 287 → 306 |
| 600 TL | 45 → 55 | 146 → 153 | 593 → 569 | 109 → 116 | 367 → 390 |
| 1200 TL | 58 → 69 | 178 → 183 | 1.185 → 1.128 | 159 → 172 | 447 → 480 |

- **Yabancıda otomatik tutar yok.** Aynı λ ile altı bütçenin toplamında 6/6 -19, 5/6+ -78 ve harcama %10 az çıktı; ön kayıtlı ölçüt tutmadı. Yabancıda tutar bütçedir.
- **İki kupona inmenin bedeli.** Yabancıda üç kupondan ikiye: 6/6 534 → 533, 5/6+ 1.892 → 1.864 (altı bütçe toplamı).
- **Kolay altılıda iki, zor altılıda üç kupon** fark etmedi: 120 TL 197 · 866 → 196 · 869, 180 TL 241 · 1.024 → 240 · 1.023.

## Yeni olasılıkla yenileme (v376.0)
Yerli model değişince (`lib/card-signals.js`) λ aynı yöntemle, yine yalnız Temmuz 2022 – Haziran 2024 altılılarında yeniden bulundu; eski λ ile harcama %4 düşüyordu. Kural değişmedi. Karttaki sayılar bu tablodandır (yerli, Temmuz 2024 – Eylül 2026, 2.897 altılı, 6/6 · 5/6+, ortalama harcama):

| Bütçe | Tek kupon | İki kupon |
|---|---|---|
| 100 TL | 169 · 778 (98) | 191 · 870 (104) |
| 150 TL | 210 · 903 (149) | 235 · 994 (157) |
| 180 TL | 234 · 955 (180) | 252 · 1.058 (188) |
| 300 TL | 298 · 1.109 (298) | 350 · 1.264 (312) |
| 600 TL | 421 · 1.387 (596) | 490 · 1.527 (622) |
| 1200 TL | 578 · 1.683 (1.190) | 679 · 1.828 (1.243) |

Kör kapı tablosu ve v375 ile kıyas: [`AT-ISABETI-DENEYI.md`](AT-ISABETI-DENEYI.md). Yabancı değişmedi.

## Yeni olasılıkla yenileme (v377.0)
Yerli model değişti (`lib/form-sequence.js`); λ aynı kaldı, çünkü harcama %1'den az oynadı. Karttaki sayılar bu tablodandır (yerli, Temmuz 2024 – Eylül 2026, 2.896 altılı, 6/6 · 5/6+, ortalama harcama). v376 sütunu aynı kodla yeniden ölçüldü ve yukarıdaki kayıttan biraz düşük çıktı; kıyas bu yüzden yalnız bu tablonun içinde yapılmalıdır.

| Bütçe | Tek kupon, v376 | Tek kupon, v377 | İki kupon, v376 | İki kupon, v377 |
|---|---|---|---|---|
| 100 TL | 160 · 749 (98) | 160 · 761 (98) | 188 · 830 (102) | 188 · 841 (102) |
| 150 TL | 207 · 879 (149) | 205 · 867 (149) | 233 · 941 (154) | 225 · 959 (154) |
| 180 TL | 229 · 946 (180) | 231 · 955 (180) | 256 · 1.012 (184) | 257 · 1.037 (185) |
| 300 TL | 299 · 1.048 (298) | 290 · 1.073 (298) | 337 · 1.213 (305) | 331 · 1.216 (307) |
| 600 TL | 402 · 1.345 (596) | 404 · 1.357 (596) | 471 · 1.467 (609) | 471 · 1.505 (612) |
| 1200 TL | 543 · 1.623 (1.190) | 533 · 1.648 (1.190) | 647 · 1.759 (1.211) | 641 · 1.787 (1.217) |
| **Toplam** | 1.840 · 6.590 | 1.823 · 6.661 | 2.132 · 7.222 | 2.113 · 7.345 |

6/6 toplamı düştü, 5/6+ arttı; ayrıntı: [`GIDISAT-AGI-OLCUMU.md`](GIDISAT-AGI-OLCUMU.md). Yabancı değişmedi.

## Yeni olasılıkla yenileme (v378.0 adayı)
Yerli model değişti (`lib/running-position.js`); λ aynı kaldı. v378 yayınlanmadı (yerli, Temmuz 2024 – Eylül 2026, 2.896 altılı, 6/6 · 5/6+, ortalama harcama). v377 sütunu aynı kodla yeniden ölçüldü ve yukarıdaki kayıttan birkaç altılı farklı çıktı; kıyas bu yüzden yalnız bu tablonun içinde yapılmalıdır.

| Bütçe | Tek kupon, v377 | Tek kupon, v378 | İki kupon, v377 | İki kupon, v378 |
|---|---|---|---|---|
| 100 TL | 164 · 753 (98) | 163 · 758 (98) | 187 · 836 (102) | 191 · 832 (103) |
| 150 TL | 207 · 865 (149) | 199 · 884 (149) | 225 · 956 (154) | 240 · 969 (155) |
| 180 TL | 229 · 946 (180) | 227 · 959 (180) | 253 · 1.037 (185) | 258 · 1.015 (186) |
| 300 TL | 292 · 1.076 (298) | 294 · 1.092 (298) | 328 · 1.226 (306) | 350 · 1.236 (308) |
| 600 TL | 412 · 1.349 (596) | 413 · 1.358 (596) | 470 · 1.489 (612) | 486 · 1.481 (617) |
| 1200 TL | 540 · 1.646 (1.190) | 555 · 1.648 (1.191) | 641 · 1.782 (1.217) | 643 · 1.773 (1.223) |
| **Toplam** | 1.844 · 6.635 | 1.851 · 6.699 | 2.104 · 7.326 | 2.168 · 7.306 |

İki kuponun 6/6 toplamı arttı (z 2,4), 5/6+ değişmedi (z -0,5); ayrıntı: [`SON-800-OLCUMU.md`](SON-800-OLCUMU.md). Yabancı değişmedi.

## Yeni olasılıkla yenileme (v380.0 adayı)
Yerli model kayıp yarış günleriyle yeniden eğitildi (`docs/YENI-FIKIRLER-OLCUMU.md`); paylar ve λ aynı kaldı. Karttaki sayılar bu tablodandır (yerli, Temmuz 2024 – Eylül 2026, 2.896 altılı, 6/6 · 5/6+, ortalama harcama).

| Bütçe | Tek kupon, v377 | Tek kupon, v380 | İki kupon, v377 | İki kupon, v380 |
|---|---|---|---|---|
| 100 TL | 164 · 753 (98) | 169 · 785 (97) | 187 · 836 (102) | 197 · 873 (106) |
| 150 TL | 207 · 865 (149) | 218 · 908 (149) | 225 · 956 (154) | 256 · 985 (159) |
| 180 TL | 229 · 946 (180) | 243 · 975 (180) | 253 · 1.037 (185) | 284 · 1.062 (191) |
| 300 TL | 292 · 1.076 (298) | 290 · 1.106 (297) | 328 · 1.226 (306) | 362 · 1.258 (316) |
| 600 TL | 412 · 1.349 (596) | 408 · 1.399 (595) | 470 · 1.489 (612) | 511 · 1.535 (630) |
| 1200 TL | 540 · 1.646 (1.190) | 558 · 1.669 (1.189) | 641 · 1.782 (1.217) | 675 · 1.799 (1.244) |
| **Toplam** | 1.844 · 6.635 | 1.886 · 6.842 | 2.104 · 7.326 | 2.285 · 7.512 |

İki kupon 6/6 z 4,8, 5/6+ z 3,2; harcama ortalama %2,7 arttı. Yabancı değişmedi.

## Yeni olasılıkla yenileme (v379.0 adayı)
Yerli model değişti (`lib/overlooked-horse.js`, ağın payı); λ aynı kaldı. v379 yayınlanmadı (yerli, Temmuz 2024 – Eylül 2026, 2.896 altılı, 6/6 · 5/6+, ortalama harcama).

| Bütçe | Tek kupon, v377 | Tek kupon, v379 | İki kupon, v377 | İki kupon, v379 |
|---|---|---|---|---|
| 100 TL | 164 · 753 (98) | 179 · 769 (97) | 187 · 836 (102) | 197 · 857 (105) |
| 150 TL | 207 · 865 (149) | 211 · 904 (149) | 225 · 956 (154) | 249 · 988 (157) |
| 180 TL | 229 · 946 (180) | 226 · 960 (180) | 253 · 1.037 (185) | 278 · 1.045 (189) |
| 300 TL | 292 · 1.076 (298) | 300 · 1.085 (298) | 328 · 1.226 (306) | 365 · 1.257 (313) |
| 600 TL | 412 · 1.349 (596) | 415 · 1.367 (595) | 470 · 1.489 (612) | 490 · 1.516 (626) |
| 1200 TL | 540 · 1.646 (1.190) | 555 · 1.652 (1.189) | 641 · 1.782 (1.217) | 647 · 1.799 (1.242) |
| **Toplam** | 1.844 · 6.635 | 1.886 · 6.737 | 2.104 · 7.326 | 2.226 · 7.462 |

İki kupon 6/6 z 3,6, 5/6+ z 2,7; harcama ortalama %2 arttı. Yabancı değişmedi.

## Sınırlar
- Kuponların biri yatırılmazsa ölçülen kazanç kalmaz.
- Tek kuponun tutup parçalının yattığı altılılar vardır.
- KURAL A geçerli değildir: bütçe artınca bir at kupondan çıkabilir.
- Model ya da kupon kuralı değişince `npm run split:gate` yeniden çalıştırılır ve karttaki sayılar (`EVIDENCE`) yenilenir.

## Yeni tek kuponla yenileme (v383.0 adayı)
Tek kuponun dağıtımı değişti (`lib/free-single.js`, [`SERBEST-DAGITIM-OLCUMU.md`](SERBEST-DAGITIM-OLCUMU.md)); iki kuponun kuralı, tutarı ve λ aynı. Karttaki sayılar bu ölçümdendir (180 TL, tek → iki, 6/6 · 5/6+): yerli, Temmuz 2024 – Eylül 2026, 2.896 altılı 247 → 284 · 983 → 1.062; yabancı, Ekim – Aralık 2026, 794 altılı 58 → 58 · 274 → 281. Yerlide altı bütçenin toplamı: tek kupon 1.886 · 6.842 → 1.970 · 6.972, iki kupon 2.285 · 7.512 → 2.285 · 7.510.

## Yeni yabancı olasılıkla yenileme (v382.0 adayı)
Yabancı olasılık değişti (`lib/foreign-history.js`); kural ve tutar aynı. Karttaki yabancı sayılar bu ölçümdendir (`npm run split:gate`, Ekim – Aralık 2026, 794 altılı, 180 TL, tek → iki): 6/6 58 → 58, 5/6+ 272 → 281, harcama 179 → 180 TL. Altı bütçenin toplamında parçalı kupon yine öndedir: 6/6 501 → 524, 5/6+ 1.846 → 1.969 (v381.0 adayında 180 TL 54 → 67 · 244 → 259). Altı bütçe: [`YABANCI-UZUN-GECMIS-OLCUMU.md`](YABANCI-UZUN-GECMIS-OLCUMU.md). Yerli değişmedi.
