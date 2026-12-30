// v364 — sonuçlu bültenden öğrenme: Bülten → Analiz → Sonuç → hafıza → bir sonraki bültenin olasılığı.
// Gerçek İzmir kartı (27 Aralık 2026) yayındaki bilgi tabanından sonraki bir güne taşınır; kazananlar resmî dosyadan gelir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, session } = require('./app-harness');

const on = (text, day) => text.replace('27/12/2026', day.split('-').reverse().join('/'));
const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
const RESULT = read('fixtures/izmir-2026-12-27-tjk-sonuc.csv');
const [FIRST, NEXT] = ['2027-01-03', '2027-01-10'];
const WINNERS = [...RESULT.matchAll(/(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)/gm)].map((match) => Number(match[1]));
const chances = (app) => app.json('lastAnalysis.map((race) => race.horses.map((horse) => [horse.number, horse.modelShare]))');
const learned = (app, day) => app.json(`(() => { const now = raceKnowledge.at('domestic', '${day}'); return { races: now.races, to: now.to, total: now.facts.races, rates: now.rates.size, zones: now.zones, all: now.facts.zones.all }; })()`);

test('sonuç yapıştırılınca bilgi tabanı büyür, bir sonraki gün değişir, geçmiş gün değişmez', async () => {
  const storage = new Map();
  const app = session(storage);
  await app.boot();
  await app.analyze(on(PROGRAM, FIRST));
  const before = { first: chances(app), knowledge: learned(app, NEXT) };
  assert.ok(before.first.length >= 6 && before.first.flat().every(([, chance]) => chance > 0));
  assert.equal(before.knowledge.races, 0);

  // Aynı uygulama, sonuç girilmeden bir sonraki haftanın kartını nasıl okurdu?
  const blind = session(new Map());
  await blind.boot();
  await blind.analyze(on(PROGRAM, NEXT));
  const untaught = chances(blind);
  blind.close();

  await app.learn(on(RESULT, FIRST));
  const saved = app.snapshot();
  assert.deepEqual(saved.outcomes.map((row) => [row.date, row.no, row.winner]).sort((a, b) => a[1] - b[1]), WINNERS.map((winner, index) => [FIRST, index + 1, winner]));

  // Sayım tam sonuç sayısı kadar artar; koşu günü ve öncesi kendi sonucunu görmez.
  const after = learned(app, NEXT);
  assert.equal(after.races, WINNERS.length);
  assert.equal(after.total, before.knowledge.total + WINNERS.length);
  assert.equal(after.all[0], before.knowledge.all[0] + WINNERS.length);
  assert.equal(after.to, FIRST);
  assert.ok(after.rates > 0 && Object.keys(after.zones).some((key) => key.startsWith('IZMIR|')));
  assert.equal(learned(app, FIRST).races, 0, 'aynı günün sonucu o günün analizine sızmaz');

  // Aynı sonuç ikinci kez: hiçbir sayı oynamaz.
  await app.learn(on(RESULT, FIRST));
  assert.deepEqual(learned(app, NEXT), after);

  // Aynı günün kartı yeniden analiz edilince olasılıklar değişmez (sızıntı yok).
  await app.analyze(on(PROGRAM, FIRST));
  assert.deepEqual(chances(app), before.first);

  // Bir sonraki haftanın kartı öğrenilen sonuçla değişir.
  await app.analyze(on(PROGRAM, NEXT));
  const taught = chances(app);
  assert.deepEqual(taught.map((race) => race.map(([number]) => number).sort((a, b) => a - b)), untaught.map((race) => race.map(([number]) => number).sort((a, b) => a - b)));
  const moved = taught.filter((race, index) => { const old = new Map(untaught[index]); return race.some(([number, chance]) => Math.abs(chance - old.get(number)) > 1e-6); });
  assert.ok(moved.length >= WINNERS.length - 1, `${moved.length} koşunun olasılığı güncellendi`);
  await app.evaluate('persistStateLocally()');
  app.close();

  // Sayfa yenilenince öğrenilen sayım cihaz hafızasından aynen kurulur.
  const reopened = session(storage);
  await reopened.boot();
  assert.deepEqual(learned(reopened, NEXT), after);
  assert.equal(reopened.snapshot().outcomes.length, WINNERS.length);
  reopened.close();
});

test('hafıza açılıştan sonra gelirse (IndexedDB, hesap, başka sekme) ilk analiz yine öğrenilen sonucu görür', async () => {
  const teacher = session(new Map());
  await teacher.boot();
  await teacher.analyze(on(PROGRAM, FIRST));
  await teacher.learn(on(RESULT, FIRST));
  const memory = teacher.json('state');
  const expected = learned(teacher, NEXT);
  teacher.close();

  const late = session(new Map());
  await late.boot();
  assert.equal(learned(late, NEXT).races, 0);
  late.evaluate(`state = normalizeState(${JSON.stringify(memory)})`);
  await late.analyze(on(PROGRAM, NEXT));
  assert.deepEqual(learned(late, NEXT), expected);
  late.close();
});
