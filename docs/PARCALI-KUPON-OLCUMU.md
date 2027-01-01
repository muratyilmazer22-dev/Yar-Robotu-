# Parçalı kupon ölçümü, 2027-01-01

**Sonuç: aynı para ve aynı olasılıkla parçalı kupon daha çok altılı tuttu; kâr ettirmez.** v374.0'da tek kuponun yanında ikinci kart olarak yayınlandı; tek kupon değişmedi.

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

## Sınırlar
- Kuponların biri yatırılmazsa ölçülen kazanç kalmaz.
- Tek kuponun tutup parçalının yattığı altılılar vardır.
- KURAL A geçerli değildir: bütçe artınca bir at kupondan çıkabilir.
- Model ya da kupon kuralı değişince `npm run split:gate` yeniden çalıştırılır ve karttaki sayılar (`EVIDENCE`) yenilenir.
