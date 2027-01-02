# Yabancı koşularda uzun geçmiş — ölçüm kaydı, 2027-01-02

**Durum: v382.0'ın yayını 2027-01-02'de kullanıcı tarafından onaylandı** (son bölüm). Aşağıdaki ilk ölçüm ağır modelindir; v381.0 adayı onun hafif biçimiydi, v382.0 adayı atların günlük geçmişini de okur. Yabancı motor v364'ten beri aynıdır; v366-v380 kazançlarının hepsi yerlidedir.

## Veri
TJK dosya sunucusundan 79 hipodrom, 25 Ağustos 2021 – 1 Ocak 2027: 4.947 kart, 38.622 koşu; kazananı ve AGF'si okunan 32.906 koşu. Yabancı dosyalarda derece ve boy farkı yoktur; **start kulvarı, handikap puanı, ikramiye, satış koşusu, KGS ve bitiş sırası vardır** (eski kayıttaki "yabancıda start kulvarı yok" yanlıştır). 102 kartın sonuç dosyası boştur, geç saatteki bazı koşuların sonucu hiç yazılmaz.

## Yöntem
Her satır yalnız önceki günlerden kurulur (2025-03-01'den sonraki sonuçlar karıştırıldığında o gün dahil 10.596 koşunun hiçbirinin satırı değişmedi). Ağaçlar her çeyrek, ağ altı ayda bir, yalnız geçmişle eğitildi. Katman payları yalnız seçim döneminde (2023-01 – 2024-06, 7.170 koşu) bulundu; doğrulama 2024-07 – 2027-01, 20.772 koşu. Taban: v364 tarifinin aynı arşivle yeniden kurulmuş biçimi (son dört ay, 40 ağaç, AGF üssü).

## Sonuç (doğrulama)
| | v364 tarifi | Uzun geçmiş |
|---|---|---|
| Log kaybı | 1,8103 | 1,7972 (z 14,4) |
| İlk-1 | %32,25 | %32,57 (z 1,9) |
| İlk-2 | %52,40 | %52,93 (z 3,1) |
| İlk-3 | %66,90 | %67,63 (z 4,9) |
| 6/6, tek kupon (4.333 altılı, altı bütçe) | 2.401 | 2.532 (z 2,8) |
| 5/6+, tek kupon | 8.699 | 9.028 (z 4,7) |
| 6/6, iki kupon, aynı tutar | 2.701 | 2.846 (z 3,3) |
| 5/6+, iki kupon | 9.400 | 9.682 (z 4,4) |

Tek kuponun 6/6'sı on tam çeyreğin onunda da arttı. Seçim döneminde ilk-1 değişmedi (31,10 → 31,06).

**Resmî kör kapı biçimiyle** (gerçek canlı motora karşı, 1 Ekim 2026 sonrası, 794 altılı): ilk-1 %30,9 → 31,7, ilk-3 %66,0 → 66,9. Tek kupon 6/6 · 5/6+: 100 TL 44→41 · 195→193, 150 TL 52→48 · 219→235, 300 TL 73→69 · 287→314, 600 TL 109→117 · 367→391, 1200 TL 159→164 · 447→457. İki kupon (100, 180, 300, 600, 1200 TL toplamı) 474→488 · 1.634→1.709. **300 TL ve altında tek kuponun 6/6'sı düştüğü için kural bu biçimiyle takılır**; düşüşlerin hiçbiri tek başına anlamlı değildir (p 0,5-0,7).

**Arşiv her gün yenilenmezse.** Ağ olmadan (ağaç + doğrusal): her gün yenilenen arşivle log kaybı 1,7983 (z 13,8), ilk-3 %67,74; üç ayda bir yenilenen arşivle 1,8001 (z 11,7), ilk-3 %67,48. Kazancın yaklaşık %85'i kalır.

## Halkın yabancıda yanıldığı yerler (gerçekleşen / beklenen; 2022-07 – 2024-06 · 2024-07 sonrası)
- Son koşusunda ikinci olan at fazla oynanıyor: 0,93 · 0,91. Dokuzuncu ya da daha geride kalan az oynanıyor: 1,18 · 1,16.
- Kolay altılıda favori az oynanıyor: 1,18 · 1,19. Zor altılıda uzak at az oynanıyor: 1,25 · 1,38.
- İkramiyesi düşük koşuya inen at az (1,10 · 1,09), yükseğe çıkan fazla (0,93 · 0,93) oynanıyor.
- Yedi yaşındaki at fazla oynanıyor: 0,89 · 0,91. Uzak ihtimalli iğdiş at az oynanıyor: 1,39 · 1,43.
- Hipodrom + pist + mesafeye göre start kulvarı iki dönemde de bilgi taşıyor (doğrulama z 4,7).

## İki altılıya giren koşu: ikinci AGF daha isabetli
Yabancıda bu koşularda 2. AGF, 1. AGF'den iyi (8.393 koşu, ilk-1 %32,6 → 33,6, log z 7,9); yerlide de öyle (4.262 koşu, %32,4 → 33,1, z 5,9). Uygulama 2. altılıda zaten 2. AGF'yi okur. Yerlide farkın payı 1,09 ± 0,22 çıktı, yani eklenecek bir şey yok. Yabancıda 1,51 ± 0,23: para hareketinin yönü de bilgi taşıyor; kuponda ayrıca ölçülmedi. 2. AGF'nin kapanış değeri 1. altılı oynanırken bilinmez, orada kullanılamaz.

## Aynı gün denenen, kazanç vermeyenler
- Yerli ağaçları üç ayda bir yerine her ay yenilemek: ilk-1 36,69 → 36,69, log z 1,2.
- Yerlide ayağın altılıdaki yeri, koşu saati, koşu numarası (22 sınama): iki dönemi birden geçen yok.
- Yerlide günün önceki koşularından öğrenmek (öne giden, kulvar, jokey, antrenör, favori tuttu mu): dokuz işaretin hiçbiri geçmedi.
- Yabancıda düz ganyan: model ≥ 1,25 × AGF olan atta 1 TL'ye 0,92 TL (0,85-0,99), en iyi eşikte 0,96 TL. Kazanç yok.
- Eküri: uygulama ortakların ihtimalini zaten topluyor; değişiklik gerekmedi.

## Hafif model (v381.0 adayı, yerini v382.0 aldı)
Ağır model atın her günkü geçmişini ister; yabancı sonuçlar günlük toplanmadığı için canlıda kurulamaz. `lib/foreign-history.js` yalnız bültende yazanı ve yayınla gelen donuk sayaçları okur: jokey, antrenör, baba ve çift oranları, hipodrom + pist + mesafeye göre start kulvarı, ülke × AGF sırası, altılının zorluğu. At geçmişi, ikramiye, anne, sahip ve sinir ağı yoktur. Sayaçlar eğitimde de çeyrek başında donar, böylece ölçülen canlıda olandır. Paylar (ağaç 0,49, doğrusal 0,52) yalnız seçim döneminde bulundu.

Doğrulama, Temmuz 2024 – 1 Ocak 2027, 21.303 koşu, 4.486 altılı, altı bütçe toplamı, aynı harcama:

| | v364 tarifi | v381.0 |
|---|---|---|
| Log kaybı | 1,8144 | 1,8046 (z 11,1) |
| İlk-1 | %32,07 | %32,00 (değişmedi) |
| İlk-2 | %52,20 | %52,65 |
| İlk-3 | %66,72 | %67,39 |
| 6/6, tek kupon | 2.425 | 2.559 (z 3,0) |
| 5/6+, tek kupon | 9.016 | 9.177 (z 2,3) |
| 6/6, iki kupon | 2.752 | 2.844 (z 2,1) |
| 5/6+, iki kupon | 9.635 | 9.856 (z 3,5) |

**Birinci atı bulma artmaz.** Artış ikinci ve üçüncü sıradadır, kupona yarar. İki modelin de puanladığı 20.747 koşuda ilk-1: v364 %32,27, hafif %32,17, ağır %32,60; ağırın hafife üstünlüğü log z 5,1. Aradaki fark, yabancı sonuçlar her gün toplanırsa alınabilir.

Resmî kör kapı (`npm run blind:gate`, 1 Ekim 2026 sonrası, 3.477 koşu, 794 altılı, model 1 Ekim'den önceki günlerle eğitilmiş): ilk-1 %30,9 → 30,6, ilk-3 %66,0 → 66,7.

| 6/6 · 5/6+ | Tek, canlı | Tek, v381 | İki, canlı | İki, v381 |
|---|---|---|---|---|
| 100 TL | 44 · 195 | 40 · 198 | 43 · 195 | 40 · 201 |
| 150 TL | 52 · 219 | 52 · 225 | 59 · 230 | 53 · 245 |
| 180 TL | 53 · 239 | 54 · 244 | 61 · 263 | 67 · 259 |
| 300 TL | 73 · 287 | 74 · 296 | 82 · 306 | 76 · 315 |
| 600 TL | 109 · 367 | 114 · 379 | 116 · 390 | 114 · 402 |
| 1200 TL | 159 · 447 | 154 · 449 | 172 · 480 | 175 · 476 |
| **Toplam** | 490 · 1.754 | **488 · 1.791** | 533 · 1.864 | **525 · 1.898** |

Kapı kuralı hiçbir bütçede düşüş istemediği için **takıldı** (100 TL 6/6 44 → 40, 1200 TL 159 → 154). Farkların hiçbiri tek başına anlamlı değildir. Yerli değişmedi.

**Yerleşik taban testi de kırmızıdır.** `tests/v350-blind-foreign.test.js` yabancıda ilk-1'in %30,7'nin altına inmemesini ister; aday %30,6 verir. Taban indirilmedi: bu hâliyle yayın görevi adayı durdurur. Yayın için kullanıcının bu tabanı bilerek kabul etmesi gerekir.

## Atların günlük geçmişi (v382.0 adayı)
**Kazanç nereden geliyor.** Ağır modelin parçaları tek tek denendi (seçim ve doğrulama ayrı): isim oranlarının her gün yenilenmesi ilk-1'i artırmıyor; artıran, atın kendi son koşuları. Yalnız bülteni ve son koşuları gören en küçük biçim kazancı veremedi, atın geçmişinden çıkan 48 sütun (son bitişleri, sıralardan okunan gücü, halkın ona biçtiği değer, AGF'nin beklediğine göre yaptığı, kulvar şansı) eklenince kazanç geri geldi. Bu yüzden isim sayaçları üç ayda bir, at defteri her gün yenilenir. Doğrusal model ağın yanında bir şey katmadı (pay 0,04 ± 0,10) ve çıkarıldı.

**Nasıl çalışır.** `lib/foreign-form.js` resmî sonuç dosyasında yazanı tutar: sıra, AGF payı, ganyan, handikap puanı, kilo, start, takı, jokey, antrenör. Derece ve boy farkı yazmadığı için istenmez. Sabah görevi (`api/model-refresh.js`) yerli eşitleme ve galoptan **sonra**, ayrı bir adımda son günlerin yabancı dosyalarını okur ve günü `foreign:<gün>` olarak yazar; hatası yerli işi ne geciktirir ne başarısız sayar. Eksik biten gün yedi gün boyunca yeniden istenir. Uygulama `/api/foreign-form`dan karttaki atların, kart gününden **önceki** kayıtlarını ister ve cihazda saklar; yenilenen sayfa aynı kartı kurar. Geçmiş gelmezse, defter beş günden eskiyse ya da kart defterin dönemindeyse geçmiş uydurulmaz: v364 olasılığı geçerlidir ve ekranda yazar. Toplayıcı resmî dosyalarla, yazmadan denendi: üç gün, 100 koşu, 9 saniye, hata yok.

Doğrulama, Temmuz 2024 – 1 Ocak 2027, yayınlanacak biçim (altı tohumlu ağ, sabit paylar, uygulamanın kendi kodunun ürettiği satırlar), 21.222 koşu, 4.436 altılı, altı bütçe toplamı, aynı harcama:

| | v364 tarifi | v382.0 |
|---|---|---|
| Log kaybı | 1,8138 | 1,8004 (z 13,6) |
| İlk-1 | %32,09 | %32,35 (z 1,4: şans payı içinde) |
| İlk-2 | %52,24 | %52,94 (z 3,9) |
| İlk-3 | %66,78 | %67,44 (z 4,3) |
| 6/6, tek kupon | 2.401 | 2.561 (z 3,2) |
| 5/6+, tek kupon | 8.894 | 9.239 (z 4,6) |
| 6/6, iki kupon | 2.727 | 2.838 (z 2,5) |
| 5/6+, iki kupon | 9.506 | 9.819 (z 4,4) |

Bütçe bütçe tek kupon 6/6: 100 TL 209→216, 150 247→274, 180 272→297, 300 363→384, 600 549→585, 1200 761→805. İki kuponda yalnız 100 TL geriledi (227→224). Zayıf çeyrekler: 2025 ilk çeyrek tek kupon 6/6 154→153, 2026 son çeyrek iki kupon 554→547. Katman payları yalnız seçim döneminde (Ocak 2023 – Haziran 2024) bulundu: halk 1,01 ± 0,02, ağaçlar 0,38 ± 0,08, ağ 0,60 ± 0,09; yayınlanan 1 / 0,35 / 0,6. Seçim döneminde ilk-1 %31,43 → 31,52. Koşu sayısı v381 ölçümünden az, çünkü sonuç dosyasında GANYAN satırı olmayan koşunun kazananı artık satır sırasından uydurulmuyor; o koşu ölçüme ve eğitime girmez. Bu dönem önceki yabancı ölçümlerinde de kullanıldı, gerçek kazanç biraz küçük olabilir.

Resmî kör kapı (`npm run blind:gate`, 1 Ekim 2026 sonrası, 3.477 koşu, 794 altılı; model 1 Ekim'den önceki günlerle eğitildi, at defteri kartın iki gün öncesine kadarki sonuçlarla kuruldu: canlıdaki en geç hâl): ilk-1 %30,9 → 31,3, ilk-3 %66,0 → 67,2.

| 6/6 · 5/6+ | Tek, canlı | Tek, v382 | İki, canlı | İki, v382 |
|---|---|---|---|---|
| 100 TL | 44 · 195 | 40 · 199 | 43 · 195 | 40 · 221 |
| 150 TL | 52 · 219 | 51 · 240 | 59 · 230 | 52 · 261 |
| 180 TL | 53 · 239 | 58 · 272 | 61 · 263 | 58 · 281 |
| 300 TL | 73 · 287 | 74 · 311 | 82 · 306 | 75 · 333 |
| 600 TL | 109 · 367 | 116 · 378 | 116 · 390 | 121 · 403 |
| 1200 TL | 159 · 447 | 162 · 446 | 172 · 480 | 178 · 470 |
| **Toplam** | 490 · 1.754 | **501 · 1.846** | 533 · 1.864 | **524 · 1.969** |

Kapı kuralı hiçbir bütçede düşüş istemediği için **takıldı**: 6/6 100 TL 44 → 40, 150 TL 52 → 51; 5/6+ 1200 TL 447 → 446. 5/6+ artışı 150 ve 300 TL'de tek başına da anlamlıdır (p 0,03 ve 0,02); düşüşlerin hiçbiri anlamlı değildir. Kullanıcı düşüşleri görüp 2027-01-02'de yayını onayladı ("v382 yarın yayınlansın"). v381'in kaldığı taban testi (`tests/v350-blind-foreign.test.js`, ilk-1 en az %30,7) **geçti**.

**Yerli değişmedi.** v380.0 ile bu aday, 1 Ekim 2026 sonrası 1.536 yerli koşunun 15.710 atında aynı olasılığı ve puanı, 362 altılının beş bütçedeki 1.810 kuponunda aynı atları verir (özet değerleri birebir aynı). Yerli kart yabancı at geçmişini ne ister ne okur (`tests/v382-foreign-form.test.js`).

**Hipodrom adı okunamazsa (3 Ocak 2027).** TJK sayfasından kopyalanan yabancı bültende sayfanın bütün hipodromları yazar, hangisinin açık olduğu yazmaz; kartın hipodromu boş kalır. Ölçümler hipodrom bilinerek yapılmıştı. Aynı resmî kör kapı (3.477 koşu, 794 altılı, beş bütçe, tek kupon) hipodrom ve ülke **silinerek** v380.0 ve v383.0 (`955b31c`) kodunda yeniden çalıştırıldı:

| | v380.0, hipodrom yok | v383.0, hipodrom yok | v383.0, hipodrom var |
|---|---|---|---|
| Log kaybı | 1,8286 | 1,8182 (z 4,2) | 1,8156 (z 2,7) |
| İlk-1 | %30,97 | %31,61 | %31,35 |
| İlk-3 | %66,03 | %67,01 | %67,24 |
| 6/6 | 440 | 449 | 445 |
| 5/6+ | 1.515 | 1.594 | 1.578 |

Hipodrom yokken de v383.0 önde. Hipodromu jokey ve antrenörden bulmak (494 kartta 340 karar, 0 yanlış) yapılabilir ama kupona kazanç getirmiyor; eklenmedi. Hiç koşmamış atlarda kör nokta yok: son dört ayda 1.796 attan beklenen 162, kazanan 160.

Eğitim: `scripts/foreign-history/download.js` (TJK dosya sunucusu), sonra `npm run foreign:train -- --raw=<klasör>`. Kapı: `tests/v381-foreign-history.test.js`, `tests/v382-foreign-form.test.js`.

Kod (ilk ölçüm): [`docs/deney/yabanci/`](deney/yabanci/) (deney biçimi; yolları geçici klasöre yazılıdır, uygulama okumaz).
