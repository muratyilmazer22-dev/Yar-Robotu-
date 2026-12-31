// v353 — veri sağlığı bekçisi, mesafe/pist geçiş robotu, öğrenme denetçisi ve görev ayrımı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const sanity = require('../lib/data-sanity-bot');
const transition = require('../lib/transition-form-bot');
const learningAudit = require('../lib/learning-audit-bot');
const edge = require('../lib/race-edge-protection');
const parser = require('../parser');
const { loadBacktestRows } = require('../lib/archive-file');

const HEADER = /^"?\d+\. ?Ko[şs]u/i;
function cardOf(text) {
  const lines = text.split(/\r?\n/);
  const starts = lines.flatMap((line, index) => (HEADER.test(line.trim()) ? [index] : []));
  return { head: lines.slice(0, starts[0]), races: starts.map((start, index) => lines.slice(start, starts[index + 1] ?? lines.length)) };
}
const antalya = read('fixtures/days/2026-12-17-antalya.csv');
const a = cardOf(antalya);
const b = cardOf(read('fixtures/days/2026-12-02-istanbul.csv'));
const join = (races, head = a.head) => [...head, ...races.flat()].join('\n');
const inspect = (text) => sanity.inspect({ races: parser.parseRaces(text), text });

const CUT = join(a.races.map((race, index) => (index === 3 ? race.slice(0, race.findIndex((line) => /^3;/.test(line)) + 1) : race)));
const MIXED = join([...a.races.slice(0, 3), ...b.races.slice(3)]);
const TWICE = join(a.races.map((race, index) => (index === 4 ? [a.races[4][0], ...a.races[3].slice(1)] : race)));

test('veri sağlığı: gerçek kartların hiçbiri durdurulmaz', () => {
  for (const file of ['2026-12-02-istanbul', '2026-12-13-adana', '2026-12-17-antalya']) {
    const report = inspect(read(`fixtures/days/${file}.csv`));
    assert.deepEqual([report.blocking, report.warnings], [[], []], file);
  }
});

test('veri sağlığı: yarım koşu, karışık kart ve çift koşu durdurulur', () => {
  assert.match(inspect(CUT).blocking.join(), /^4\. koşu yarım okunmuş/);
  assert.match(inspect(MIXED).blocking.join(), /4\. koşunun saati 3\. koşudan önce/);
  assert.match(inspect(join([...a.races.slice(0, 3), b.head, ...b.races.slice(3)])).blocking.join(), /ikinci bir yarış günü/);
  assert.match(inspect(TWICE).blocking.join(), /4\. ve 5\. koşuda aynı atlar/);
});

test('veri sağlığı: eksik koşu ve boş HP uyarı verir, analizi durdurmaz', () => {
  const gap = inspect(join(a.races.filter((_, index) => index !== 2)));
  assert.equal(gap.ok, true);
  assert.match(gap.warnings.join(), /^3\. koşu bültende yok/);
  const races = parser.parseRaces(antalya).map((race) => ({ ...race, horses: race.horses.map((horse) => ({ ...horse, handicapPoints: 0, hp: 0 })) }));
  const noHp = sanity.inspect({ races });
  assert.equal(noHp.ok, true);
  assert.equal(noHp.coverage.hp, 0, '0 gelen HP okunmuş sayılmaz');
  assert.match(noHp.warnings.join(), /HP/);
});

test('veri sağlığı: çekilen favori ve geceyi geçen kart yanlış alarm vermez', () => {
  const horses = (agf) => agf.map((value, index) => ({ name: `AT${index}`, agf: value, weight: 58, jockey: 'J', handicapPoints: 60 }));
  const scratched = horses([60, 20, 12, 8]);
  scratched[0].scratched = true;
  const report = sanity.inspect({ races: [{ no: 1, time: '23.40', horses: scratched }, { no: 2, time: '00.10', horses: horses([60, 40]).map((horse) => ({ ...horse, name: `B${horse.name}` })) }] });
  assert.deepEqual(report.blocking, []);
  assert.match(report.warnings.join(), /Çekilen at/);
});

