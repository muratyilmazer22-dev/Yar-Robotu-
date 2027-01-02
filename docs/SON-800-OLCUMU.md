# Koşu içi konum (Son 800) — ölçüm kaydı, 2027-01-02

**Sonuç.** Eksik olan bilgi bulundu: atın koşuyu **nerede götürdüğü**. Halk da v377 de bunu bilmiyor ve önde ya da önün hemen arkasında gidebilen atı eksik, geriden gelen atı fazla değerliyor. Bilgi olasılığı kanıtlı iyileştirdi (hiç bakılmamış 15.229 koşuda log kaybı z 5,5) ve aynı parayla 6/6 sayısını artırdı (tek kupon 2.023 → 2.068, iki kupon 2.304 → 2.389). **Birinci atın isabeti artmadı** (%36,35 → 36,37). Son üç ayda sıralama biraz geriledi. Uygulama biçimi v378.0 adayıdır ve resmî kör kapıda takıldı (aşağıda); yayın kararı kullanıcınındır.

## Kaynak
Bülten ve sonuç CSV'leri koşu içi konum yazmaz; eski kayıtlarda bu yüzden "ölçülemedi" denmişti. Aynı TJK CDN'indeki **sonuç PDF'i** her koşunun altına "Son 800" yazar:

    https://medya-cdn.tjk.org/raporftp/TJKPDF/{yyyy}/{yyyy-aa-gg}/PDF/GunlukYarisSonuclari/{gg.aa.yyyy}-{Şehir}-GunlukYarisSonuclari-TR.pdf

- 25 Ağustos 2021'den beri 4.075 toplantının hepsinde var, koşuların %96,3'ünde dolu. Ek izin, elle yapıştırma, www.tjk.org isteği gerekmez.
- Tek değer: kazanan 800'de zaten öndeydi (%27). İki değer: küçüğü kazananın kendi son 800'ü, büyüğü 800'e önde girenden kazananın bitişine geçen süre. Farkları (`D`) kazananın 800'de kaç saniye geride olduğudur; ortancası 0,56 sn. 2021-24'te iki değerin yazılış sırası tutarsızdır, küçük/büyük diye okunur.
- PDF, yalnız Node `zlib` ile okunabiliyor (wkhtmltopdf çıktısı, ToUnicode tablosu): her dönemden 60 dosya ve 503 koşu, Python okumasıyla birebir aynı.

## Bulgu
Atın bilinen **son galibiyetinde** 800'de nerede olduğu (kazanan / beklenen):

| Son galibiyeti | Seçim: AGF'ye · v377'ye göre | Doğrulama: AGF'ye · v377'ye göre |
|---|---|---|
| önde | 1,049 · 1,027 | 1,073 · 1,052 (z 3,2) |
| 0 – 0,4 sn geride | 1,078 · 1,074 (z 3,7) | 1,038 · 1,041 (z 2,5) |
| 0,4 – 0,9 sn geride | 0,967 · 0,973 | 0,970 · 0,976 |
| 0,9 sn ve fazlası | 0,922 · 0,930 (z -3,1) | 0,913 · 0,922 (z **-4,0**) |
| bilinen galibiyeti yok | 0,985 · 0,992 | 0,992 · 0,994 |

Stil kalıcıdır: geçmiş galibiyetlerdeki konum ile bugünkü galibiyetteki konum arasında ilinti 0,54 (20.440 koşu). Baba, jokey ve antrenör de taşır (0,21 · 0,15 · 0,14).

**Öne çıkma puanı.** Yalnız kazananın konumu bilindiği için puan rakiplerle birlikte çözülür. Her at için s = at + jokey + baba + antrenör + kulvar; kazanan w için q = lojistik(s_w − ln Σ_rakip e^s + b), gözlem o = exp(−D/0,5) ("yakın" puanı) ya da D = 0 ("önde" puanı). Genişletilmiş Kalman: gün bitince o − q kadar, kazanan yukarı, rakipler payları oranında ters yöne. Başlangıç varyansı at 2,5 (önde puanında 4), jokey 0,15, baba 0,3, antrenör 0,1; günlük kayma 0,0004; b 1,6 (önde 1,2). Önde gideni ayırma gücü (AUC) 0,78 ve 0,81, her çeyrekte aynı.

