const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const feeder = require('../lib/bulletin-auto-feeder');
const rotation = require('../lib/learning-rotation');
const engine = require('../lib/learning-engine');
const compact = require('../lib/memory-compact');
const { createServer } = require('../scripts/dev-server');

const root = path.join(__dirname, '..');
const size = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');

test('script.js içinde aynı adlı iki işlev yok (biri diğerini sessizce ezer)', () => {
  const source = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
  const names = [...source.matchAll(/^(?:async )?function ([A-Za-z0-9_]+)/gm)].map((match) => match[1]);
  assert.deepEqual(names.filter((name, index) => names.indexOf(name) !== index), []);
});

test('büyüyen aynı kart öğrenme hafızasında tek kayıt kalır', () => {
  const card = 'İZMİR 26.12.2026\n1. Koşu 14.00\n1\tBİR AT\n2\tİKİ AT';
  const first = feeder.recordBulletin({ text: card, date: '2026-12-26', city: 'İzmir', now: '2026-12-26T10:00:00Z' });
  const second = feeder.recordBulletin({ bulletins: first.bulletins, text: `${card}\n2. Koşu 14.30\n1\tÜÇ AT`, date: '2026-12-26', city: 'İzmir', now: '2026-12-26T10:05:00Z' });
  assert.equal(second.bulletins.length, 1);
  assert.equal(second.bulletins[0].id, first.record.id);
  assert.equal(second.created, false);
  assert.match(second.bulletins[0].text, /ÜÇ AT/);
});

test('öğrenme kaydı 20 büyük bültende bulut sınırının altında kalır ve sonuç eşleşmesi korunur', () => {
  let bulletins = [];
  const horse = (number) => ({ number, name: `AT ${number}`, features: Object.fromEntries(Array.from({ length: 23 }, (_, i) => [`ozellik${i}`, 51.5])) });
  const race = (no) => ({ no, horses: Array.from({ length: 12 }, (_, i) => horse(i + 1)) });
  for (let day = 1; day <= 20; day += 1) {
    const races = Array.from({ length: 8 }, (_, i) => race(i + 1));
    bulletins = feeder.recordBulletin({
      bulletins, text: `kart ${day}\n${'satır\n'.repeat(1500)}`, date: `2026-11-${String(day).padStart(2, '0')}`, city: 'İzmir',
      parsedRaces: races, analysis: races, now: `2026-11-${String(day).padStart(2, '0')}T10:00:00Z`
    }).bulletins;
    bulletins = rotation.rotate({ bulletins }, { engine }).state.bulletins;
  }
  assert.ok(size(bulletins) <= rotation.WINDOW_BYTES + 100, `boyut ${size(bulletins)}`);
  assert.ok(bulletins.length === rotation.WINDOW_SIZE, `kayıt ${bulletins.length}`);
  const oldest = bulletins.at(-1);
  assert.equal(oldest.analysis[0].horses[0].name, 'AT 1');
  const fed = feeder.feedResults({ bulletins, outcomes: [{ date: oldest.date, city: 'İzmir', raceNo: 1, winner: 1 }] });
  assert.equal(fed.linked, 1);
});

test('hesap hafızasının bulut kopyası sınıra sığar; cihazdaki kayıt kırpılmaz', () => {
  const rows = (prefix) => Array.from({ length: 50 }, (_, i) => ({ id: `${prefix}${i}`, text: 'x'.repeat(2000), updatedAt: `2026-12-${String((i % 28) + 1).padStart(2, '0')}` }));
  const memory = { bulletins: rows('b'), predictions: rows('p'), learningState: { big: 'y'.repeat(500_000) }, localUpdatedAt: 'now' };
  const payload = compact.cloudPayload(memory, 100_000);
  assert.ok(size(payload) <= 100_000);
  assert.ok(payload.bulletins.length > 0);
  assert.equal(payload.learningState, undefined);
  assert.equal(payload.localUpdatedAt, 'now');
  assert.equal(memory.bulletins.length, 50);
  const newest = [...memory.bulletins].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  assert.ok(payload.bulletins.some((row) => row.id === newest.id));
});

test('yerel sunucu uygulamayı sunar, gizli dosyaları vermez, API yollarını çalıştırır', async (t) => {
  const key = process.env.apiKey;
  delete process.env.apiKey;
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); if (key !== undefined) process.env.apiKey = key; });
  const get = (url) => fetch(`http://127.0.0.1:${server.address().port}${url}`);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/lib/smart-paste.js')).status, 200);
  for (const hidden of ['/.env.example', '/%2e%2e/%2e%2e/etc/passwd', '/node_modules/pg/package.json', '/.git/config']) {
    assert.equal((await get(hidden)).status, 404, hidden);
  }
  const config = await get('/api/firebase-config');
  assert.equal(config.status, 200);
  assert.equal((await config.json()).configured, false);
  assert.equal((await get('/api/yok')).status, 404);
});
