// v360.0 · ADIM 1 — Dedektif Robot v2: sensörler, sıfır uydurma, geleceği görmeme, otopsi.
const test = require('node:test');
const assert = require('node:assert/strict');
const past = require('../detective-v2/history');
const v2 = require('../detective-v2/sensors');
const autopsy = require('../detective-v2/autopsy');
const v1 = require('../lib/intelligence/detective-bot');

const DATE = '2026-12-20';
const start = (date, city, no, { surface = 'Kum', distance = 1400, going = null } = {}, runners) => ({
  race_date: date, city, race_no: no, program: { surface, distance, trackCondition: going, raceType: 'Handikap', runners: runners.map((row, index) => ({ number: index + 1, jockey: 'J SABIT', trainer: `T ${row.name}`, owner: `O ${row.name}`, weight: 56, tack: ['KG'], ...row })) },
  results: { runners: runners.map((row) => ({ horseNumber: runners.indexOf(row) + 1, name: row.name, finishPosition: row.place })) }
});
const observe = (horses, { rows = [], race = {}, date = DATE, previous = [], at = `${date}T08:00:00.000Z` } = {}) => {
  const order = { 1: horses.map((horse) => horse.number) };
  return v2.observe({ card: { date, city: 'Adana', at, races: [{ no: 1, surface: 'Kum', distance: 1400, raceType: 'Handikap', ...race, horses }] }, history: past.build(rows, date), order, previous })[0];
};
const field = (count, extra = () => ({})) => Array.from({ length: count }, (_, index) => ({ number: index + 1, name: `AT ${'ABCDEFGHIJ'[index]}${'ABCDEFGHIJ'[index]}X`, agf: 30 - index * 3, weight: 56, ...extra(index + 1) }));
const has = (record, id, number) => (record.s[id] || []).some((hit) => hit[0] === number);

test('49 sinyal altı ailede kayıtlı; v1 sinyalleri aynen korunur', () => {
  const catalog = v2.catalog();
  assert.equal(catalog.length, 49);
  assert.equal(new Set(catalog.map((item) => item.id)).size, 49);
  for (const family of Object.keys(v2.FAMILIES)) assert.ok(catalog.some((item) => item.family === family), family);
  for (const signal of v1.signals) assert.ok(catalog.some((item) => item.id === signal.id && item.source === 'v1'));
  assert.throws(() => v2.register({ id: 'lone_front', family: 'pace', label: 'x', detect: () => [] }), /zaten kayıtlı/);
  assert.throws(() => v2.register({ id: 'yeni', family: 'yok', label: 'x', detect: () => [] }), /geçerli family/);
});

test('SIFIR UYDURMA: yalnız ad ve numara varken hiçbir v2 sensörü ölçüm iddia etmez', () => {
  const record = observe(field(8).map(({ number, name }) => ({ number, name })), { race: { surface: null, distance: null } });
  const own = v2.sensors.map((sensor) => sensor.id);
  assert.deepEqual(record.m.filter((id) => own.includes(id)), []);
  assert.deepEqual(record.s, {});
  assert.deepEqual(record.x, {});
  assert.equal(record.p, null);
  assert.equal(record.q.distance, null);
  for (const row of record.h) assert.equal(row[3], null, 'AGF null kalır, 0 olmaz');
});

test('SIFIR UYDURMA: koşu içi sıkışma ve hava verisi yoktur; sensör "veri yok" der', () => {
  const record = observe(field(8));
  assert.ok(!record.m.includes('trouble_trip'));
  assert.ok(!record.m.includes('wet_proven'));
  assert.ok(!record.m.includes('agf_quiet_riser'), 'tek okumada AGF hareketi ölçülmüş sayılmaz');
});

