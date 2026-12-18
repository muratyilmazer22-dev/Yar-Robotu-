# Kilitli Modüller — v320.1

Bu dosya, Yarış Robotu'nun **v320.1** mimarisinde hangi modüllerin kilitli olduğunu ve
değişikliklerin hangi kapılardan geçmesi gerektiğini tanımlar. Bağlayıcı sıra:
`lib/frozen-manifest.json` → `lib/system-lock.json` → `AGENTS.md` → bu dosya.

## 1. Dondurulmuş çekirdek (20 dosya)

`lib/frozen-manifest.json` SHA-256 parmak izlerini taşır. Bu dosyalardan biri değişirse
manifest **aynı commit'te** bilinçli olarak güncellenir; aksi hâlde `npm run build`,
`npm test` ve `npm run lock:verify` kırmızı olur.

| Modül | Rol | v320.1 sözleşmesi |
|---|---|---|
| `parser.js` | Metin → JSON | `parseRacesDetailed`, `parseBulletinMetadata`, `canonicalRaceType`; 999.99/0/`-` oran null; `oddsRaw` taşınır |
| `lib/parser-guard.js` | **Strict Parser & Normalizer (tek giriş katmanı)** | `guard(input, options)`, `guardWithRetry`; geçersiz HP/s20/İdman/AGF/oran null; ganyan `-` koşmaz; tek üyeli eküri eküri değil. **v320.1:** `isAgfContinuationLine`, `mergeAgfContinuationLines`, `hasPublishedMarket` (yayınlanmış AGF `%0` veridir; 999.99 yer tutucu değildir) — çift AGF devam satırı yarım kopyalama sayılmaz |
| `lib/master-audit-gate.js` | Baş orkestratör son onay kilidi | `evaluate`, `run`; **1 at/ayak güvenli yedek mod YOK**; onarım yetmezse başlangıç planı korunur, `degraded` UYARI |
| `scoring.js` | Puanlama çekirdeği | 22 özellik, `CORE_WEIGHT_CONFIG`, piyasa 0,35/0,65 (yerli) · 0,90/0,10 (yabancı), `PROBABILITY_SHRINK` |
| `lib/coupon-protection.js` | Canlı kupon çekirdeği | `rankUnits → buildLeg → legsToPicks → planProtected`; KURAL A/B, banko kilidi |
| `lib/pipeline.js` | Tek orkestratör | `buildCouponLeg → legsToPicks → planCoupon`; aşama izolasyonu |
| `lib/column-allocation.js` | KURAL A dağıtıcı | `stepList`, `allocate`, `fillAllocate` |
| `lib/chaos-legs.js` | Kaos kümesi (tek kaynak) | `noSingle` / kaos ayağı tek ata inmez |
| `lib/ekuri.js` | Eküri birimleri | `selectionUnits`, `normalizeGroup` |
| `lib/coupon-optimizer.js` | Kıyas planlayıcı | yalnız `coupon:gate` ve geri test kıyası |
| `lib/small-kurgu.js` | Küçük kurgu menüsü | 2–6 ayak, 2–6 at |
| `lib/probability-calibration.js` | γ = 1,3 gösterim | sıralamayı değiştirmez |
| `lib/harville.js` | İkincilik / ilk-3 | gösterim |
| `lib/jockey-pair.js` | Jokey-at geçmişi | `jockeyPairFit` |
| `scripts/model-gate.js` | Model vs piyasa kapısı | McNemar |
| `lib/engine/normalize.js` | Eksik veri ≠ 0 | — |
| `lib/engine/scoring-robot.js` | Deterministik sıralama | — |
| `lib/engine/coupon-budget-robot.js` | Bütçe denetimi | — |
| `lib/engine/index.js` | Motor cephesi | — |
| `lib/state-schema.js` | Kalıcı durum şeması | bozuk kayıt uygulamayı kilitlemez |

## 2. Sistem kilidi (tüm üretim yüzeyi)

`lib/system-lock.json` istemci varlıklarını, `api/`, `lib/`, `scripts/`, `kurgu/`,
`db/migrations/`, `.github/workflows/`, `vercel.json`, `package-lock.json` ve
`aygir_veritabani.json` dosyalarını hash'ler. Onaylı değişiklik:

```bash
node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"
```

Onay kaydı `{file, sha256, approvedBy, date, reason}` taşır. Onaysız değişiklik,
yeni üretim dosyası veya silinen dosya `npm run lock:verify` ve `npm test` kapısını kırar.

## 3. Sözleşme (contract) testleri

| Test | Pinlediği sözleşme |
|---|---|
| `lib/strict-normalizer-v320.test.js` | Strict normalizer imzası/stats, 999.99/0/`-` → null, HP/s20/İdman null, ganyan `-` koşmaz, eküri izolasyonu, çift AGF havuz eşlemesi, master gate 1-at çöküşü yok |
| `tests/penn-national-2026-12-18.test.js` | Penn National 8 koşu, 1,00 TL, 1–6 / 3–8 havuzları, çift AGF satır eşlemesi, Koşmaz eleme, 2. Altılı güvenli yedeğe düşmez |
| `tests/tjk-copy-agf-continuation-v3201.test.js` | **v320.1** tam TJK kopyası (Penn National + Turfway Park, 3–6. koşularda çift AGF devam satırı): yanlış `Eksik kopyalama` uyarısı YOK, gerçek yarım satırda uyarı VAR, 1. ve 2. Altılı ≥2 at/ayak ve Koşmaz elenmiş, kupon determinist |
| `tests/cranbourne_2026_12_18.test.js` | Yabancı kart 1,00 TL, AGF %90/Gny %10, Koşmaz ve KGS dar ayak kuralları |
| `lib/golden-istanbul-2026-11-15.test.js` | Yerli altın kart: 432 kolon / 540 TL, sıra ve olasılık |
| `tests/golden-regression-lock.test.js` | Birim fiyat, CSS/mobil sözleşmesi, `(Koşmaz)`, 18 mikro-robot, İzmir #11 |
| `lib/full-freeze.test.js` | 20 çekirdek hash, kilit kapsamı, KURAL A, birim fiyat, `bulletin-session` saflığı |
| `lib/double-layer-audit.test.js` | Dört katman raporu; onarım yetmezse plan korunur, UYARI rozeti |
| `lib/master-audit-gate.test.js` | Yerel kalkan sinyalleri, dar ayak/maiden/kaos/bütçe kilitleri, 3 onarım |
| `lib/architecture-guards.test.js` / `lib/pipeline-determinism.test.js` | Üretimde yalnız OCR adaptörü üretici model çağırır; çekirdek deterministik ve ağsız |

## 4. Zorunlu kapılar (hepsi yeşil olmadan push/deploy yok)

```bash
npm run lock:verify
npm test
npm run test:golden
npm run build
npm run coupon:gate
npm run verify:engine
npm run ui:health
npm run ui:health:browser
```

`.github/workflows/ci-lock.yml`, `.github/workflows/test.yml` ve
`.github/workflows/auto-deploy.yml` her `push` / `pull_request` işleminde **tam test
paketini + tüm altın testleri** çalıştırır. Tek bir test kırmızıysa `auto-deploy`
`main`'e merge etmez ve Vercel yayına almaz.

## 5. Sürüm hizası

`service-worker.js` `CACHE_NAME`, `index.html` rozeti (`Sürüm vNNN`), `script.js`
`APP_VERSION` ve `AGENTS.md` `- Cache:` satırı **aynı** sürümü taşır
(`lib/release-guards.test.js` pinler). v320.1 için dördü de `v320.1`'dır.
