'use strict';
// v379 — GÖZDEN KAÇAN AT (lib/overlooked-horse.js): son galibiyet farkı, az tanınan at, altılının öteki ayakları.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const overlooked = require('../lib/overlooked-horse');
const history = require('../lib/long-history');
const parser = require('../parser');
const optimizer = require('../lib/coupon-optimizer');
const gate = require('../scripts/blind-gate');
const { compactArchiveRow } = require('../lib/serverless/race-history');

const read = (name) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures', 'blind', name))));
const field = (...agf) => agf.map((value, index) => ({ number: index + 1, agf: value }));
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, message || `${actual} ≠ ${expected}`);

test('galibiyet farkı: sayı, kelime; yazmayan fark uydurulmaz', () => {
  for (const [result, lengths] of [
    [{ marginLengths: 3.5 }, 3.5], [{ marginLengths: '2' }, 2], [{ marginLengths: null, margin: 'Burun' }, 0.1], [{ margin: 'Yarım Boy' }, 0.5],
    [{ margin: 'Kısa Baş' }, 0.2], [{ margin: 'Boyun' }, 0.2], [{ margin: 'Uzak' }, 20], [{ marginLengths: null, margin: '' }, null], [{}, null], [null, null]
  ]) assert.equal(overlooked.lengthsOf(result), lengths, JSON.stringify(result));
});

test('altılının öteki ayakları: kendisi hariç beş ayağın ortalaması, ilk tam altılı', () => {
  const easy = field(90, 5, 5);
  const hard = field(20, 20, 20, 20, 20);
  const races = [1, 2, 3, 4, 5, 6, 7, 8].map((no) => ({ no, horses: no <= 2 ? easy : hard }));
  const found = overlooked.difficultiesOf(races, [3, 1]);
  const [low, high] = [overlooked.entropyOf(easy), overlooked.entropyOf(hard)];
  close(high, Math.log(5));
  close(found.get(1), (low + 4 * high) / 5);
  close(found.get(3), (2 * low + 3 * high) / 5, 'iki altılıya giren koşu ilk altılıdan okunur');
  close(found.get(8), high);
  // Bir ayağının AGF'si yayınlanmamış altılıdan zorluk çıkmaz; koşu ikinci altılısından okunur.
  const waiting = races.map((race) => (race.no === 2 ? { ...race, horses: field(null, null, null) } : race));
  const later = overlooked.difficultiesOf(waiting, [1, 3]);
  assert.equal(later.has(1), false);
  close(later.get(3), high);
  assert.equal(overlooked.difficultiesOf(races, []).size, 0);
  assert.equal(overlooked.difficultiesOf(races.slice(0, 5), [1]).size, 0, 'eksik koşulu altılı');
  // Koşmayan at hesaba girmez.
  close(overlooked.entropyOf([...hard, { number: 6, agf: 50, scratched: true }]), high);
  assert.equal(overlooked.contextOf({ poolDifficulty: null }), 0);
  assert.equal(overlooked.contextOf({}), 0);
  close(overlooked.contextOf({ poolDifficulty: overlooked.AVERAGE + 0.25 }), 0.25);
});

test('sahadaki sıra: eşitler paylaşır, bilinmeyen ortada kalır', () => {
  assert.deepEqual(overlooked.rankShares([3, 1, 2]), [1, 0, 0.5]);
  assert.deepEqual(overlooked.rankShares([1, 1, 2]), [0.25, 0.25, 1]);
  assert.deepEqual(overlooked.rankShares([NaN, 5]), [0.5, 1]);
  assert.deepEqual(overlooked.rankShares([7]), [0]);
});

