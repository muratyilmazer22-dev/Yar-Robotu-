// v352.0 — Tam otomatik FIFO hafıza: kapasite devri, öğrenmeden silmeme, geriye dönük analiz,
// butonsuz kuyruk. Bütün koşular resmî arşivin gerçek kayıtlarıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness.js');
const fifo = require('../lib/memory-fifo');
const compact = require('../lib/memory-compact');
const personal = require('../lib/personal-race-archive');
const { loadBacktestRows } = require('../lib/archive-file');

const archive = loadBacktestRows({ scope: 'domestic' });
const cards = [...archive.reduce((map, row) => {
  const key = `${String(row.race_date).slice(0, 10)}|${row.city}`;
  return map.set(key, [...(map.get(key) || []), row]);
}, new Map())].map(([key, rows]) => ({ date: key.split('|')[0], city: key.split('|')[1], rows: rows.sort((a, b) => a.race_no - b.race_no) }))
  .sort((a, b) => a.date.localeCompare(b.date) || a.city.localeCompare(b.city));

// TJK sonuç sayfasının tam düzeni; değerler arşiv satırından, eksik alan boş.
const HEADER = 'S\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenörü\tDerece\tGny\tAGF\tSt\tFark\tHP';
const comma = (value) => (value ? String(value).replace('.', ',') : '');
const trDate = (date) => date.split('-').reverse().join('.');
function resultText(card, count = card.rows.length) {
  return [`${card.city} ${trDate(card.date)}`, ...card.rows.slice(0, count).flatMap((row) => {
    const program = new Map(row.program.runners.map((runner) => [Number(runner.horseNumber ?? runner.no), runner]));
    return [`${row.race_no}. Koşu 14.00`, row.program.title, HEADER, ...row.results.runners.slice().sort((a, b) => a.finishPosition - b.finishPosition).map((runner) => {
      const number = Number(runner.horseNumber ?? runner.no);
      const horse = program.get(number);
      return [runner.finishPosition, `${runner.name}(${number})`, '', `${horse.sire || ''} - ${horse.dam || ''}`, comma(horse.weight), horse.jockey || '', '', horse.trainer || '', runner.time || '', comma(runner.odds), horse.agf ? `%${comma(horse.agf)}(1)` : '', horse.startStall || '', runner.margin || '', horse.handicapPoints || ''].join('\t');
    })];
  })].join('\n');
}
const personalRow = (row, id) => ({ ...row, personalArchive: true, resultBulletinId: id });
const resultRecord = (card, id, extra = {}) => ({ id, kind: 'result', status: 'saved', date: card.date, city: card.city, text: `sonuç ${id}`, matchingStatus: 'matched', savedAt: '2026-12-27T08:00:00.000Z', ...extra });
const settle = async (app) => {
  for (let turn = 0; turn < 2000 && app.evaluate('pendingRetryRunning || learningUpdateRunning || learningUpdatePending || Boolean(resultQueueTimer && window.RaceMemoryFifo.resultQueue(state.bulletins).length)'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};

test('kişisel at veritabanı satırı kayıpsız saklanır', () => {
  const card = cards.at(-1);
  const horses = card.rows[0].program.runners;
  const text = 'x';
  const races = card.rows.map((row) => ({
    no: row.race_no, title: row.program.title, distance: row.program.distance, surface: row.program.surface,
    horses: row.results.runners.map((runner) => ({ ...horses.find((horse) => horse.horseNumber === runner.horseNumber), number: runner.horseNumber, horseNumber: runner.horseNumber, name: runner.name, place: runner.finishPosition, time: runner.time, marginLengths: 0 }))
  }));
  const rows = personal.buildArchive([{ ...resultRecord(card, 'r1'), text }], () => races);
  assert.equal(rows.length, card.rows.length);
  assert.deepEqual(rows.map((row) => fifo.unpackRow(JSON.parse(JSON.stringify(fifo.packRow(row))))), rows);
});

test('sonuç hafızası: dolunca en eski YARIŞ TARİHLİ kayıt çıkar, koşuları veritabanında kalır', () => {
  const used = cards.slice(0, 8);
  // Giriş sırası karışık: silinecek kayıt giriş sırasına göre değil yarış tarihine göre seçilir.
  const order = [5, 0, 7, 2, 1, 6, 3, 4];
  const bulletins = order.map((index, position) => resultRecord(used[index], `r${index}`, { savedAt: `2026-12-27T0${position}:00:00.000Z` }));
  const raceArchive = fifo.updateRaceArchive([], used.flatMap((card, index) => card.rows.map((row) => personalRow(row, `r${index}`))), bulletins);
  const races = raceArchive.length;
  const { state, evicted } = fifo.rotate({ bulletins, raceArchive, predictions: [], outcomes: [{ id: 1 }], modelWeights: { rating: 1 } }, { resultCapacity: 5 });
  assert.deepEqual(evicted.results.map((item) => item.id), ['r0', 'r1', 'r2']);
  assert.deepEqual(state.bulletins.map((item) => item.id), ['r5', 'r7', 'r6', 'r3', 'r4']);
  assert.deepEqual([state.outcomes.length, state.modelWeights.rating], [1, 1], 'öğrenilenlere dokunulmaz');
  // Ham kayıt gittikten sonraki yenilemede de koşular durur.
  assert.equal(fifo.updateRaceArchive(state.raceArchive, [], state.bulletins.filter(() => false)).length, races);
});

test('öğrenilmemiş sonuç kapasite dolsa da silinmez; okunamadığı denenmiş kayıt silinebilir', () => {
  const bulletins = [
    resultRecord(cards[0], 'bekleyen', { matchingStatus: 'awaiting_parse' }),
    resultRecord(cards[1], 'okunamadı', { matchingStatus: 'awaiting_parse', queue: { v: 1, at: '2026-12-27T09:00:00.000Z' } }),
    resultRecord(cards[2], 'arşivsiz'),
    resultRecord(cards[3], 'yeni')
  ];
  const { state, evicted } = fifo.rotate({ bulletins, raceArchive: [], predictions: [] }, { resultCapacity: 1 });
  assert.deepEqual(evicted.results.map((item) => item.id), ['okunamadı']);
  assert.equal(state.bulletins.length, 3);
});

test('analiz hafızası: ilk giren çıkar, tahminleri birlikte gider, sonuç ve son analiz kalır', () => {
  const bulletins = [
    ...cards.slice(0, 5).map((card, index) => ({ id: `a${index}`, kind: 'program', status: 'saved', date: card.date, city: card.city, text: 'x', savedAt: `2026-12-2${index}T08:00:00.000Z`, analyzedAt: index === 0 ? '2026-12-26T08:00:00.000Z' : `2026-12-2${index}T08:00:01.000Z` })),
    resultRecord(cards[0], 'r0'),
    { id: 'draft-program', kind: 'program', status: 'draft', text: 'taslak' }
  ];
  const predictions = bulletins.filter((item) => item.kind === 'program').map((item) => ({ no: 1, bulletinRecordId: item.id }));
  const { state, evicted } = fifo.rotate({ bulletins, predictions, raceArchive: [] }, { analysisCapacity: 3 });
  // a0 ilk giren olsa da ekrandaki (en son çalıştırılan) analizdir.
  assert.deepEqual(evicted.analyses.map((item) => item.id), ['a1', 'a2']);
  assert.deepEqual(state.predictions.map((item) => item.bulletinRecordId), ['a0', 'a3', 'a4', 'draft-program']);
  assert.ok(state.bulletins.some((item) => item.id === 'r0'));
});

test('geriye dönük girdi sonucu taşımaz ve satırları program numarasına dizer', () => {
  const race = { no: 1, status: 'finished', finished: true, horses: [
    { number: 7, name: 'A', rank: 1, place: 1, odds: 2.1, oddsRaw: '2,10', bestTime: '1.30.10', time: '1.30.10', margin: 'Boyun', marginLengths: 0.3, agf: 20, jockey: 'J', bulletinRowNumber: 1 },
    { number: 2, name: 'B', rank: 2, place: 2, odds: 5, agf: 30 },
    { number: 4, name: 'C', rank: 3, place: 3, odds: 9, agf: 10 }] };
  const program = fifo.programFromResult(race);
  assert.deepEqual(program.horses.map((horse) => horse.number), [2, 4, 7]);
  const leaked = ['rank', 'place', 'oddsRaw', 'bestTime', 'time', 'margin', 'marginLengths', 'bulletinRowNumber'];
  for (const horse of program.horses) assert.deepEqual(leaked.filter((field) => field in horse), []);
  assert.ok(program.horses.every((horse) => horse.odds === null));
  assert.equal(program.horses[2].jockey, 'J');
  assert.equal(program.finished, false);
  // Numara sütunu bitiriş sırasının kendisiyse ya da numara yoksa koşu puanlanmaz.
  assert.equal(fifo.programFromResult({ horses: race.horses.map((horse, index) => ({ ...horse, number: index + 1 })) }), null);
  assert.equal(fifo.programFromResult({ horses: race.horses.map((horse) => ({ ...horse, number: null })) }), null);
});

test('kuyruk en eski yarış gününden yeniye gider; okunamayan kayıt yeni bülten gelene kadar yeniden denenmez', () => {
  const waiting = (index, extra) => resultRecord(cards[index], `w${index}`, { matchingStatus: 'awaiting_parse', ...extra });
  const bulletins = [waiting(20), waiting(3), waiting(11), resultRecord(cards[1], 'bitti')];
  assert.deepEqual(fifo.resultQueue(bulletins).map((item) => item.id), ['w3', 'w11', 'w20']);
  assert.deepEqual(fifo.resultQueue(bulletins, { before: cards[11].date }).map((item) => item.id), ['w3']);
  const tried = [waiting(3, { queue: { v: fifo.QUEUE_VERSION, at: '2026-12-27T09:00:00.000Z' } })];
  assert.equal(fifo.resultQueue(tried).length, 0);
  assert.equal(fifo.resultQueue(tried, { force: true }).length, 1);
  const program = { id: 'p', kind: 'program', status: 'saved', date: cards[3].date, analyzedAt: '2026-12-27T10:00:00.000Z' };
  assert.equal(fifo.resultQueue([...tried, program]).length, 1);
});

test('analiz edilmemiş günün sonucu: geriye dönük analiz, robot karnesi ve at veritabanı', async (t) => {
  const storage = new Map();
  const app = session(storage);
  const card = cards.at(-1);
  await app.learn(resultText(card));
  await settle(app);
  const outcomes = app.json('state.outcomes');
  assert.equal(outcomes.length, card.rows.length);
  for (const outcome of outcomes) {
    const winner = card.rows.find((row) => row.race_no === outcome.raceNo).results.runners.find((runner) => runner.finishPosition === 1);
    assert.equal(outcome.winner, Number(winner.horseNumber ?? winner.no));
    assert.equal(outcome.retrospective, true);
    assert.equal(outcome.reviewedByUser, null, 'ağırlık eğitimine girmez');
  }
  assert.equal(app.snapshot().orchestrator, card.rows.length, 'öğrenme çalıştı');
  assert.equal(app.json('state.learningState.memory.domestic.races'), card.rows.length);
  assert.equal(app.json('state.raceArchive.length'), card.rows.length);
  assert.equal(app.json('state.predictions.length'), 0, 'gerçek tahmin gibi saklanmaz');
  assert.equal(app.json('state.modelWeightVersions.length'), 0);
  assert.equal(app.json('state.bulletins[0].matchingStatus'), 'retro_analyzed');
  assert.match(app.snapshot().message, /geriye dönük analiz/);
  // Aynı sonuç ikinci kez girilince hiçbir sayaç büyümez.
  await app.learn(resultText(card));
  await settle(app);
  assert.equal(app.json('state.outcomes.length'), card.rows.length);
  assert.equal(app.snapshot().orchestrator, card.rows.length);
  app.close();
  // Ham metin tamamen silinse bile at ve jokey geçmişi sonraki analizde okunur.
  const next = session(storage);
  t.after(next.close);
  await next.boot();
  const horse = card.rows[0].results.runners[0].name;
  next.evaluate('state.bulletins = []; rebuildHistoricalIndexes()');
  assert.equal(next.json('personalArchiveRaceCount'), card.rows.length);
  assert.equal(next.json(`window.RaceContextPerformance.findHorseStarts(raceContextArchive, ${JSON.stringify(horse)}, "2027-06-01").length`), 1);
});

test('geriye dönük puan sonuçtan bağımsızdır: bitiriş sırası ters çevrilince puanlar aynı kalır', async (t) => {
  const card = cards.at(-1);
  const reversed = { ...card, rows: card.rows.map((row) => ({ ...row, results: { runners: row.results.runners.map((runner, _index, all) => ({ ...runner, finishPosition: all.length + 1 - runner.finishPosition, time: '', odds: 99 })) } })) };
  const scores = [];
  for (const version of [card, reversed]) {
    const app = session(new Map());
    t.after(app.close);
    await app.learn(resultText(version));
    await settle(app);
    scores.push(app.json('state.outcomes').sort((a, b) => a.raceNo - b.raceNo).map((outcome) => [outcome.raceNo, outcome.horses.map((horse) => [horse.number, horse.score])]));
  }
  assert.equal(scores[0].length, card.rows.length);
  assert.deepEqual(scores[1], scores[0]);
});

test('analiz edilen günün sonucu gerçek tahminle eşleşir; geriye dönük kayıt oluşmaz', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  const card = cards.find((item) => item.date === '2026-11-15' && item.city === 'İstanbul');
  await app.analyze(`İstanbul 15.11.2026 Pazar\n${read('fixtures/istanbul-2026-11-15-r1-r6.txt')}`);
  assert.equal(app.json('state.bulletins.filter((item) => item.kind === "program" && item.status === "saved" && item.analysisStatus === "complete").length'), 1, 'analiz düğmesi tek başına kaydeder');
  assert.ok(app.json('state.couponArchiveDomestic.length') > 0, 'kurgu da kaydedilir');
  const program = new Map(app.json('state.predictions').flatMap((race) => race.horses.map((horse) => [`${race.no}|${horse.name.replace(/ \([A-Z]+\)$/, '')}`, horse.number])));
  const rows = card.rows.filter((row) => row.race_no <= 6).map((row) => {
    const number = (runner) => program.get(`${row.race_no}|${runner.name.replace(/ \([A-Z]+\)$/, '')}`);
    return { ...row, program: { ...row.program, runners: row.program.runners.map((runner) => ({ ...runner, horseNumber: number(runner), no: number(runner) })) }, results: { runners: row.results.runners.map((runner) => ({ ...runner, horseNumber: number(runner), no: number(runner) })) } };
  });
  await app.learn(resultText({ ...card, rows }));
  await settle(app);
  const outcomes = app.json('state.outcomes');
  assert.equal(outcomes.length, 6);
  assert.equal(outcomes.filter((outcome) => outcome.retrospective).length, 0);
  assert.equal(app.json('state.bulletins.find((item) => item.kind === "result").matchingStatus'), 'matched');
});

test('açılışta bekleyen ham sonuçlar düğmesiz, en eskiden yeniye işlenir ve forma dokunulmaz', async (t) => {
  const storage = new Map();
  const first = session(storage);
  await first.boot();
  const picked = [cards.at(-1), cards.at(-6), cards.at(-3)];
  first.sandbox.SEED = picked.map((card, index) => ({ id: `eski-${index}`, kind: 'result', status: 'saved', text: resultText(card, 3), date: '', city: '', matchingStatus: 'awaiting_prediction_match', savedAt: `2026-12-27T0${index}:00:00.000Z` }));
  first.sandbox.SEED.push({ ...first.sandbox.SEED[0], id: 'bozuk', text: 'okunamayan metin' });
  await first.evaluate('state.bulletins = JSON.parse(JSON.stringify(SEED)); saveState()');
  first.close();

  const app = session(storage);
  t.after(app.close);
  app.byId('sonucluBultenInput').value = 'kullanıcının yazdığı metin';
  await app.boot();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await settle(app);
  const records = app.json('state.bulletins');
  for (const [index, card] of picked.entries()) {
    const record = records.find((item) => item.id === `eski-${index}`);
    assert.deepEqual([record.matchingStatus, record.date, record.city], ['retro_analyzed', card.date, card.city]);
  }
  const processedOrder = records.filter((item) => item.id !== 'bozuk').sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)).map((item) => item.date);
  assert.deepEqual(processedOrder, picked.map((card) => card.date).sort(), 'en eski gün önce');
  assert.equal(app.json('state.raceArchive.length'), 9);
  assert.equal(app.snapshot().orchestrator, 9);
  assert.equal(app.byId('sonucluBultenInput').value, 'kullanıcının yazdığı metin');
  assert.equal(records.find((item) => item.id === 'bozuk').queue.v, fifo.QUEUE_VERSION);
  assert.equal(app.json('window.RaceMemoryFifo.resultQueue(state.bulletins).length'), 0, 'okunamayan kayıt döngüye girmez');
  assert.match(app.byId('pendingResultsStatus').textContent, /3 sonuç kaydı en eskiden yeniye kendiliğinden işlendi, 1 kayıt okunamadığı/);
});

