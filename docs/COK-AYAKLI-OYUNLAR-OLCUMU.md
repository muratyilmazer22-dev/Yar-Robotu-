# 7'li plase, çifte ve öteki oyunlar — ölçüm kaydı, 2027-01-02

**Durum: yalnız ölçüm. Uygulamada hiçbir şey değişmedi, aday hazırlanmadı.** Kullanıcı "sabaha kadar yerlide yeni yollar dene, daha da kazanma oranını artıralım, bozmadan" dedi. Bu gece at sırası değil, aynı sıranın **hangi oyunda** daha çok tuttuğu ölçüldü.

**Sonuç.** At sırası (v380) ve kolon sayısı aynıyken **7'li plase**, altılıdan üç kat sık tutuyor: 144 kolonda %25-27'ye karşı %7. Ayrıca altılının eski "geri dönüş" hesaplarında birim fiyat hatası bulundu.

Ölçüm: yerli, Temmuz 2022 – Ocak 2027, yalnız geçmişle eğitilmiş v380 olasılığı, TJK'nın resmî sonuç dosyasındaki ödemeler. Seçim 2022-07 – 2024-06, doğrulama 2024-07 ve sonrası. Kod: `docs/deney/cokayak/`.

## 1) 7'li plase
Programın son yedi koşusunda oynanır (son altılı + bir önceki koşu). Resmî ödeme satırına göre her ayakta ilk iki attan birini bulmak yeter. Kupon, yedi ayakta birden "ilk ikide en az bir atım var" ihtimalini en yüksek yapar. İki altılıya giren koşuda ilk altılının AGF'si kullanıldı, çünkü kapanışta bilinen odur.

| 144 kolon | Kupon | Tuttu | Dediğimiz |
|---|---|---|---|
| Seçim, tek kupon → iki kupon | 883 | %25,1 → %27,0 | %25,2 → %26,6 |
| **Doğrulama, tek kupon → iki kupon** | 1.385 | **%24,7 → %27,5** | %26,5 → %28,0 |
| 2026, tek kupon → iki kupon | 586 | %24,1 → %26,5 | %26,0 → %27,5 |
| Doğrulama, yalnız AGF ile | 1.385 | %20,4 | |
| Doğrulama, aynı günün altılısı, 144 kolon | | %7,3 | |

