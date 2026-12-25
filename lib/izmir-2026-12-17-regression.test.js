// v307/v308 regresyon — 17.12.2026 İzmir koşu türleri, ±4,0 yan sinyal tavanı ve
// orta bütçede "banko kilitle + zorlu ayağa yüklen" dağıtımı.
//
// DÜRÜSTLÜK NOTU: 17.12.2026 İzmir kartı bu ortamda TJK'dan alınamadı (HTTP 429 — kota),
// bu yüzden kart UYDURULMADI. Üç kanıt katmanı kullanılır:
//   1) Aşağıdaki başlık metinleri kullanıcının 17.12.2026 İzmir kartından aktardığı GERÇEK
//      satırlardır; yalnız `canonicalRaceType` sınanır (at verisi gerekmez).
//   2) Tam boru hattı (parse → skor → yan tavan → kupon) `fixtures/izmir-2026-09-12-r1-r6.txt`
//      üzerinde koşar: gerçek 12.09.2026 İzmir arşiv satırları (at/jokey/AFG/HP/sıklet gerçek,
//      koşu saatleri temsilî). HÜRKAL bu kartta 4. koşuda AGF %56,57 ile banko kilidini hak eder.
//   3) "2. Altılı (3–8) + güçlü favori banko + geniş Şartlı 1/Maiden" dağıtım politikası,
//      yarış uydurmadan, doğrudan `legsToPicks`/`planProtected` sözleşmesi üzerinde sınanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const pipeline = require('./pipeline');
const edge = require('./race-edge-protection');
const protection = require('./coupon-protection');

