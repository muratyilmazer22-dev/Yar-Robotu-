// v310 — AGF'siz bülten sağlığı: tüm AGF %0 ve tüm ganyan 999.99 iken sistem çökmez,
// ekürileri doğru birleştirir ve geçerli bir kupon üretir (eski bültene dönmez).
const test = require('node:test');
const assert = require('node:assert/strict');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const session = require('./bulletin-session.js');

function zeroMarketCard() {
  const lines = ['Cranbourne Avustralya', '18.12.2026 Persembe'];
  for (let race = 1; race <= 6; race += 1) {
    lines.push(`${race}. Koşu 1${race}.00 Handikap ${1400 + race * 100} Kum`);
    lines.push('At No\tAt İsmi\tSıklet\tHP\tSon 6 Y.\tGny\tAGF');
    for (let horse = 1; horse <= 6; horse += 1) {
      const tack = horse === 2 ? ' KG' : '';
      // Ganyan 999.99 = TJK "henüz açıklanmadı" yer tutucusu; AGF %0.
      lines.push([horse, `AT ${race}-${horse}${tack}`, 55 + horse, 60 + horse, `12345${horse}`, '999.99', '%0'].join('\t'));
    }
    if (race === 1) lines.push('[(1)AT 1-1,(2)AT 1-2] eküridir.');
  }
  return lines.join('\n');
}

test('a bulletin with %0 AGF and 999.99 odds still parses, scores and builds a valid coupon', () => {
  const detailed = parser.parseRacesDetailed(zeroMarketCard());
  assert.equal(detailed.races.length, 6);
  assert.deepEqual(detailed.blockingWarnings || [], []);
  assert.deepEqual(detailed.warnings, []);

  // Piyasa verisi yokluğu hata değil: veri eksik modu etiketi üretilir.
  const market = session.marketStatus(detailed.races);
  assert.equal(market.pending, true);
  assert.equal(market.label, 'AGF/Ganyan Bekleniyor (Veri Eksik Modu)');
  assert.equal(market.agfHorses, 0);
  assert.equal(market.oddsHorses, 0);

  // Eküri doğru birleşir: 6 at → 5 birim, birleşik birim 2 üyeli.
  const legs = detailed.races.map((race) => ({
    race,
    ranked: ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  }));
  assert.equal(legs[0].ranked.length, 5);
  const coupled = legs[0].ranked.find((unit) => unit.isCoupled);
  assert.ok(coupled, 'the eküri pair must merge into one coupled unit');
  assert.equal(coupled.members.length, 2);
  assert.ok(coupled.couplingGroup);

  // Hiçbir atta NaN/Infinity yok; olasılık payları sonlu.
  for (const leg of legs) {
    for (const unit of leg.ranked) {
      assert.ok(Number.isFinite(unit.score), `score must be finite for ${unit.name}`);
      assert.ok(Number.isFinite(unit.modelShare), `modelShare must be finite for ${unit.name}`);
    }
  }

  const picks = protection.legsToPicks(legs);
  assert.equal(picks.length, 6);

  // Güvenli tabanın üstündeki bütçede geçerli kupon üretilir ve doğrulanır.
  const planned = protection.planCoupon(picks, 900, 1.25);
  assert.equal(planned.ok, true);
  assert.equal(planned.verification.ok, true);
  const plan = planned.plan;
  assert.equal(plan.counts.length, 6);
  assert.equal(plan.counts.reduce((total, count) => total * count, 1), plan.columns);
  assert.equal(plan.total, plan.columns * 1.25);
  assert.ok(plan.total <= 900);
  assert.ok(plan.columns > 0);
  // Her ayak en az bir seçim taşır; hiçbir ayak sessizce boş bırakılmaz.
  assert.ok(plan.counts.every((count) => count >= 1));

  // Bütçe güvenli tabanın altındaysa sistem çökmez; açıklayıcı ret döner.
  const tooSmall = protection.planCoupon(picks, 600, 1.25);
  assert.equal(tooSmall.ok, false);
  assert.match(String(tooSmall.error), /güvenli taban|bütçe/i);
});
