const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const orchestrator = require('./v290-orchestrator');
const v290 = require('./v290-locks');

const root = path.join(__dirname, '..');

test('the orchestrator exposes exactly 6 independent engines with files and entry points', () => {
  const engines = orchestrator.describeEngines();
  assert.equal(engines.length, 6);
  assert.deepEqual(engines.map((engine) => engine.id), ['parser-price', 'form-track', 'pedigree', 'tempo', 'market-value', 'coupon']);
  for (const engine of engines) {
    assert.ok(engine.name && engine.name.length > 0, `${engine.id} adi`);
    assert.ok(Array.isArray(engine.files) && engine.files.length > 0, `${engine.id} dosya`);
    assert.ok(typeof engine.entry === 'string' && engine.entry.length > 0, `${engine.id} giris`);
  }
  // describeEngines returns a copy (frozen source not mutated).
  engines[0].files.push('x');
  assert.ok(!orchestrator.describeEngines()[0].files.includes('x'));
});

test('applyScoring delegates to the v290 scoring layer and is a byte-equal no-op when disabled', () => {
  const field = [
    { number: 1, name: 'A', agf: 40, score: 80, modelShare: 0.4, features: { form: 90, trackFit: 80, distanceFit: 80, weightFit: 70 } },
    { number: 2, name: 'B', agf: 20, score: 70, modelShare: 0.2, features: { form: 50, trackFit: 50, distanceFit: 50, weightFit: 50 } },
    { number: 3, name: 'C', agf: 10, score: 60, modelShare: 0.1, features: { form: 40, trackFit: 40, distanceFit: 40, weightFit: 40 } }
  ];
  const direct = v290.protectRanking({ no: 1 }, field, {});
  const viaOrch = orchestrator.applyScoring({ no: 1 }, field, {});
  assert.deepEqual(viaOrch.map((h) => [h.number, h.score]), direct.map((h) => [h.number, h.score]));
  // enabled:false -> same array identity (no-op).
  const off = orchestrator.applyScoring({ no: 1 }, field, { enabled: false });
  assert.equal(off, field);
});

test('signalBadges and raceTempo pass through to the v290 layer', () => {
  const horse = { number: 1, v290: { notes: ['value', 'tempoCloser'], delta: 8 } };
  assert.deepEqual(orchestrator.signalBadges(horse).map((b) => b.label), ['Değer Bonusu', 'Tempo +']);
  const tempo = orchestrator.raceTempo([
    { runningStyle: 'front' }, { runningStyle: 'kaçak' }, { runningStyle: 'ön grup' }, { runningStyle: 'closer' }
  ]);
  assert.equal(tempo.active, true);
  assert.equal(tempo.fronts, 3);
});

test('the orchestrator is wired after v290-locks, before coupon-protection, and precached', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  const locksAt = html.indexOf('/lib/v290-locks.js');
  const orchAt = html.indexOf('/lib/v290-orchestrator.js');
  const protectionAt = html.indexOf('/lib/coupon-protection.js');
  assert.ok(locksAt >= 0 && orchAt > locksAt && protectionAt > orchAt, 'script sirasi v290-locks -> orchestrator -> coupon-protection');
  assert.match(worker, /"\.\/lib\/v290-orchestrator\.js"/);
  // Yalnız rozet: puan vermesi arşivde ilk sırayı bozuyordu (p=0,009).
  assert.match(fs.readFileSync(path.join(root, 'lib/live-chain.js'), 'utf8'), /annotateOnly\(list, modules\.v290\.protectRanking/);
  assert.match(script, /function v290Badge/);
  assert.match(script, /v290Badge\(horse\)/);
  // Badge labels present and compact CSS contract (no overflow).
  const css = html;
  assert.match(css, /\.v290-badges\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.v290-badge\{[^}]*white-space:nowrap/);
  assert.match(css, /\.v290-badge\{[^}]*overflow:hidden/);
});