test('uygulama: bozuk bülten kupona ulaşmaz, sağlam bülten kupon verir', async (t) => {
  const app = session(new Map());
  t.after(() => app.close());
  await app.boot();
  // v365: yarım koşu tek başına ayrılır; öbür koşular analiz edilir ama o koşudan geçen altılı kurulmaz.
  await app.analyze(CUT);
  assert.deepEqual(app.json('lastAnalysis.map((race) => race.no)'), [1, 2, 3, 5, 6, 7]);
  assert.match(app.byId('dogrulamaRaporuAlani').innerHTML, /4\. koşu yarım okunmuş/);
  assert.doesNotMatch(app.byId('kurguCoupons').innerHTML, /Ayak - Koşu/, 'yarım koşudan geçen kupon yok');
  // Ayrıştırıcı robot kapalıyken eski davranış: bütün analiz durur.
  app.evaluate('RaceFeatureFlags.setFlag("bulletinNormalizer", false); omniSplitCache = { source: null, result: null }');
  await app.analyze(CUT);
  assert.equal(app.json('lastAnalysis.length'), 0);
  assert.match(app.byId('dogrulamaRaporuAlani').innerHTML, /yarım okunmuş/);
  app.evaluate('RaceFeatureFlags.setFlag("bulletinNormalizer", true); omniSplitCache = { source: null, result: null }');
  for (const [text, reason] of [[MIXED, 'iki ayrı kart'], [TWICE, 'aynı atlar']]) {
    await app.analyze(text);
    assert.equal(app.json('lastAnalysis.length'), 0, reason);
    assert.ok(app.byId('dogrulamaRaporuAlani').innerHTML.includes(reason), reason);
  }
  await app.analyze(antalya);
  assert.equal(app.json('lastAnalysis.length'), 7);
  assert.ok(app.byId('dogrulamaRaporuAlani').innerHTML.includes('data-data-sanity="ok"'));
});

const start = (date, surface, distance, timePace, weight = 58) => ({ date, surface, distance, timePace, weight });
const keys = (report) => report.badges.map((badge) => badge.key);

test('geçiş robotu: ilk kez uzun, pist değişimi ve derece yönü; kanıt yoksa sessiz', () => {
  const kum = [start('2026-11-20', 'kum', 1400, 64), start('2026-11-01', 'kum', 1400, 65), start('2026-10-10', 'kum', 1300, 66)];
  assert.deepEqual(keys(transition.evaluate({ current: { surface: 'Çim', distance: 2000, date: '2026-12-01' }, starts: kum })), ['first-surface', 'first-long']);
  assert.deepEqual(keys(transition.evaluate({ current: { surface: 'Kum', distance: 1400, date: '2026-12-01' }, starts: kum })), ['form-up']);
  assert.deepEqual(keys(transition.evaluate({ current: { surface: 'Kum', distance: 1000, date: '2026-12-01' }, starts: [start('2026-11-25', 'cim', 1400, 60), ...kum] })), ['surface-change', 'first-short']);
  assert.deepEqual(keys(transition.evaluate({ current: { surface: 'Çim', distance: 2400, date: '2026-12-01' }, starts: kum.slice(0, 1) })), ['surface-change'], 'tek kayıtla "ilk kez" denmez');
  assert.deepEqual(keys(transition.evaluate({ current: { surface: 'Kum', distance: 1400, date: '2026-10-10' }, starts: kum })), [], 'koşu günü ve sonrası okunmaz');
  assert.deepEqual(keys(transition.evaluate({ current: { surface: 'Kum', distance: 1400 }, starts: kum.map((row) => ({ ...row, timePace: null })) })), [], 'derece yoksa yön uydurulmaz');
});

test('geçiş robotu: yapıştırılan karşılaştırma tablosu arşivle birleşir, aynı koşu iki kez sayılmaz', () => {
  const starts = [start('2026-11-20', 'kum', 1400, 64)];
  const pastedStarts = [{ date: '2026-11-20', surface: 'Kum', distance: 1400, time: 89 }, { date: '2026-11-01', surface: 'Kum', distance: 1400, time: 91 }, { date: '2026-10-01', surface: 'Kum', distance: 1400, time: 93 }];
  const report = transition.evaluate({ current: { surface: 'Kum', distance: 1400, date: '2026-12-01' }, starts, pastedStarts });
  assert.equal(report.starts, 3);
  assert.deepEqual(keys(report), ['form-up']);
});

