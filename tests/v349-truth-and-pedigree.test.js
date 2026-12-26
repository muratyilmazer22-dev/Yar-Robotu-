// v349 — sıfır uydurma veri, orijin matematiği ve sürüm/önbellek sözleşmesi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const history = require('../lib/pedigree-history');
const guard = require('../lib/pedigree-guard');
const dosage = require('../lib/pedigree-dosage');
const feeder = require('../lib/bulletin-auto-feeder');
const compact = require('../lib/memory-compact');
const criteria = require('../lib/criteria-report');
const scoring = require('../scoring');
const startClass = require('../lib/intelligence/start-class');

// 5 atlı koşu: `place` sırasındaki yavru `sire` aygırındandır, diğerleri kayıtsız aygırlardan.
function race(day, sire, foal, place, distance = 1400) {
  const runners = Array.from({ length: 5 }, (_, i) => ({ horseNumber: i + 1, name: i === 0 ? foal : `${foal} RAKIP ${i}`, sire: i === 0 ? sire : `AYGIR ${foal} ${i}` }));
  const order = [place, ...[1, 2, 3, 4, 5].filter((value) => value !== place)];
  return {
    race_date: `2026-10-${String(day).padStart(2, '0')}`, sourceUrls: { tjk: 'https://www.tjk.org/TR/test' },
    program: { surface: 'Kum', distance, raceType: 'Maiden', runners },
    results: { runners: runners.map((runner, i) => ({ horseNumber: runner.horseNumber, finishPosition: order[i] })) }
  };
}
const archive = [
  ...Array.from({ length: 16 }, (_, i) => race(i + 1, 'IYI AYGIR', `IYI ${i}`, 1)),
  ...Array.from({ length: 16 }, (_, i) => race(i + 1, 'ZAYIF AYGIR', `ZAYIF ${i}`, 5)),
  ...Array.from({ length: 4 }, (_, i) => race(i + 1, 'GENC AYGIR', `GENC ${i}`, 5)),
  // 15'ten çok yavrusu var ama kısa mesafede yalnız 4'ü koşmuş.
  ...Array.from({ length: 4 }, (_, i) => race(i + 1, 'OTURMUS AYGIR', `OTURMUS ${i}`, 1, 1200)),
  ...Array.from({ length: 12 }, (_, i) => race(i + 5, 'OTURMUS AYGIR', `OTURMUS U${i}`, 3, 2200))
];
const index = history.createIndex(archive);
const lineOf = (sire, distance = 1400, cutoff = '2026-12-01') => guard.youngSireScore(history, index, { name: 'TAY', sire }, { surface: 'Kum', distance }, cutoff);

test('orijin formülü: 50 + (ortalama − 50) × n / (n + 6); kaliteli hat yukarı, zayıf hat aşağı', () => {
  assert.equal(lineOf('IYI AYGIR').score, 86.4, '16 galibiyet: 50 + 50 × 16/22');
  assert.equal(lineOf('ZAYIF AYGIR').score, 13.6);
  assert.equal(lineOf('KAYITSIZ AYGIR')?.score ?? null, null, 'kayıt yoksa puan yok, sıfır da yok');
});

test('genç aygır cezalandırılmaz; yaşı toplam yavru sayısından ölçülür', () => {
  const young = lineOf('GENC AYGIR');
  assert.equal(young.score, null);
  assert.equal(young.sireSkipped, true);
  const settled = lineOf('OTURMUS AYGIR', 1200);
  assert.equal(settled.sireSkipped, false, 'bir bantta az koşmuş oturmuş aygır genç sayılmaz');
  assert.equal(settled.sireProgeny, 16);
  assert.equal(settled.score, 70, '4 galibiyet: 50 + 50 × 4/10');
});

test('orijin puanı yalnız koşu tarihinden önceki sonuçları okur', () => {
  assert.equal(lineOf('IYI AYGIR', 1400, '2026-10-01')?.score ?? null, null);
  assert.equal(history.progenyCount(index, 'sire', 'IYI AYGIR', '2026-10-04'), 3);
});

test('ilk kez koşan atta kaliteli orijin puanı artırır, zayıf ve bilinmeyen orijin düşürmez', () => {
  const debut = (pedigreeScore) => {
    const info = startClass.classify({ name: 'TAY', form: '' }, { hasFormColumn: true, marketScore: 50, pedigreeScore, jockeyScore: 50, trainerScore: 50, drawScore: 50, teamScore: null, s20Field: [] });
    return scoring.analyzeRace({ no: 1, distance: 1400, surface: 'Kum', type: 'Maiden', horses: [1, 2, 3, 4].map((number) => ({
      number, name: `AT ${number}`, hp: 50, agf: 25, odds: 4, weight: 56, startStarts: number === 1 ? 0 : 6, startFallbackScore: number === 1 ? info.fallback?.score ?? null : null
    })) }).find((horse) => horse.number === 1);
  };
  const [good, weak, unknown] = [lineOf('IYI AYGIR').score, lineOf('ZAYIF AYGIR').score, null].map(debut);
  assert.ok(good.score > unknown.score, `${good.score} > ${unknown.score}`);
  assert.equal(weak.score, unknown.score);
  assert.ok(good.debutBaseBonus > 0 && good.debutBaseBonus <= 4);
});

