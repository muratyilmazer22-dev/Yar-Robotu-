# Yabancı koşularda uzun geçmiş — ölçüm kaydı, 2027-01-02

**Durum: v381.0 adayı hazır, yayın onayı yoktur** (son bölüm). Aşağıdaki ilk ölçüm ağır modelindir; uygulamaya hafif biçimi girdi. Yabancı motor v364'ten beri aynıdır; v366-v380 kazançlarının hepsi yerlidedir.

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

## Uygulamaya giren hafif model (v381.0 adayı)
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

Eğitim: `scripts/foreign-history/download.js` (TJK dosya sunucusu), sonra `npm run foreign:train -- --raw=<klasör>`. Kapı: `tests/v381-foreign-history.test.js`.

Kod (ilk ölçüm): [`docs/deney/yabanci/`](deney/yabanci/) (deney biçimi; yolları geçici klasöre yazılıdır, uygulama okumaz).
