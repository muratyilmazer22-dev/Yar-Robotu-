// v338.0 — ÖRÜMCEK AĞI BAŞ ORKESTRATÖR ŞEF (GPT-6.3 Astra) REGRESYONU.
//
// Kapsam: (a) deterministik istemci katmanı (kompakt OrchestratorInput, favori tuzağı ve
// gizli kazanç radarı, çift önbellek, sessiz yedek), (b) `/api/astra-orchestrator` ucu
// (kota koruması, ham bülten reddi, model/429/zaman aşımı yedeği, uydurma at filtresi),
// (c) kablolama + sürüm hizası ve (d) ÇEKİRDEK HASH DEĞİŞMEZLİĞİ (CORE_LOCK.json).
//
// Gerçek fikstür `fixtures/izmir-2026-09-12-r1-r6.txt` (TJK yerli kart, 6 koşu) kullanılır;
// birim düzeyi senaryolar açıkça SİMÜLASYON olarak işaretlenmiştir (uydurma sonuç yok).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const astra = require('../lib/astra-orchestrator.js');
const api = require('../api/astra-orchestrator.js');
const parser = require('../parser.js');
const scoring = require('../scoring.js');

function realInput() {
  const races = parser.parseRaces(fs.readFileSync(path.join(ROOT, 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8'));
  const rankedByRace = races.map((race) => scoring.analyzeBulletinRace(race, []));
  return { races, rankedByRace, input: astra.buildInput({
    races,
    rankedByRace,
    coupons: [],
    meta: { city: 'İzmir', date: '2026-09-12', country: 'TR', unitPrice: 1.25, budget: 300 }
  }) };
}

// SİMÜLASYON: yalnız eşik davranışını izole ölçmek için elle kurulmuş ayak (gerçek kart değil).
function simulatedLeg(horses, overrides = {}) {
  return {
    leg: 1,
    race: 1,
    type: 'Handikap 15',
    distance: 1400,
    surface: 'Kum',
    fieldSize: horses.length,
    agfMass: 100,
    top2AgfShare: 40,
    horses,
    ...overrides
  };
}
function simHorse(overrides = {}) {
  return {
    rank: 1,
    n: 1,
    name: 'SİM AT',
    score: 60,
    share: 20,
    agf: 20,
    odds: 5,
    kg: 57,
    kgExtra: 0,
    kgs: 20,
    hp: 40,
    s20: 18,
    form: '123456',
    jockey: 'A. JOKEY',
    stall: 3,
    coverage: 70,
    confidence: 'Orta',
    marketRank: 1,
    flags: [],
    features: {},
    ...overrides
  };
}

// ------------------------------------------------------------------ istemci: kompakt girdi
test('v338: OrchestratorInput kompakttır — ham bülten metni ve uzun metin taşımaz', () => {
  const { input } = realInput();
  assert.equal(input.schema, 'orchestrator-input@1');
  assert.ok(input.legs.length >= 6, 'gerçek kartın koşuları girer');
  assert.ok(input.legs.length <= 12);
  for (const leg of input.legs) {
    assert.ok(leg.horses.length <= 8, 'ayak başına en fazla 8 at');
    for (const horse of leg.horses) {
      assert.ok(String(horse.name).length <= 28);
      assert.equal(typeof horse.score, 'number');
    }
  }
  const serialized = JSON.stringify(input);
  assert.ok(!/rawText|bulletinText|programText/.test(serialized), 'ham metin alanı yok');
  assert.ok(serialized.length < 40_000, 'özet ham bültenden çok küçük kalır');
  assert.equal(astra.assertCompact(input), true);
  // Ham bülten sızarsa paket reddedilir.
  assert.equal(astra.assertCompact({ ...input, bulletinText: 'x'.repeat(50) }), false);
  assert.equal(astra.assertCompact({ legs: [{ horses: [{ name: 'x'.repeat(401) }] }] }), false);
});

test('v338: önbellek anahtarı deterministiktir ve bütçe değişince değişir', () => {
  const { input } = realInput();
  const first = astra.buildCacheKey(input);
  const second = astra.buildCacheKey(JSON.parse(JSON.stringify(input)));
  assert.equal(first, second);
  const budgetChanged = astra.buildCacheKey({ ...input, meta: { ...input.meta, budget: 600 } });
  assert.notEqual(first, budgetChanged);
});

// ------------------------------------------------------------------ istemci: radar
test('v338: favori tuzağı radarı yalnız ölçülmüş kanıtları yazar (SİMÜLASYON ayak)', () => {
  const leg = simulatedLeg([
    simHorse({ rank: 1, n: 3, name: 'FAVORİ', kgs: 180, kg: 65, marketRank: 4 }),
    simHorse({ rank: 2, n: 4, name: 'İKİNCİ', kg: 60, kgs: 10, marketRank: 2, features: { trackFit: 55 } }),
    simHorse({ rank: 3, n: 5, name: 'ÜÇÜNCÜ', kg: 60, kgs: 10, marketRank: 3 })
  ]);
  const rows = astra.favoriteScan(leg);
  const favourite = rows.find((row) => row.number === 3);
  assert.ok(favourite, 'favori riskli bulundu');
  assert.equal(favourite.severity, 'yüksek', 'uzun ara + ağır sıklet + piyasa desteği yok = yüksek');
  const text = favourite.risks.join(' | ');
  assert.match(text, /uzun ara \(KGS 180 gün\)/);
  assert.match(text, /ağır sıklet \(65 kg · saha medyanı 60 kg\)/);
  assert.match(text, /piyasa modeli desteklemiyor/);
  // Aynı kiloda ve normal KGS'li at risk üretmez.
  assert.equal(rows.some((row) => row.number === 4), false);
});

test('v338: gizli kazanan radarı 4.-10. sırayı tarar ve en az iki kanıt ister (SİMÜLASYON ayak)', () => {
  const leg = simulatedLeg([
    simHorse({ rank: 1, n: 1 }),
    simHorse({ rank: 2, n: 2 }),
    simHorse({ rank: 3, n: 3 }),
    // Yalnız tek kanıtı var → aday olamaz.
    simHorse({ rank: 6, n: 6, kg: 57, form: '876543', marketRank: 6, features: { distanceFit: 72 } }),
    // İki kanıt: sevdiği mesafe + kilo avantajı.
    simHorse({ rank: 8, n: 8, kg: 54, form: '876543', marketRank: 8, features: { distanceFit: 78 } }),
    // Sıra 11 radar bandı dışında.
    simHorse({ rank: 11, n: 11, kg: 50, form: '876543', marketRank: 11, features: { distanceFit: 90, trackFit: 90 } })
  ]);
  const rows = astra.sleeperScan(leg);
  const numbers = rows.map((row) => row.number);
  assert.deepEqual(numbers, [8]);
  assert.equal(rows[0].evidence.length, 2);
  assert.match(rows[0].evidence.join(' | '), /sevdiği mesafe/);
  assert.match(rows[0].evidence.join(' | '), /kilo avantajı/);
});

test('v338: gerçek kartta radar uydurma at üretmez; her aday girdideki atlardan gelir', () => {
  const { input } = realInput();
  const known = new Set(input.legs.flatMap((leg) => leg.horses.map((horse) => `${leg.leg}:${horse.n}`)));
  for (const row of [...input.deterministic.favoriteRisks, ...input.deterministic.sleepers]) {
    assert.ok(known.has(`${row.leg}:${row.number}`), `${row.leg}:${row.number} girdide olmalı`);
    assert.ok(row.risks || row.evidence);
  }
});

test('v338: rapor filtresi modelin uydurduğu at/ayak numarasını atar', () => {
  const { input } = realInput();
  const leg = input.legs[0];
  const valid = leg.horses[0].n;
  const report = astra.sanitizeReport({
    verdict: { status: 'riskli', confidence: 140, summary: 'özet' },
    favoriteRisks: [
      { leg: 1, number: valid, severity: 'yüksek', risks: ['gerçek'] },
      { leg: 1, number: 999, severity: 'yüksek', risks: ['uydurma at'] },
      { leg: 9, number: valid, severity: 'orta', risks: ['uydurma ayak'] }
    ],
    sleepers: [
      { leg: 1, number: 999, evidence: ['uydurma'] },
      { leg: 1, number: valid, confidence: 55, evidence: ['kilo avantajı'] }
    ],
    coupon: { anchors: [{ leg: 1, number: valid }, { leg: 1, number: 999 }], coreRaces: [1, 42], sleeperMoves: [], advice: ['danışmanlık'] },
    notes: ['not']
  }, input);
  assert.equal(report.verdict.confidence, 100, 'güven 0-100 aralığına kırpılır');
  assert.equal(report.favoriteRisks.length, 1);
  assert.equal(report.favoriteRisks[0].number, valid);
  assert.equal(report.sleepers.length, 1);
  assert.equal(report.coupon.anchors.length, 1);
  assert.deepEqual(report.coupon.coreRaces, [1]);
});

test('v338: öğrenme bağlamı gerçek learning_state alanlarından türetilir', () => {
  const digest = astra.learningDigest({
    samples: { outcomes: 42 },
    robotScorecards: {
      'form-momentum': { botId: 'form-momentum', overall: { samples: 30, hits: 12, top3: 20, factor: 1.12 } },
      'noise-cleaner': { botId: 'noise-cleaner', overall: { samples: 30, hits: 10, top3: 15, factor: 1 } }
    },
    riskThresholds: { 'handikap|TR|Kum': { minPicks: 3, samples: 12, losses: 4 } },
    orchestrator: { contexts: { 'handikap|TR|Kum': { samples: 20, hits: 6, top3: 11, factor: 0.94 } } }
  }, { entries: [{ rootCause: 'ağır sıklet' }] });
  assert.equal(digest.samples, 42);
  assert.equal(digest.recent_patterns.length, 1, 'faktörü 1 olan robot bağlama girmez');
  assert.equal(digest.recent_patterns[0].trend, 'güçleniyor');
  assert.equal(digest.traps.length, 1);
  assert.equal(digest.upset_patterns[0].samples, 20);
  assert.equal(digest.recent_loss_causes[0], 'ağır sıklet');
});

// ------------------------------------------------------------------ istemci: önbellek / yedek
function memoryStorage() {
  const map = new Map();
  return { getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) };
}

test('v338: yerel önbellek IndexedDB yokken localStorage ile çalışır ve TTL uygular', async () => {
  let now = 1_000;
  const cache = astra.createCache({ indexedDB: null, storage: memoryStorage(), now: () => now });
  await cache.set('k1', { model: 'test-model', report: astra.fallbackReport({ legs: [] }, 'test') });
  const hit = await cache.get('k1');
  assert.equal(hit.model, 'test-model');
  now += astra.CACHE_TTL_MS + 1;
  assert.equal(await cache.get('k1'), null, 'TTL geçince önbellek kullanılmaz');
});

test('v338: aynı özet ikinci kez API’ye sorulmaz (önbellek isabeti ağ çağrısı yapmaz)', async () => {
  const { input } = realInput();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => ({ ok: true, model: 'gpt-6.3-astra', report: astra.sanitizeReport({ verdict: { status: 'onay', confidence: 70, summary: 'onay' } }, input) }) };
  };
  const cache = astra.createCache({ indexedDB: null, storage: memoryStorage() });
  const first = await astra.analyze({ input, cache, fetchImpl });
  assert.equal(first.source, 'astra');
  assert.equal(calls, 1);
  const second = await astra.analyze({ input, cache, fetchImpl });
  assert.equal(second.source, 'cache-local');
  assert.equal(calls, 1, 'önbellek isabetinde ağ çağrısı yok');
});

