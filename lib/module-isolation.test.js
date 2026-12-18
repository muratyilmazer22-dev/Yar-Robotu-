// v310 — Modüler izolasyon: dört katman tek yönlü akar ve birbirinin işini yapmaz.
//   1) parser      : yalnız bülten metni → yapılandırılmış JSON (DOM/ağ/puanlama yok)
//   2) scoringEngine: yalnız at puanı (bütçe/kolon/DOM yok)
//   3) couponBuilder: yalnız puanlanmış atlardan bütçeye göre kurgu (DOM yok, girdiyi değiştirmez)
//   4) UI (script.js): yalnız render + akış
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function assertNoBrowserOrNetwork(source, label) {
  assert.doesNotMatch(source, /\bdocument\./, `${label} must not touch the DOM`);
  assert.doesNotMatch(source, /\bwindow\./, `${label} must not read the browser window`);
  assert.doesNotMatch(source, /localStorage|sessionStorage/, `${label} must not touch storage`);
  assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest/, `${label} must not use the network`);
  assert.doesNotMatch(source, /Math\.random/, `${label} must stay deterministic`);
}

test('layer 1 — the parser only turns text into structured JSON', () => {
  const source = read('parser.js');
  assertNoBrowserOrNetwork(source, 'parser.js');
  // Parser katmanı puanlama veya kupon modüllerini çağırmaz (tek yön: parser → scoring).
  assert.doesNotMatch(source, /require\(['"]\.\/(?:scoring|coupon|lib\/coupon)/);
  const parsed = parser.parseRacesDetailed([
    'İstanbul 18.12.2026 Cuma',
    '1. Koşu 14.00 Handikap 1400 Kum',
    'At No\tAt İsmi\tSıklet\tHP\tSon 6 Y.\tGny\tAGF',
    '1\tALFA\t55\t60\t123456\t2.10\t%30'
  ].join('\n'));
  assert.equal(parsed.races.length, 1);
  assert.equal(parsed.races[0].horses[0].name, 'ALFA');
  // Parser çıktısı puan/kupon alanı uydurmaz.
  assert.equal(parsed.races[0].horses[0].score, undefined);
  assert.equal(parsed.races[0].horses[0].modelShare, undefined);
});

test('layer 2 — the scoring engine only scores horses', () => {
  const source = read('scoring.js');
  assertNoBrowserOrNetwork(source, 'scoring.js');
  // Puanlama katmanı bütçe/kolon planlaması ve kupon üretimi içermez.
  assert.doesNotMatch(source, /\.planCoupon\(|\.legsToPicks\(|require\(['"]\.\/lib\/(?:coupon|column)/);
  assert.doesNotMatch(source, /\bbudget\b|\bcolumns\b/);
});

test('layer 3 — the coupon builder only plans from scored horses', () => {
  for (const file of ['lib/coupon-protection.js', 'lib/pipeline.js', 'lib/column-allocation.js']) {
    assertNoBrowserOrNetwork(read(file), file);
  }
  // Kupon katmanı bülten metnini ayrıştırmaz; yalnız puanlanmış birimleri alır.
  const source = read('lib/coupon-protection.js');
  assert.doesNotMatch(source, /parseRacesDetailed|parseRaces\(/);
});

test('layer 3 — the coupon builder never mutates its input', () => {
  const lines = ['Gulfstream Park ABD', '18.12.2026 Persembe'];
  for (let race = 1; race <= 6; race += 1) {
    lines.push(`${race}. Koşu 1${race}.00 Handikap ${1400 + race * 100} Kum`);
    lines.push('At No\tAt İsmi\tSıklet\tHP\tSon 6 Y.\tGny\tAGF');
    for (let horse = 1; horse <= 6; horse += 1) {
      lines.push([horse, `AT ${race}-${horse}`, 55 + horse, 60 + horse, `12345${horse}`, (2 + horse / 10).toFixed(2), `%${8 + horse * 3}`].join('\t'));
    }
  }
  const detailed = parser.parseRacesDetailed(lines.join('\n'));
  const legs = detailed.races.map((race) => ({
    race,
    ranked: ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  }));
  const snapshot = JSON.stringify(legs);
  const picks = protection.legsToPicks(legs);
  const planned = protection.planCoupon(picks, 600, 1.25);
  assert.equal(planned.ok, true);
  assert.equal(JSON.stringify(legs), snapshot, 'legsToPicks/planCoupon must not mutate the legs input');
});

test('layer 4 — the UI delegates the bulletin flow to the session module', () => {
  const script = read('script.js');
  assert.match(script, /resetBulletinSession\(\)/, 'the app must reset the bulletin session');
  assert.match(script, /RaceBulletinSession/, 'the app must use the pure bulletin-session module');
  assert.match(script, /analysisBelongsToActiveBulletin/, 'the app must gate views by bulletin id');
  const html = read('index.html');
  assert.ok(html.indexOf('<script src="/lib/bulletin-session.js">') > -1);
  assert.ok(html.indexOf('<script src="/lib/bulletin-session.js">') < html.indexOf('<script src="/script.js"'));
  const worker = read('service-worker.js');
  assert.ok(worker.includes('./lib/bulletin-session.js'), 'the session module must be precached');
});
