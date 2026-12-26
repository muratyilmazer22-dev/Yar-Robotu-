// v346.2 — SESSİZ BONUS KAYBI + HERKESE AÇIK BULUT KAYDI ONARIMI (regresyon).
//
// 1) v346.1 saha ortalaması adımı bonusu `adjustedScore - score` farkından okuyordu; iki alan
//    aynı değerle yazıldığı için fark her zaman 0'dı ve kapsamı %100'ün altındaki HER atta
//    aile/eküri/kardeşlik ile ilk start katkısı skordan siliniyordu. Eski testler yalnız 2 atlı
//    kartta (öncül devre dışı) ölçtüğü için hatayı görmüyordu.
// 2) `/api/learning-sync` oturumsuz yazmaya açıktı ve tüm ziyaretçiler tek kaydı paylaşıyordu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scoring = require('../scoring.js');
const flags = require('../lib/feature-flags.js');
const storage = require('../lib/learning-storage.js');
const astra = require('../lib/astra-orchestrator.js');
const { createLearningSyncHandler, accountKey } = require('../api/learning-sync.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const card = (overrides = {}) => ({
  no: 1, distance: 1400, surface: 'Kum', countryCode: 'TR', type: 'Handikap',
  horses: [1, 2, 3, 4, 5].map((number) => ({
    number, name: `AT ${number}`, hp: 60, agf: 20, odds: 5, weight: 57, form: '555555', programStartNumber: 3, ...(overrides[number] || {})
  }))
});
const byNumber = (ranked, number) => ranked.find((horse) => horse.number === number);

test('aile/eküri/kardeşlik bonusu 5 atlı kartta SKORA ve olasılığa yansır', () => {
  const ranked = scoring.analyzeBulletinRace(card(), [{ siblingFit: 100, couplingFit: 100, familyFit: 100 }]);
  const boosted = byNumber(ranked, 1);
  const plain = byNumber(ranked, 2);
  assert.ok(boosted.coverage < 100, 'öncülün çalıştığı (eksik kapsamlı) yol sınanmalı');
  assert.equal(boosted.relationshipBonus, 3);
  assert.equal(Math.round((boosted.score - plain.score) * 10) / 10, 3, 'bonus skora tam yansır');
  assert.equal(boosted.score, boosted.adjustedScore, 'gösterilen puan ile olasılığın puanı aynıdır');
  assert.equal(ranked[0].number, 1);
  assert.ok(boosted.modelShare > plain.modelShare);
});

test('ilk start bonusu 5 atlı kartta skora yansır ve +4 tavanını aşmaz', () => {
  const ranked = scoring.analyzeBulletinRace(card(), [{ startStarts: 0, startFallbackScore: 100 }]);
  assert.equal(byNumber(ranked, 1).debutBaseBonus, 4);
  assert.equal(Math.round((byNumber(ranked, 1).score - byNumber(ranked, 2).score) * 10) / 10, 4);
});

test('yan bonus saha ortalaması öncülünden bağımsızdır ve puan 0-100 bandında kalır', () => {
  const plain = scoring.analyzeBulletinRace(card({ 1: { hp: 90 } }), []);
  const boosted = scoring.analyzeBulletinRace(card({ 1: { hp: 90 } }), [{ siblingFit: 100, couplingFit: 100, familyFit: 100 }]);
  assert.equal(byNumber(boosted, 1).fieldMean, byNumber(plain, 1).fieldMean, 'öncül yalnız ham puandan hesaplanır');
  for (const horse of boosted) assert.ok(horse.score >= 0 && horse.score <= 100);
  assert.ok(Math.abs(boosted.reduce((sum, horse) => sum + horse.modelShare, 0) - 1) < 1e-9);
});

test('form yönü ±3 düzeltmesi varsayılan KAPALI; açık bayrakla skora tam yansır', () => {
  assert.equal(flags.DEFAULTS.formTrendBonus, false);
  assert.match(read('script.js'), /window\.RACE_FORM_TREND_BONUS = featureFlags\.formTrendBonus === true;/);
  const race = card({ 1: { form: '987321' } });
  const off = byNumber(scoring.analyzeBulletinRace(race, []), 1);
  assert.equal(off.formTrendBonus, 0);
  globalThis.RACE_FORM_TREND_BONUS = true;
  try {
    const on = byNumber(scoring.analyzeBulletinRace(race, []), 1);
    assert.equal(on.formTrendBonus, 3);
    assert.equal(Math.round((on.score - off.score) * 10) / 10, 3);
  } finally {
    delete globalThis.RACE_FORM_TREND_BONUS;
  }
});