test('v338: Supabase ikinci önbelleği yerel boşken kullanılır', async () => {
  const { input } = realInput();
  const key = astra.buildCacheKey(input);
  const stored = { entries: { [key]: { at: Date.now(), model: 'gpt-6.3-astra', report: { verdict: { status: 'onay', confidence: 60, summary: 'bulut' }, favoriteRisks: [], sleepers: [], coupon: {}, notes: [] } } } };
  const fetchImpl = async (url, init = {}) => {
    if (!init.method || init.method === 'GET') return { ok: true, status: 200, json: async () => ({ value: stored }) };
    return { ok: false, status: 503, json: async () => ({}) };
  };
  const cache = astra.createCache({ indexedDB: null, storage: memoryStorage() });
  const cloudCache = astra.createCloudCache({ fetchImpl });
  assert.ok(cloudCache);
  const result = await astra.analyze({ input, cache, cloudCache, fetchImpl: async () => { throw new Error('ağ yok'); } });
  assert.equal(result.source, 'cache-cloud');
  assert.equal(result.report.verdict.summary, 'bulut');
});

test('v338→v339: API yoksa/kota biterse/zaman aşımında YEREL UZMAN KOPYASI devralır', async () => {
  const { input } = realInput();
  const cases = [
    ['quota', async () => ({ ok: false, status: 429, json: async () => ({ ok: false, reason: 'quota' }) })],
    ['network', async () => { throw new Error('bağlantı yok'); }],
    ['timeout', () => new Promise((resolve) => setTimeout(() => resolve({ ok: false, status: 504, json: async () => ({}) }), 300))]
  ];
  for (const [label, fetchImpl] of cases) {
    const result = await astra.analyze({ input, cache: null, fetchImpl, timeoutMs: 30 });
    // v345.0: model yoksa akış DURMAZ; rapor yerel uzman kopyasından gelir (aynı şema).
    assert.equal(result.ok, true, `${label}: kesintisiz devir teslim`);
    assert.equal(result.source, 'local-core');
    assert.equal(result.degraded, true);
    assert.equal(result.report.engine, 'localAstraCore');
    assert.equal(result.report.deterministic, true);
    assert.ok(result.report.verdict.summary.length > 0, `${label}: dürüst deterministik özet`);
    assert.ok(Array.isArray(result.report.favoriteRisks));
  }
  // Zaman aşımı yarışı bittiğinde arkada bekleyen bir söz kalmamalı (Node 22 koşucusu
  // "Promise resolution is still pending" hatasıyla dosyayı düşürüyordu).
  await new Promise((resolve) => setTimeout(resolve, 340));
});

