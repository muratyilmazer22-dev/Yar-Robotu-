// Düşük bütçede boş ekran yok (v348: tek kaynak lib/coupon-ladder.js). Güvenli tabanın altında
// kalan bütçe için bütçeye sığan kurgu ve tabanın gerçek tutarı birlikte verilir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const chain = require('./live-chain.js');
const ladder = require('./coupon-ladder.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function cranbournePicks() {
  const { races } = parser.parseRacesDetailed(read('fixtures/cranbourne-2026-12-18-sim.txt'));
  assert.equal(races.length, 6);
  const ranked = new Map(races.map((race) => [race, chain.rank(race, scoring.analyzeBulletinRace(race, []), { foreign: true }).ranked]));
  return chain.picks(races, { rankOf: (race) => ranked.get(race), foreignOf: () => true }).picks;
}

test('a budget below the safe floor yields a fitting coupon and names the real floor', () => {
  const picks = cranbournePicks();
  const probe = ladder.plan(picks, 0, 1, { foreign: true });
  const floor = probe.safeMinimumCost;
  assert.ok(floor > 1);
  const small = ladder.plan(picks, floor - 1, 1, { foreign: true });
  assert.equal(small.ok, true);
  assert.equal(small.economy, true);
  assert.ok(small.plan.total <= floor - 1);
  assert.match(small.economyReason, new RegExp(`${floor.toFixed(2).replace('.', '\\.')} TL`));
  const safe = ladder.plan(picks, floor, 1, { foreign: true });
  assert.equal(safe.economy, false);
  assert.deepEqual(ladder.droppedHorses(small.picks, safe.picks), [], 'taban kuponu küçük kuponun atlarını korur');
});

test('the coupon screen shows both cards', () => {
  const script = read('script.js');
  for (const pattern of [/safeCoupon/, /Girilen bütçe güvenli tabanın/, /data-budget-fit="1"/, /Önerilen Güvenli Taban Kuponu/]) assert.match(script, pattern);
});

test('the ladder stays pure and deterministic', () => {
  assert.doesNotMatch(read('lib/coupon-ladder.js').replace(/^\s*\/\/.*$/gm, ''), /\bdocument\b|\bwindow\b|\blocalStorage\b|\bfetch\b|Math\.random|Date\.now/);
  const picks = cranbournePicks();
  const signature = () => { const { picks: legs, plan } = ladder.plan(picks, 80, 1, { foreign: true }); return JSON.stringify([plan.counts, legs.map((leg) => leg.ranked.map((horse) => horse.number))]); };
  const first = signature();
  for (let run = 0; run < 4; run += 1) assert.equal(signature(), first);
});
