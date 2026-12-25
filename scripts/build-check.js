#!/usr/bin/env node
// Derleme/dağıtım öncesi statik bütünlük kapısı (`npm run build`).
//
// Projede bundler yok; "build" bu depoda şu anlama gelir:
//   1) her üretim JS dosyası sözdiziminden geçer (node --check),
//   2) index.html'in yüklediği her script diskte var,
//   3) her script service worker ön önbelleğinde (çevrimdışı kabuk eksik kalmasın),
//   4) sürüm rozeti = CACHE_NAME = AGENTS.md kaydı,
//   5) motor (3 modül) determinizm + monotonluk + NaN değişmezlerini sağlar.
// Herhangi biri bozulursa sıfır olmayan kodla çıkar. Çıktı: "0 hata".
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const errors = [];
const notes = [];

// Vercel kendi build adımını çalıştırır; statik kapı orada anlamsızdır (dosya ağacı farklı
// olabilir). Kapı GitHub Actions'ta ve yerelde tam olarak koşar.
if (process.env.VERCEL === '1') {
  console.log('Vercel build ortamı: statik kapı atlandı (tam kapı: npm test + lock:verify).');
  process.exit(0);
}

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function exists(file) {
  return fs.existsSync(path.join(root, file.replace(/^\//, '')));
}

function walk(dir, filter, out = []) {
  const absolute = path.join(root, dir);
  if (!fs.existsSync(absolute)) return out;
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(relative, filter, out);
    else if (filter(relative)) out.push(relative);
  }
  return out;
}

// 1) Sözdizimi
const indexHtml = read('index.html');
const indexScripts = [...indexHtml.matchAll(/<script[^>]*src="([^"]+)"/g)].map((match) => match[1]);
const productionFiles = [
  ...indexScripts.map((src) => src.replace(/^\//, '')),
  ...walk('api', (file) => file.endsWith('.js')),
  ...walk('lib', (file) => file.endsWith('.js') && !file.endsWith('.test.js')),
  ...walk('scripts', (file) => file.endsWith('.js')),
  ...fs.readdirSync(root).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'))
];
const unique = [...new Set(productionFiles)].filter(exists);
for (const file of unique) {
  try {
    execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'pipe' });
  } catch (error) {
    errors.push(`sözdizimi: ${file}: ${String(error.stderr || error.message).split('\n')[0]}`);
  }
}
notes.push(`sözdizimi: ${unique.length} dosya`);

// 2) index.html script hedefleri
for (const src of indexScripts) {
  if (!exists(src)) errors.push(`index.html eksik dosya: ${src}`);
}
notes.push(`index script: ${indexScripts.length}`);

// 3) service worker ön önbelleği
const worker = read('service-worker.js');
const precache = new Set([...worker.matchAll(/"\.\/([^"]*)"/g)].map((match) => match[1]));
for (const src of indexScripts) {
  const relative = src.replace(/^\//, '');
  if (!precache.has(relative)) errors.push(`service worker ön önbelleğinde yok: ${relative}`);
}
notes.push(`ön önbellek: ${precache.size} girdi`);

// 4) sürüm tutarlılığı
const cacheName = (worker.match(/CACHE_NAME = "([^"]+)"/) || [])[1];
const badgeRaw = (indexHtml.match(/id="buildVersion"[^>]*>Sürüm ([^<]+)</) || [])[1];
// v345.0: rozet "v345.0 (FROZEN)" biçiminde olabilir; sürüm karşılaştırması sonek olmadan yapılır.
const badge = badgeRaw ? badgeRaw.replace(/\s*\(FROZEN\)$/, '') : badgeRaw;
const documented = (read('AGENTS.md').match(/- Cache: `([^`]+)`/) || [])[1];
if (!cacheName) errors.push('service-worker.js CACHE_NAME yok');
if (cacheName && badge !== cacheName.replace('race-analysis-shell-', '')) errors.push(`rozet ${badge} != ${cacheName}`);
if (cacheName && documented !== cacheName) errors.push(`AGENTS.md ${documented} != ${cacheName}`);
notes.push(`sürüm: ${cacheName || '?'} · rozet ${badge || '?'}`);

// 5) dondurulmuş çekirdek: SHA-256 hash'leri tutmalı
const manifest = JSON.parse(read('lib/frozen-manifest.json'));
const frozen = Object.entries(manifest.files || {});
for (const [file, expected] of frozen) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) { errors.push(`dondurulmuş dosya yok: ${file}`); continue; }
  const actual = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
  if (actual !== expected) errors.push(`dondurulmuş çekirdek değişti: ${file} (onay + manifest güncellemesi gerekir)`);
}
if (!exists('AI_RULES.md')) errors.push('AI_RULES.md yok (kalıcı kurallar dosyası silinemez)');
else {
  const rules = read('AI_RULES.md');
  for (const rule of ['KURAL 1', 'KURAL 2', 'KURAL 3']) {
    if (!rules.includes(rule)) errors.push(`AI_RULES.md içinde ${rule} eksik`);
  }
}
notes.push(`dondurulmuş çekirdek: ${frozen.length} dosya hash birebir · AI_RULES.md yerinde`);

// 6) motor değişmezleri
try {
  const parser = require(path.join(root, 'parser'));
  const engine = require(path.join(root, 'lib/engine'));
  const protection = require(path.join(root, 'lib/coupon-protection'));
  const ekuri = require(path.join(root, 'lib/ekuri'));
  const fixture = read('fixtures/istanbul-2026-11-15-r1-r6.txt');
  const context = JSON.parse(read('fixtures/istanbul-2026-11-15-r1-r6.context.json'));
  const build = (budget) => {
    const races = parser.parseRacesDetailed(fixture).races;
    const rankings = races.map((race) => engine.scoring.rankRace(race, context[race.no] || [], {}));
    const legs = races.map((race, index) => protection.buildLeg(race, ekuri.selectionUnits(rankings[index]), { marketFirst: true }));
    const picks = protection.legsToPicks(legs);
    return { rankings, picks, planned: engine.coupon.plan(picks, budget, 1.25) };
  };
  const first = build(300);
  const second = build(300);
  if (JSON.stringify(first.rankings) !== JSON.stringify(second.rankings)) errors.push('motor deterministik değil (puanlar)');
  if (JSON.stringify(first.planned.plan?.counts) !== JSON.stringify(second.planned.plan?.counts)) errors.push('motor deterministik değil (kupon)');
  if (!first.rankings.every((ranking) => engine.scoring.isFiniteRanking(ranking))) errors.push('puanlamada NaN/Infinity');
  const ladder = engine.coupon.planLadder(first.picks, [80, 120, 300, 600, 1200], 1.25);
  if (!ladder.ok) errors.push('KURAL A ihlali: bütçe artarken at düşüyor');
  if (!first.planned.ok || !first.planned.audit.ruleB.ok) errors.push('KURAL B ihlali: kaos ayağında tek at');
  notes.push(`motor: determinizm + KURAL A/B (${first.planned.plan?.columns ?? '?'} kolon)`);
} catch (error) {
  errors.push(`motor doğrulaması çöktü: ${error?.message || error}`);
}

for (const note of notes) console.log(`✓ ${note}`);
if (errors.length) {
  console.error(`\n${errors.length} hata:`);
  for (const error of errors) console.error(`✖ ${error}`);
  process.exit(1);
}
console.log('\nBuild tamam: 0 hata.');