// ------------------------------------------------------------------ API ucu
function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
function openAiResponse(report, model = 'gpt-6.3-astra') {
  return { ok: true, status: 200, json: async () => ({ model, choices: [{ message: { content: JSON.stringify(report) } }], usage: { total_tokens: 120 } }) };
}

test('v338: 12 s dolunca panel deterministik yedeğe düşer, geç gelen başarılı cevap paneli tazeler', async () => {
  const orchestrator = astra;
  const { input } = realInput();
  const late = [];
  const fetchImpl = () => new Promise((resolve) => setTimeout(() => resolve({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, model: 'gpt-6.3-astra', report: { verdict: { status: 'onay', confidence: 66, summary: 'geç cevap' }, favoriteRisks: [], sleepers: [], coupon: {}, notes: [] } })
  }), 260));
  const first = await orchestrator.analyze({ input, fetchImpl, timeoutMs: 60, graceMs: 800, onLate: (value) => late.push(value) });
  // v345.0: yumuşak eşik dolunca panel BOŞ kalmaz — yerel uzman kopyası raporu hemen hazırdır.
  assert.equal(first.ok, true);
  assert.equal(first.source, 'local-core');
  assert.equal(first.reason, 'timeout');
  assert.equal(first.report.engine, 'localAstraCore');
  assert.ok(first.report, 'yerel uzman raporu hemen hazır');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(late.length, 1, 'geç cevap tek kez bildirilir');
  assert.equal(late[0].source, 'astra-late');
  assert.equal(late[0].report.verdict.summary, 'geç cevap');
});

