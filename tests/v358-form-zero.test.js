// v358 — "Son 6"daki 0 hanesi "koşmadı" değil, 10. ve sonrası bitiriştir. Kanıt arşivin kendisidir:
// aynı atın bir koşudaki GERÇEK bitirişi, sonraki bülteninin en sağdaki hanesiyle kıyaslanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBacktestRows } = require('../lib/archive-file');
const formParser = require('../lib/form-parser');
const experience = require('../lib/start-experience');
const commentary = require('../lib/race-commentary');
const guard = require('../lib/analysis-guard');

const withTenth = (run) => {
  globalThis.RACE_FORM_TENTH = true;
  try { return run(); } finally { delete globalThis.RACE_FORM_TENTH; }
};

test('KANIT: arşivde 10. ve daha geride biten atın sonraki bülteninde son hane her zaman 0', () => {
  const last = new Map();
  let tenthOrWorse = 0;
  let tenthShownAsZero = 0;
  let digitMatches = 0;
  let digitPairs = 0;
  const rows = loadBacktestRows({ scope: 'domestic' }).slice().sort((a, b) => String(a.race_date ?? a.raceDate).localeCompare(String(b.race_date ?? b.raceDate)));
  for (const row of rows) {
    const date = String(row.race_date ?? row.raceDate);
    const finishes = new Map((row.results?.runners || []).map((runner) => [Number(runner.no), Number(runner.finishPosition)]));
    for (const runner of row.program?.runners || []) {
      const name = String(runner.name || '').trim();
      const digits = String(runner.form ?? runner.last6 ?? '').replace(/[^0-9]/g, '');
      const previous = last.get(name);
      const kgs = Number(runner.kgs ?? runner.daysSinceLastRace);
      // Yalnız KGS'nin de doğruladığı ardışık koşular: arada arşiv dışı bir koşu yoktur.
      const consecutive = previous && previous.date < date && kgs === Math.round((Date.parse(date) - Date.parse(previous.date)) / 86400000);
      if (consecutive && digits) {
        const shown = Number(digits.at(-1));
        if (previous.place >= 10) { tenthOrWorse += 1; tenthShownAsZero += Number(shown === 0); }
        else { digitPairs += 1; digitMatches += Number(shown === previous.place); }
      }
      const place = finishes.get(Number(runner.no));
      if (place >= 1) last.set(name, { date, place });
    }
  }
  assert.ok(tenthOrWorse > 1000, `yeterli örnek yok: ${tenthOrWorse}`);
  assert.equal(tenthShownAsZero, tenthOrWorse);
  assert.ok(digitMatches / digitPairs > 0.99, `1-9 haneleri: ${digitMatches}/${digitPairs}`);
});

test('gerçek okuma 0\'ı 10 sayar; start sayısı hane sayısıdır', () => {
  assert.deepEqual(formParser.finishesOf('9-99062'), [9, 9, 9, 10, 6, 2]);
  assert.deepEqual(formParser.finishesOf('005'), [10, 10, 5]);
  assert.deepEqual(formParser.finishesOf(''), []);
  assert.deepEqual(formParser.finishesOf(null), []);
  assert.equal(formParser.actualStarts('000000'), 6);
  assert.equal(formParser.placeScore(10), 0);
  assert.equal(formParser.placeScore(14), 0);
  assert.equal(formParser.placeScore(0), null);
});

test('ekran ve yorum: hep geride kalan at "ilk start" diye tanıtılmaz', () => {
  const veteran = experience.horseExperience({ form: '000000' });
  assert.equal(veteran.starts, 6);
  assert.equal(veteran.low, false);
  assert.equal(veteran.label, '6+ start');
  assert.equal(experience.horseExperience({ form: '00' }).label, '3. start');
  assert.equal(experience.horseExperience({ form: '' }).low, true);
  assert.ok(commentary);
});

test('PUAN yolu: aday kapalıyken eski okuma birebir, açıkken 0 en kötü bitiriştir', () => {
  assert.deepEqual(formParser.placesOf('655008'), [6, 5, 5, 8]);
  assert.equal(formParser.scoringStarts('000001'), 6);
  assert.equal(formParser.scoringStarts('000000'), 0);
  assert.equal(formParser.scoringStarts('0051'), 2);
  const before = formParser.weightedScore('655008');
  withTenth(() => {
    assert.deepEqual(formParser.placesOf('655008'), [6, 5, 5, 10, 10, 8]);
    assert.ok(formParser.weightedScore('655008') < before);
    assert.equal(formParser.scoringStarts('0051'), 4);
    assert.equal(experience.careerStarts('000000').starts, 6);
  });
  assert.equal(formParser.weightedScore('655008'), before);
});

test('FORM_SURGE: eski koşulardaki 0 "sıfırıncı sıra" (en iyi) diye ortalanmaz', () => {
  const horses = [
    { number: 1, name: 'DÖNEN', score: 50, agf: 20, form: '000012', daysSinceLastRace: 14 },
    { number: 2, name: 'DÜZ', score: 50, agf: 20, form: '555555', daysSinceLastRace: 14 }
  ];
  const surged = guard.formSurgeRule(horses[0]);
  assert.ok(surged.points > 0, JSON.stringify(surged));
  assert.equal(guard.formSurgeRule(horses[1]).points, 0);
});
