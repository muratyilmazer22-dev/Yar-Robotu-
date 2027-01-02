# Gidişat ağı — ölçüm kaydı, 2027-01-01

**Sonuç.** Atın son 8 koşusunu sırayla okuyan küçük bir sinir ağı ve hiç kullanılmamış iki bilgi (dışarıdan start, kendi gücümüzün sırası) yerli olasılığı kanıtlı biçimde iyileştirdi: hiç bakılmamış 15.215 koşuda log kaybı z 9,6, ilk-1 %36,12 → 36,36 (z 2,1). 5/6+ arttı, **6/6 toplamı düştü** (%1, şans payı içinde). Ön kayıtlı ölçütün 6/6 maddesi tutmadığı için paket kendiliğinden yayınlanmadı; karar kullanıcınındır. Kâr yoktur.
Uygulama biçimi: `lib/form-sequence.js`, `scripts/long-history/train_net.py`.

## Yeni ne var
| Bilgi | Ne bulundu |
|---|---|
| **Dışarıdan start (DS)** | En dışta DS ile çıkan at beklenenden çok kazanıyor. Seçim: 1.082 galibiyet, AGF 966, v376 981 bekliyordu (z 3,7). Doğrulama: 1.210 galibiyet, AGF 1.067, v376 1.096 (z 4,0). En dışta makineden çıkan at seçimde az kazanıyordu (z -2,6), doğrulamada bu kayboldu (z -0,3). Bilgi bültenin start sütununda yazar ("7DS"), model okumuyordu. |
| **Kendi gücümüzün sırası** | Zincir puanında (`lib/chain-rating.js`) birinci olan at, v376'nın verdiğinden de çok kazanıyor (seçimde sıra sayacı z 5,3). |
| **Gidişat** | Ağaçlar geçmişi ortalama, en iyi, son gibi özet sayılarla görür. Ağ, son 8 koşunun her birini (gün, AGF, bitiş, hız, pist, hipodrom, mesafe farkı, jokey, saha, rakam) sırayla okur ve bugüne benzeyene daha çok bakar. |

    logit = ln(AGF payı) + 0,6 × ağaçlar (v376 aynen) + 0,2 × doğrusal model (0,4'tü) + 0,3 × ağ

## Yöntem
- Resmî TJK dosyaları, 25 Ağustos 2021 – 1 Ocak 2027, 31.523 koşu. Ağaçlar üç ayda, ağ altı ayda bir yalnız geçmişle yeniden eğitilir.
- **Seçim** Temmuz 2022 – Haziran 2024 (11.649 koşu): 13 ağ ayarı ve yaklaşık 20 karışım denendi; bu yüzden seçim sayıları iyimserdir. **Doğrulama** Temmuz 2024 – Ocak 2027 (15.215 koşu): paket, pay ve ölçüt yazıldıktan sonra **bir kez** açıldı, sonra ayar değişmedi. Aynı dönem eski deneylerde de kullanılmıştı.
- Ölçüt (önceden yazıldı): log kaybı z ≥ 2; ilk-1 ve ilk-3 düşmez; tek kuponda ve iki kuponlu kartta altı bütçenin 6/6 ve 5/6+ toplamı düşmez; resmî kör kapı temiz.

## Sıralama (v376 → aday)
| | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim, 11.649 koşu | 1,7427 → 1,7395 (z 7,8) | 4.214 → 4.221 | 6.640 → 6.655 | 8.280 → 8.295 |
| **Doğrulama, 15.215 koşu** | **1,7407 → 1,7365 (z 9,6)** | **36,12 → 36,36 (z 2,1)** | **57,32 → 57,50 (z 1,5)** | **70,86 → 70,88 (z 0,2)** |

Doğrulamanın beş yarıyılında log kaybı z: 3,6 · 3,6 · 4,5 · 5,1 · 4,5. İlk-1 dördünde arttı, birinde aynı kaldı. Ekim 2026'dan sonra ilk-1 34,20 → 34,72 (z 1,4).

## Kupon (doğrulama, 3.240 altılı, 6/6 · 5/6+, aynı harcama)
| Bütçe | Tek kupon | İki kupon |
|---|---|---|
| 100 TL | 174→174 · 821→835 | 205→205 · 906→926 |
| 150 TL | 225→225 · 967→959 | 256→245 · 1.035→1.056 |
| 180 TL | 250→251 · 1.044→1.053 | 279→276 · 1.117→1.139 |
| 300 TL | 328→316 · 1.157→1.187 | 368→362 · 1.336→1.342 |
| 600 TL | 447→449 · 1.472→1.496 | 512→516 · 1.606→1.653 |
| 1200 TL | 598→587 · 1.786→1.820 | 710→708 · 1.935→1.972 |
| **Toplam** | **2.022→2.002 · 7.247→7.350** | **2.330→2.312 · 7.935→8.088** |

6/6 düşüşü altılı gününe göre z -1'in içindedir, 5/6+ artışı iki kuponda dört dönemin dördünde de vardır (z 2,1-2,3). Seçim döneminde 6/6 artmıştı (1.358→1.389, 1.579→1.593). İki kuponun kolon fiyatı (`PRICE`) değişmedi: harcama farkı %1'in altındadır.

## Resmî kör kapı (1 Ekim – 29 Aralık 2026, 1.536 koşu, 362 altılı)
`npm run blind:gate` ve `npm run split:gate`, uygulamadaki kodla, v376 → v377:

| | v376 | v377 |
|---|---|---|
| ilk-1 | %34,2 | **%34,8** |
| ilk-3 | %67,7 | **%68,1** |

| Bütçe | Tek kupon 6/6 · 5/6+ | Tek isabeti | İki kupon 6/6 · 5/6+ |
|---|---|---|---|
| 100 TL | 18→16 · 74→79 | %43,5→42,9 | 20→18 · 78→86 |
| 150 TL | 20→21 · 92→94 | %44,2→44,4 | 23→21 · 96→98 |
| 180 TL | 22→21 · 101→98 | — | 24→22 · 108→106 |
| 300 TL | 34→31 · 119→120 | %46,3→47,1 | 34→35 · 127→127 |
| 600 TL | 49→47 · 137→143 | %48,7→48,8 | 51→51 · 150→152 |
| 1200 TL | 59→56 · 171→170 | %51,1→51,0 | 70→69 · 188→185 |
| **Toplam** | **202→192 · 694→704** | | **222→216 · 747→754** |

**Kapı kuralı takıldı:** 6/6 tek kuponda altı bütçenin beşinde, iki kuponda dördünde düştü; 5/6+ toplamları ve ilk-1 arttı. Tek kuponda 5/6+ 180 ve 1200 TL'de, tek isabeti 100 ve 1200 TL'de de az düştü. Kullanıcı 6/6 düşüşünü ve toplamları görüp 2027-01-02'de yayını onayladı ("v377 canlıya al").

## Denenip alınmayanlar (seçim dönemi)
- **Bülten alanlarının ikili eşleşmeleri:** 686 anahtar, 1.372 deneme. Güç sırası ve DS dışındaki 1.150 denemede z'lerin yayılımı 1,05, yani saf şans. Bu alanlarda saklı başka fark bulunmadı.
- Yaşa göre olgunlaşma, açıklanamayan para, benzer durum hafızası, koşu bağlamı, koşuya göre keskinlik, jokeyin o günkü en sıcak atı, aynı günün önceki koşuları, pist durumu hafızası.
- Program numarası, at adı, aprentik, sahip ile antrenörün aynı kişi olması, fazla kilo, en iyi derece sırası, komşu kulvarlar ve boşluk, DS geçmişi.
- Ağda: büyük ağ (tek başına 1,7721), atların birbirine dikkat etmesi, yeni koşuya fazla ağırlık, büyük yığın, kısa eğitim. Koşu dizisi olmadan ağın katkısı azalır (z 4,8 → 4,1).
- DS ve güç sırasını ağaçlara da vermek: log kaybı iyileşti, ilk-1 seçimde düştü.

## Canlı ile eğitim aynı mı
- İzmir, 27 Aralık 2026, 62 at: bültenden okunan satır ile arşivden okunan satır aynıdır. Tek fark iki altılıya giren koşudadır: arşiv birinci AGF'yi, canlı ikinci AGF'yi okur. İkincisi daha geç kapandığı için daha bilgilidir (log kaybı z 6,0).
- Bülten AGF'yi tam sayıya yuvarlar. Bu log kaybını az kötüleştirir (1,7427 → 1,7442), ilk-1 ve ilk-3 değişmez.

## Sınırlar
- Birinci atın isabetindeki artış küçüktür: 15.215 koşuda 36 kazanan. Yerlide 100 koşunun yaklaşık 64'ünde birinci sıradaki at yine kaybeder.
- Ağ da ağaçlar gibi en geç üç ayda bir `npm run history:train` ile yenilenir; eğitim için `jax` ve `optax` de kurulu olmalıdır.