test('v338: geç gelen HATALI cevap paneli tazelemez (sessiz yedek korunur)', async () => {
  const orchestrator = astra;
  const { input } = realInput();
  const late = [];
  const fetchImpl = () => new Promise((resolve) => setTimeout(() => resolve({
    ok: false, status: 500, json: async () => ({ ok: false, reason: 'provider_error' })
  }), 200));
  const first = await orchestrator.analyze({ input, fetchImpl, timeoutMs: 50, graceMs: 600, onLate: (value) => late.push(value) });
  assert.equal(first.reason, 'timeout');
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.deepEqual(late, [], 'başarısız geç cevap yok sayılır');
});

test('v338 API: OPENAI_API_KEY yokken 200 + ok:false (istemci deterministik yola devam eder)', async () => {
  const handler = api.createAstraOrchestratorHandler({ env: {}, fetchImpl: async () => { throw new Error('çağrılmamalı'); } });
  const res = mockRes();
  const { input } = realInput();
  await handler({ method: 'POST', headers: {}, body: { input } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.fallback, true);
  assert.equal(res.body.reason, 'no_api_key');
});

test('v338 API: ham bülten metni reddedilir (kota koruması)', async () => {
  const handler = api.createAstraOrchestratorHandler({ env: { OPENAI_API_KEY: 'k' }, fetchImpl: async () => { throw new Error('çağrılmamalı'); } });
  for (const body of [{ input: { bulletinText: 'UZUN BÜLTEN' } }, { rawText: 'x' }, { input: { meta: { nested: { programText: 'y' } } } }]) {
    const res = mockRes();
    await handler({ method: 'POST', headers: {}, body }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, 'raw_text_rejected');
  }
});

test('v338 API: başarılı çağrı raporu döndürür, aynı anahtar önbellekten gelir (ikinci istek yok)', async () => {
  const { input } = realInput();
  const leg = input.legs[0];
  const validNumber = leg.horses[0].n;
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls += 1;
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'gpt-6.3-astra');
    assert.equal(body.response_format.type, 'json_object');
    assert.ok(!/rawText|bulletinText/.test(String(init.body)));
    return openAiResponse({
      verdict: { status: 'dikkat', confidence: 64, summary: 'Favori ağır sıklette.' },
      favorite_risks: [
        { leg: 1, number: validNumber, severity: 'orta', risks: ['ağır sıklet'], note: 'kilo' },
        { leg: 1, number: 999, severity: 'yüksek', risks: ['uydurma'] }
      ],
      sleepers: [{ leg: 1, number: validNumber, confidence: 58, evidence: ['kilo avantajı'] }],
      coupon: { anchors: [{ leg: 1, number: validNumber }], core_races: [1], sleeper_moves: [], advice: ['çatıyı koru'] },
      notes: ['not']
    });
  };
  const handler = api.createAstraOrchestratorHandler({ env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  const res = mockRes();
  await handler({ method: 'POST', headers: {}, body: { input, cacheKey: 'anahtar-1' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.model, 'gpt-6.3-astra');
  assert.equal(res.body.report.favoriteRisks.length, 1, 'uydurma at sunucuda da atılır');
  assert.equal(res.body.report.verdict.status, 'dikkat');

  const cached = mockRes();
  await handler({ method: 'POST', headers: {}, body: { input, cacheKey: 'anahtar-1' } }, cached);
  assert.equal(cached.body.ok, true);
  assert.equal(cached.body.cached, true);
  assert.equal(calls, 1, 'aynı özet ikinci kez modele gitmez');
});

test('v338 API: model yoksa yedek modelle bir kez denenir', async () => {
  const { input } = realInput();
  const models = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    models.push(body.model);
    if (body.model === 'gpt-6.3-astra') {
      return { ok: false, status: 404, json: async () => ({ error: { code: 'model_not_found', message: 'The model does not exist' } }) };
    }
    return openAiResponse({ verdict: { status: 'onay', confidence: 55, summary: 'yedek model' }, favorite_risks: [], sleepers: [], coupon: {}, notes: [] }, body.model);
  };
  const handler = api.createAstraOrchestratorHandler({ env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  const res = mockRes();
  await handler({ method: 'POST', headers: {}, body: { input } }, res);
  // Deneme zinciri: tam gövde → AYNI model minimal gövde (parametre uyumluluğu) → yedek model.
  assert.deepEqual(models, ['gpt-6.3-astra', 'gpt-6.3-astra', 'gpt-4o-mini']);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.model, 'gpt-4o-mini');
  assert.equal(res.body.report.verdict.summary, 'yedek model');
});

test('v338 API: yeni model aileleri temperature/max_tokens/response_format reddederse minimal gövdeyle devam eder', async () => {
  const { input } = realInput();
  const bodies = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if ('temperature' in body || 'max_tokens' in body || 'response_format' in body) {
      return {
        ok: false, status: 400,
        json: async () => ({ error: { code: 'invalid_request_error', message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." } })
      };
    }
    return openAiResponse({ verdict: { status: 'onay', confidence: 70, summary: 'minimal gövde' }, favorite_risks: [], sleepers: [], coupon: {}, notes: [] }, body.model);
  };
  const handler = api.createAstraOrchestratorHandler({ env: { OPENAI_API_KEY: 'k', ASTRA_MODEL: 'yeni-model' }, fetchImpl });
  const res = mockRes();
  await handler({ method: 'POST', headers: {}, body: { input } }, res);
  assert.equal(bodies.length, 2, 'ilk istek reddedilir, ikincisi minimal gövdeyle gider');
  assert.deepEqual(Object.keys(bodies[1]).sort(), ['messages', 'model']);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.report.verdict.summary, 'minimal gövde');
});

test('v338 API: 429/geçersiz JSON/zaman aşımı sessiz yedeğe düşer', async () => {
  const { input } = realInput();
  const quotaHandler = api.createAstraOrchestratorHandler({
    env: { OPENAI_API_KEY: 'k' },
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ error: { code: 'insufficient_quota', message: 'quota' } }) })
  });
  const quotaRes = mockRes();
  await quotaHandler({ method: 'POST', headers: {}, body: { input } }, quotaRes);
  assert.equal(quotaRes.statusCode, 200);
  assert.equal(quotaRes.body.ok, false);
  assert.equal(quotaRes.body.reason, 'quota');

  const invalidHandler = api.createAstraOrchestratorHandler({
    env: { OPENAI_API_KEY: 'k' },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ model: 'x', choices: [{ message: { content: 'bu JSON değil' } }] }) })
  });
  const invalidRes = mockRes();
  await invalidHandler({ method: 'POST', headers: {}, body: { input } }, invalidRes);
  assert.equal(invalidRes.body.ok, false);
  assert.equal(invalidRes.body.reason, 'invalid_output');

  const slowHandler = api.createAstraOrchestratorHandler({
    env: { OPENAI_API_KEY: 'k', ASTRA_TIMEOUT_MS: '25' },
    fetchImpl: () => new Promise((resolve) => setTimeout(() => resolve({ ok: false, status: 504, json: async () => ({}) }), 300))
  });
  const slowRes = mockRes();
  await slowHandler({ method: 'POST', headers: {}, body: { input } }, slowRes);
  assert.equal(slowRes.statusCode, 200);
  assert.equal(slowRes.body.ok, false);
  assert.equal(slowRes.body.reason, 'timeout');
});

