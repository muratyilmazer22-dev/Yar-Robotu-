// v321.1 — YABANCI YARIŞ MİKRO-ROBOTLARI sözleşme testi.
//
// Beş robot yalnız `isForeign === true` kartta PASS verir; yerli bültende tamamen
// INACTIVE döner ve hiçbir puan/kupon kuralına dokunmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const engine = require('../lib/foreign-engine.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const parse = (file) => parser.parseRacesDetailed(read(file)).races;

const FOREIGN = {
  oaklawn: 'fixtures/oaklawn-park-2026-12-18-v321-sim.txt',
  penn: 'fixtures/penn-national-2026-12-18-v321-sim.txt',
  turfway: 'fixtures/turfway-park-2026-12-18-v321-sim.txt'
};

const EXPECTED = [
  'Gny Otorite Robotu · AKTİF',
  'Satış & Kaos Kalkanı Robotu · AKTİF',
  'İlk Tay (HP=0) Keşif Robotu · AKTİF',
  'Yabancı KGS Tolerans Robotu · AKTİF',
  'Kulvar & Pist Uyum Robotu · AKTİF'
];

test('v321.1: five foreign micro-robots report PASS on foreign bulletins', () => {
  for (const [key, file] of Object.entries(FOREIGN)) {
    const report = engine.botReport(parse(file));
    assert.equal(report.foreign, true, `${key}: foreign`);
    assert.equal(report.total, 5);
    assert.equal(report.activeCount, 5);
    assert.equal(report.statuses.length, 5);
    assert.deepEqual(report.statuses.map((bot) => bot.name), ['GnyOtoriteBot', 'SatisKalkanBot', 'IlkTayBot', 'YabanciKgsBot', 'KulvarPistBot']);
    assert.deepEqual(report.statuses.map((bot) => bot.label), EXPECTED);
    assert.deepEqual(report.statuses.map((bot) => bot.status), ['PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
    assert.match(report.summary, /5\/5 AKTİF/);
  }
});

test('v321.1: every robot finds its own signal on the real-shaped foreign cards', () => {
  const oaklawn = engine.botReport(parse(FOREIGN.oaklawn));
  const penn = engine.botReport(parse(FOREIGN.penn));
  const turfway = engine.botReport(parse(FOREIGN.turfway));
  const hits = (report, id) => report.statuses.find((bot) => bot.id === id).hits;

  assert.ok(hits(oaklawn, 'gny-otorite') > 0, 'Oaklawn: Gny sinyali');
  assert.ok(hits(oaklawn, 'satis-kalkan') > 0, 'Oaklawn: SATIŞ 1 koşusu');
  assert.ok(hits(oaklawn, 'yabanci-kgs') > 0, 'Oaklawn: SPLIT SUCCESS KGS 132 + Gny 4.80');
  assert.ok(hits(penn, 'ilk-tay') > 0, 'Penn: ITWILLBEFUN HP 0 + Gny 2.85');
  assert.ok(hits(penn, 'satis-kalkan') > 0, 'Penn: SATIŞ 2 koşusu');
  assert.ok(hits(turfway, 'ilk-tay') >= 2, 'Turfway: iki HP 0 tay');
  assert.ok(hits(turfway, 'yabanci-kgs') > 0, 'Turfway: KGS 155 + Gny 5.60');
});

test('v321.1: the same five robots are INACTIVE on a domestic bulletin', () => {
  const report = engine.botReport(parse('fixtures/izmir-2026-09-12-r1-r6.txt'));
  assert.equal(report.foreign, false);
  assert.equal(report.activeCount, 0);
  assert.equal(report.statuses.length, 5);
  assert.deepEqual(report.statuses.map((bot) => bot.status), ['INACTIVE', 'INACTIVE', 'INACTIVE', 'INACTIVE', 'INACTIVE']);
  assert.deepEqual(report.statuses.map((bot) => bot.hits), [0, 0, 0, 0, 0]);
  for (const bot of report.statuses) assert.match(bot.label, /INACTIVE$/);
  assert.match(report.summary, /INACTIVE/);
});

test('v321.1: the orchestrator panel is wired for foreign cards only and is deterministic', () => {
  const source = read('script.js');
  assert.match(source, /function trackerRobotBotsMarkup\(\)/);
  assert.match(source, /RaceForeignEngine\?\.botReport\?\.\(lastParsedRaces/);
  assert.match(source, /data-foreign-bot=/);
  assert.match(source, /if \(!report\?\.foreign/);

  const first = engine.botReport(parse(FOREIGN.penn));
  const second = engine.botReport(parse(FOREIGN.penn));
  assert.deepEqual(first, second);
});
