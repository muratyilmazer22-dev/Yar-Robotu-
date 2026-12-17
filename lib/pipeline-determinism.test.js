const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const parser = require('../parser');
const pipeline = require('./pipeline');

// Reproducible synthetic field: the input itself must not vary between runs.
function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildRaces() {
  const rand = lcg(20261207);
  return Array.from({ length: 6 }, (_, raceIndex) => ({
    no: raceIndex + 1,
    date: '2026-12-07',
    city: 'İstanbul',
    countryCode: 'TR',
    distance: 1200 + raceIndex * 200,
    surface: ['Kum', 'Çim', 'Sentetik'][raceIndex % 3],
    type: ['Handikap', 'Maiden', 'Şartlı'][raceIndex % 3],
    horses: Array.from({ length: 8 }, (_, horseIndex) => ({
      number: horseIndex + 1,
      name: `AT ${raceIndex + 1}-${horseIndex + 1}`,
      handicapPoints: Math.round(30 + rand() * 70),
      form: `${Math.floor(rand() * 9)}${Math.floor(rand() * 9)}${Math.floor(rand() * 9)}`,
      agf: Math.round(2 + rand() * 34),
      odds: Math.round((1.5 + rand() * 20) * 100) / 100,
      weight: Math.round((50 + rand() * 12) * 10) / 10,
      daysSinceLastRace: Math.round(5 + rand() * 80)
    }))
  }));
}

function computePipeline(races) {
  const result = pipeline.runAnalysisPipeline('', { races, budget: 300, unit: 1.25 });
  return {
    ok: result.ok,
    rankings: result.rankings.map((ranked, index) => ({
      no: races[index].no,
      horses: ranked.map((horse) => [horse.number, Number(horse.modelShare).toFixed(6)])
    })),
    counts: result.plan?.counts,
    columns: result.plan?.columns,
    total: result.plan?.total
  };
}

test('the analysis pipeline manifest matches the real modules and stage order', () => {
  // P0-2: tek dağıtıcı — plan/verify canlı koruma katmanında; ayrı "mode" aşaması yok.
  assert.deepEqual(pipeline.ANALYSIS_STAGES.map((stage) => stage.key), [
    'parse', 'score', 'units', 'prioritize', 'union', 'classify', 'plan', 'verify'
  ]);
  for (const stage of pipeline.ANALYSIS_STAGES) {
    const module = require(path.join(ROOT, stage.file));
    assert.equal(typeof module[stage.entry], 'function', `${stage.file} must export ${stage.entry}`);
  }
});

test('the browser loads the pipeline before script.js and the worker caches it', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const pipelineTag = html.indexOf('/lib/pipeline.js');
  const scriptTag = html.indexOf('/script.js');
  assert.ok(pipelineTag >= 0, 'index.html must load lib/pipeline.js');
  assert.ok(pipelineTag < scriptTag, 'lib/pipeline.js must load before script.js');
  const worker = fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8');
  assert.match(worker, /"\.\/lib\/pipeline\.js"/);
  assert.match(worker, /race-analysis-shell-v\d+/);
});

test('bulletin parsing is deterministic for the same input', () => {
  const bulletin = [
    'TJK Günlük Yarış Programı',
    'İstanbul 07.12.2026 Pazartesi',
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24',
    '2. Koşu 14:30 Handikap 1600 Çim',
    'At İsmi\tAGF',
    'AK AT (1)\t%10'
  ].join('\n');

  assert.deepEqual(parser.parseRaces(bulletin), parser.parseRaces(bulletin));
});

test('the canonical analysis pipeline is deterministic end-to-end', () => {
  const races = buildRaces();
  const first = computePipeline(races);
  assert.equal(first.ok, true);
  assert.equal(first.columns, first.counts.reduce((total, count) => total * count, 1));
  assert.ok(first.total <= 300);
  for (let run = 0; run < 4; run += 1) assert.deepEqual(computePipeline(races), first);
});

test('the deterministic pipeline runs offline and never samples', () => {
  const deterministicModules = [
    'scoring.js', 'parser.js', 'lib/coupon-optimizer.js', 'lib/automatic-learning.js',
    'lib/race-context.js', 'class-history.js', 'lib/race-relations.js',
    'lib/pedigree-history.js', 'lib/pedigree-dosage.js', 'lib/sire-profiles.js', 'lib/model-selection.js',
    'lib/pipeline.js'
  ];
  const network = /\bfetch\s*\(|XMLHttpRequest|require\(\s*['"](?:node:)?https?['"]\s*\)|from\s+['"](?:node:)?https?['"]|\bnet\.connect\b|\bdns\./;
  for (const file of deterministicModules) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(source, network, `${file} must stay offline-capable`);
    assert.doesNotMatch(source, /Math\.random/, `${file} must stay deterministic`);
  }

  const races = buildRaces();
  const online = computePipeline(races);
  const http = require('node:http');
  const https = require('node:https');
  const originalFetch = globalThis.fetch;
  const originalHttp = http.request;
  const originalHttps = https.request;
  const block = () => { throw new Error('NETWORK_BLOCKED'); };
  globalThis.fetch = block;
  http.request = block;
  https.request = block;
  try {
    assert.deepEqual(computePipeline(races), online);
  } finally {
    globalThis.fetch = originalFetch;
    http.request = originalHttp;
    https.request = originalHttps;
  }
});
