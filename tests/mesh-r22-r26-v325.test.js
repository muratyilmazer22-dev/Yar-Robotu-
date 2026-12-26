'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pace = require('../lib/autonomous-mesh/pace-style-bot');
const apprentice = require('../lib/autonomous-mesh/apprentice-weight-bot');
const liquidity = require('../lib/autonomous-mesh/market-liquidity-bot');
const gallop = require('../lib/autonomous-mesh/gallop-quality-bot');
const pedigree = require('../lib/autonomous-mesh/pedigree-track-bot');
const mesh = require('../lib/autonomous-mesh/orchestrator');

test('R22 tempo: 3+ kaçakta kapanışçıya +2, tek kaçakta beyaz bayrak', () => {
  const many = [
    { number: 1, name: 'A', runningStyle: 'front' },
    { number: 2, name: 'B', runningStyle: 'kaçak' },
    { number: 3, name: 'C', style: 'lider' },
    { number: 4, name: 'D', runningStyle: 'closer' }
  ];
  assert.deepEqual(pace.adjust(many[3], { horses: many }, { ranked: many }), { delta: 2, labels: ['TEMPO_AVANTAJI'] });
  const one = [{ number: 1, name: 'A', runningStyle: 'front' }, { number: 2, name: 'B', runningStyle: 'closer' }];
  assert.deepEqual(pace.adjust(one[0], { horses: one }, { ranked: one }), { delta: 2, labels: ['BEYAZ_BAYRAK_AYNA'] });
  const none = [{ number: 1, name: 'A' }, { number: 2, name: 'B' }];
  assert.deepEqual(pace.adjust(none[0], { horses: none }, { ranked: none }), { delta: 0, labels: [] });
});

test('R23 apranti: H14 52 kg tabela +2, fazla kilo tek yasağı', () => {
  const horse = { number: 1, name: 'AP AT', jockey: 'M.YILMAZ AP', weight: 52, weightExtra: 2, recentRaces: [{ finish: 2 }] };
  const race = { type: 'Handikap 14', distance: 1900 };
  const result = apprentice.adjust(horse, race, { ranked: [horse, { number: 2, weight: 61 }] });
  assert.equal(result.delta, 2);
  assert.ok(result.labels.includes('HAFİF_KİLO_TEHDİDİ'));
  assert.equal(result.preventSingle, true);
  const noRival = apprentice.adjust({ ...horse, weightExtra: null }, race, { ranked: [horse] });
  assert.equal(noRival.delta, 0);
});

test('R24 piyasa derişik: kırılgan favori + orta sürpriz mustInclude', () => {
  const fav = { number: 1, name: 'FAV', agf: 40, weight: 60, daysSinceLastRace: 5, tack: ['DS'] };
  const protect = { number: 2, name: 'PROT', agf: 6 };
  const ranked = [fav, protect, { number: 3, name: 'X', agf: 20 }, { number: 4, name: 'Y', agf: 15 }];
  const race = { horses: ranked };
  const fragile = liquidity.adjust(fav, race, { ranked });
  assert.match(fragile.labels[0], /^KIRILGAN_FAVORİ/);
  const guard = liquidity.adjust(protect, race, { ranked, omni: true });
  assert.equal(guard.mustInclude, true);
  assert.ok(guard.labels.includes('ORTA_SÜRPRİZ_KORUMA'));
  const spread = [{ number: 1, name: 'A', agf: 25 }, { number: 2, name: 'B', agf: 20 }, { number: 3, name: 'C', agf: 18 }];
  assert.equal(liquidity.adjust(spread[0], { horses: spread }, { ranked: spread }).delta, 0);
});

test('R25 galop: İngiliz/Arap eşiği +1.5, veri yoksa nötr', () => {
  assert.deepEqual(gallop.adjust({ omniWorkout: { times: { 600: 36.5 } } }, { breed: 'İngiliz' }), { delta: 1.5, labels: ['GALOP_POZİTİF'] });
  assert.deepEqual(gallop.adjust({ omniWorkout: { times: { 600: 40 } } }, { breed: 'Arap' }), { delta: 1.5, labels: ['GALOP_POZİTİF'] });
  assert.deepEqual(gallop.adjust({ omniWorkout: { times: { 600: 42 } } }, { breed: 'İngiliz' }), { delta: 0, labels: [] });
  assert.deepEqual(gallop.adjust({}, { breed: 'İngiliz' }), { delta: 0, labels: [] });
});

test('R26 orijin: Maiden + ideal mesafe +1.5, kanıtsız nötr', () => {
  assert.deepEqual(
    pedigree.adjust({ pedigreeDosage: { idealDistance: 1900 }, previousRaces: [{ date: '2026-11-01', distance: 1600 }] }, { type: 'Maiden', distance: 1900 }),
    { delta: 1.5, labels: ['ORİJİN_UYUMLU'] }
  );
  assert.deepEqual(
    pedigree.adjust({ pedigreeDosage: { idealDistance: 1200 }, previousRaces: [{ date: '2026-11-01', distance: 1600 }] }, { type: 'Handikap 14', distance: 1900 }),
    { delta: 0, labels: [] }
  );
});

test('orkestratör R22-R26 robotlarını bağlar ve mustInclude taşır', () => {
  const health = mesh.health();
  assert.equal(health.bots, 29);
  assert.equal(health.wiredCount, 26);
  for (const id of ['pace-style', 'apprentice-weight', 'market-liquidity', 'gallop-quality', 'pedigree-track']) {
    assert.ok(health.wiring.some((entry) => entry.id === id && entry.wired === true), id);
  }
  const fav = { number: 1, name: 'FAV', agf: 40, weight: 60, score: 80, daysSinceLastRace: 5 };
  const protect = { number: 2, name: 'PROT', agf: 6, score: 60 };
  const ranked = [fav, protect, { number: 3, name: 'X', agf: 20, score: 50 }];
  const output = mesh.apply({ type: 'Handikap 14', horses: ranked }, ranked, { force: true, omni: true });
  const guarded = output.find((horse) => horse.number === 2);
  assert.equal(guarded.mustInclude, true);
});

test('yeni robot kaynakları saftır (DOM/ağ/depolama/rastgelelik/saat yok)', () => {
  for (const file of ['pace-style-bot', 'apprentice-weight-bot', 'market-liquidity-bot', 'gallop-quality-bot', 'pedigree-track-bot']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'autonomous-mesh', `${file}.js`), 'utf8');
    assert.doesNotMatch(source, /document\.|window\.|fetch\(|localStorage|Math\.random|Date\.now|new Date\(/);
    assert.doesNotMatch(source, /else[^\n]*factory\(require/, `${file} tarayıcı dalında require kullanmamalı`);
  }
});