// ------------------------------------------------------------------ bulut kimliği
function mockRes() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function server(extraEnv = {}) {
  const rows = new Map();
  const fetchImpl = async (url, init = {}) => {
    const key = (new URL(url).searchParams.get('owner_key') || '').replace(/^eq\./, '');
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      rows.set(body.owner_key, body.value);
      return { ok: true, status: 201, json: async () => [body] };
    }
    if (init.method === 'DELETE') { rows.delete(key); return { ok: true, status: 204, json: async () => null }; }
    return { ok: true, status: 200, json: async () => (rows.has(key) ? [{ value: rows.get(key), updated_at: 't' }] : []) };
  };
  const handler = createLearningSyncHandler({
    env: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ...extraEnv },
    fetchImpl,
    verifyToken: async (token) => (token.startsWith('uid-') ? token.slice(4) : null)
  });
  const call = async (method, key, token, value) => {
    const res = mockRes();
    await handler({
      method, headers: token ? { authorization: `Bearer ${token}` } : {}, query: key ? { key } : {},
      body: method === 'PUT' ? { key, value } : undefined
    }, res);
    return res;
  };
  return { rows, call };
}

test('oturumsuz veya geçersiz oturumlu istek öğrenme kaydını yazamaz, okuyamaz, silemez', async () => {
  const { rows, call } = server();
  rows.set('learning-state', { eski: true });
  for (const token of [null, 'sahte']) {
    for (const key of ['learning-state', 'astra-cache', 'learning-probe']) {
      const put = await call('PUT', key, token, { zehir: true });
      assert.equal(put.statusCode, 401);
      assert.equal(put.body.code, 'login_required');
      assert.equal((await call('DELETE', key, token)).statusCode, 403);
      const get = await call('GET', key, token);
      assert.equal(get.body.value, null);
      assert.equal(get.body.code, 'login_required');
    }
  }
  assert.deepEqual([...rows], [['learning-state', { eski: true }]]);
  assert.equal((await call('GET', null, null)).body.cloud, true, 'durum ucu açık kalır');
});

test('her hesap yalnız kendi kaydını görür; anahtar enjeksiyonu reddedilir', async () => {
  const { rows, call } = server();
  await call('PUT', 'learning-state', 'uid-ali', { kim: 'ali' });
  await call('PUT', 'learning-state', 'uid-veli', { kim: 'veli' });
  assert.equal((await call('GET', 'learning-state', 'uid-ali')).body.value.kim, 'ali');
  assert.equal((await call('GET', 'learning-state', 'uid-veli')).body.value.kim, 'veli');
  assert.equal((await call('GET', accountKey('ali', 'learning-state'), 'uid-veli')).statusCode, 400);
  await call('DELETE', 'learning-state', 'uid-veli');
  assert.deepEqual([...rows.keys()], [accountKey('ali', 'learning-state')]);
});

test('eski ortak kayıt yalnız başlangıç değeridir ve değiştirilmez; Şef önbelleği devralınmaz', async () => {
  const { rows, call } = server();
  rows.set('learning-state', { eski: 1 });
  rows.set('astra-cache', { entries: { x: 1 } });
  assert.deepEqual((await call('GET', 'learning-state', 'uid-ali')).body.value, { eski: 1 });
  assert.equal((await call('GET', 'astra-cache', 'uid-ali')).body.value, null);
  await call('PUT', 'learning-state', 'uid-ali', { yeni: 1 });
  assert.deepEqual(rows.get('learning-state'), { eski: 1 });
  assert.deepEqual((await call('GET', 'learning-state', 'uid-ali')).body.value, { yeni: 1 });
});

test('LEARNING_SYNC_TOKEN tanımlıyken Firebase oturumu çalışır, oturumsuz istek 401 alır', async () => {
  const { call } = server({ LEARNING_SYNC_TOKEN: 'yonetici' });
  assert.equal((await call('GET', null, null)).statusCode, 401);
  assert.equal((await call('PUT', 'learning-state', 'uid-ali', { a: 1 })).body.ok, true);
  assert.equal((await call('PUT', 'learning-state', 'yonetici', { a: 1 })).body.ok, true);
});