const izmir = fs.readFileSync(path.join(__dirname, '..', 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8');

test('17.12.2026 İzmir: saatle bitişik ŞARTLI 1 başlıkları kanonik okunur (1., 4. ve 6. koşu)', () => {
  // Kullanıcının 17.12.2026 İzmir kartından aktardığı gerçek başlıklar.
  const headers = [
    '1. Koşu 14.00ŞARTLI 1 , 2 Yaşlı İngilizler, 57 kg, 1200 Kum',
    '4. Koşu 15.30ŞARTLI 1 , 3 Yaşlı İngilizler, 57 kg, 1400 Kum',
    '6. Koşu 16.30ŞARTLI 1 , 4 Yaşlı İngilizler, 58 kg, 1600 Kum',
    '2. Koşu 14.30ŞARTLI 4/DHÖW/Dişi',
    '5. Koşu 16.00Handikap 14/DHÖ /H2'
  ];
  for (const header of headers) {
    const type = parser.canonicalRaceType(header);
    assert.ok(typeof type === 'string' && type.trim().length > 0, `boş tip: ${header}`);
    assert.ok(!/--:--|Kum|Çim|Sentetik|\d{3,4}\s*(?:m)?$/.test(type), `ham başlık sızdı: ${type}`);
  }
  assert.equal(parser.canonicalRaceType(headers[0]), 'ŞARTLI 1');
  assert.equal(parser.canonicalRaceType(headers[1]), 'ŞARTLI 1');
  assert.equal(parser.canonicalRaceType(headers[2]), 'ŞARTLI 1');
  assert.equal(parser.canonicalRaceType(headers[3]), 'ŞARTLI 4');
  assert.equal(parser.canonicalRaceType(headers[4]), 'HANDİKAP 14');
  // Sınıf adı olmayan başlık null döner; parser bu durumda 'AÇIK' yazar (type asla boş kalmaz).
  assert.equal(parser.canonicalRaceType('7. Koşu 17.00 1800 Çim'), null);
});

test('17.12.2026 İzmir: gerçek kartta hiçbir koşunun tipi boş kalmaz', () => {
  const detailed = parser.parseRacesDetailed(izmir);
  assert.equal(detailed.races.length, 6);
  assert.equal(detailed.warnings.length, 0);
  for (const race of detailed.races) {
    assert.ok(typeof race.type === 'string' && race.type.trim().length > 0, `${race.no}. koşu tipi boş`);
    assert.doesNotMatch(race.type, /--:--|Kum|Çim|Sentetik/, `${race.no}. koşu tipi ham başlık taşıyor: ${race.type}`);
  }
});

test('yan sinyaller toplamda en fazla ±4,0 puan oynatır (çekirdek sıralama korunur)', () => {
  assert.equal(edge.MAX_SIDE_DELTA, 4);
  const run = pipeline.runAnalysisPipeline(izmir, { budget: 180, unit: 1.25, maidenProtection: true });
  assert.equal(run.ok, true, run.error);
  let checked = 0;
  for (const horse of run.rankings.flat()) {
    const delta = Number(horse.edgeProtection?.sideDelta);
    if (!Number.isFinite(delta)) continue;
    checked += 1;
    assert.ok(Math.abs(delta) <= edge.MAX_SIDE_DELTA + 1e-9, `#${horse.number} yan etki ${delta}`);
  }
  assert.ok(checked > 0, 'hiçbir atta yan etki kaydı yok — tavan ölçülemedi');
});

test('180 TL · gerçek İzmir kartı: bütçe tam kullanılır, güçlü favori banko kilitlidir, plan düz yayılmaz', () => {
  const run = pipeline.runAnalysisPipeline(izmir, { budget: 180, unit: 1.25, maidenProtection: true });
  assert.equal(run.ok, true, run.error);
  assert.equal(run.plan.total, 180, `bütçe tam kullanılmalı: ${run.plan.total}`);
  assert.equal(run.plan.columns, 144);
  assert.ok(Math.max(...run.plan.counts) >= 3, `plan düz yayıldı: ${JSON.stringify(run.plan.counts)}`);
  // HÜRKAL (4. koşu) AGF %56,57 → banko kilidi; kilit kanıtı kayıtta durur.
  const leg = run.picks[3];
  const hurkal = leg.ranked.find((unit) => /HÜRKAL/i.test(String(unit.name)));
  assert.ok(hurkal, 'HÜRKAL 4. koşuda olmalı');
  assert.equal(leg.bankoLocked, true);
  assert.ok(leg.bankoLock.leaderShare >= 45);
  // KURAL B: tek atlı her ayak doğrulanmış banko olmalı (bütçe zorlamasıyla kaos ayağı tek ata inmez).
  run.plan.counts.forEach((count, index) => {
    if (count === 1) assert.equal(run.picks[index].bankoLocked, true, `${index + 1}. ayak doğrulanmamış tek at`);
  });
  assert.equal(Math.round(run.plan.columns * 1.25 * 100) / 100, run.plan.total);
});

test('2. Altılı (3–8) dağıtımı: güçlü favori 1 at (banko), geniş Şartlı 1 / Maiden ayakları 3-4 at', () => {
  // Politika sözleşmesi: yarış uydurulmaz; `legsToPicks` + `planProtected` doğrudan sınanır.
  const leg = (no, type, agfs) => {
    const total = agfs.reduce((sum, value) => sum + value, 0);
    const ranked = agfs.map((agf, index) => ({
      number: index + 1,
      name: `AT${no}-${index + 1}`,
      agf,
      score: 90 - index * 3,
      modelShare: agf / total
    }));
    return { race: { no, type, distance: 1400, surface: 'Kum' }, ranked };
  };
  const strongFavourite = (no, type, agfs) => {
    const base = leg(no, type, agfs);
    base.ranked = base.ranked.map((unit, index) => ({ ...unit, score: index === 0 ? 95 : 60 - index * 2 }));
    return base;
  };
  const legs = [
    leg(3, 'ŞARTLI 1', [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]),
    leg(4, 'MAIDEN', [10, 9, 9, 8, 8, 7, 7, 6, 6, 5, 4, 3]),
    // Güçlü favori: AGF %51,1 (≥ %45) ve model puanında 2. atla anlamlı fark (v346 banko kuralı:
    // AGF tek başına yetmez; model lideri + pozitif fark şart). Fark burada 25 puan.
    strongFavourite(5, 'HANDİKAP 14', [46, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]),
    leg(6, 'MAIDEN', [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1]),
    leg(7, 'ŞARTLI 1', [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]),
    leg(8, 'HANDİKAP 15', [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
  ];
  const picks = protection.legsToPicks(legs);
  const favourite = picks[2];
  assert.equal(favourite.bankoLocked, true, 'güçlü favori banko kilitlenmeli');
  assert.equal(favourite.bankoCandidate, true, 'kilitli banko dağıtıcıya "banko adayı" olarak işaretlenmeli');
  assert.equal(picks[0].riskLeg, true, 'geniş Şartlı 1 ayağı ekstra kolon hakkı almalı');
  assert.equal(picks[4].riskLeg, true, 'geniş Şartlı 1 ayağı ekstra kolon hakkı almalı');

  const plan180 = protection.planProtected(picks, 180, 1.25, {});
  assert.equal(plan180.ok, true, plan180.error);
  const counts = plan180.plan.counts;
  assert.equal(counts[2], 1, `banko ayak 1 at olmalı: ${JSON.stringify(counts)}`);
  assert.ok(counts[0] >= 3, `geniş Şartlı 1 en az 3 at: ${JSON.stringify(counts)}`);
  assert.ok(counts[1] >= 3, `geniş Maiden en az 3 at: ${JSON.stringify(counts)}`);
  assert.equal(plan180.plan.total, 180);

  // KURAL A: bütçe artınca hiçbir sayaç düşmez.
  const plan300 = protection.planProtected(picks, 300, 1.25, {});
  assert.equal(plan300.ok, true, plan300.error);
  plan300.plan.counts.forEach((count, index) => {
    assert.ok(count >= counts[index], `${index + 1}. ayak 300 TL'de düştü: ${counts[index]} → ${count}`);
  });
});
