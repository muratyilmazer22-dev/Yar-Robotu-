// Parçalı kupon (v374, lib/split-coupon.js): aynı para, en çok üç ayrık kupon; tek kupon ve olasılık aynı kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const free = require('../lib/free-single');
const split = require('../lib/split-coupon');
const archive = require('../lib/coupon-archive');
const flags = require('../lib/feature-flags');
const gate = require('../scripts/split-gate');
const { read, session } = require('./app-harness');

const OPTIONS = { mode: 'form', fullFill: true };
// Üretilen alan: tekrar üretilebilir, 2-9 atlı ayaklar.
function fieldsOf(seed) {
  let state = seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 6 }, () => {
    const weights = Array.from({ length: 2 + Math.floor(random() * 8) }, () => random() ** 3 + 0.02).sort((a, b) => b - a);
    const total = weights.reduce((sum, value) => sum + value, 0);
    return weights.map((value) => value / total);
  });
}
const legsOf = (fields) => fields.map((field, index) => ({
  no: index + 3,
  ranked: field.map((winProbability, rank) => ({ number: rank + 1, name: `A${index + 1}${rank + 1}`, score: 80 - rank * 3, agf: winProbability * 100, winProbability, marketProbability: winProbability }))
}));
const couponOf = (fields, budget, unit = 1.25) => {
  const planned = free.plan(legsOf(fields), budget, unit, OPTIONS);
  assert.equal(planned.ok, true, planned.error);
  return { ...planned.plan, picks: planned.picks, economy: planned.economy };
};
const coversOf = (fields) => fields.map((field) => { let sum = 0; return field.map((chance) => (sum += chance)); });

// Bağımsız hesap: bir ayak bölünür, gruplar arasında kolonlar bütün olası biçimlerde paylaştırılır.
function bruteForce(covers, limit, least, most) {
  let best = 0;
  covers.forEach((cover, leg) => {
    const box = Array(limit + 1).fill(0);
    const walk = (at, columns, chance) => {
      if (columns > limit) return;
      if (at === 6) { box[columns] = Math.max(box[columns], chance); return; }
      if (at === leg) { walk(at + 1, columns, chance); return; }
      for (let count = 1; count <= covers[at].length && columns * count <= limit; count += 1) walk(at + 1, columns * count, chance * covers[at][count - 1]);
    };
    walk(0, 1, 1);
    const go = (from, left, tickets, chance) => {
      best = Math.max(best, chance);
      if (tickets === most) return;
      for (let to = from + 1; to <= cover.length; to += 1) {
        const share = cover[to - 1] - (from ? cover[from - 1] : 0);
        for (let columns = Math.ceil(least / (to - from)); columns * (to - from) <= left; columns += 1) {
          if (box[columns]) go(to, left - columns * (to - from), tickets + 1, chance + share * box[columns]);
        }
      }
    };
    go(0, limit, 0, 0);
  });
  return best;
}

test('bağımsız tam aramayla aynı ihtimal: üç kupona kadar en iyi bölünme bulunur', () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const covers = coversOf(fieldsOf(seed * 977));
    for (const limit of [48, 96]) {
      const found = split.best(covers, limit, 16);
      const best = bruteForce(covers, limit, 16, split.MAX_TICKETS);
      // Fazladan kupon en az %1 kazandırmıyorsa yazılmaz; en iyiden uzaklık en çok budur.
      assert.ok(found.chance <= best + 1e-12 && found.chance * 1.01 >= best - 1e-12, `tohum ${seed}, ${limit} kolon: ${found.chance} / ${best}`);
    }
  }
});

