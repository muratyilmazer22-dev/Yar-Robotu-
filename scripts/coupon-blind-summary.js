#!/usr/bin/env node
// Kupon kör testinin ekranda gösterilen özeti: data/coupon-blind-summary.json
//
//   npm run blind:summary               ölçer ve dosyayı yazar (yaklaşık bir dakika)
//   npm run blind:summary -- --check    ölçmez; dosya bugünkü kuralla mı ölçülmüş, onu denetler
//
// Sayılar elle yazılmaz: scripts/blind-gate.js kazananı gizleyerek canlı zinciri çalıştırır. Ölçülen
// kodun parmak izi dosyaya yazılır; kural değişip ölçüm yenilenmezse test kırmızı olur.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const before = new Set(Object.keys(require.cache));
const gate = require('./blind-gate');
// Ölçülen uygulama kodu. Liste elle tutulmaz: kör testin açılışta yüklediği dosyalar, onların koşu
// sırasında yüklediği dosyalar (`require('./…')`) ve robot klasörünün tamamı.
const MESH = 'lib/autonomous-mesh';
function measuredCode() {
  const relative = (file) => path.relative(root, file).split(path.sep).join('/');
  const found = new Set();
  const visit = (file) => {
    const name = relative(file);
    if (found.has(name) || name.startsWith('..') || name.includes('node_modules')) return;
    found.add(name);
    if (!name.startsWith('lib/') && name.includes('/')) return;
    if (!name.endsWith('.js')) return;
    for (const [, target] of fs.readFileSync(file, 'utf8').matchAll(/require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
      try { visit(require.resolve(path.resolve(path.dirname(file), target))); } catch { /* yorumdaki ya da tarayıcıya özgü yol */ }
    }
  };
  Object.keys(require.cache).filter((file) => !before.has(file)).forEach(visit);
  fs.readdirSync(path.join(root, MESH)).filter((name) => name.endsWith('.js') && !name.endsWith('.test.js')).forEach((name) => visit(path.join(root, MESH, name)));
  return [...found].sort();
}
const MEASURED_CODE = measuredCode();
const FIXTURES = ['domestic-rows', 'foreign-cards', 'apprentices', 'recent-domestic', 'win-walk', 'long-history-exam', 'foreign-history-exam', 'foreign-form-exam', 'last800', 'pool-starts'].map((name) => `fixtures/blind/${name}.json.gz`);
const FILE = path.join(root, 'data', 'coupon-blind-summary.json');

function fingerprint(files = [...MEASURED_CODE, ...FIXTURES]) {
  const hash = crypto.createHash('sha256');
  for (const file of files) hash.update(file).update(fs.readFileSync(path.join(root, file)));
  return hash.digest('hex').slice(0, 16);
}

// measure() çıktısı → bütçe başına sayılar. Geri dönüş yalnız ikramiyesi bilinen altılılardan hesaplanır.
function compact(measured, dates) {
  const budgets = gate.BUDGETS.map((budget) => {
    const rows = Object.values(measured.budgets[budget]);
    const sum = (index) => rows.reduce((total, row) => total + row[index], 0);
    const count = (hits) => rows.filter((row) => row[0] >= hits).length;
    const paid = rows.filter((row) => row[3] > 0);
    return {
      budget, pools: rows.length, hit6: count(6), hit5: count(5), hit4: count(4), singles: sum(1), singleHits: sum(2),
      paidPools: paid.length, spent: sum(3), returned: sum(4), largest: rows.reduce((top, row) => Math.max(top, row[4]), 0), returnRate: sum(3) ? Math.round((sum(4) / sum(3)) * 1000) / 10 : null
    };
  });
  const round = (value) => (Array.isArray(value) ? value.map(round) : typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, round(item)])) : Math.round(value * 100) / 100);
  const ranks = Object.values(measured.races);
  const between = (from, to) => ranks.filter((rank) => rank >= from && rank <= to).length;
  return {
    races: ranks.length, from: dates[0], to: dates.at(-1), budgets,
    // Kazananın modeldeki yeri: ilk 3 · 4-8 · 9 ve gerisi.
    winnerRanks: [between(1, 3), between(4, 8), between(9, Infinity)],
    proof: round(measured.proof)
  };
}

async function build() {
  const exam = (dates) => dates.filter((date) => date >= gate.EXAM_FROM).sort();
  const domesticDates = exam(gate.domesticData().rows.map((row) => row.race_date));
  const foreignDates = exam(gate.foreignCards().map((card) => card.date));
  return {
    schema: 2, measuredAt: new Date().toISOString().slice(0, 10), fingerprint: fingerprint(),
    domestic: compact(await gate.runParallel({ scope: 'domestic' }), domesticDates),
    foreign: compact(await gate.runParallel({ scope: 'foreign' }), foreignDates)
  };
}

async function main() {
  if (process.argv.includes('--check')) {
    const stored = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (stored.fingerprint !== fingerprint()) throw new Error('Kör test özeti eski: kural veya veri değişmiş. `npm run blind:summary` çalıştırın.');
    console.log(`Kör test özeti güncel (${stored.measuredAt}).`);
    return;
  }
  const summary = await build();
  fs.writeFileSync(FILE, `${JSON.stringify(summary, null, 2)}\n`);
  for (const scope of ['domestic', 'foreign']) console.log(scope, summary[scope].budgets.map((row) => `${row.budget} TL ${row.hit6}·${row.hit5}·${row.hit4}/${row.pools} %${row.returnRate}`).join(' | '));
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { FILE, FIXTURES, MEASURED_CODE, fingerprint, compact };