test('istemci adaptörü: oturum yoksa ağ isteği yok, oturumluyken Bearer gider', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(init); return { ok: true, status: 200, json: async () => ({ ok: true, cloud: true, value: { a: 1 } }) }; };
  const out = storage.createCloudAdapter({ fetchImpl, getAuthToken: async () => null });
  assert.equal(await out.get('learning-state'), null);
  await assert.rejects(() => out.set('learning-state', {}), (error) => error.code === 'cloud_login_required');
  const cacheOut = astra.createCloudCache({ fetchImpl, getAuthToken: async () => null });
  assert.equal(await cacheOut.get('k'), null);
  assert.equal(await cacheOut.set('k', { report: {} }), false);
  assert.equal(calls.length, 0);

  const signed = storage.createCloudAdapter({ fetchImpl, getAuthToken: async () => 'jwt' });
  assert.deepEqual(await signed.get('learning-state'), { a: 1 });
  await signed.set('learning-state', { b: 1 });
  await astra.createCloudCache({ fetchImpl, getAuthToken: async () => 'jwt' }).set('k', { report: {} });
  assert.ok(calls.length >= 4 && calls.every((init) => init.headers.Authorization === 'Bearer jwt'));
});

test('hesap kaydı OKUNAMAZSA "boş" sayılmaz (üzerine yazma koruması)', async () => {
  const broken = storage.createCloudAdapter({ fetchImpl: async () => { throw new Error('ağ'); }, getAuthToken: async () => { throw new Error('token'); } });
  const store = storage.createHybridStore({ local: storage.createMemoryAdapter(), cloud: broken });
  assert.ok((await store.load()).cloudError, 'token hatası cloudError olarak görünür');
  const rejected = storage.createCloudAdapter({
    getAuthToken: async () => 'eski',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ cloud: true, value: null, code: 'login_required' }) })
  });
  assert.equal((await storage.createHybridStore({ local: storage.createMemoryAdapter(), cloud: rejected }).load()).cloudError, 'cloud_login_required');
  const script = read('script.js');
  assert.match(script, /purpose === "write" && learningMergedUid !== firebaseAccount\.uid/, 'birleştirme bitmeden yazma açılmaz');
  assert.match(script, /if \(firebaseAccount\?\.uid === user\.uid\) void syncLearningWithAccount\(\);/);
});

// ------------------------------------------------------------------ kurulum ve arayüz
test('.env.example kodun okuduğu her yapılandırma değişkenini belgeler', () => {
  const documented = read('.env.example');
  const internal = new Set(['NODE_ENV', 'VERCEL', 'CHROMIUM_PATH', 'PROBE_URL', 'ARCHIVE_FILE_PATH', 'SUPABASE_SERVICE_KEY', 'SUPABASE_PUBLISHABLE_KEY']);
  const root = path.join(__dirname, '..');
  const files = ['api', 'lib', 'lib/db', 'lib/serverless'].flatMap((dir) => fs.readdirSync(path.join(root, dir))
    .filter((name) => name.endsWith('.js') && !name.endsWith('.test.js')).map((name) => `${dir}/${name}`));
  const missing = new Set();
  for (const file of files) {
    for (const [, name] of read(file).matchAll(/\benv\.([A-Za-z][A-Za-z0-9_]*)/g)) {
      if (!internal.has(name) && !new RegExp(`^${name}=`, 'm').test(documented)) missing.add(name);
    }
  }
  assert.deepEqual([...missing], []);
});

test('rozet metinleri koyu zeminde okunur (WCAG AA ≥ 4,5:1)', () => {
  const html = read('index.html');
  const luminance = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const hex = (value) => [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
  const panel = [20, 34, 54]; // en açık kart zemini
  const rules = [...html.matchAll(/\.(intel|v290)-badge\.(good|warn)\{background:#([0-9a-f]{6})([0-9a-f]{2});color:#([0-9a-f]{6})\}/g)];
  assert.equal(rules.length, 4);
  for (const [, family, tone, bg, alpha, color] of rules) {
    const a = parseInt(alpha, 16) / 255;
    const surface = hex(bg).map((v, i) => v * a + panel[i] * (1 - a));
    const [light, dark] = [luminance(hex(color)), luminance(surface)].sort((x, y) => y - x);
    assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `${family}.${tone}`);
  }
});

test('arayüz ve şartname yürürlükteki formülü anlatır; Vercel yayını çalışma zamanı dosyalarını atlamaz', () => {
  for (const file of ['index.html', 'docs/SISTEM-SARTNAMESI.md', '.openhands/microagents/repo.md']) {
    assert.doesNotMatch(read(file), /50'ye büzüş|√kapsam|√coverageRatio|tablo piyasa\s+sırasına/, file);
  }
  const ignored = read('.vercelignore').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(ignored, ['/tmp', '/tests', '/fixtures', '*.test.js', '*.test.ts']);
});
