# Kazanan atlar ile bizim yanan atlarımız — ölçüm kaydı, 2027-01-02

**Sonuç.** Kupona yazıp yanan atlarımızda şanstan ayrılan bir ortak özellik yok; fark, **kupona yazmadığımız kazananlarda**. O tip: az koşmuş ve az tanıdığımız, son galibiyeti farklı, son dereceleri kendi gücümüze göre yüksek, önde koşabilen at. Sinir ağı bu atları ağaçlardan iyi görüyor ama olasılıktaki payı küçük. Ağın payı büyütülüp üç işaret eklenince (aşağıda "Yeni paket") v377'ye karşı ilk-1 %36,35 → 36,61, 6/6 tek kuponda 2.023 → 2.099, iki kuponda 2.304 → 2.440 oldu; altı bütçenin altısında da arttı. Son üç ayda ilk-1 yine geriledi (%34,8 → 34,3). v379.0 adayı olarak uygulamaya hazırlandı (`lib/overlooked-horse.js`).

Ölçüm: yerli, v378 adayının üç ayda bir yalnız geçmişle eğitilen olasılığı. Seçim Temmuz 2022 – Haziran 2024 (11.649 koşu), doğrulama Temmuz 2024 – 1 Ocak 2027 (15.229 koşu). Ham arşiv depoda yoktur, sayılar depodan tekrarlanamaz.

## Birinci atımız yandığında
Doğrulamada 9.696 koşu. Kazanan, sıralamamızda: 2. at %34, 3. at %21, 4. at %15, 5. ve gerisi %30.

Gözle görünen farkların hepsi beklenen farktır: kazananın halk payı ve gücü bizim attan düşüktür, çünkü birinciyi zaten en yüksek olandan seçiyoruz. Soru, **modelin beklemediği** bir fark olup olmadığıdır. 178 özellikte kazananın saha içi yeri, modelin o koşu için beklediğiyle kıyaslandı. Önceki 1.150 ikili eşleşme denemesi saf şans çıkmıştı; burada z yayılımı 1,58 ve 1,42 (şans 1), iki dönemin ilintisi 0,26: az ama gerçek bir artık var.

| Atın koşudaki yeri | Kazanan / modelin beklediği, seçim | Doğrulama |
|---|---|---|
| En çok tanıdığımız dörtte bir | 0,960 (z -2,7) | **0,949 (z -3,8)** |
| ikinci | 1,000 | 0,988 |
| üçüncü | 1,030 | 1,017 |
| En az tanıdığımız dörtte bir | 1,024 (z 1,4) | **1,060 (z 4,1)** |