test('v338: sunucu yumuşak eşiği istemcinin 12 s yumuşak eşiğinden BÜYÜK (geç cevap dönebilir)', () => {
  const vercel = JSON.parse(read('vercel.json'));
  assert.ok(api.TIMEOUT_MS > astra.TIMEOUT_MS, `sunucu ${api.TIMEOUT_MS} > istemci ${astra.TIMEOUT_MS}`);
  const func = vercel.functions['api/astra-orchestrator.js'];
  assert.ok(func, 'astra fonksiyonu vercel.json içinde tanımlı');
  assert.ok(func.maxDuration * 1000 > api.TIMEOUT_MS, 'fonksiyon tavanı sunucu eşiğinden büyük');
  assert.ok(astra.GRACE_MS > astra.TIMEOUT_MS, 'sert tavan yumuşak eşikten büyük');
});

test('v338 API: yalnız POST kabul edilir ve gövde sınırı vardır', async () => {
  const handler = api.createAstraOrchestratorHandler({ env: {}, fetchImpl: async () => ({}) });
  const getRes = mockRes();
  await handler({ method: 'GET', headers: {} }, getRes);
  assert.equal(getRes.statusCode, 405);
  const bigRes = mockRes();
  await handler({ method: 'POST', headers: {}, body: { input: { legs: [{ horses: [{ name: 'a' }], pad: 'x'.repeat(api.MAX_BODY_BYTES) }] } } }, bigRes);
  assert.equal(bigRes.statusCode, 413);
});

