// v326.0 — Hibrit öğrenme hafızası testleri.
// Kapsam: normalize/merge, ±%15 katsayı sınırı, JSON dışa/içe aktarma, bellek
// adaptörü, bulut adaptörü, hibrit yazma/okuma ve WRITE→READ→VERIFY→PERSIST→CLEANUP.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const storage = require('../lib/learning-storage.js');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('v326.0 katsayı güncellemesi ±%15 adım ve 0.50–1.50 aralığıyla sınırlıdır', () => {
  assert.equal(storage.clampFactor(1), 1);
  assert.equal(storage.clampFactor(2), 1.15);
  assert.equal(storage.clampFactor(0.1), 0.85);
  assert.equal(storage.clampFactor(1.149), 1.149);
  assert.equal(storage.clampFactor('bozuk'), 1);
});

test('v326.0 normalize edilmemiş kayıt güvenli ve deterministik duruma çevrilir', () => {
  const state = storage.normalizeLearningState({
    robotScorecards: { maiden: { contexts: { 'izmir|kum|maiden|yerli': { samples: 5, hits: 3, top3: 4, factor: 1.09, updatedAt: '2026-01-01' } }, overall: { samples: 5, hits: 3, factor: 9 } } },
    orchestrator: { contexts: {}, overall: { samples: 4, hits: 2, factor: 0.2 } },
    riskThresholds: { 'maiden|kum|izmir': { minPicks: 9, samples: 4, losses: 3 } },
    ledger: [{ id: 'a' }, null, 'x'],
    processed: ['a', 'a', 5, 'b']
  });
  assert.equal(state.robotScorecards.maiden.contexts['izmir|kum|maiden|yerli'].factor, 1.09);
  // v340.0: saklanan katsayı NİHAİ bantla (0,50–1,50) sınırlanır; ±%15 adım sınırı yalnız
  // güncelleme anında uygulanır. Önce burada 1,15 / 0,85 bekleniyordu çünkü adım sınırı
  // saklanan değere de uygulanıyordu → öğrenilmiş katsayı her kayıtta sessizce kırpılıyordu.
  assert.equal(state.robotScorecards.maiden.overall.factor, 1.5);
  assert.equal(state.orchestrator.overall.factor, 0.5);
  assert.equal(state.riskThresholds['maiden|kum|izmir'].minPicks, 6);
  assert.equal(state.ledger.length, 1);
  assert.deepEqual(state.processed, ['a', 'b']);
  assert.equal(state.version, 1);
});

test('v326.0 yerel ve bulut kopyaları bağlam bazında en yeni kayıtla birleşir', () => {
  const merged = storage.mergeLearningStates(
    { robotScorecards: { maiden: { contexts: { x: { samples: 3, hits: 1, factor: 0.95, updatedAt: '2026-01-01' } } }, overall: null } },
    { robotScorecards: { maiden: { contexts: { x: { samples: 4, hits: 3, factor: 1.05, updatedAt: '2026-01-02' } } }, overall: null } }
  );
  assert.equal(merged.robotScorecards.maiden.contexts.x.factor, 1.05);
  assert.equal(merged.robotScorecards.maiden.contexts.x.samples, 4);
});

test('v326.0 JSON dışa/içe aktarma geri döner, bozuk yedek reddedilir', () => {
  const state = storage.normalizeLearningState({ samples: { races: 12, outcomes: 8, bots: 4 }, robotScorecards: { maiden: { overall: { samples: 3, hits: 2, factor: 1.02 } } } });
  const json = storage.exportJson(state);
  const imported = storage.importJson(json);
  assert.equal(imported.ok, true);
  assert.equal(imported.state.samples.races, 12);
  assert.equal(imported.state.robotScorecards.maiden.overall.factor, 1.02);
  assert.equal(storage.importJson('{bozuk').ok, false);
  assert.equal(storage.importJson('[]').ok, false);
});

test('v326.0 bellek adaptörü ve hibrit depo yerel kaydı korur', async () => {
  const local = storage.createMemoryAdapter();
  const cloud = storage.createCloudAdapter({ fetchImpl: null });
  const store = storage.createHybridStore({ local, cloud, clock: () => 1766000000000 });
  const saved = await store.save({ samples: { races: 3, outcomes: 2, bots: 1 }, robotScorecards: {} });
  assert.equal(saved.savedLocal, true);
  assert.equal(saved.savedCloud, false);
  const loaded = await store.load();
  assert.equal(loaded.source, 'local');
  assert.equal(loaded.state.samples.races, 3);
  assert.equal(loaded.state.updatedAt, new Date(1766000000000).toISOString());
});

test('v326.0 bulut adaptörü başarılı olduğunda hibrit depo buluttan okur', async () => {
  const memory = new Map();
  const fetchImpl = async (url, init = {}) => {
    const key = new URL(url, 'https://example.test').searchParams.get('key');
    if ((init.method || 'GET') === 'GET') {
      return { ok: true, status: 200, json: async () => ({ cloud: true, provider: 'postgres', value: memory.get(key) ?? null }) };
    }
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body);
      memory.set(body.key, body.value);
      return { ok: true, status: 200, json: async () => ({ ok: true, cloud: true }) };
    }
    if (init.method === 'DELETE') {
      memory.delete(key);
      return { ok: true, status: 200, json: async () => ({ ok: true, cloud: true }) };
    }
    return { ok: false, status: 500, json: async () => ({}) };
  };
  const cloud = storage.createCloudAdapter({ fetchImpl });
  const local = storage.createMemoryAdapter();
  const store = storage.createHybridStore({ local, cloud, clock: () => 1766000000000 });
  const saved = await store.save({ samples: { races: 7, outcomes: 4, bots: 2 }, robotScorecards: {} });
  assert.equal(saved.savedCloud, true);
  const loaded = await store.load();
  assert.equal(loaded.source, 'cloud');
  assert.equal(loaded.state.samples.races, 7);
});