test('öğrenme denetçisi: geçmişe girmeyen sonucu ve hata sayılarını bildirir', () => {
  const outcome = (raceNo, winnerName, more) => ({ date: '2026-12-02', city: 'İstanbul', raceNo, winnerName, ...more });
  const outcomes = [outcome(1, 'A', { singleCandidate: true, singleHit: false }), outcome(2, 'B', { favoriteMiss: true, top3Hit: false }), outcome(2, 'B', { retrospective: true })];
  const known = { A: [{ date: '2026-12-02', place: 1 }], B: [{ date: '2026-12-02', place: 3 }] };
  const report = learningAudit.audit({ outcomes, findStarts: (name) => known[name] || [], model: { source: 'base', candidate: true } });
  assert.deepEqual([report.status, report.races, report.reflected, report.wrongSingles, report.missedSurprises, report.errorsReflected], ['warn', 2, 1, 1, 1, false]);
  assert.match(learningAudit.linesOf(report).join(' '), /2026-12-02 İstanbul 2\. koşu.*kör testten geçmeden puana girmez/);
  assert.equal(learningAudit.audit({ outcomes: [], findStarts: () => [] }).status, 'empty');
});

test('uygulama: girilen sonuç bir sonraki bültenin okuduğu geçmişe girer; robotlar puanı değiştirmez', async (t) => {
  const rows = loadBacktestRows({ scope: 'domestic' }).filter((row) => row.race_date === '2026-12-02' && row.city === 'İstanbul').sort((x, y) => x.race_no - y.race_no);
  const result = ['İstanbul 02.12.2026', ...rows.flatMap((row) => [`${row.race_no}. Koşu 14.00`, 'S\tAt İsmi\tDerece', ...row.results.runners.slice().sort((x, y) => x.finishPosition - y.finishPosition).map((runner) => `${runner.finishPosition}\t${runner.name}(${Number(runner.horseNumber ?? runner.no)})\t${runner.time || ''}`)])].join('\n');
  const scores = async (flags) => {
    const app = session(new Map());
    t.after(() => app.close());
    await app.boot();
    await app.analyze(read('fixtures/days/2026-12-02-istanbul.csv'));
    await app.learn(result);
    app.evaluate(`Object.assign(featureFlags, ${JSON.stringify(flags)})`);
    await app.analyze(antalya);
    app.evaluate('learningCenterSignature = ""; renderLearningCenter()');
    return { app, ranked: app.json('lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.score]))') };
  };
  const on = await scores({});
  const off = await scores({ transitionForm: false });
  assert.deepEqual(on.ranked, off.ranked);
  const html = on.app.byId('learningRobotTable').innerHTML;
  assert.match(html, /data-learning-audit="ok"/);
  assert.match(html, new RegExp(`${rows.length} koşudan ${rows.length} tanesi`));
});

test('görev ayrımı: ayak koruması ayrı modülde, dışa açık adlar yerinde', () => {
  for (const name of ['groupKeyOf', 'isScratched', 'activeRepresentative', 'dedupeUnits', 'protectLeg', 'applyToPicks']) assert.equal(typeof edge[name], 'function', name);
  assert.doesNotMatch(read('lib/race-edge-protection.js'), /function protectLeg|function applyToPicks/);
  const html = read('index.html');
  assert.ok(html.indexOf('/lib/edge-leg-guard.js') < html.indexOf('/lib/race-edge-protection.js'));
});

test('kör kapı yerli kartta at geçmişini görür', () => {
  const zlib = require('node:zlib');
  const data = JSON.parse(zlib.gunzipSync(require('node:fs').readFileSync(require('node:path').join(__dirname, '../fixtures/blind/domestic-rows.json.gz'))));
  const last = data.rows.reduce((day, row) => (row.race_date > day ? row.race_date : day), '');
  const { races } = require('../scripts/blind-gate').domesticPools(data, last);
  assert.ok(races.flatMap((race) => race.ranked).some((horse) => Number.isFinite(horse.features?.trackFit)), 'geçmiş startlardan gelen ölçüt dolu olmalı');
});
