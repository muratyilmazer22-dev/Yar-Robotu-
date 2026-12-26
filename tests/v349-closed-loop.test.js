// v349 — KAPALI DEVRE ÖĞRENME: gerçek uygulama kodu (index.html'deki bütün betikler + script.js)
// hafif bir DOM taklidiyle çalıştırılır. Ağ ve bulut KAPALIDIR.
//   normal bülten → analiz → yerel kayıt → kısmi sonuç → tam sonuç → robot karnesi
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const parser = require('../parser.js');
const { loadBacktestRows } = require('../lib/archive-file');

const PROGRAM = `İstanbul 15.11.2026 Pazar\n${read('fixtures/istanbul-2026-11-15-r1-r6.txt')}`;

// Gerçek arşiv sonuçları, TJK sonuç sayfası sütunlarıyla. At numarası bültendeki numaradır.
const programRaces = parser.parseRacesDetailed(PROGRAM).races;
const archiveRows = loadBacktestRows({ scope: 'domestic' })
  .filter((row) => String(row.race_date).slice(0, 10) === '2026-11-15' && row.city === 'İstanbul' && Number(row.race_no) <= 6)
  .sort((a, b) => Number(a.race_no) - Number(b.race_no));
function resultRows(row) {
  const horses = programRaces.find((race) => Number(race.no) === Number(row.race_no)).horses;
  return row.results.runners.slice().sort((a, b) => a.finishPosition - b.finishPosition).map((runner) => {
    const horse = horses.find((item) => [item.name, runner.name].every((name) => name.replace(/ \([A-Z]+\)$/, '') === runner.name.replace(/ \([A-Z]+\)$/, '')));
    return { place: runner.finishPosition, name: horse.name, number: horse.horseNumber, time: runner.time || '' };
  });
}
function resultText(raceNos, rename = (name) => name) {
  return ['İstanbul 15.11.2026 Pazar', ...archiveRows.filter((row) => raceNos.includes(Number(row.race_no))).map((row) => [
    `${row.race_no}. Koşu 14.00`, row.program.title, 'S\tAt İsmi\tDerece',
    ...resultRows(row).map((item) => `${item.place}\t${rename(item.name, Number(row.race_no))}(${item.number})\t${item.time}`)
  ].join('\n'))].join('\n');
}
const winners = Object.fromEntries(archiveRows.map((row) => [Number(row.race_no), Number(resultRows(row)[0].number)]));

const total = (robots) => Object.values(robots).reduce((sum, value) => sum + value, 0);

test('kapalı devre: 6 koşuluk bülten → kısmi sonuç → tam sonuç → robot karnesi (bulut ve internet yok)', async (t) => {
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);

  await t.test('normal bülten analizi otomatik kaydedilir', async () => {
    await app.analyze(PROGRAM);
    const saved = app.snapshot();
    assert.equal(saved.predictions, 6);
    assert.equal(saved.ledger, 6, 'karar defteri her koşuyu taşır');
    assert.deepEqual(saved.outcomes, []);
    assert.deepEqual(saved.linked, [0]);
    assert.ok([...storage.values()].some((value) => value.includes('EFE KAPTAN')), 'kayıt cihaz hafızasında');
  });

  await t.test('kısmi sonuç (3 koşu) yalnız o koşuları öğretir', async () => {
    await app.learn(resultText([1, 2, 3]));
    const partial = app.snapshot();
    assert.deepEqual(partial.outcomes.map((row) => row.no).sort(), [1, 2, 3]);
    for (const row of partial.outcomes) {
      assert.equal(row.date, '2026-11-15');
      assert.equal(row.winner, winners[row.no]);
    }
    assert.equal(partial.processed, 3);
    assert.equal(partial.orchestrator, 3);
    assert.ok(total(partial.robots) > 0, 'robot karnesi güncellenmeli');
    assert.deepEqual(partial.linked, [3], 'ham bülten kaydı 3 sonuca bağlanır');
  });

  await t.test('kalan sonuçlar eklenince her koşu bir kez sayılır', async () => {
    const before = app.snapshot();
    await app.learn(resultText([1, 2, 3, 4, 5, 6]));
    const full = app.snapshot();
    assert.deepEqual(full.outcomes.map((row) => row.no).sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(full.orchestrator, 6);
    assert.equal(full.processed, 6);
    assert.ok(total(full.robots) > total(before.robots));
    assert.deepEqual(full.linked, [6]);

    await app.learn(resultText([1, 2, 3, 4, 5, 6]));
    const repeat = app.snapshot();
    assert.equal(repeat.outcomes.length, 6);
    assert.deepEqual(repeat.robots, full.robots, 'aynı sonuç ikinci kez öğrenilmez');
    assert.equal(repeat.orchestrator, 6);
  });

  await t.test('sayfa yenilenince öğrenilenler cihazdan geri gelir', async (inner) => {
    const before = app.snapshot();
    const reopened = session(storage);
    inner.after(reopened.close);
    reopened.evaluate('state = loadLegacyState()');
    const after = reopened.snapshot();
    assert.equal(after.predictions, 6);
    assert.equal(after.outcomes.length, 6);
    assert.deepEqual(after.robots, before.robots);
  });
});

test('kimliği tutmayan koşu öğrenmeye girmez, doğrulanan koşular girer', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(PROGRAM);
  // 2. koşunun at isimleri başka bir karttan gelmiş gibi değiştirildi.
  await app.learn(resultText([1, 2, 3], (name, no) => (no === 2 ? `BAŞKA KART ${name.split(' ')[0]}` : name)));
  const result = app.snapshot();
  assert.deepEqual(result.outcomes.map((row) => row.no).sort(), [1, 3]);
  assert.equal(result.orchestrator, 2);
  assert.match(result.message, /2\. koşunun kimliği bültenle doğrulanamadı/);
});

test('eski kayıtlar: tarihi `at` alanında duran sonuçlar da karneye işlenir', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(PROGRAM);
  await app.learn(resultText([1, 2, 3]));
  // v348 kaydı: `date` yok, öğrenme durumu boş.
  app.evaluate('state.outcomes = state.outcomes.map(({ date, foreign, ...rest }) => rest); state.learningState = window.RaceLearningStorage.emptyState();');
  await app.evaluate('runLearningUpdate()');
  assert.equal(app.snapshot().orchestrator, 3);
});

test('analiz ekranı ölçüt durumunu gösterir; eksik değer 0 veya uydurma sayı olarak yazılmaz', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(PROGRAM);
  const markup = app.byId('kosuSonucAlani').innerHTML;
  assert.equal(markup.match(/data-criteria-status/g).length, 6);
  assert.match(markup, /Veri yok, ağırlığı çalışan ölçütlere devredildi/);
  assert.match(markup, /Dosaj mesafe uyumu ·/);
  assert.doesNotMatch(markup, /NaN|undefined/);
  const table = app.evaluate('analysisTableMarkup(window.RaceEkuri.selectionUnits(scoreRace(lastParsedRaces[0], { snapshot: analysisSnapshot })))');
  assert.doesNotMatch(table, /1885 m|NaN|undefined|37 koşuda|63 koşuda/);
  assert.equal(app.evaluate('percentText(null)'), '—');
});