test('uygulamada kapasite devri: ham sonuç çıkar, öğrenilen ve at geçmişi kalır, kayıt geri dönmez', async (t) => {
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  app.evaluate('{ const real = window.RaceMemoryFifo.rotate; window.RaceMemoryFifo.rotate = (memory, options) => real(memory, { ...options, resultCapacity: 2, analysisCapacity: 2 }); }');
  const picked = [cards.at(-2), cards.at(-9), cards.at(-5)];
  for (const card of picked) { await app.learn(resultText(card, 3)); await settle(app); }
  await app.evaluate('saveState()');
  const oldest = picked[1];
  const dates = app.json('state.bulletins.filter((item) => item.status === "saved").map((item) => item.date)');
  assert.deepEqual(dates.sort(), [picked[2].date, picked[0].date]);
  assert.equal(JSON.parse(storage.get(app.evaluate('STORAGE_KEY'))).bulletins.filter((item) => item.date === oldest.date).length, 0);
  assert.equal(app.json('state.outcomes.length'), 9);
  assert.equal(app.json('state.raceArchive.length'), 9);
  assert.equal(app.snapshot().orchestrator, 9);
});

test('yarış öncesi tahmin varsa geriye dönük kayıt üretilmez; sonradan gelirse yerini ona bırakır', () => {
  const retro = { retrospective: true, date: '2026-12-26', city: 'Adana', raceNo: 1, sourceKey: 'x:retro' };
  const real = { date: '2026-12-26', city: 'ADANA', raceNo: 1, sourceKey: 'x:run' };
  assert.deepEqual(fifo.dropSupersededRetro([retro, real]), [real]);
  assert.deepEqual(fifo.dropSupersededRetro([retro]), [retro]);
});