## Paket ve yöntem
- 19 yeni sütun: yakın, önde, D ≤ 0,4 · 0,6 · 0,9 puanları, aynı yolla saf kazanma puanı, farkı, sırası, belirsizliği, önde olma payı ve yığılması, stil tahmini, baba stili, pist × stil, son galibiyetin konumu ve hızı, galibiyet stili, pistin öndekini tutması, atın hipodromdaki geçmişi (AGF'ye göre).
- Olasılık v377 ile aynı biçim ve paylar: ln(AGF) + 0,6 ağaç + 0,2 doğrusal + 0,3 ağ; üçü de bu sütunlarla yalnız geçmişle, üç (ağ altı) ayda bir yeniden eğitildi. Taban da aynı düzenekte eğitilmiş v377'dir.
- **Seçim** Temmuz 2022 – Haziran 2024, **doğrulama** Temmuz 2024 – 1 Ocak 2027; paket ve ölçüt yazılıp bir kez açıldı, sonra hiçbir şey değişmedi. Açıklama: yedi tek sütunun yalnız AGF'ye karşı doğrulama sayısı daha önce görülmüştü; dönem eski deneylerde de kullanılmıştı.
- Sızıntı denetimi: 1 Temmuz 2024'ten sonraki bütün sonuçlar karıştırıldı, öncesindeki puanlar hiç değişmedi.

## Sıralama (v377 → aday)
| | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim, 11.649 koşu | 1,7391 → 1,7354 (z 4,6) | 36,04 → 35,93 | 57,19 → 57,35 | 71,27 → 71,40 |
| **Doğrulama, 15.229 koşu** | **1,7361 → 1,7329 (z 5,5)** | **36,35 → 36,37 (z 0,1)** | **57,47 → 57,59 (z 0,9)** | **70,85 → 71,03 (z 1,4)** |
| Son üç ay, 1.558 koşu | 1,8119 → 1,8133 (z -0,8) | 34,79 → 34,40 | 54,69 → 54,43 | 68,04 → 67,78 |

Yarıyıllarda log kaybı z: 2,8 · 3,1 · 1,5 · 5,0 · **-0,1** (2026'nın ikinci yarısı). O dönemde verinin kapsamı ve stil tahmininin gücü aynıdır; düşüş çeyrekler arası olağan dalgalanmanın içindedir.

## Kupon (uygulamanın kupon kodu, aynı bütçe, 6/6 · 5/6+, altı bütçenin toplamı)
| | Tek kupon | İki kupon |
|---|---|---|
| Seçim, 2.335 altılı | 1.393 → 1.456 · 5.247 → 5.276 | 1.597 → 1.621 · 5.598 → 5.650 |
| **Doğrulama, 3.240 altılı** | **2.023 → 2.068 (z 1,3) · 7.312 → 7.318** | **2.304 → 2.389 (z 2,9) · 8.061 → 8.108** |
| Son üç ay, 341 altılı | 178 → 187 · 667 → 659 | 197 → 199 · 723 → 739 |

Ön kayıtlı ölçütlerin hepsi tuttu (log z ≥ 2; ilk-1, ilk-3, 6/6 ve 5/6+ toplamları düşmedi). Eküriler ayrı at sayıldı ve ikinci altılının ayrı AGF'si kullanılmadı; bu bölüm ilk ölçümdür (Python). Resmî `npm run blind:gate` uygulama biçimiyle çalıştırıldı, sonucu aşağıdadır.

## Uygulama biçimi (v378.0 adayı)
Aynı 19 sütun `lib/running-position.js` içinde JavaScript ile yeniden yazıldı; süreleri `lib/tjk-pdf.js` PDF'ten okur, günlük görev arşive `results.last800` olarak yazar. Ağaçlar, doğrusal model ve ağ bu sütunlarla yeniden eğitildi; paylar (0,6 · 0,2 · 0,3) ve eski 154 sütun aynı (en büyük fark 0).

- **Ölçülen = uygulama.** 31.523 koşuda sütunların ilintisi 0,975 – 1,000, 2026'da 0,987 – 1,000. Farkın nedeni biliniyor: ilk ölçümde kazananı eşikle tam aynı farkta biten koşuların bir kısmı (0,6 sn'de 579 koşunun 458'i) ondalık yuvarlama yüzünden yanlış tarafa düşmüştü; ayrıca bitişik ya da bozuk yazılmış yaklaşık 73 süre "öndeydi" diye okunmuştu. Uygulama ikisini de düzeltir.
- Veri dosyası 9,4 → 11,1 MB (sıkıştırılmış 3,8 → 4,6 MB); telefon bunu sürüm başına bir kez indirir.
- Günlük görev gerçek TJK dosyalarıyla, yazmadan denendi: üç gün, 31 koşu, 2,4 saniye, uyarı yok.

### Uzun dönem, uygulamadaki sütunlarla (v377 → v378)
Üç ayda bir yalnız geçmişle yeniden eğitildi; kupon kodu uygulamanınkidir.

| | log kaybı | ilk-1 | ilk-2 | ilk-3 |
|---|---|---|---|---|
| Seçim, 11.649 koşu | 1,7391 → 1,7349 (z 5,2) | 36,04 → 35,88 | 57,19 → 57,28 | 71,27 → 71,35 |
| **Doğrulama, 15.229 koşu** | **1,7361 → 1,7331 (z 5,2)** | **36,35 → 36,33 (z -0,1)** | **57,47 → 57,69 (z 1,6)** | **70,85 → 71,21 (z 2,7)** |
| Son üç ay, 1.558 koşu | 1,8119 → 1,8132 (z -0,7) | 34,79 → 34,53 | 54,69 → 54,81 | 68,04 → 67,84 |

| 3.240 altılı, 6/6 · 5/6+ | Tek kupon | İki kupon |
|---|---|---|
| 100 TL | 178→175 · 826→830 | 204→209 · 920→909 |
| 150 TL | 227→218 · 953→974 | 244→257 · 1.053→1.062 |
| 180 TL | 248→251 · 1.039→1.060 | 274→277 · 1.139→1.121 |
| 300 TL | 320→324 · 1.190→1.199 | 360→383 · 1.347→1.359 |
| 600 TL | 456→459 · 1.489→1.495 | 515→535 · 1.636→1.633 |
| 1200 TL | 594→617 · 1.815→1.811 | 707→707 · 1.966→1.963 |
| **Toplam** | **2.023→2.044 (z 0,6) · 7.312→7.369 (z 1,0)** | **2.304→2.368 (z 2,3) · 8.061→8.047 (z -0,3)** |
| Seçim dönemi, 2.335 altılı, toplam | 1.393→1.441 · 5.247→5.328 | 1.597→1.643 · 5.598→5.665 |

Yani uygulama biçiminde kanıtlı olan: olasılık (log kaybı), ilk-3 ve iki kuponun 6/6'sı. **İlk-1 değişmedi.**

### Resmî kör kapı (1 Ekim – 29 Aralık 2026, 1.536 koşu, 362 altılı)
`npm run blind:gate` ve `npm run split:gate`, uygulamadaki kodla, v377 → v378:

| | v377 | v378 |
|---|---|---|
| ilk-1 | **%34,8** | %34,1 |
| ilk-3 | %68,1 | %67,9 |

| Bütçe | Tek kupon 6/6 · 5/6+ | Tek isabeti | İki kupon 6/6 · 5/6+ |
|---|---|---|---|
| 100 TL | 16→14 · 79→74 | %42,9→42,5 | 18→19 · 86→78 |
| 150 TL | 21→20 · 94→90 | %44,4→44,0 | 21→19 · 98→98 |
| 180 TL | 21→25 · 98→104 | — | 22→22 · 106→106 |
| 300 TL | 31→32 · 120→110 | %47,1→48,1 | 35→35 · 127→130 |
| 600 TL | 47→49 · 143→141 | %48,8→48,8 | 51→53 · 152→151 |
| 1200 TL | 56→65 · 170→172 | %51,0→51,7 | 69→65 · 185→193 |
| **Toplam** | **192→205 · 704→691** | | **216→213 · 754→756** |

**Kapı kuralı takıldı:** tek kuponda 6/6 100 ve 150 TL'de, 5/6+ dört bütçede, tek isabeti 100 ve 150 TL'de düştü; sıralama da geriledi. 6/6 toplamı tek kuponda arttı. Yabancı değişmedi.

## "Kendi at bulma formülümüz" tek başına ne yapıyor?
Bugünün AGF'si hiç verilmeden (bağlı sütunlar, AGF'ler karıştırılıp değişen sütunlara bakılarak çıkarıldı), tek eğitim, doğrulama dönemi:

| | log kaybı | ilk-1 | ilk-3 |
|---|---|---|---|
| Yalnız AGF (halk) | 1,8029 | %34,1 | %68,3 |
| Kendi formülümüz, v377 bilgisiyle | 1,8098 | %33,5 | %68,3 |
| Kendi formülümüz + Son 800 | 1,7994 | %33,6 | %68,7 |
| İkisi birlikte (v377) | 1,7361 | %36,4 | %70,8 |

İlk-1 doygunluğa yaklaşıyor: v377'nin AGF'ye eklediği bilginin son dörtte biri ilk-1'i yalnız 0,08 puan artırıyor (seçim dönemi).

## Kazanç vermeyenler (seçim dönemi)
Geçen koşunun temposu ve "ters tempoya kurban gitti" mazereti, temponun dereceyi bozması (R² 0,009), rakiplerin önde gitme baskısı, pistin son 30 gündeki eğilimi, iğdiş edilme (ilk koşu 54 at), jokey-antrenör, jokey-sahip, antrenör-pist/mesafe/tür gibi 23 ikili (yalnız at-hipodrom z 3,5). Program PDF'i CSV'den fazla bilgi taşımıyor; idman yok.