test('ortak kolon yok, tutar bütçeyi aşmaz, her kupon en az 20 TL, ihtimal kuponların toplamıdır', () => {
  let drawn = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const fields = fieldsOf(seed * 7919);
    for (const [budget, unit] of [[60, 1], [100, 1.25], [180, 1.25], [300, 1], [1200, 1.25]]) {
      const coupon = couponOf(fields, budget, unit);
      const before = structuredClone(coupon);
      const result = split.of(coupon, budget);
      assert.deepEqual(coupon, before, 'tek kupon değişmez');
      if (!result) continue;
      drawn += 1;
      assert.ok(result.tickets.length >= 2 && result.tickets.length <= split.MAX_TICKETS);
      assert.ok(result.total <= budget + 1e-9 && result.tickets.every((ticket) => ticket.total >= split.MIN_TICKET - 1e-9));
      assert.ok(result.chance >= coupon.sixLegProbability * 1.01 && result.single === coupon.sixLegProbability);
      const seen = new Set();
      let chance = 0;
      for (const ticket of result.tickets) {
        assert.deepEqual(ticket.legs.map((leg) => leg.no), coupon.picks.map((pick) => pick.no));
        let columns = [['', 1]];
        for (const leg of ticket.legs) columns = columns.flatMap(([key, value]) => leg.units.map((horse) => [`${key}-${horse.number}`, value * horse.winProbability]));
        assert.equal(columns.length, ticket.columns);
        for (const [key, value] of columns) { assert.ok(!seen.has(key), 'aynı kolon iki kez oynanmaz'); seen.add(key); chance += value; }
      }
      assert.equal(seen.size, result.columns);
      assert.ok(Math.abs(chance - result.chance) < 1e-9);
    }
  }
  assert.ok(drawn > 100, String(drawn));
});

test('kart çizilmez: AGF yoksa, para iki kupona yetmiyorsa, kupon ekonomik moddaysa', () => {
  const coupon = couponOf(fieldsOf(4242), 180);
  assert.ok(split.of(coupon, 180));
  assert.equal(split.of(coupon, 39), null);
  assert.equal(split.of({ ...coupon, probabilitySource: 'score' }, 180), null);
  assert.equal(split.of({ ...coupon, economy: true }, 180), null);
  assert.equal(split.of({ ...coupon, picks: coupon.picks.slice(1) }, 180), null);
  assert.equal(split.of(null, 180), null);
  assert.equal(split.markup(null, coupon), '');
  assert.equal(split.record(null), null);
});

test('kart metni: tek kuponun yerine, hepsi yatırılır, iki kat para uyarısı, kâr sözü yok; at adı kaçırılır, eküri yazılır', () => {
  const coupon = couponOf(fieldsOf(4242), 180);
  coupon.picks[0].ranked.forEach((unit) => { unit.name = '<b>AT</b>'; });
  const result = split.of(coupon, 180);
  const leader = coupon.picks[2].ranked[0];
  Object.assign(leader, { isCoupled: true, members: [{ number: 1, name: 'X' }, { number: 9, name: 'Y' }] });
  const html = split.markup(result, coupon);
  assert.match(html, new RegExp(`data-split-coupon="${result.tickets.length}"`));
  assert.match(html, /tek kuponun yerine oynanır/);
  assert.match(html, /3 kuponun üçü de yatırılır|2 kuponun ikisi de yatırılır/);
  assert.match(html, /birlikte oynarsanız iki kat para harcarsınız/);
  assert.match(html, /uzun vadede ikisi de kâr ettirmez/);
  assert.match(html, /5\. koşu 1 ve 9/);
  assert.match(html, /class="split-names"><td colspan="\d">1\u00a0&lt;b&gt;AT&lt;\/b&gt;/, 'numaranın yanında at adı yazar');
  assert.doesNotMatch(html, /<b>AT|garanti|kesin/);
  assert.match(split.markup(result, { ...coupon, total: 150 }), /tek kuponda \(150\.00 TL\) %/);
  assert.match(html, /2\.897 yerli altılı, 180 TL/);
  assert.match(split.markup(result, coupon, { foreign: true }), /794 yabancı altılı, 180 TL/);
});

