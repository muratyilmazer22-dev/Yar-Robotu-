// İdman kapısı: galop arşivi kör teste canlıdaki yapıştırma yoluyla bağlanır; normal kapı değişmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const gate = require('../scripts/blind-gate');
const { loadWorkoutRecords } = require('../scripts/workout-status');
const archive = require('../lib/workout-archive');
const bulletin = require('../lib/workout-bulletin');

const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'blind', 'domestic-rows.json.gz'))));
const DAY = '2026-12-20';
const card = data.rows.filter((row) => row.race_date === DAY && row.city === 'İzmir');
const tableOf = (rows) => ['At Adı\tIrk\tCins.\tYaş\t800m\t600m\t400m\tDurum\tİ. Tarihi\tİ. Hip.\tP.Dur\tPist\tİ. Türü\tİ. Jokeyi',
  ...rows.map(({ name, base, date = '15.12.2026' }) => `${name}\tİngiliz\tE\t4\t0.${(base + 26).toFixed(2)}\t0.${(base + 13).toFixed(2)}\t0.${base.toFixed(2)}\tR\t${date}\tİzmir\tİyi\tKum\tGalop\tA.TEST`)].join('\n');
const recordOf = (rows, date = DAY, city = 'İzmir') => archive.pack(bulletin.parseWorkoutTable(tableOf(rows)).rows, { date, city });
const field = card.flatMap((row) => row.program.runners.map((horse, index) => ({ name: horse.name, base: 25 + (index * 7 % 5) / 4 })));

test('arşivden kurulan idman, uygulamaya yapıştırılan tabloyla aynı alanları üretir', () => {
  const build = () => ({ no: 1, distance: card[0].program.distance, horses: card[0].program.runners.map((horse) => ({ ...horse })) });
  const pasted = build();
  bulletin.attachToRaces([pasted], tableOf(field), { raceDate: DAY });
  const archived = build();
  const attached = gate.attachWorkouts(archived, gate.workoutIndex([recordOf(field)])(DAY, 'IZMIR'), DAY);
  assert.equal(attached, archived.horses.length);
  assert.deepEqual(archived.horses, pasted.horses);
  assert.ok(new Set(archived.horses.map((horse) => horse.workoutFit)).size > 1);
});

test('yarıştan sonraki idman ve başka hipodromun kaydı kapıya girmez', () => {
  const record = recordOf(field);
  const late = { ...record, w: record.w.map((row) => [row[0], '2026-12-21', ...row.slice(2)]) };
  assert.equal(gate.workoutIndex([late])(DAY, 'İzmir').length, 0);
  assert.equal(gate.workoutIndex([record])(DAY, 'Adana').length, 0);
  assert.ok(gate.workoutIndex([{ ...record, c: '' }])(DAY, 'Adana').length > 0, 'hipodromsuz kayıt güne göre aranır');
});

test('kapı idmanlı ve idmansız kolu aynı altılılarda karşılaştırır; az veriyle karar vermez', async () => {
  const winners = new Set(card.flatMap((row) => row.results.runners.filter((horse) => Number(horse.finishPosition) === 1).map((horse) => horse.name)));
  const { report, enough, passed } = await gate.workoutGate({ records: [recordOf(field.map((horse) => ({ ...horse, base: winners.has(horse.name) ? 23 : 26 })))], extraRows: [] });
  assert.equal(report.races, card.length);
  assert.ok(report.budgets[300].pools >= 1);
  assert.ok(report.top1[1] >= report.top1[0]);
  assert.deepEqual([enough, passed], [false, false]);
});

test('fikstürden sonraki günün sonucu resmî arşivden gelir', async () => {
  const extraRows = card.map((row) => ({ ...row, race_date: '2026-12-27' }));
  const { report } = await gate.workoutGate({ records: [recordOf(field, '2026-12-27')], extraRows });
  assert.equal(report.races, card.length);
});

test('galoplar günlük görev, hesap kaydı ve yedekten tek listede toplanır; hesap kimliği görünmez', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yedek-')), 'yedek.json');
  fs.writeFileSync(file, JSON.stringify({ workoutArchive: [recordOf(field, '2026-12-19')] }));
  const cloud = { 'workout:': [{ key: `workout:${DAY}:İzmir`, value: recordOf(field) }],
    'u:': [{ key: 'u:gizli-kimlik:race-memory', value: { workoutArchive: [recordOf(field), recordOf(field, '2026-12-18')] } }, { key: 'u:gizli-kimlik:learning', value: {} }] };
  const { records, source } = await loadWorkoutRecords({ store: { list: async (prefix) => cloud[prefix] }, backup: file });
  assert.deepEqual(records.map((record) => record.d), ['2026-12-18', '2026-12-19', DAY]);
  assert.equal(records.at(-1).w.length, recordOf(field).w.length, 'iki kaynaktaki aynı idman bir kez sayılır');
  assert.doesNotMatch(source, /gizli-kimlik/);
  const down = await loadWorkoutRecords({ store: { list: async () => { throw Object.assign(new Error('x'), { code: 'cloud_unavailable' }); } } });
  assert.match(down.source, /okunamadı \(cloud_unavailable\)/);
});

test('şansla olabilecek artış geçmez; düşüş varsa kanıtlı artış da yetmez', () => {
  const side = (hit6, hit5) => ({ hit6, hit5, singleRate: 57 });
  const cell = (change = {}) => ({ pools: 300, old: side(26, 99), now: side(26, 99), p6: { wins: 0, losses: 0, p: 1 }, p5: { wins: 0, losses: 0, p: 1 }, ...change });
  const report = (cells) => ({ budgets: Object.fromEntries(gate.BUDGETS.map((budget) => [budget, cell(cells[budget])])) });
  const lucky = { 600: { now: side(33, 99), p6: { wins: 8, losses: 1, p: 0.0391 } } };
  const proven = { 600: { now: side(26, 120), p5: { wins: 23, losses: 2, p: 0.0001 } } };
  assert.equal(gate.decideWorkouts(report(lucky)).passed, false);
  assert.equal(gate.decideWorkouts(report(proven)).passed, true);
  assert.equal(gate.decideWorkouts(report({ ...proven, 100: { now: side(25, 99) } })).passed, false);
});