test('dozaj: başka aygırın kaydı ödünç alınmaz, kayıt yoksa DI/CD ve ideal mesafe yazılmaz', () => {
  const db = dosage.createIndex([], JSON.parse(read('aygir_veritabani.json')));
  const known = dosage.evaluateHorse(db, { sire: "SADLER'S WELLS (USA)" }, { distance: 2000 });
  assert.equal(known.matched, true);
  assert.ok(known.idealDistance > 0);
  for (const sire of ["SADLER'S WELLS GOLD", 'BILINMEYEN AYGIR']) {
    const result = dosage.evaluateHorse(db, { sire }, { distance: 2000 });
    assert.equal(result.matched, false, sire);
    for (const key of ['di', 'cd', 'idealDistance', 'pedigreeScore']) assert.equal(result[key], null, `${sire} ${key}`);
  }
});

test('eksik değer robotlarda 0 sayılmaz', () => {
  const orchestrator = require('../lib/autonomous-mesh/orchestrator');
  const horses = (extra) => [1, 2, 3, 4, 5].map((number) => ({ number, name: `AT ${number}`, score: 60 - number, agf: 20, ...extra }));
  const strip = (list) => list.map(({ number, score, botLabels }) => ({ number, score, botLabels }));
  const empty = { weight: null, hp: null, s20: null, daysSinceLastRace: null, startStall: null, workoutTime: null, odds: null };
  const raceInfo = { type: 'Handikap 15', distance: 1400, surface: 'Kum' };
  assert.deepEqual(
    strip(orchestrator.apply(raceInfo, horses(empty), { force: true })),
    strip(orchestrator.apply(raceInfo, horses({}), { force: true })),
    'null alan ile hiç olmayan alan aynı sonucu vermeli'
  );
  assert.equal(orchestrator.byId, undefined);
});

test('kör test: fiyatı olmayan koşuda piyasa oranı yazılmaz', () => {
  const bot = require('../lib/autonomous-mesh/blind-trainer-bot');
  const outcomes = Array.from({ length: 6 }, (_, i) => ({ at: `2026-11-0${i + 1}`, winner: 1, reviewedByUser: true, horses: [1, 2, 3].map((number) => ({ number, score: 10 - number, marketScore: null })) }));
  const report = bot.evaluateOutcomes({ outcomes });
  assert.equal(report.ok, true);
  assert.equal(report.marketTop1Rate, null);
  assert.match(report.label, /piyasa verisi yok/);
});

test('sonuç yalnız aynı koşunun ham bülten kaydına bağlanır', () => {
  const horse = (number, name) => ({ number, name });
  const record = { date: '2026-12-01', city: 'İzmir', analysis: [{ no: 1, horses: [horse(1, 'A'), horse(2, 'B')] }, { no: 2, horses: [horse(3, 'C')] }] };
  const match = (outcome) => feeder.outcomeMatchesRecord({ city: 'İzmir', at: '2026-12-01T12:00:00Z', ...outcome }, record);
  assert.equal(match({ raceNo: 1, winner: 1, winnerName: 'A' }), true);
  assert.equal(match({ raceNo: 2, winner: 1, winnerName: 'A' }), false, 'numara başka koşuda');
  assert.equal(match({ raceNo: 1, winner: 1, winnerName: 'Z' }), false, 'isim tutmuyor');
  assert.equal(match({ raceNo: 1, winner: 1, at: '2026-12-02T12:00:00Z' }), false, 'tarih `at` alanından okunur');
});

test('öğrenme girdisi: tarih kurulur, boş alan çıkarılır, arşiv izdüşümü girmez', () => {
  const inputs = compact.learningInputs({
    predictions: [{ no: 1, horses: [{ number: 1, weight: null, features: { form: 40, tackFit: null } }] }],
    outcomes: [{ sourceKey: 'tjk:2026-11-01:X:1', winner: 1 }, { sourceKey: '2026-11-01:X:1', at: '2026-11-01T12:00:00Z', winner: 1, countryCode: 'US' }],
    ledger: { entries: [{ raceNo: 1, horses: [{ number: 1, agf: null }] }] }
  });
  assert.deepEqual(inputs.predictions[0].horses[0], { number: 1, features: { form: 40 } });
  assert.deepEqual(inputs.outcomes.map(({ date, foreign }) => ({ date, foreign })), [{ date: '2026-11-01', foreign: true }]);
  assert.equal('agf' in inputs.ledger.entries[0].horses[0], false);
});

test('ölçüt raporu: çalışan, veri yokluğundan devreden ve ağırlıksız ölçütler ayrılır', () => {
  const report = criteria.summarize([{ features: { rating: 0, form: null, pedigree: 60 } }, { features: { rating: 70, form: null } }], { weights: { rating: 18.7, form: 11.7, pedigree: 0 } });
  assert.deepEqual(report.active.map((row) => [row.key, row.present]), [['rating', 2]]);
  assert.deepEqual(report.missing.map((row) => row.key), ['form']);
  assert.deepEqual(report.diagnostic.map((row) => [row.key, row.present]), [['pedigree', 1]]);
  assert.equal(criteria.coverageOf([{ features: { form: null } }]).form, 0);
});

test('PWA: manifest, rozet ve önbellek aynı sürümü taşır; yenileme süren işi kesmez', () => {
  const version = read('service-worker.js').match(/race-analysis-shell-v([\d.]+)/)[1];
  assert.equal(JSON.parse(read('manifest.webmanifest')).version, version);
  assert.match(read('index.html'), new RegExp(`Sürüm v${version.replace('.', '\\.')}`));
  assert.match(read('service-worker.js'), /skipWaiting[\s\S]*caches\.delete\(key\)[\s\S]*clients\.claim/);
  assert.match(read('script.js'), /analysisInProgress \|\| resultComparisonInProgress \|\| learningUpdateRunning\) window\.setTimeout\(reloadWhenIdle/);
});
