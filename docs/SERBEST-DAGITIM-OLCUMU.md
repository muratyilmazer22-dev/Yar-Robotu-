# Serbest dağıtım — tek kuponun iki eski kuralı, ölçüm kaydı, 2027-01-02

**Durum: v383.0, yayını onaylandı.** Kullanıcı 2027-01-02'de "v383 adayını hazırla" dedi; kör kapı kuralının tek isabetinde takıldığını görüp "v383 yarın gece çıksın" diye yayını onayladı. v382.0'da yoktur.

**Sonuç.** At sırası, olasılık ve para aynı kalırken yalnız atların ayaklara dağılımı değişince yerlide tek kupon daha çok tuttu: altı bütçenin toplamında 6/6 2.080 → **2.173**, 5/6+ 7.514 → **7.656** (3.240 altılı). Hiçbir bütçede düşüş yok, 19 çeyreğin 18'inde 6/6 arttı. Birinci atı bulma oranı değişmez. İki kuponlu kart bu kuralları zaten kullanmıyordu, o da değişmez.

## Ne bulundu
Tek kupon 6/6 ihtimalini en yüksek yapan dağılımı arar, ama iki eski kural onu sınırlıyordu:
1. **Karışık ayağa tek yasağı.** En karışık iki ayağa hiç tek at yazılmıyordu (`lib/free-single.js`, v344'ten beri). Yasak, parayı ihtimali az artıran atlara harcatıyordu.
2. **300 TL üstünde merdivenin 20 TL'den başlaması.** KURAL A (bütçe artınca at düşmez) küçük bütçelerin zorunlu teklerini 300 TL'ye taşıyordu (`lib/value-ladder.js`).

## Aday
- **300 TL altı:** bütçenin en iyi dağılımı, ayak yasağı yok.
- **300 TL ve üstü:** merdiven 300 TL'nin en iyi dağılımından başlar; 600, 1200, 2400, 4800 durakları bir öncekini içerir. **KURAL A aynen geçerlidir:** 17 bütçede 6.851 kuponda at düşmedi, bütçe aşılmadı, kurulamayan kupon yok.
- **Yabancı:** yalnız 300 TL altı (aşağıda).
- Uygulama: `lib/free-single.js` 2.0.0. Ölçülen deneme koduyla (`docs/deney/yerli/serbest-dagitim.patch`) 11.645 yerli kuponda aynı at sayılarını verdi. Geri dönüş: `freeSingle` bayrağı v366 dağıtımına döner, v382.0 dağıtımına dönmek için sürüm geri alınır.

## Uzun ölçüm, yerli
Olasılık v380.0 adayınındır. Seçim Temmuz 2022 – Haziran 2024, 2.335 altılı; doğrulama Temmuz 2024 – 1 Ocak 2027, 3.240 altılı. Harcama aynıdır (en çok 2 TL fark).

| 6/6 · 5/6+ | Seçim, şimdi | Seçim, aday | Doğrulama, şimdi | Doğrulama, aday |
|---|---|---|---|---|
| 100 TL | 138 · 591 | 141 · 606 | 179 · 859 | **183 · 873** |
| 150 TL | 178 · 693 | 183 · 709 | 240 · 995 | **240 · 1.001** |
| 180 TL | 190 · 750 | 189 · 758 | 267 · 1.070 | **271 · 1.081** |
| 300 TL | 231 · 861 | 242 · 887 | 321 · 1.218 | **357 · 1.254** |
| 600 TL | 329 · 1.078 | 335 · 1.107 | 454 · 1.537 | **480 · 1.567** |
| 1200 TL | 452 · 1.297 | 448 · 1.317 | 619 · 1.835 | **642 · 1.880** |
| **Toplam** | 1.518 · 5.270 | 1.538 · 5.384 | 2.080 · 7.514 | **2.173 · 7.656** |

Doğrulama toplamının farkı güne göre z 3,8 (6/6) ve z 3,4 (5/6+). Ayarlanan katsayı yoktur; iki kural kaldırılmıştır.

Ara bütçeler (doğrulama, 6/6): 80 TL 154 → 163, 120 TL 208 → 210, 220 TL 274 → 279. Seçimde 118 → 117, 149 → 156, 203 → 204.

**300 TL üstünde KURAL A'yı da bırakmak** ara bütçelerde biraz daha verir (450 TL 6/6 410 → 442, 900 TL 548 → 574), 1200 TL'de ise azaltır (642 → 631). Kullanıcının kuralı olduğu için aday onu korur.

## Resmî kör kapı (v383.0 adayı), 1 Ekim – 31 Aralık 2026
`npm run blind:summary` ve 180 TL için `npm run split:gate`. Sıralama v382.0 ile aynıdır, yalnız dağıtım değişir. Bu dönem önceki deneylerde de kullanıldı.

| v382 → v383 | Yerli 6/6 (362) | 5/6+ | 4/6+ | Tek isabeti | Yabancı 6/6 (794) | 5/6+ | Tek isabeti |
|---|---|---|---|---|---|---|---|
| 100 TL | 13 → 13 | 75 → 75 | 183 → 190 | %44,7 → **43,7** | 40 → 41 | 199 → 200 | %46,8 → **45,5** |
| 150 TL | 21 → 21 | 97 → 97 | 202 → 204 | %45,7 → **45,3** | 51 → 52 | 240 → 243 | %47,6 → **46,7** |
| 180 TL | 23 → 23 | 97 → 101 | | | 58 → 58 | 272 → 274 | |
| 300 TL | 29 → 34 | 113 → 118 | 227 → 233 | %49,0 → **47,4** | 74 · aynı | 311 · aynı | aynı |
| 600 TL | 46 → 49 | 140 → 144 | 263 → 267 | %52,0 → **49,6** | 116 · aynı | 378 · aynı | aynı |
| 1200 TL | 64 → 69 | 180 → 182 | 293 → 293 | %53,8 → **51,3** | 162 · aynı | 446 · aynı | aynı |
| Toplam | 196 → **209** | 702 → **717** | | | 501 → **503** | 1.846 → **1.852** | |

- **Kapı kuralı yalnız "tek isabeti" yüzünden takıldı.** Kupon artık karışık ayaklara da tek yazdığı için yazılan tek sayısı artar (100 TL yerli 651 → 687), tutma oranı düşer. 6/6 ve 5/6+ hiçbir bütçede düşmedi.
- **Yabancıda 300 TL ve üstü neden aynı.** Serbest dağıtım orada kör kapıda 600 TL 5/6+ 378 → 370 ve 1200 TL 6/6 162 → 160 verdi; alınmadı. 300 TL altında uzun ölçüm de arttı (Temmuz 2024'ten beri 4.333 altılı, 6/6 · 5/6+): 100 TL 215 · 970 → 219 · 981, 150 TL 270 · 1.153 → 272 · 1.155, 180 TL 292 · 1.264 → 298 · 1.271.
- Yerlide bu üç ayın geri dönüşü 150 TL ve üstünde %100'ün üstündedir (%102-166); tek bir 48.417 TL'lik ikramiyeden gelir, o çıkınca hepsi %100'ün altındadır. Kâr kanıtı değildir.

## İkinci bulgu: tek kuponda da tutarı sistem seçerse
İki kuponlu kartta v375'ten beri olan kural (bütçenin %75-125'i; ek para ihtimali ortalamadan çok artırıyorsa üste, az artırıyorsa alta) tek kupona uygulandı. **Ortalama harcama iki tarafta da aynıdır.** Taban yukarıdaki serbest dağıtımdır (300 TL üstünde KURAL A'sız biçimi).

| 6/6 · 5/6+ | Seçim, sabit | Seçim, tutarı sistem seçer | Doğrulama, sabit | Doğrulama, tutarı sistem seçer |
|---|---|---|---|---|
| 80 TL | 117 · 555 | 129 · 565 | 163 · 808 | 175 · 821 |
| 100 TL | 141 · 606 | 145 · 622 | 183 · 873 | 206 · 887 |
| 120 TL | 156 · 649 | 167 · 673 | 210 · 927 | 232 · 935 |
| 150 TL | 183 · 709 | 177 · 708 | 240 · 1.001 | 259 · 1.024 |
| 180 TL | 189 · 758 | 189 · 751 | 271 · 1.081 | 285 · 1.080 |
| 220 TL | 204 · 782 | 217 · 803 | 279 · 1.110 | 302 · 1.102 |
| 300 TL | 242 · 887 | 252 · 922 | 357 · 1.254 | 362 · 1.267 |
| 600 TL | 328 · 1.105 | 340 · 1.085 | 480 · 1.558 | 498 · 1.548 |
| 1200 TL | 462 · 1.327 | 477 · 1.325 | 630 · 1.873 | 654 · 1.880 |
| **100·150·180·300·600·1200 toplamı** | 1.545 · 5.392 | 1.580 · 5.413 (z 1,7 · 0,7) | 2.161 · 7.640 | **2.264 · 7.686** (z 4,5 · 1,2) |

- Kolonun fiyatı her dönemde ortalama harcamayı eşitleyecek biçimde olasılıklardan bulundu; sonuçlar okunmadı. Yalnız seçim döneminin fiyatıyla doğrulamada harcama yaklaşık %3 artar (180 TL: 271 → 291).
- 180 TL yazan kullanıcıya altılıya göre 135 – 225 TL arası kupon çıkar. Yazılan bütçe aşılabildiği için **kullanıcının seçimi olmalıdır**.
- Kolay altılıda ikramiye küçüktür: 6/6 sayısının artması kârın arttığı anlamına gelmez, kâr ölçülmedi.
- Resmî kör kapıda ve yabancıda 2 Ocak gecesi ölçüldü (aşağıdaki bölüm): yerlide arttı, yabancıda artmadı.
- İki kuponlu kart yine önde: aynı dönemde altı bütçe toplamı 2.505 · 8.265 (harcaması yaklaşık %4 fazla).

## İkinci bulgunun uygulama koduyla ölçümü (2 Ocak gecesi)
Yukarıdaki tablo KURAL A'sız araştırma koduyladır. Burada kuponu yayına hazır v383.0 kodu kurar (300 TL ve üstünde KURAL A'lı merdiven) ve her altılı kendi AGF'sini okur. Kolon fiyatı yalnız seçim dönemindeki olasılıklardan bulundu; doğrulama ve kapı için değiştirilmedi.

| 6/6 · 5/6+ | Sabit tutar | Tutarı sistem seçer |
|---|---|---|
| Doğrulama, 3.240 yerli altılı, altı bütçe | 2.130 · 7.611 | **2.204 · 7.688** (z 5,1 · 3,0; harcama yaklaşık %3 fazla) |
| Doğrulama, dokuz küçük bütçe (60-290 TL), harcama eşit | 2.104 · 8.846 | **2.216 · 8.918** (z 4,4 · 1,7) |
| Resmî kapı, yerli, 362 altılı, altı bütçe | 209 · 717 | **219 · 722** (harcama yaklaşık %3 az) |
| Resmî kapı, yabancı, 794 altılı, altı bütçe | 503 · 1.852 | 497 · 1.849 (harcama yaklaşık %5 az) |

- Yerli kapıda 150 TL geriledi (6/6 21 → 20, 5/6+ 97 → 94); öteki bütçelerde 6/6 ve 5/6+ düşmedi. Kapı kuralı bu yüzden takılır.
- 300 TL'de tutar değişmez: KURAL A'nın ilk durağı 300 TL'dir, 225 TL'ye inmek kuralı bozar.
- En büyük kazanç 220 TL'dedir (doğrulama, eşit harcama: 271 → 298), çünkü orada bütçenin bir kısmı harcanmadan kalıyordu.
- **Yabancıda alınmaz.** Yerlide alınacaksa yazılan bütçeyi aşabildiği için kullanıcının açık seçimi gerekir.
- Kod: `docs/deney/yerli/tutar383.js`, `tutarbak.py`, `fiyat384.py`.

### Aynı altılılarda üç seçenek
Yerli, aynı olasılık, v383.0 kupon kodu, 100 · 180 · 300 · 600 TL. Parantez içi ortalama harcamadır.

| Doğrulama, 3.240 altılı, 6/6 · 5/6+ | Tek kupon | Tek kupon, tutarı sistem seçer | İki kuponlu kart (uygulamada var) |
|---|---|---|---|
| 100 TL | 179 · 867 (98 TL) | 203 · 886 (101 TL) | 210 · 945 (105 TL) |
| 180 TL | 268 · 1.063 (180 TL) | 281 · 1.081 (185 TL) | **306 · 1.149** (190 TL) |
| 300 TL | 342 · 1.247 (298 TL) | 342 · 1.247 (298 TL) | **395 · 1.362** (314 TL) |
| 600 TL | 470 · 1.554 (597 TL) | 476 · 1.563 (609 TL) | **550 · 1.679** (626 TL) |
| Toplam | 1.259 · 4.731 | 1.302 · 4.777 | **1.461 · 5.135** |

Seçim döneminde (2.335 altılı) sıra aynıdır: 885 · 3.348, 906 · 3.353, 998 · 3.592. İki kuponlu kart tek kuponun tutarını otomatik yapmaktan daha çok kazandırır ve zaten canlıdadır. Kod: `docs/deney/yerli/ucu.py`.

## Aynı gün denenen, kazanç vermeyen dağıtım fikirleri (seçim dönemi)
- Olasılığı dağıtımda keskinleştirmek ya da yumuşatmak (üs 0,85 – 1,15), AGF karıştırmak, her ata küçük pay eklemek: 6/6 toplamı 1.545'e karşı 1.496 – 1.554, en yükseği z 1,2.
- İki kuponu tek ayaktan bölmek yerine tamamen serbest ve örtüşen iki kutu olarak kurmak: beklenen ihtimal aynı, 305 → 305. Bugünkü bölme zaten en iyisidir.

## Sınırlar
- Kâr iddiası değildir; geri dönüş yine %100'ün altında beklenir.
- Ölçümde eküri ortakları uzun dönemde ayrı at sayıldı; resmî kapı kodu uygulamanın kendi eküri kuralını kullanır.