test('AGF: sessiz yükselen, 4-6. sıradaki hareketli at ve piyasa uyuşmazlığı', () => {
  const first = observe(field(8, (number) => ({ agf: number === 5 ? 2 : 14 })), { at: `${DATE}T06:00:00.000Z` });
  const record = observe(field(8, (number) => ({ agf: number === 5 ? 15 : 12 - number / 10 })), { previous: [first] });
  assert.ok(has(record, 'agf_quiet_riser', 5));
  assert.ok(has(record, 'hidden_value_mover', 5));
  assert.ok(has(record, 'market_backs_46', 5));
  assert.equal(record.x['agf_quiet_riser|5'], '%2 → %15');
  assert.ok(has(observe(field(8, (number) => ({ agf: number === 2 ? 1 : 14 - number }))), 'system_over_market', 2));
});

test('Pist ve mesafe: uzman, uyumsuz, ıslak pist, ilk kez uzun', () => {
  const rows = ['2026-12-01', '2026-12-08'].map((date, index) => start(date, 'Adana', 1, { distance: 1200, going: 'Islak' }, [{ name: 'AT AAX', place: 2 + index }, { name: 'AT BBX', place: 9 }, { name: 'AT CCX', place: 1 }]));
  const record = observe(field(8, (number) => ({ form: number === 1 ? 'K1K2K3' : number === 2 ? 'K9K8K0' : 'Ç1Ç1Ç1' })), { rows, race: { trackCondition: 'Islak', distance: 1600 } });
  assert.ok(has(record, 'surface_specialist', 1));
  assert.ok(has(record, 'surface_misfit', 2));
  assert.ok(!has(record, 'surface_specialist', 3), 'çim formu kum uzmanlığı sayılmaz');
  assert.ok(has(record, 'wet_proven', 1) && !has(record, 'wet_proven', 2));
  assert.ok(has(record, 'first_long', 1));
  assert.ok(!has(record, 'first_long', 4), 'arşivi olmayan ata "ilk kez" denmez');
});

test('Takı, kilo, apranti', () => {
  const rows = [start('2026-12-01', 'Adana', 1, {}, [{ name: 'AT AAX', place: 1, weight: 60, tack: ['KG'] }, { name: 'AT BBX', place: 2, weight: 52, tack: ['KG', 'DB'] }])];
  const record = observe(field(8, (number) => ({ tack: number === 1 ? ['KG', 'SKG'] : number === 2 ? ['KG', 'DS'] : [] })), { rows });
  assert.ok(has(record, 'gear_on', 1));
  assert.equal(record.x['gear_on|1'], '+SKG');
  assert.ok(has(record, 'gear_off', 2) && !has(record, 'gear_on', 2), 'DS takı değildir');
  assert.ok(has(record, 'weight_drop', 1) && has(record, 'weight_rise', 2));
  const wins = Array.from({ length: 20 }, (_, index) => start(`2026-11-${String(index + 1).padStart(2, '0')}`, 'Adana', 1, {}, [{ name: `BAŞKA ${index}`, jockey: 'Ç.IRAK', place: index < 4 ? 1 : 2 }, { name: `ÖTEKİ ${index}`, place: index < 4 ? 2 : 1 }]));
  assert.ok(has(observe(field(8, (number) => ({ jockey: number === 3 ? 'Ç.IRAK AP' : 'USTA' })), { rows: wins }), 'claim_rider', 3));
});

test('İnsan ağı ve lojistik: formda antrenör, şehir dışından at, kazandıran jokey', () => {
  const rows = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'].map((date, index) => start(date, 'Bursa', 1, {}, [{ name: 'AT AAX', place: index < 2 ? 1 : 3, trainer: 'SICAK HOCA', jockey: index === 0 ? 'ESKİ DOST' : 'BAŞKASI' }, { name: 'DOLGU', place: index < 2 ? 2 : 1 }]));
  const record = observe(field(8, (number) => ({ trainer: number === 4 ? 'SICAK HOCA' : 'YENİ', jockey: number === 1 ? 'ESKİ DOST' : 'X' })), { rows });
  assert.ok(has(record, 'hot_trainer', 4));
  assert.ok(has(record, 'horse_ships_in', 1));
  assert.ok(has(record, 'winning_rider_back', 1));
});