"Tanımak", zincir puanındaki belirsizliktir (`chain:doubt`): az koşmuş, uzun ara vermiş ya da derecesi yazılmamış atta yüksektir. Halk da aynı yanılgıdadır (AGF'ye göre 0,924 ve 1,062). Aynı yönde, daha zayıf çıkanlar: çok koşmuş at, önde koşma puanı düşük at, son galibiyeti az farklı at.

## İlk katmanlar (katsayı yalnız seçim döneminden)
| Katman | Doğrulama log kaybı | ilk-1 | ilk-3 |
|---|---|---|---|
| Az tanınan at | z 3,7 | 36,33 → 36,44 | 71,21 → 71,11 |
| Altılı bağlamı + son galibiyet farkı (ön kayıtlı) | z 5,1 | 36,33 → 36,46 | 71,21 → 71,15 |
| **Üçü birlikte** | **1,7331 → 1,7297 (z 6,1)** | **36,33 → 36,46 (z 1,1)** | **71,21 → 71,18** |
| 178 özelliğin hepsi, güçlü cezalı doğrusal | z 1,1 | 36,33 → 36,44 | 71,21 → 71,09 |
| 178 özelliğin hepsi, ağaç | z 1,4 | 36,33 → 36,26 | 71,21 → 71,17 |

- **Altılı bağlamı.** AGF altılı oynayanların payıdır. Öteki ayaklar zorsa oyuncu bu ayakta favoriye sığınıyor ve favori olduğundan büyük görünüyor (seçim z -5,9).
- **Ön kayıt.** İki işaretli paketin ölçütü, açılmadan önce yazıldı: log z ≥ 2; ilk-1, ilk-3 ve dört kupon toplamı düşmesin. **Tutmadı:** ilk-3 0,06 puan, tek kupon 5/6+ 4 altılı düştü. Bu yüzden kendiliğinden alınmadı.
- **Açıklama.** "Az tanınan at" ön kayıtlı değildir; iki döneme birlikte bakılarak bulundu. Doğrulama sayısı bu işaret için biraz iyimserdir. 178 özellik içinde seçim ve doğrulamada birlikte bu kadar yüksek z (3,2 ve 5,5) şansla beklenmez.

## Kupon (3.240 altılı, altı bütçe toplamı, 6/6 · 5/6+)
| | Tek kupon | İki kupon |
|---|---|---|
| v377 (canlı) | 2.023 · 7.312 | 2.304 · 8.061 |
| v378 adayı | 2.044 · 7.369 | 2.368 · 8.047 |
| v378 + iki işaret | 2.088 · 7.365 | 2.391 · 8.142 |
| v378 + üç işaret | 2.067 · 7.378 | **2.399 (v377'ye karşı z 3,1)** · 8.141 |

Son üç ay (1.558 koşu), üç işaret: log kaybı v378'e göre iyi (z 2,4), ilk-1 %34,53 → 33,95. Resmî kör kapı o döneme baktığı için takılması beklenir; uygulama biçimi olmadığından çalıştırılmadı.

## Kupondaki yanan atlar ve kaçırdığımız kazananlar
Uygulamanın kupon kodu, 180 TL tek kupon, 26.814 ayak. Kazanan ayakların %66,1'inde kupondaydı, model %65,4 bekliyordu; ayak başına 2,72 at yazıldı. 173 özelliğin 692 dilimi ve 220 bin ikili eşleşmesi, birbirinden bağımsız iki yarıda (tek ve çift yarıyıllar) ayrı ayrı ölçüldü. Gerçek bir fark iki yarıda da çıkmalıdır.

| | Tek özellik: iki yarının ilintisi | İkililer: ilinti | İki yarıda da z ≥ 3 |
|---|---|---|---|
| Kupona yazdığımız atlar | +0,06 (şans 0,01) | +0,015 (şans 0,012) | 0 (şans 0) |
| **Kupon dışı atlar** | **+0,29 (şans 0,03)** | **+0,173 (şans -0,001)** | 5 (şans 0) |

Kupon dışı atlarda kazanan / modelin beklediği:

| Özellik | Oran | z, iki yarı |
|---|---|---|
| son galibiyeti sahadakilere göre farklı | 1,071 | 2,0 · 3,0 |
| son derecesi (kendi gücümüz) yüksek | 1,056 | 1,7 · 2,9 |
| az tanıdığımız at | 1,054 | 2,0 · 2,1 |
| önde koşma puanı yüksek | 1,045 | 2,0 · 1,7 |
| çok koşmuş at | 0,939 | -1,6 · -2,8 |
| isim oranları düşük at | 0,948 | -1,5 · -2,6 |
| son galibiyetini geriden gelerek alan | 0,916 | -1,9 · -3,3 |

## Yanlışlarımızdan öğrenme
Model geçmişte hangi atta, jokeyde, antrenörde, sahipte, babada, hipodromda ne yöne yanıldı (yalnız önceki günler)? 18 hafıza ve "bir önceki koşusunda bizi yakan / şaşırtan at" gibi 7 işaret denendi. Yalnız **hipodrom × sıramız** iki dönemde de tuttu (seçim z 3,3, doğrulamada kendi z 3,2: bazı hipodromlarda sıralamamız daha iyi tutuyor), kazancı küçük (z 1,7) ve paketin içinde anlamsızlaştı. Bizi yakan at bir sonraki koşusunda beklenenden farklı koşmuyor.

## Yeni paket: ağın payı + üç işaret
Ağaç, doğrusal ve ağ payları seçim döneminden yeniden hesaplandı: 0,6 · 0,2 · 0,3 yerine yaklaşık **0,51 · 0,00 · 0,66**. Üç işaret (az tanınan at, altılı bağlamı, son galibiyet farkı) aynı hesaba girdi. Katsayıların hiçbiri doğrulamadan gelmez.

| v377 (canlı) → yeni paket | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim | 1,7391 → 1,7313 (z 6,9) | 36,04 → 35,98 | 57,19 → 57,31 | 71,27 → 71,61 |
| **Doğrulama, 15.229 koşu** | **1,7361 → 1,7278 (z 8,7)** | **36,35 → 36,61 (z 1,5)** | 57,47 → 57,55 | **70,85 → 71,21 (z 2,3)** |
| Son üç ay, 1.558 koşu | 1,8119 → 1,8088 (z 1,0) | 34,79 → 34,27 | 54,69 → 54,36 | 68,04 → 67,84 |

Log kaybı dokuz yarıyılın dokuzunda da iyileşti.

| 3.240 altılı, 6/6 · 5/6+ | Tek kupon | İki kupon |
|---|---|---|
| 100 TL | 178→188 · 826→841 | 204→217 · 920→937 |
| 150 TL | 227→228 · 953→993 | 244→271 · 1.053→1.086 |
| 180 TL | 248→254 · 1.039→1.060 | 274→305 · 1.139→1.151 |
| 300 TL | 320→337 · 1.190→1.199 | 360→393 · 1.347→1.382 |
| 600 TL | 456→470 · 1.489→1.505 | 515→538 · 1.636→1.666 |
| 1200 TL | 594→622 · 1.815→1.820 | 707→716 · 1.966→1.975 |
| **Toplam** | **2.023→2.099 (z 1,9) · 7.312→7.418 (z 1,7)** | **2.304→2.440 (z 3,9) · 8.061→8.197 (z 2,6)** |

- İki kuponun tutarını sistem seçtiği için yeni pakette ortalama harcama yaklaşık %2 arttı; iki kupondaki artışın küçük bir kısmı bundandır. Tek kuponda harcama aynıdır.
- **İyimserlik payı.** Doğrulama dönemine bugün birçok paketle bakıldı ve v377 ölçümünde de ağın güçlü olduğu görülmüştü. Gerçek kazanç bu tablodan biraz küçük olabilir. Resmî kör kapı, uygulama biçimi olmadığı için çalıştırılmadı.
- **Kalan bilgi.** Bütün özellikleri gören ikinci bir ağaç katmanı, 26.878 koşuda çapraz denenince ilk-1'i 36,14 → 36,17 yaptı; en çok ağın çıktısını kullandı. Eldeki özelliklerde bundan büyük gizli bir fark görünmüyor; yeni kazanç ağın kendisini geliştirmekten beklenir.

## Uygulama biçimi (v379.0 adayı)
`lib/overlooked-horse.js` + `lib/long-history.js`. Kullanıcı 2027-01-02'de "v379 adayını hazırla" dedi. Üç işaret JavaScript'le yeniden üretildi (ilk ölçümle ilintisi 1'e yakın), altılılar uygulamanın okuyucusuyla bulundu. Katsayılar yalnız seçim döneminden ve yuvarlandı:

`ln(AGF) × (1 − 0,46 × (öteki ayakların zorluğu − 1,8336)) + 0,50 ağaç + 0,66 ağ + 0,07 × ln(1 + son galibiyet farkı) + 0,11 × az tanınma sırası`

Doğrusal modelin katsayısı -0,006 çıktı, model silindi.

| v377 (canlı) → v379 adayı | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim | 1,7391 → 1,7312 (z 7,0) | 36,04 → 36,10 | 57,19 → 57,30 | 71,27 → 71,61 |
| **Doğrulama, 15.229 koşu** | **1,7361 → 1,7278 (z 8,8)** | **36,35 → 36,60 (z 1,4)** | 57,47 → 57,53 | **70,85 → 71,18 (z 2,1)** |
| Son üç ay, 1.558 koşu | 1,8119 → 1,8085 (z 1,1) | 34,79 → 34,02 | 54,69 → 54,43 | 68,04 → 67,91 |

| 3.240 altılı, 6/6 · 5/6+ | Tek kupon | İki kupon |
|---|---|---|
| 100 TL | 178→189 · 826→840 | 204→214 · 920→940 |
| 150 TL | 227→230 · 953→994 | 244→269 · 1.053→1.081 |
| 180 TL | 248→249 · 1.039→1.054 | 274→302 · 1.139→1.150 |
| 300 TL | 320→332 · 1.190→1.198 | 360→398 · 1.347→1.378 |
| 600 TL | 456→467 · 1.489→1.504 | 515→543 · 1.636→1.672 |
| 1200 TL | 594→619 · 1.815→1.817 | 707→719 · 1.966→1.986 |
| **Toplam** | **2.023→2.086 (z 1,6) · 7.312→7.407 (z 1,5)** | **2.304→2.445 (z 4,0) · 8.061→8.207 (z 2,7)** |

Ön kayıtlı değildir; doğrulama dönemine aynı gün birçok paketle bakıldığı için sayılar biraz iyimser olabilir. Aynı turda denenen öteki fikirler: [`YENI-FIKIRLER-OLCUMU.md`](YENI-FIKIRLER-OLCUMU.md).

### Resmî kör kapı
Ekim – Aralık 2026, 1.536 koşu, 362 altılı, yalnız 1 Ekim'den önceki günlerle eğitilmiş model. ilk-1 %34,8 (v377) → 34,1 (v378) → **34,4 (v379)**, ilk-3 %68,1 → 67,9 → 67,8.

| 6/6 · 5/6+ | Tek, v377 | Tek, v379 | İki, v377 | İki, v379 |
|---|---|---|---|---|
| 100 TL | 16 · 79 | 11 · 75 | 18 · 86 | 17 · 87 |
| 150 TL | 21 · 94 | 20 · 92 | 21 · 98 | 19 · 102 |
| 180 TL | 21 · 98 | 23 · 100 | 22 · 106 | 22 · 107 |
| 300 TL | 31 · 120 | 32 · 117 | 35 · 127 | 36 · 124 |
| 600 TL | 47 · 143 | 53 · 140 | 51 · 152 | 56 · 164 |
| 1200 TL | 56 · 170 | 68 · 172 | 69 · 185 | 70 · 193 |
| **Toplam** | 192 · 704 | **207 · 696** | 216 · 754 | **220 · 777** |

Kapı kuralı hiçbir bütçede düşüş istemediği için takıldı (100 TL 6/6 16 → 11, 150 TL 21 → 20, üç bütçede 5/6+). Yayın kullanıcının kararını bekler. Yabancı değişmedi.

## Aynı gün denenip kazanç vermeyenler (seçim dönemi)
- İkinci altılının ayrı AGF'si: olasılık z 2,8 ama 5/6+ 1.803 → 1.777.
- AGF'nin yanılma payının ikramiye, toplantı sayısı, hafta sonu, saat, sınıf, ırk, şehir, koşu numarası ve at sayısıyla değişmesi: |z| ≤ 2,4.
- Yakın geçmişe daha çok ağırlık, ırka göre ayrı model, dokuz ağaç eğitiminin ortalaması.
- Eküri, derecesiz son koşu, ikinciye ve üçüncüye fark, koşma biçimi × kulvar / at sayısı / AGF, sahada tek önde giden at.
- TJK dosya sunucusunda idman, komiser raporu, pist ve AGF dosyası: yok.