test('v326.0 bulut hatası yerel kaydı engellemez (kesintisiz çalışma)', async () => {
  const local = storage.createMemoryAdapter();
  const cloud = storage.createCloudAdapter({ fetchImpl: async () => { throw new Error('ağ yok'); } });
  const store = storage.createHybridStore({ local, cloud, clock: () => 1766000000000 });
  const saved = await store.save({ samples: { races: 2, outcomes: 1, bots: 0 }, robotScorecards: {} });
  assert.equal(saved.savedLocal, true);
  assert.equal(saved.savedCloud, false);
  assert.match(String(saved.cloudError), /ağ yok|bulut/);
  const loaded = await store.load();
  assert.equal(loaded.state.samples.races, 2);
});

test('v326.0 WRITE→READ→VERIFY→PERSIST→CLEANUP testi beş adımı da yeşil geçer', async () => {
  const store = storage.createHybridStore({
    local: storage.createMemoryAdapter(),
    cloud: storage.createCloudAdapter({ fetchImpl: null }),
    clock: () => 1766000000000
  });
  const report = await store.probe();
  assert.equal(report.ok, true);
  assert.deepEqual(report.steps.map((step) => step.step), ['WRITE', 'READ', 'VERIFY', 'PERSIST', 'CLEANUP']);
  assert.equal(report.steps.every((step) => step.ok), true);
  assert.equal(report.active, 'Yerel IndexedDB/Depolama Aktif');
  assert.equal(report.source, 'empty');
  assert.equal(report.latencyMs >= 0, true);
});

test('v326.0 bulut tanımlı değilse hibrit depo yalnız yerel adımları raporlar', async () => {
  const cloud = storage.createCloudAdapter({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ cloud: false, value: null }) }) });
  const store = storage.createHybridStore({ local: storage.createMemoryAdapter(), cloud, clock: () => 1766000000000 });
  await store.load();
  assert.equal(cloud.isConfigured(), false);
  const report = await store.probe();
  assert.equal(report.ok, true);
  assert.equal(report.steps.length, 5);
  assert.equal(report.cloud.available, false);
  assert.equal(report.active, 'Yerel IndexedDB/Depolama Aktif');
});

test('v326.0 bulut yapılandırması ortam değişkenlerinden doğru okunur', () => {
  assert.deepEqual(storage.cloudConfig({}), { provider: null, configured: false });
  assert.equal(storage.cloudConfig({ POSTGRES_URL: 'postgres://x' }).provider, 'postgres');
  assert.equal(storage.cloudConfig({ DATABASE_URL: 'postgres://x' }).provider, 'postgres');
  assert.equal(storage.cloudConfig({ SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }).provider, 'supabase');
  assert.equal(storage.cloudConfig({ SUPABASE_URL: 'https://x' }).configured, false);
});

test('v326.2 Supabase NEXT_PUBLIC adları ve yeni secret/publishable anahtarları okunur', () => {
  const publishable = storage.cloudConfig({
    NEXT_PUBLIC_SUPABASE_URL: 'https://fgxtjxvnniokaexhuljm.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test'
  });
  assert.equal(publishable.provider, 'supabase');
  assert.equal(publishable.configured, true);
  assert.equal(publishable.key, 'sb_publishable_test');
  assert.equal(publishable.keyKind, 'publishable');

  const secret = storage.cloudConfig({
    NEXT_PUBLIC_SUPABASE_URL: 'https://fgxtjxvnniokaexhuljm.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SECRET_KEY: 'sb_secret_test'
  });
  assert.equal(secret.key, 'sb_secret_test');
  assert.equal(secret.keyKind, 'secret');

  const both = storage.cloudConfig({
    SUPABASE_URL: 'https://supabase.example',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test',
    DATABASE_URL: 'postgres://neon.example/db'
  });
  assert.equal(both.provider, 'supabase');

  const precedence = storage.cloudConfig({
    SUPABASE_URL: ' https://supabase.example ',
    SUPABASE_SERVICE_ROLE_KEY: 'old-service-role',
    SUPABASE_SECRET_KEY: ' sb_secret_new '
  });
  assert.equal(precedence.url, 'https://supabase.example');
  assert.equal(precedence.key, 'sb_secret_new');
  assert.equal(precedence.keyKind, 'secret');

  const forced = storage.cloudConfig({
    SUPABASE_URL: 'https://supabase.example',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test',
    DATABASE_URL: 'postgres://neon.example/db',
    LEARNING_STORE: 'postgres'
  });
  assert.equal(forced.provider, 'postgres');
});

test('v326.0 modül kaynağı DOM/ağ/Math.random içermez; depolama adaptörleri enjekte edilir', () => {
  const source = read('lib/learning-storage.js');
  assert.doesNotMatch(source, /Math\.random/);
  assert.doesNotMatch(source, /document\./);
  assert.match(source, /createIndexedDbAdapter/);
  assert.match(source, /createCloudAdapter/);
  assert.match(source, /createHybridStore/);
  assert.match(source, /SUPABASE_URL/);
  assert.match(source, /POSTGRES_URL/);
});