test('bulut kopyası at veritabanını ve kurgu arşivini taşır, sınırı aşmaz', () => {
  const { cleanMemory } = require('../api/user-memory');
  const raceArchive = fifo.combine([archive.map((row) => fifo.packRow(personalRow(row, 'r')))]);
  assert.ok(raceArchive.length <= fifo.RACE_ARCHIVE_CAPACITY && raceArchive.length > 1500);
  const memory = { raceArchive, couponArchiveDomestic: [{ kurgu_id: 'k1' }], bulletins: Array.from({ length: 100 }, (_, index) => ({ id: `b${index}`, text: 'x'.repeat(40000), savedAt: `2026-12-${String(1 + index % 28).padStart(2, '0')}` })), predictions: [], outcomes: [{ retrospective: true, sourceKey: 'a', horses: [1] }] };
  const payload = compact.cloudPayload(memory);
  assert.ok(new TextEncoder().encode(JSON.stringify(payload)).length <= 3_200_000);
  assert.ok(payload.raceArchive.length > 500);
  assert.equal(payload.raceArchive.at(-1).d, raceArchive.at(-1).d, 'en yeni koşu kalır');
  assert.equal(payload.outcomes[0].horses, undefined);
  if (cleanMemory) assert.equal(cleanMemory(payload).couponArchiveDomestic.length, 1);
});

// 34 = 32 + v360.0 "AI Lab" sekmesi ve bulut sorusu düğmesi (kullanıcı istedi).
test('yeni düğme yoktur ve puanlama FIFO modülünü okumaz', () => {
  const html = read('index.html');
  assert.equal((html.match(/<button/g) || []).length, 34);
  assert.match(read('service-worker.js'), /"\.\/lib\/memory-fifo\.js"/);
  for (const file of ['scoring.js', 'parser.js', 'lib/live-chain.js', 'lib/coupon-ladder.js']) assert.doesNotMatch(read(file), /MemoryFifo|memory-fifo/);
});
