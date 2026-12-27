// Yerli Maiden tek yasağı adayı yalnız ölçülür: canlıya bağlı değildir, başka ayağa dokunmaz, sonuca bakmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const gate = require('../scripts/blind-gate');
const { loadDomesticMeetings } = require('../scripts/domestic-meetings');

const root = path.join(__dirname, '..');
const NAME = gate.MAIDEN_NO_SINGLE.name;
const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'fixtures/blind/domestic-rows.json.gz'))));

test('eşikler ve başlangıç günü sabit; canlı kod adayı tanımıyor', () => {
  assert.deepEqual({ ...gate.MAIDEN_NO_SINGLE }, { name: 'maiden-no-single', minAgf: 35, slowBy: 1.5, from: '2026-12-28' });
  const live = ['script.js', 'index.html', 'service-worker.js', 'scoring.js', ...fs.readdirSync(path.join(root, 'lib'), { recursive: true }).filter((file) => file.endsWith('.js')).map((file) => `lib/${file}`)];
  for (const file of live) assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /maiden-no-single|MAIDEN_NO_SINGLE/, file);
});

test('tuzak: yalnız Maiden, AGF ≥ %35, derecesiz ya da en az 1,5 sn yavaş favori', () => {
  const race = (favorite, extra = {}) => ({ raceType: 'Maiden/DHÖW', horses: [{ number: 1, agf: 40, ...favorite }, { number: 2, agf: 30, bestTime: '1.16.38' }, { number: 3, agf: 10, bestTime: '' }], ...extra });
  const trap = (...args) => gate.maidenFavorite(race(...args))?.trap;
  assert.equal(trap({ bestTime: '' }), true);
  assert.equal(trap({ bestTime: '1.17.88' }), true, 'tam 1,50 sn yavaş');
  assert.equal(trap({ bestTime: '1.17.87' }), false);
  assert.equal(trap({ bestTime: '1.15.00' }), false);
  assert.equal(trap({ bestTime: '', agf: 34.9 }), undefined);
  assert.equal(trap({ bestTime: '' }, { raceType: 'ŞARTLI 1' }), undefined);
  const scratched = gate.maidenFavorite(race({ bestTime: '1.17.00' }, { horses: [{ number: 9, agf: 50, bestTime: '1.10.00', scratched: true }, { number: 1, agf: 40, bestTime: '1.17.00' }, { number: 2, agf: 40, bestTime: '1.16.00' }] }));
  assert.deepEqual(scratched, { number: 1, share: 0.5, trap: false }, 'koşmayan at favori de en iyi derece de sayılmaz');
});

test('yalnız tuzak ayak tek olmaktan çıkar; sonuçlar silinince kupon aynı kalır', () => {
  const pools = gate.domesticPools(fixture, '', (date) => ['2026-12-04', '2026-12-13', '2026-12-14'].includes(date)).pools;
  // Yalnız ölçülen günün sonucu silinir; önceki günlerin sonucu geçmiş olarak canlıda da bilinir.
  const DAY = '2026-12-04';
  const hidden = { ...fixture, payouts: {}, rows: fixture.rows.map((row) => (row.race_date === DAY ? { ...row, results: { ...row.results, runners: row.results.runners.map((horse) => ({ ...horse, finishPosition: null })) } } : row)) };
  const blank = new Map(gate.domesticPools(hidden, '', (date) => date === DAY).pools.map((pool) => [pool.key, pool]));
  assert.ok(blank.size > 0);
  const numbers = (coupon) => coupon.picks.map((pick) => pick.ranked.slice(0, pick.count).map((unit) => Number(unit.number)));
  let banned = 0;
  let kept = 0;
  for (const pool of pools) {
    const before = numbers(gate.couponOf(pool, 300));
    const after = numbers(gate.couponOf(pool, 300, NAME));
    let touched = false;
    before.forEach((leg, index) => {
      if (leg.length !== 1) return;
      if (gate.maidenFavorite(pool.legs[index].race)?.trap) { banned += 1; touched = true; assert.ok(after[index].length >= 2 && after[index][0] === leg[0], pool.key); }
      else { kept += 1; assert.deepEqual(after[index], leg, pool.key); }
    });
    if (!touched) assert.deepEqual(after, before, pool.key);
    assert.deepEqual(numbers(gate.couponOf(pool, 300)), before, 'aday canlı seçimleri yerinde değiştirmez');
    if (pool.date === DAY) assert.deepEqual(numbers(gate.couponOf(blank.get(pool.key), 300, NAME)), after, pool.key);
  }
  assert.ok(banned > 0 && kept > 0, `${pools.length} altılı, ${banned} yasak, ${kept} tek`);
});

test('yerli toplantı okuma: sonuç yok ya da eksik ve okunamadı ayrı bildirilir', async () => {
  const fetchText = async (url) => {
    if (url.includes('Kocaeli')) throw new Error('HTTP 503');
    if (url.includes('Bursa')) return null;
    return url.includes('Sonuclari') ? '' : 'program';
  };
  const { data, failed, waiting } = await loadDomesticMeetings({ from: '2026-12-28', to: '2026-12-28', cities: ['Adana', 'Bursa', 'Kocaeli'], fetchText });
  assert.deepEqual(data, { rows: [], payouts: {}, apprentices: {} });
  assert.deepEqual([failed, waiting], [['2026-12-28 Kocaeli: HTTP 503'], ['2026-12-28 Adana']]);
});
