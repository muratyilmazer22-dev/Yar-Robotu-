// v307 — TJK bitişik koşu başlığı (`race.type`), toplam yan sinyal tavanı ve orta bütçe dağıtımı.
//
// FİKSTÜR: `fixtures/izmir-2026-09-12-r1-r6.txt` gerçek arşiv satırlarından (2026-09-12 İzmir,
// 1–6. koşu) üretildi; at/jokey/AFG/HP/sıklet alanları arşivdeki değerlerdir. Koşu SAATLERİ
// (14.00, 14.30 …) temsilîdir ve hiçbir skora girmez — yalnızca TJK'nın saat-sınıf bitişik
// biçimini sınamak için yazıldı. 17.12.2026 İzmir kartı bu ortamda alınamadığı için uydurulmadı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const pipeline = require('./pipeline');
const edge = require('./race-edge-protection');
const protection = require('./coupon-protection');

const root = path.join(__dirname, '..');
const izmir = fs.readFileSync(path.join(root, 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8');

test('v307: the clock is glued to the class name and race.type is still canonical', () => {
  const cases = [
    ['1. Koşu 14.00ŞARTLI 1 , 2 Yaşlı İngilizler, 57 kg, 1200 Kum', 'ŞARTLI 1'],
    ['2. Koşu 14.30ŞARTLI 4/DHÖW/Dişi', 'ŞARTLI 4'],
    ['5. Koşu 16.00Handikap 14/DHÖ /H2', 'HANDİKAP 14'],
    ['3. Koşu 15.00MAIDEN/DHÖW', 'MAIDEN'],
    ['4. Koşu 15.30KV-7', 'KV-7'],
    ['7. Koşu 17.00Satış 1', 'SATIŞ 1'],
    ['9. Koşu 18.00--:-- Handikap 15/DHÖW /H2', 'HANDİKAP 15'],
    ['10. Koşu 18.30Grup 3', 'GRUP 3']
  ];
  for (const [header, expected] of cases) {
    assert.equal(parser.canonicalRaceType(header), expected, header);
  }
  // Sınıf adı olmayan başlık null döner; parser bu durumda 'AÇIK' yazar (type asla boş kalmaz).
  assert.equal(parser.canonicalRaceType('11. Koşu 19.00 1800 Çim'), null);
});

test('v307: every race on the real İzmir card carries a canonical class label', () => {
  const detailed = parser.parseRacesDetailed(izmir);
  assert.equal(detailed.races.length, 6);
  assert.equal(detailed.warnings.length, 0);
  const expected = ['KV-7', 'MAIDEN', 'ŞARTLI 4', 'MAIDEN', 'HANDİKAP 15', 'HANDİKAP 14'];
  assert.deepEqual(detailed.races.map((race) => race.type), expected);
  for (const race of detailed.races) {
    assert.ok(typeof race.type === 'string' && race.type.trim().length > 0, `${race.no}. koşu tipi boş`);
    assert.doesNotMatch(race.type, /--:--|\d{3,4}\s*(?:m|metre)?$|Kum|Çim|Sentetik/, `${race.no}. koşu tipi ham başlık taşıyor: ${race.type}`);
    assert.ok(race.distance >= 1000, `${race.no}. koşu mesafesi okunmalı`);
  }
});

test('v307: side signals can move a horse by at most ±4.0 points in total', () => {
  assert.equal(edge.MAX_SIDE_DELTA, 4);
  // Yığılmış yan sinyal: çekirdek 50 puan olan atı üç katman +18 puan öne çekmek istiyor.
  const stacked = [
    { number: 1, name: 'A', score: 68, modelShare: 0.6 },
    { number: 2, name: 'B', score: 50, modelShare: 0.4 }
  ];
  const core = [{ number: 1, score: 50 }, { number: 2, score: 50 }];
  const capped = edge.capSideSignals(stacked, core);
  const first = capped.find((horse) => horse.number === 1);
  assert.equal(first.score, 54, 'toplam yan etki +4,0 ile sınırlı');
  assert.equal(first.edgeProtection.sideDelta, 4);
  // Aşağı yönde de tavan simetrik.
  const down = edge.capSideSignals([{ number: 1, name: 'A', score: 30, modelShare: 1 }], [{ number: 1, score: 50 }]);
  assert.equal(down[0].score, 46);
  assert.equal(down[0].edgeProtection.sideDelta, -4);
  // modelShare yeniden hesaplanır (toplam 1).
  const total = capped.reduce((sum, horse) => sum + Number(horse.modelShare || 0), 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `modelShare toplamı ${total}`);
  // coreScores verilmezse fonksiyon no-op'tur.
  assert.equal(edge.capSideSignals(stacked), stacked);
});

test('v307: the real card never exceeds the ±4 side cap on any horse', () => {
  const run = pipeline.runAnalysisPipeline(izmir, { budget: 180, unit: 1.25, maidenProtection: true });
  assert.equal(run.ok, true, run.error);
  const horses = run.rankings.flat();
  assert.ok(horses.length > 50);
  for (const horse of horses) {
    const delta = Number(horse.edgeProtection?.sideDelta);
    if (!Number.isFinite(delta)) continue;
    assert.ok(Math.abs(delta) <= edge.MAX_SIDE_DELTA + 1e-9, `#${horse.number} yan etki ${delta}`);
  }
});

test('v307: 180 TL on the real İzmir card uses the whole budget and keeps the strong favourite locked', () => {
  const run = pipeline.runAnalysisPipeline(izmir, { budget: 180, unit: 1.25, maidenProtection: true });
  assert.equal(run.ok, true, run.error);
  assert.equal(run.plan.total, 180, `bütçe tam kullanılmalı: ${run.plan.total}`);
  assert.equal(run.plan.columns, 144);
  // HÜRKAL (4. koşu #1) AGF %56,57 ile banko kilidini hak eder; kilit kanıtı kayıtta durur.
  const leg = run.picks[3];
  const hurkal = leg.ranked.find((unit) => /HÜRKAL/i.test(String(unit.name)));
  assert.ok(hurkal, 'HÜRKAL 4. koşuda olmalı');
  assert.equal(leg.bankoLocked, true, 'AGF lideri %45 üstü ayak banko kilitli olmalı');
  assert.ok(leg.bankoLock.leaderShare >= 45);
  // KURAL B: doğrulanmamış tek at yok; kaos ayağı tek ata inmez.
  run.plan.counts.forEach((count, index) => {
    if (count !== 1) return;
    assert.equal(run.picks[index].bankoLocked, true, `${index + 1}. ayak doğrulanmamış tek at`);
  });
  // Düz yayılma değil: en az bir ayak 3+ at taşır ve kolon × birim = tutar.
  assert.ok(Math.max(...run.plan.counts) >= 3, `plan ${JSON.stringify(run.plan.counts)}`);
  assert.equal(Math.round(run.plan.columns * 1.25 * 100) / 100, run.plan.total);
});

test('v307: the plan stays monotone in the budget on the real card (KURAL A)', () => {
  let previous = null;
  for (let budget = 60; budget <= 3000; budget += 40) {
    const run = pipeline.runAnalysisPipeline(izmir, { budget, unit: 1.25, maidenProtection: true });
    if (!run.ok) continue;
    assert.ok(run.plan.total <= budget + 1e-9, `${budget} TL aşıldı: ${run.plan.total}`);
    if (previous) {
      const shrink = protection.budgetScalingViolations(previous, run.plan.counts);
      assert.deepEqual(shrink, [], `${budget} TL'de sayaç düştü: ${JSON.stringify(shrink)}`);
    }
    previous = run.plan.counts;
  }
});