- **Kolon sayısı (tek kupon, doğrulama):** 24 kolon %12, 48 kolon %16, 96 kolon %21, 240 kolon %30, 480 kolon %37.
- **Her yarıyıl:** iki kupon %24 ile %32 arasında. En uzun boş dizi 20 kupon.
- **Hipodrom:** İstanbul %31, Adana, Ankara, İzmir %29, Antalya, Kocaeli %26, Bursa %24, Elazığ %22, Şanlıurfa %19.
- **Tutunca ne veriyor (2026, iki kupon, bütün tutan kolonlar):** ortanca 757 TL; onda biri 284 TL'nin altında, onda biri 3.471 TL'nin üstünde.
- **Kolon başına ödeme (2026):** 2,98 TL (2,21-3,96); en büyük beş ödeme çıkınca 2,19. Yalnız AGF ile 1,00.
- **Dayanıklılık.** Olasılığa rastgele gürültü eklenince (ln, 0,1 ve 0,2) 144 kolon %25,6 ve %23,6 tuttu.
- **İkincilik hesabı.** Düz Harville tutma oranını 4 puan yüksek söylüyordu (%29,0'a karşı %25,1). Seçim döneminde oturtulan ikincilik gücü farkı 1-2 puana indirdi; isabet değişmedi.

- **Yaramayan deneme.** Doğrudan "ilk ikiye kim girer" diye eğitilen ek model olasılığı biraz iyileştirdi (doğrulamada z 5,1), ama ilk ikide bulunan at oranı değişmedi (iki at: %79,01 → 78,97).

**Bilinmeyen:** 7'li plasenin birim fiyatı. Arşivde yazmıyor, dış kaynak bulunamadı. Kâr hesabı bu yüzden yapılmadı; kolon başına ödeme, birim fiyatla karşılaştırılmalıdır.

## 2) Çifte
Art arda iki koşunun birincisi. Kural: iki koşuda da olasılığımız ≥ %10 ve AGF payından yüksek olan atlar. Birim 1 TL: ödeme × halk payı 2024'ten beri 0,75 civarında sabit.

| | Çifte | Ortalama kombinasyon | Tuttu | 1 TL'ye dönen |
|---|---|---|---|---|
| Seçim | 9.987 | 4,5 | %26,3 | 1,23 (1,16-1,31) |
| **Doğrulama** | 13.069 | 4,3 | **%25,7** | **1,42** (1,35-1,49) |
| İki AGF'li koşular, son AGF → erken AGF | 2.807 | 4,9 | %25,8 → 25,6 | 1,33 → 1,33 |
| Zor / orta / kolay çifte | | | %23 / 26 / 29 | 1,50 / 1,37 / 1,32 |

- **Çürütme denemeleri:** modelin bilgisi karıştırılınca 0,79, yalnız halkın favorileriyle 0,68-0,78. Dokuz yarıyılın hepsi 1'in üstünde (1,08-1,51); doğrulamadaki 31 ayın 31'i artıda.
- **Neden ganyandan iyi:** aynı değerli atlara ayrı ayrı ganyan 1,02 döner. Çiftede kesinti iki koşu için bir kez alınır.
- **Havuz büyüklüğü bilinmiyor.** 5.000 TL varsayılırsa kombinasyon başına 1 / 5 / 10 / 25 TL ile dönen 1,40 / 1,34 / 1,28 / 1,14. Yani büyük oynamak kazancı eritir.

## 3) Öteki oyunlar (doğrulama; olasılığımız halkınkinden yüksek olanlar)
| Oyun | Kural | Tuttu | 1 TL'ye dönen: seçim → doğrulama |
|---|---|---|---|
| Plase (ilk 2) | ≥ %50 | %61 | 1,00 → 1,18 |
| İkili | ≥ %8 | %15 | 1,13 → 1,28 |
| Sıralı ikili | ≥ %5 | %9 | 1,10 → 1,25 |
| 3'lü ganyan | her ayakta ≥ %10 | %13 | 1,44 → 1,46 |
| Ganyan | ≥ %8 | %22 | 0,92 → 1,02 |

Plase ikili ve üçlü bahsin birim fiyatı yıllar içinde değişmiş; dönüşleri yazılmadı. 3'lü ganyan, ayın ortancasıyla bugünkü birime çevrildi.

## Aynı 180 TL hangi oyunda ne sıklıkla tutuyor?
Doğrulama dönemi, kapsamı en yüksek kutu. Dönen para, ayın ortancasıyla bugünkü birime çevrilmiştir; birimler 2 / 1,75 / 1,50 / 1,25 TL (dış kaynak, resmî değil).

| Oyun | Tuttu | Tutunca ortanca | 1 TL'ye dönen | En büyük beş çıkınca |
|---|---|---|---|---|
| 3'lü ganyan | %66,5 | 121 TL | 0,80 | 0,78 |
| 4'lü ganyan | %35,4 | 282 TL | 1,18 | 1,01 |
| 5'li ganyan | %17,1 | 753 TL | 1,17 | 1,06 |
| 6'lı ganyan | %8,7 | 1.692 TL | 1,60 | 1,31 |

Sık tutmak tek başına kazanç değildir: 3'lü ganyan üç denemede iki kez tutar, ama ortanca ödeme yatırılanın altındadır.

## 4) Altılının geri dönüş hesabındaki hata
Eski kayıtlardaki uzun dönem "geri dönüş"ler (%35-75, `docs/SURUM-GECMISI.md`) her yılın ikramiyesini **bugünkü 1,25 TL** birime böldü. Oysa birim fiyat değişti: ödeme × halk payı 2022'de bugünkünün on üçte biri, Mayıs 2025'te yarısı kadardır ve tam Haziran 2025'te sıçrar. [24 Saat Gazetesi](https://www.24saatgazetesi.com/altili-ganyana-10-kat-zam) de birimin 1 Haziran 2025'te 60 kuruştan 100 kuruşa çıktığını yazıyor. Yani eski yılların geri dönüşü olduğundan düşük görünüyordu. 6/6 ve 5/6+ sayıları bundan etkilenmez.

Birim fiyatın 1,25 TL'de sabit olduğu 2026 (1.315 yerli altılı, v383 kupon kodu, v380 olasılığı):

| | Tuttu | 1 TL'ye dönen | En büyük beş ikramiye çıkınca |
|---|---|---|---|
| 180 TL tek kupon | 116 (%8,8) | 1,54 (1,05-2,20) | 1,08 |
| 180 TL iki kupon | 128 (%9,7) | 1,31 (0,97-1,73) | 1,00 |
| 300 TL tek kupon | 146 (%11,1) | 1,33 (0,95-1,79) | 0,98 |
| 300 TL iki kupon | 176 (%13,4) | 1,42 (1,10-1,87) | 1,12 |

Sonuç birkaç büyük ikramiyeye bağlıdır: 180 TL tek kuponda on iki ayın beşi zararda. "Kârlı" denemez, ama "ikramiyeler yatırılanı karşılamıyor" cümlesi de 2026 için doğru değildir. Kör test özetindeki Ekim – Aralık 2026 sayıları doğru birimle hesaplanmıştır.

## Sınırlar
- Arşivdeki AGF kesin değerdir; 7'li plasenin son iki ayağında AGF o anda hâlâ oynuyor olabilir.
- Havuz büyüklükleri bilinmiyor; kendi bahsimiz küçük havuzda ödemeyi düşürür.
- Doğrulama dönemi önceki modellerde de görüldü; gerçek sonuç biraz daha düşük çıkabilir.
- Geçmiş ölçüm gelecek için söz değildir.