test('Form: Son 6 sağdan okunur, 0 = 10. ve gerisi; uzun ara; tuzak favori', () => {
  const record = observe(field(8, (number) => ({ form: number === 1 ? 'K1K2K1K0' : number === 2 ? 'K9K5K2' : 'K2K5K9', daysSinceLastRace: number === 1 ? 90 : 20 })));
  assert.ok(has(record, 'one_bad_run', 1));
  assert.match(record.x['one_bad_run|1'], /10\+/);
  assert.ok(has(record, 'form_rising', 2) && !has(record, 'form_rising', 3));
  assert.ok(has(record, 'long_layoff', 1));
  assert.ok(!has(record, 'trap_favourite', 1), 'tek risk tuzak saymaz');
  const trap = observe(field(8, (number) => ({ form: number === 1 ? 'K9K8K9' : 'K2K2K2', daysSinceLastRace: number === 1 ? 90 : 20 })));
  assert.ok(has(trap, 'trap_favourite', 1));
});

test('GELECEĞİ GÖRMEZ: kart günü ve sonrası eklense de kayıt aynı kalır', () => {
  const before = [start('2026-12-01', 'Adana', 1, {}, [{ name: 'AT AAX', place: 1 }, { name: 'AT BBX', place: 2 }])];
  const after = [start(DATE, 'Adana', 1, {}, [{ name: 'AT CCX', place: 1 }, { name: 'AT AAX', place: 9 }]), start('2026-12-25', 'Adana', 2, {}, [{ name: 'AT BBX', place: 1 }, { name: 'AT AAX', place: 2 }])];
  const horses = field(8, () => ({ tack: ['KG'], jockey: 'J SABIT' }));
  assert.deepEqual(observe(horses, { rows: [...before, ...after] }), observe(horses, { rows: before }));
});

test('Çöken sensör ötekileri susturmaz ve kart değişmez', () => {
  const horses = field(8);
  const copy = structuredClone(horses);
  const history = { ...past.build([], DATE), logs: {} };
  assert.throws(() => past.recentLog(history, 'trainer', 'X', DATE, 14), 'düzenek gerçekten çöküyor');
  const record = v2.observe({ card: { date: DATE, city: 'Adana', at: `${DATE}T08:00:00.000Z`, races: [{ no: 1, surface: 'Kum', distance: 1400, horses: horses.map((horse) => ({ ...horse, trainer: 'X' })) }] }, history, order: { 1: horses.map((horse) => horse.number) } })[0];
  assert.ok(!record.m.includes('hot_trainer'));
  assert.ok(record.m.includes('market_backs_46'));
  assert.deepEqual(horses, copy);
});

test('Otopsi: kazananın puan sırası, kaçan 4-6 ayakları ve 3/6 günü', () => {
  const winnerAt = [1, 2, 3, 4, 5, 8];
  const records = winnerAt.map((_, index) => ({ ...observe(field(8)), n: index + 1 }));
  const winners = v1.winnersIndex(winnerAt.map((rank, index) => ({ race_date: DATE, city: 'Adana', race_no: index + 1, results: { runners: field(8).map((horse) => ({ horseNumber: horse.number, name: horse.name, finishPosition: horse.number === rank ? 1 : 2 })) } })));
  const report = autopsy.report(records, winners, [{ legs: winnerAt.map((_, index) => [DATE, 'Adana', index + 1]), coupon300: [[1], [2], [3], [4], [1], [1]] }]);
  assert.deepEqual(report.winners46.bands, { top3: 3, mid: 2, far: 1, unknown: 0 });
  assert.equal(report.pools.abc.hits[3], 1);
  assert.deepEqual(report.pools.abc.losses[3], { pools: 1, top3: 0, mid: 2, far: 1, unknown: 0, rescue: 0 });
  assert.equal(report.pools.coupon.hits[4], 1);
  assert.equal(report.signals.length, 49);
  assert.equal(autopsy.report(records, new Map()).winners46.races, 0, 'sonuç yoksa karne boş kalır');
});
