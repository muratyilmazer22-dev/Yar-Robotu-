const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../parser');
const scoring = require('../scoring');
const ekuri = require('./ekuri');
const protection = require('./coupon-protection');

// Kenar vaka golden seti: gerçek kartın yanında sabit, sentetik girdilerle üç davranışı pinler.
//   1) Yüksek at sayılı saha (14 at) ayrıştırılır ve puanlanır, NaN üretmez, olasılıklar toplamı 1.
//   2) Eksik veri (HP/derece/pedigri) null KALIR; 0 gibi davranıp atı dibe atmaz.
//   3) Taban altı bütçe sessizce yanlış kupon üretmez; açık bir "en az" hatasıyla reddeder.
const HEADER = 'N | At İsmi | Yaş | Sıklet | Jokey | HP | Son 6 | Gny | AGF | St | KGS | s20 | En İyi D.';

function bigFieldBulletin(count) {
  const agf = [30, 15, 10, 8, 7, 6, 5, 4, 4, 3, 3, 2, 2, 1];
  const rows = [];
  for (let i = 1; i <= count; i += 1) {
    // Son iki atın HP'si bilinçli olarak boş: eksik veri null kalmalı.
    const hp = i <= count - 2 ? String(90 - i * 3) : '';
    const weight = (54 + (i % 6) * 0.5).toFixed(1);
    rows.push(`${i} | AT ${i} | 4y a a | ${weight} | JOKEY ${i} | ${hp} |  | ${2 + i} | ${agf[i - 1] ?? 1} | ${i} |  |  | `);
  }
  return `1. Kosu 14.00 Handikap 15, 4 Yasli Araplar, 1400 Cim\n${HEADER}\n${rows.join('\n')}\n`;
}

test('a 14-horse field parses and scores without NaN and with normalized probabilities', () => {
  const detailed = parser.parseRacesDetailed(bigFieldBulletin(14));
  assert.equal(detailed.races.length, 1);
  assert.equal(detailed.races[0].horses.length, 14);
  const ranked = scoring.analyzeBulletinRace(detailed.races[0], []);
  assert.equal(ranked.length, 14);
  for (const horse of ranked) {
    assert.ok(Number.isFinite(horse.score), `AT ${horse.number} skoru sonlu olmalı`);
    assert.ok(Number.isFinite(horse.modelShare), `AT ${horse.number} payı sonlu olmalı`);
  }
  const shareSum = ranked.reduce((sum, horse) => sum + horse.modelShare, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-9, `modelShare toplamı 1 olmalı, bulunan ${shareSum}`);
});

test('missing HP, best time and pedigree stay null instead of scoring as zero', () => {
  const detailed = parser.parseRacesDetailed(bigFieldBulletin(14));
  const ranked = scoring.analyzeBulletinRace(detailed.races[0], []);
  // 13. ve 14. atların HP hücresi boş; bu atların rating/timeFit/pedigree özellikleri null kalmalı.
  for (const number of [13, 14]) {
    const horse = ranked.find((entry) => entry.number === number);
    assert.equal(horse.features.rating, null, `AT ${number} rating null olmalı`);
    assert.equal(horse.features.timeFit, null, `AT ${number} timeFit null olmalı`);
    assert.equal(horse.features.pedigree, null, `AT ${number} pedigree null olmalı`);
    // Eksik özellik atı 0'a düşürmemeli: skor hâlâ sonlu ve pozitif, ağırlıklar yeniden normalize.
    assert.ok(Number.isFinite(horse.score) && horse.score > 0, `AT ${number} skoru 0'a düşmemeli`);
  }
  // HP'si dolu bir atın rating özelliği null OLMAMALI (ayrım gerçekten veriye bağlı).
  const withHp = ranked.find((entry) => entry.number === 1);
  assert.notEqual(withHp.features.rating, null, 'HP dolu atın rating özelliği dolu olmalı');
});

test('a single-runner race scores deterministically with full probability', () => {
  const bulletin = `1. Kosu 14.00 Sartli 4, 4 Yasli Araplar, 1400 Cim\n${HEADER}\n7 | TEK AT | 4y a a | 56 | JOKEY | 70 |  | 3 | 100 | 1 |  |  | \n`;
  const detailed = parser.parseRacesDetailed(bulletin);
  assert.equal(detailed.races.length, 1);
  assert.equal(detailed.races[0].horses.length, 1);
  const ranked = scoring.analyzeBulletinRace(detailed.races[0], []);
  assert.equal(ranked.length, 1);
  assert.ok(Math.abs(ranked[0].modelShare - 1) < 1e-9, 'tek atın payı 1 olmalı');
  assert.ok(Number.isFinite(ranked[0].score));
});

test('a budget below the safe floor is refused with a clear message, not a wrong coupon', () => {
  const fixture = fs.readFileSync(path.join(__dirname, '..', 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
  const context = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures/istanbul-2026-11-15-r1-r6.context.json'), 'utf8'));
  const detailed = parser.parseRacesDetailed(fixture);
  const rankings = detailed.races.map((race) => scoring.analyzeBulletinRace(race, context[race.no] || []));
  const openLegs = detailed.races.map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
  const picks = protection.legsToPicks(openLegs);
  // Tek kolonun bile altındaki bütçe (1 TL < 1.25 TL birim) kupon üretmemeli.
  const tooSmall = protection.planCoupon(picks, 1, 1.25, 'auto', {});
  assert.equal(tooSmall.ok, false, 'tek kolonun altındaki bütçe kupon üretmemeli');
  assert.match(String(tooSmall.error), /en az|taban/i, 'hata mesajı gereken tabanı söylemeli');
  // Güvenli tabanın (kaos ayaklar + model #2 koruması) altındaki bütçe sessizce kırpılmaz:
  // reddedilir ve tam taban yazılır; arayüz bu durumda "Ekonomik kurgu · yüksek risk" kurar.
  const small = protection.planCoupon(picks, 5, 1.25, 'auto', {});
  assert.equal(small.ok, false, 'güvenli tabanın altındaki bütçe korumalı plan üretmemeli');
  assert.ok(small.minimumColumns >= 4, 'reddin gerekçesi güvenli taban olmalı');
  const floor = protection.planCoupon(picks, small.minimumColumns * 1.25, 1.25, 'auto', {});
  assert.equal(floor.ok, true, floor.error);
  assert.ok(floor.plan.total <= small.minimumColumns * 1.25 + 1e-9);
  // Tabanı rahatça karşılayan bütçe de geçerli kupon üretmeli.
  const ok = protection.planCoupon(picks, 120, 1.25, 'auto', {});
  assert.equal(ok.ok, true);
  assert.ok(ok.plan.total <= 120 + 1e-9);
});
