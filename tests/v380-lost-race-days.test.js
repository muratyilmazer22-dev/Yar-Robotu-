// v380 — kayıp yarış günleri: tek koşusu onaylanmayan gün eğitimden bütünüyle düşmez; berabere biten koşu geçmiştir, eğitim satırı
// değildir; kupon ölçümü ve arşive yazan görev eski kuralıyla kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readMeeting, readHistory } = require('../scripts/domestic-meetings');
const { buildMeeting } = require('../import-tjk-history');
const { entryOf, walk } = require('../scripts/long-history/data');
const { normalizeArchiveRows } = require('../lib/archive-normalization');
const { read } = require('./app-harness');

const [PROGRAM, RESULT] = ['program', 'sonuc'].map((kind) => read(`fixtures/izmir-2026-12-27-tjk-${kind}.csv`));
const DAY = { date: '2026-12-27', city: 'İzmir' };
const history = (resultCsv, programCsv = PROGRAM) => normalizeArchiveRows(readHistory({ programCsv, resultCsv, ...DAY })).map(entryOf);
const change = (text, from, to) => { assert.equal(text.split(from).length, 2, from); return text.replace(from, to); };
const clean = history(RESULT);
// 1. koşuyu başa baş bitir: TJK iki düz GANYAN yazar, ikinci at da birincidir.
const second = clean[0].horses.find((horse) => horse.finish === 2).number;
const DEAD_HEAT = change(RESULT, 'GANYAN(3) :1,50 TL,', `GANYAN(3) :1,50 TL, GANYAN(${second}) :2,10 TL,`);
const walked = (entries) => { const found = []; walk(entries, [], (entry) => found.push(entry.key)); return found; };

test('sağlam günde iki okuyucu aynı koşuları verir', () => {
  assert.deepEqual(readHistory({ programCsv: PROGRAM, resultCsv: RESULT, ...DAY }), readMeeting({ programCsv: PROGRAM, resultCsv: RESULT, ...DAY }).rows);
});

test('berabere biten koşu günü düşürmez: iki kazanan geçmişe yazılır, o koşu eğitim satırı olmaz', () => {
  const entries = history(DEAD_HEAT);
  assert.equal(entries.length, clean.length);
  assert.deepEqual([...entries[0].winners].sort((a, b) => a - b), [3, second].sort((a, b) => a - b));
  assert.deepEqual(walked(entries), walked(clean).filter((key) => key !== clean[0].key));
  assert.equal(walked(clean).length, clean.length);
});

test('okunamayan koşu tek başına düşer, günün öteki koşuları kalır', () => {
  const lines = RESULT.split('\n');
  lines[lines.findIndex((line) => /^2;/.test(line))] = '2;BOZUK';
  const entries = history(lines.join('\n'));
  assert.deepEqual(entries.map((entry) => entry.key), clean.slice(1).map((entry) => entry.key));
});

test('pisti yazmayan koşu eğitim satırı olmaz: güç puanı boş çıkar, ağın eğitimi bozulurdu', () => {
  const blank = clean.map((entry, index) => (index === 2 ? { ...entry, race: { ...entry.race, surface: '' } } : entry));
  assert.deepEqual(walked(blank), walked(clean).filter((key) => key !== clean[2].key));
});

test('form sütununa karışan etiket atı düşürmez', () => {
  const name = clean[1].horses[0].name;
  const row = PROGRAM.split('\n').find((line) => line.includes(`;${name}`));
  const cells = row.split(';');
  const at = cells.findIndex((cell) => /^(?:[KÇS]\d)+$/.test(cell));
  assert.ok(at > 0, row);
  cells[at] = `<font color=#009900>${cells[at]}</font>`;
  const tagged = change(PROGRAM, row, cells.join(';'));
  assert.deepEqual(history(RESULT, tagged), clean);
});

test('kupon ölçümü yarım günü yine almaz; arşive yazan görev berabere koşuyu yine yazmaz', () => {
  assert.equal(readMeeting({ programCsv: PROGRAM, resultCsv: DEAD_HEAT, ...DAY }), null);
  const warnings = [];
  const written = buildMeeting({ programCsv: PROGRAM, resultCsv: DEAD_HEAT, ...DAY, warnings });
  assert.equal(written.length, clean.length - 1);
  assert.ok(warnings.some((text) => /winner_count_invalid/.test(text)), warnings.join(' | '));
});