test('v338 API: özet uzunluğu kota için kırpılır (at sayısı azaltılır)', () => {
  const horses = Array.from({ length: 8 }, (_, index) => ({ n: index + 1, name: `AT ${index}`, score: 60, share: 12, agf: 12, odds: 5, kg: 57, kgs: 20, hp: 40, form: '123456', jockey: 'A. JOKEY', flags: [], features: { market: 80, form: 60 } }));
  const input = { legs: Array.from({ length: 12 }, (_, index) => ({ leg: index + 1, race: index + 1, type: 'Handikap 15', distance: 1400, surface: 'Kum', fieldSize: 8, agfMass: 100, top2AgfShare: 40, horses })) };
  const payload = api.promptPayload(input);
  assert.ok(JSON.stringify(payload).length <= 24_000, 'prompt sınırı korunur');
  assert.ok(payload.legs.length >= 6, 'en az altı ayak korunur');
});

// ------------------------------------------------------------------ kablolama + sürüm
test('v338: panel, script sırası, ön önbellek ve sürüm hizası', () => {
  const html = read('index.html');
  const script = read('script.js');
  const worker = read('service-worker.js');
  assert.match(html, /id="astraPanelKurgu"/);
  assert.match(html, /id="astraPanelAnaliz"/);
  assert.match(html, /\.astra-card\{border:1px solid var\(--line\)/);
  const moduleIndex = html.indexOf('/lib/astra-orchestrator.js');
  const scriptIndex = html.indexOf('/script.js" defer');
  assert.ok(moduleIndex > 0 && moduleIndex < scriptIndex, 'Şef modülü script.js\'ten önce yüklenir');
  assert.match(worker, /"\.\/lib\/astra-orchestrator\.js"/, 'modül ön önbellekte');
  assert.match(script, /const APP_VERSION = "v349\.0";/);
  assert.match(html, /Sürüm v349\.0/);
  assert.match(worker, /const CACHE_NAME = "race-analysis-shell-v349\.0";/);
  assert.match(read('AGENTS.md'), /- Cache: `race-analysis-shell-v349\.0`/);
});

test('v338: Şef çağrısı render yolunu KİLİTLEMEZ ve kuponu değiştirmez', () => {
  const script = read('script.js');
  // Deterministik çıktı çizildikten sonra planlanır; await edilmez.
  const setTabIndex = script.indexOf('setTab("kurgu");');
  const scheduleIndex = script.indexOf('scheduleAstraRefresh(400);');
  assert.ok(setTabIndex > 0 && scheduleIndex > setTabIndex, 'Şef, analiz/kurgu çizildikten sonra planlanır');
  assert.match(script, /astraRefreshTimer = window\.setTimeout\(\(\) => \{/);
  assert.doesNotMatch(script, /await scheduleAstraRefresh/);
  assert.doesNotMatch(script, /await window\.RaceAstraOrchestrator/);
  // Kupon matematiği, puanlama ve birim fiyat dosyalarına hiç yazmaz.
  const astraBlock = script.slice(script.indexOf('v338.0 — BAŞ ORKESTRATÖR ŞEF'), script.indexOf('function renderKurguCoupons()'));
  assert.doesNotMatch(astraBlock, /buildCoupon\(/);
  assert.doesNotMatch(astraBlock, /planCoupon|planProtected|legsToPicks/);
  assert.doesNotMatch(astraBlock, /unitPrice\s*=/);
  assert.match(script, /astraResetPanels\(\);/);
  assert.match(script, /cloudCache: astraCloudCache\(\)/);
});

test('v338: istemci ucunun çağırdığı API yolları gerçek fonksiyonlara çözülür', () => {
  const moduleSource = read('lib/astra-orchestrator.js');
  const calls = [...moduleSource.matchAll(/['"`](\/api\/[a-z-]+)/g)].map((match) => match[1]);
  const vercel = JSON.parse(read('vercel.json'));
  const functions = new Set(fs.readdirSync(path.join(ROOT, 'api')).filter((file) => file.endsWith('.js')).map((file) => `/api/${file.replace(/\.js$/, '')}`));
  const rewrites = new Set((vercel.rewrites || []).map((rewrite) => String(rewrite.source).replace(/\/$/, '')));
  assert.ok(calls.length >= 2);
  for (const call of new Set(calls)) {
    assert.ok(functions.has(call) || rewrites.has(call), `${call} bir fonksiyona veya rewrite'a çözülmeli`);
  }
  assert.ok(vercel.functions['api/astra-orchestrator.js'], 'astra ucu vercel.json içinde tanımlı');
});

// ------------------------------------------------------------------ çekirdek değişmezliği
test('v338: ÇEKİRDEK HASH DEĞİŞMEDİ — baseline korunur, istisnalar onay defterinde', () => {
  const { verify } = require('../scripts/core-lock');
  const result = verify();
  assert.equal(result.ok, true, `değişen: ${result.changed.join(', ')} · onaysız: ${(result.unapproved || []).join(', ')}`);
  assert.equal(Object.keys(result.files).length, 25);
  // Dondurulmuş 20 dosyanın hash'i frozen-manifest ile de birebir olmalı.
  const frozen = JSON.parse(read('lib/frozen-manifest.json')).files;
  for (const [file, hash] of Object.entries(frozen)) {
    assert.equal(result.files[file], hash, `${file} frozen hash birebir`);
  }
  // BASELINE (Aşama 1) korunur; her sapma TAM hash'li bir onay kaydı taşır.
  const lock = JSON.parse(read('CORE_LOCK.json'));
  assert.equal(Object.keys(lock.baseline).length, 25);
  const drifted = Object.keys(lock.baseline).filter((file) => lock.baseline[file] !== lock.files[file]);
  for (const file of drifted) {
    const approval = (lock.approvals || []).find((entry) => entry.file === file && entry.sha256 === lock.files[file]);
    assert.ok(approval && approval.reason && approval.by && approval.date, `${file}: onay kaydı eksik`);
  }
  // Deterministik MOTOR çekirdeği (puanlama/parser/kupon/kolon/birim fiyat) SESSİZCE sapamaz:
  // her sapma TAM hash'li onay kaydı taşımak zorunda (v346'da matematik onarımı bu yolla onaylandı).
  const engineCore = ['scoring.js', 'parser.js', 'lib/coupon-protection.js', 'lib/column-allocation.js',
    'lib/coupon-optimizer.js', 'lib/pipeline.js', 'lib/chaos-legs.js', 'lib/ekuri.js', 'lib/unit-price.js'];
  for (const file of engineCore) {
    if (!drifted.includes(file)) continue;
    const approval = (lock.approvals || []).find((entry) => entry.file === file && entry.sha256 === lock.files[file]);
    assert.ok(approval && approval.reason && approval.by && approval.date,
      `motor çekirdeği onaysız değişmiş: ${file}`);
  }
});