test('kayıt: değişen parçalı kuponun önceki hali saklanır ve kartta yazar; aynı kupon değişti sayılmaz', () => {
  const entryOf = (seed, at) => {
    const coupon = couponOf(fieldsOf(seed), 180);
    return archive.record({ coupon, date: '2027-01-02', venue: 'Adana', range: '3-8', budget: 180, createdAt: at, parcali: split.record(split.of(coupon, 180)) });
  };
  const first = entryOf(4242, 'sabah');
  const [same] = archive.upsert([first], { ...entryOf(4242, 'öğle') });
  assert.equal(same.parcali.onceki, undefined);
  const [changed] = archive.upsert([first], { ...entryOf(977, 'akşam'), kurgu_id: first.kurgu_id });
  assert.equal(changed.parcali.onceki.olusturuldu, 'sabah');
  assert.deepEqual(changed.parcali.onceki.kuponlar, first.parcali.kuponlar);
  const [kept] = archive.upsert([changed], { ...entryOf(977, 'gece'), kurgu_id: first.kurgu_id });
  assert.equal(kept.parcali.onceki.olusturuldu, 'sabah');
  const coupon = couponOf(fieldsOf(977), 180);
  const html = split.markup(split.of(coupon, 180), coupon, { previous: changed.parcali.onceki, clock: '14:05' });
  assert.match(html, /data-split-change="1"><strong>Parçalı kupon değişti\.<\/strong> Önceki \(14:05\): A \(/);
  // Parçalı kuponu olmayan eski kayıt olduğu gibi kalır.
  const { parcali, ...old } = first;
  assert.equal(archive.upsert([old], entryOf(4242, 'öğle'))[0].parcali.onceki, undefined);
  assert.ok(!('parcali' in archive.record({ coupon })));
});

test('uygulama: ikinci kart çizilir, tek kupon ve metni baytı baytına aynı kalır; yenileme aynı kartı verir, sonuç kayda geçer', async (t) => {
  assert.equal(flags.isEnabled('splitCoupon'), true);
  const program = read('fixtures/izmir-2026-12-27-tjk-program.csv').replace('27/12/2026', '03/01/2027');
  const open = async (storage = new Map()) => { const app = session(storage); t.after(app.close); await app.boot(); return app; };
  const draw = (app) => {
    app.byId('butceInput').value = '180';
    app.evaluate('saveBulletinDraft("program", { text: "", budget: "180" }); renderKurguCoupons()');
    return app.byId('kurguCoupons').innerHTML;
  };
  const CARD = /<article class="card coupon-detail split-coupon"[\s\S]*?<\/article>/g;
  const storage = new Map();
  const app = await open(storage);
  await app.analyze(program);
  const html = draw(app);
  const cards = html.match(CARD);
  assert.equal(cards.length, app.json('Object.keys(lastCoupons).length'));
  const plain = await open();
  plain.evaluate('window.RaceFeatureFlags = { ...window.RaceFeatureFlags, isEnabled: ((old) => (flag) => flag !== "splitCoupon" && old(flag))(window.RaceFeatureFlags.isEnabled) }');
  await plain.analyze(program);
  const without = draw(plain);
  assert.doesNotMatch(without, /split-coupon/);
  assert.equal(html.replace(CARD, ''), without, 'tek kupon ekranı aynı');
  const entries = app.json('state.couponArchiveDomestic.map((row) => ({ id: row.kurgu_id, total: row.toplam, budget: row.butce, split: row.parcali }))');
  assert.ok(entries.some((entry) => entry.budget === 180) && entries.every((entry) => entry.split.toplam <= entry.budget && entry.split.kuponlar.length >= 2));
  assert.deepEqual(plain.json('state.couponArchiveDomestic.map((row) => [row.kurgu_id, row.toplam, "parcali" in row])'), entries.map((entry) => [entry.id, entry.total, false]));
  await app.evaluate('persistStateLocally()');
  const reopened = await open(storage);
  reopened.evaluate('renderKurguCoupons()');
  assert.deepEqual(reopened.byId('kurguCoupons').innerHTML.match(CARD), cards);
});

test('bağlantı: betik sırası, çevrimdışı dosya listesi, kapı; çekirdek dosyalar parçalı kuponu okumaz', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('/lib/strategy-summary.js') < html.indexOf('/lib/split-coupon.js') && html.indexOf('/lib/split-coupon.js') < html.indexOf('/script.js'));
  assert.match(read('service-worker.js'), /"\.\/lib\/split-coupon\.js"/);
  for (const file of ['lib/live-chain.js', 'lib/free-single.js', 'lib/value-ladder.js', 'lib/long-history.js']) assert.doesNotMatch(read(file), /split-coupon|RaceSplitCoupon/);
  assert.match(read('package.json'), /"split:gate": "node scripts\/split-gate\.js"/);
  const row = (payout, budgets) => ({ payout, budgets });
  const [summary] = gate.summarize([row(1000, [[5, 180, 6, 180]]), row(500, [[6, 180, 5, 180]]), row(null, [[3, 180, 4, 180]])], [180]);
  assert.deepEqual([summary.six, summary.five, summary.four], [[1, 1], [2, 2], [2, 3]]);
  assert.deepEqual(summary.back, [500 / 360, 1000 / 360]);
});