test('geçmiş: yalnız kazanılan ve farkı yazılan koşu iz bırakır', () => {
  const state = overlooked.emptyState();
  const names = ['A', 'B', 'C'].map((horse) => ({ horse }));
  const card = (positions, gaps) => overlooked.observeDay(state, [{ names, positions, gaps }]);
  card([1, 2, 3], [4, 2, null]);
  card([2, 1, null], [1, null, null]);
  assert.deepEqual([...state.gaps], [['A', 4]]);
  card([1, 2, 3], [0.1, 1, 1]);
  assert.equal(state.gaps.get('A'), 0.1, 'son galibiyet geçerlidir');
  close(overlooked.rowsOf(state, names, [1, 2, 3])[0].lastWin, Math.log1p(0.1));
  assert.equal(overlooked.rowsOf(state, names, [1, 2, 3])[1].lastWin, 0);
});

test('yayın dosyası, bellekteki durumla aynı işareti verir; aynı günün sonucu o günün kartına girmez', () => {
  const exam = read('long-history-exam.json.gz');
  const rows = gate.domesticData().rows.filter((row) => row.race_date > exam.to && row.race_date <= '2026-10-20');
  const today = rows.filter((row) => row.race_date === '2026-10-20');
  assert.ok(today.length >= 7);
  const shown = (list, day = '2026-10-20') => { const state = history.open(exam, list).at(day); return today.map((row) => { const { race, horses } = history.entryOf(row); return history.predict({ ...race, date: day }, horses, state)?.probabilities; }); };
  const before = shown(rows.filter((row) => row.race_date < '2026-10-20'));
  assert.deepEqual(shown(rows), before);
  // Sunucunun küçülttüğü satır da farkı taşır; fark silinirse olasılık değişir.
  assert.deepEqual(shown(rows.map((row) => JSON.parse(JSON.stringify(compactArchiveRow(row))))), before);
  const blind = rows.map((row) => ({ ...row, results: { ...row.results, runners: row.results.runners.map((horse) => ({ ...horse, marginLengths: null, margin: '' })) } }));
  assert.notDeepEqual(shown(blind), before);
});

test('zor altılıda halkın payı az, kolay altılıda çok sayılır; altılısı bilinmeyen koşu düzeltilmez', () => {
  const exam = read('long-history-exam.json.gz');
  assert.equal(exam.model.weights.line, undefined, 'doğrusal modelin payı kalmadı');
  assert.ok(exam.gaps.split('\n').length > 1000);
  const state = history.open(exam, []).at('2026-10-20');
  const row = gate.domesticData().rows.find((item) => item.race_date === '2026-10-20');
  const { race, horses } = history.entryOf(row);
  const at = (poolDifficulty) => history.predict({ ...race, date: '2026-10-20', poolDifficulty }, horses, state);
  const favourite = at(null).market.indexOf(Math.max(...at(null).market));
  const [hard, plain, easy] = [overlooked.AVERAGE + 0.4, overlooked.AVERAGE, overlooked.AVERAGE - 0.4].map((value) => at(value).probabilities[favourite]);
  assert.ok(hard < plain && plain < easy, `${hard} < ${plain} < ${easy}`);
  assert.deepEqual(at(undefined).probabilities, at(overlooked.AVERAGE).probabilities);
});

test('kör kapının altılı başlangıçları, canlıdaki okuyucunun aynı programdan okuduğudur', () => {
  const starts = read('pool-starts.json.gz');
  const text = fs.readFileSync(path.join(root, 'fixtures', 'izmir-2026-12-27-tjk-program.csv'), 'utf8');
  const races = parser.parseRacesDetailed(text).races.sort((a, b) => a.no - b.no);
  assert.deepEqual(optimizer.getPoolPlan(races, text).map(({ start }) => start), starts['2026-12-27|İzmir']);
  const { races: ranked } = gate.domesticPools(gate.domesticData(), gate.EXAM_FROM, (date) => date === '2026-12-27');
  assert.ok(ranked.some(({ race }) => Number.isFinite(race.poolDifficulty)));
  // Canlı ekran: kupon ile zorluk aynı altılı planını okur, yenilenen sayfa da analizdeki metni verir.
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  assert.match(script, /difficultiesOf\(races, poolPlanOf\(races, input\)/);
  assert.match(script, /const poolPlan = poolPlanOf\(sortedRaces, input\);/);
  assert.match(script, /text: bulletinText, input \}/);
});
