# AI_RULES.md — kalıcı çalışma kuralları (Yarış Robotu)

Bu dosya, depoda çalışan her yapay zekâ ajanı ve geliştirici için **bağlayıcı** kuralları taşır.
Kurallar `verify-engine.test.js`, `lib/freeze.test.js`, `npm run lock:verify` ve `npm run build`
kapılarıyla makine tarafından da denetlenir.

---

## KURAL 1 — Çekirdek motor kilitli
Kullanıcı açıkça **"KİLİDİ AÇ"** demedikçe `lib/engine/` altındaki hiçbir dosyaya dokunma.
Aynı kilit `lib/state-schema.js`, `lib/coupon-protection.js`, `scoring.js`, `parser.js`,
`lib/coupon-optimizer.js`, `lib/pipeline.js`, `lib/ekuri.js`, `lib/coupon-ladder.js`,
`lib/probability-calibration.js`, `lib/harville.js`, `lib/jockey-pair.js` ve
`scripts/model-gate.js` için de geçerlidir (bkz. `lib/frozen-manifest.json`).

Kilitli dosya = SHA-256 hash'i `lib/frozen-manifest.json` içinde yazılı dosya. Hash tutmazsa
`npm test` (`lib/freeze.test.js`), `npm run lock:verify` ve `npm run build` **FAIL** verir.

Onaylı değişiklik yalnızca şu üç adımla yapılır:
1. `node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"`
2. `lib/frozen-manifest.json` içindeki hash'i gerekçesiyle güncelle
3. `npm test && npm run lock:verify && npm run build` yeşil olmadan commit yok

## KURAL 2 — Çalışanı değiştirme, yanına ekle
Yeni bir özellik istendiğinde mevcut çalışan modülleri **değiştirme**; ayrı bir eklenti
(feature flag) olarak yanına ekle. Desen: `lib/feature-flags.js` bayrağı + yeni izole modül +
`lib/error-boundary.js` sarmalayıcısı. Bayrak kapalıyken çıktı **bayt-eşit** kalmalıdır
(`lib/pipeline-determinism.test.js`).

Yeni özellik yalnızca şu kapıyı geçerse varsayılan olur: aynı walk-forward diliminde
Brier/log-loss veya 4/6+ kapsamı iyileşiyor ve `p < 0,05` (eşleştirilmiş test).

## KURAL 3 — Yeşil olmadan push/deploy yok
`npm test`, `npm run verify:engine`, `npm run lock:verify` ve `npm run build` **tamamı yeşil**
olmadan asla push veya deploy yapma. Kırmızı bir kapı varsa önce düzelt, sonra yayınla.

---

## Değişmezler (kural 1'in teknik özeti)

| Değişmez | Nerede | Kapı |
|---|---|---|
| Aynı bülten + aynı bütçe → aynı puan ve kupon | `lib/engine/*` | `verify-engine.test.js` SENARYO 1 |
| **KURAL A**: bütçe artınca hiçbir ayaktan at düşmez | `lib/coupon-protection.js` `optimizeCounts` | SENARYO 2 + `planLadder` |
| **KURAL B**: kaos/sürpriz ayağa tek at yazılmaz | `singleFloorOf` / `verifyPlan` | SENARYO KURAL B |
| Eksik veri `null`'dır, `0` değil; maiden at haksız sıfırlanmaz | `lib/engine/normalize.js` | SENARYO 3 |
| Bozuk/ileri şema önbelleği açılışı kilitlemez | `lib/state-schema.js` | SENARYO 6 + `lib/state-schema.test.js` |
| Puanlama/kuponda rastgelelik ve ağ erişimi yok | tüm motor | `verify-engine.test.js` |

Bu tablodaki bir satır kırmızıysa yayın durur; "geçici olarak" devre dışı bırakılamaz.
