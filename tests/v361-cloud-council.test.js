// v361.1 — Bulut konsey üyeleri: Gemini + OpenAI. İstek biçimi, bağımsız cevap, oybirliği, yoklama ve sızıntı denetimi.
const test = require('node:test');
const assert = require('node:assert/strict');
const packets = require('../ai-strategist/packet');
const brain = require('../ai-strategist/local-brain');
const engine = require('../ai-strategist/engine');
const hybrid = require('../ai-strategist/hybrid');
const { SCHEMA } = require('../ai-strategist/doctrine');
const { createAiStrategistHandler } = require('../api/ai-strategist');

const packet = packets.clean({ leg: { surface: 'KUM', distance: 1400, type: 'Handikap' }, horses: Array.from({ length: 8 }, (_, index) => ({ number: index + 11, rank: index + 1, score: 70 - 4 * index, agf: 24 - 2.5 * index, agfRank: index + 1, weight: 57 })) });
const { answer } = brain.interpret(packet, { weights: { market: 1 } });
const keys = { GEMINI_API_KEY: 'gizli-g', OPENAI_API_KEY: 'gizli-o' };
const env = { ...keys, AI_STRATEGIST_OPENAI_MODEL: 'gpt-6.3-astra' };
const [gemini, openai] = engine.members(env);
const reply = (status, body) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
const fromGemini = (value) => reply(200, { modelVersion: 'gemini-3.8-flash', candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'düşünce', thought: true }, { text: JSON.stringify(value) }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 100 } });
const fromOpenai = (value, extra = {}) => reply(200, { model: 'gpt-6.3-astra-2026-12-11', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) }, ...extra }], usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 500 } } });
const noQuota = () => reply(429, { error: { code: 'insufficient_quota', type: 'insufficient_quota', message: 'You exceeded your current quota' } });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('ÜYELER: Gemini 3.8 Flash ve OpenAI ayrı üyedir; anahtarı olmayan üye yoktur', () => {
  assert.deepEqual([gemini.id, gemini.model, openai.id, openai.model], ['gemini', 'gemini-3.8-flash', 'openai', 'gpt-6.3-astra']);
  assert.deepEqual(engine.members(keys).map((member) => member.id), ['gemini'], 'OpenAI model adı yazılmadıkça kapalıdır');
  assert.equal(engine.members({ ...env, AI_STRATEGIST_MODEL: 'gemini-3-flash-preview' })[0].model, 'gemini-3.8-flash', 'kör test ayarı canlı üyeyi değiştirmez');
  assert.equal(engine.members({ ...env, AI_STRATEGIST_OPENAI_MODEL: 'gpt-x' })[1].model, 'gpt-x');
  assert.equal(engine.members({ ...env, ANTHROPIC_API_KEY: 'a' }).length, 2, 'istenmeyen üçüncü ücretli üye eklenmez');
  assert.deepEqual(engine.members({ ANTHROPIC_API_KEY: 'a' }).map((member) => member.id), ['anthropic']);
  assert.deepEqual(engine.members({}), []);
  assert.deepEqual([engine.config({ OPENAI_API_KEY: 'o', AI_STRATEGIST_MODEL: 'gpt-6.3-astra' }).provider, engine.config(env).provider], ['openai', 'gemini']);
});

test('İSTEK: doğru adres, model ve şema; anahtar yalnız başlıkta, internet aracı yok', async () => {
  const sent = [];
  const ask = (settings, answers) => engine.askLeg(packet, { settings, sleep: async () => {}, fetchImpl: async (url, init) => { sent.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return answers.shift(); } });
  const first = await ask(gemini, [fromGemini(answer)]);
  const second = await ask(openai, [fromOpenai(answer)]);
  assert.deepEqual([first.ok, second.ok], [true, true]);
  close(first.spent.usd, (1000 * 1.5 + 200 * 7.5) / 1e6);
  close(second.spent.usd, (500 * 8 + 500 * 0.4 + 100 * 40) / 1e6);
  assert.match(sent[0].url, /\/models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(sent[0].headers['x-goog-api-key'], 'gizli-g');
  assert.deepEqual(sent[0].body.generationConfig.thinkingConfig, { thinkingLevel: 'MEDIUM' });
  assert.equal(sent[1].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(sent[1].headers.authorization, 'Bearer gizli-o');
  assert.deepEqual([sent[1].body.model, sent[1].body.reasoning_effort, sent[1].body.response_format.json_schema.strict], ['gpt-6.3-astra', 'medium', true]);
  assert.deepEqual(sent[1].body.response_format.json_schema.schema, SCHEMA);
  for (const { url, body } of sent) { assert.doesNotMatch(url + JSON.stringify(body), /gizli-[go]/); assert.equal('tools' in body, false); }
});

test('HATALAR: biten kota yeniden denenmez, hız sınırı denenir, reddedilen ve uydurma cevap oy olmaz', async () => {
  const run = async (settings, answers) => { let calls = 0; const result = await engine.askLeg(packet, { settings, sleep: async () => {}, fetchImpl: async () => { calls += 1; return answers[Math.min(calls, answers.length) - 1](); } }); return [result.reason || 'ok', calls]; };
  assert.deepEqual(await run(openai, [noQuota]), ['quota', 1]);
  assert.deepEqual(await run(gemini, [() => reply(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'quota' } }), () => fromGemini(answer)]), ['ok', 2]);
  assert.deepEqual(await run(gemini, [() => reply(400, { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid.' } })]), ['auth_error', 1]);
  assert.deepEqual(await run(openai, [() => reply(404, { error: { code: 'model_not_found' } })]), ['model_not_found', 1]);
  assert.deepEqual(await run(openai, [() => fromOpenai(answer, { message: { refusal: 'hayır', content: null } })]), ['refusal', 1]);
  assert.deepEqual(await run(openai, [() => fromOpenai({ ...answer, triple: [11, 12, 99] })]), ['invalid_answer', 3]);
});

const memoryStore = () => { const rows = new Map(); return { rows, get: async (key) => (rows.has(key) ? { value: rows.get(key) } : null), put: async (entries) => { for (const { key, value } of entries) rows.set(key, structuredClone(value)); } }; };
const other = { ...packet, leg: { ...packet.leg, distance: 1600 } };

test('KART: bütün ayaklar tek istekte; eksik, yinelenen ve uydurma ayak oy olmaz', async () => {
  const sent = [];
  const ask = (legs) => engine.askCard([packet, other, packet, other], { settings: gemini, fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); return fromGemini({ legs }); } });
  const result = await ask([{ id: 1, answer }, { id: 2, answer: { ...answer, triple: [11, 12, 99] } }, { id: 3, answer }, { id: 3, answer }]);
  assert.deepEqual([sent.length, result.ok, result.legs.map((leg) => leg.ok)], [1, true, [true, false, false, false]]);
  assert.match(sent[0].systemInstruction.parts[0].text, /ötekilerden bağımsız/);
  assert.equal((await ask([])).reason, 'invalid_answer');
  const daily = [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }];
  const full = await engine.askCard([packet], { settings: gemini, fetchImpl: async () => reply(429, daily) });
  assert.deepEqual([full.ok, full.reason, full.legs[0].reason], [false, 'quota', 'quota']);
});

test('KALICI HAFIZA: cevap gerekçesiyle saklanır, aynı ayak bir daha sorulmaz; hafıza çökse de cevap verilir', async () => {
  const store = memoryStore();
  const asked = [];
  const ask = async (packets) => { asked.push(packets.length); return { ok: true, model: 'gemini-3.8-flash', legs: packets.map(() => ({ ok: true, answer })), spent: {} }; };
  const members = [gemini];
  await hybrid.interpretCard([packet], { members, ask, store });
  const second = await hybrid.interpretCard([packet, other], { members, ask, store });
  await hybrid.interpretCard([packet, other], { members, ask, store });
  assert.deepEqual(asked, [1, 1], 'üçüncü soru hiç istek harcamaz');
  assert.deepEqual(second.legs.map((leg) => Boolean(leg.members[0].saved)), [true, false]);
  assert.ok([...store.rows.keys()].every((key) => /^shared:gemini(-ayni)?:[0-9a-f]{24}$/.test(key)));
  const [key, value] = [...store.rows][0];
  assert.match(key, /^shared:gemini:[0-9a-f]{24}$/);
  assert.deepEqual([value.answer, value.packet], [answer, packet]);
  const broken = { get: async () => { throw new Error('x'); }, put: async () => { throw new Error('x'); } };
  assert.equal((await hybrid.interpretCard([packet], { members, ask, store: broken })).cloud, 'ok');
});

test('KONSEY: bir üye düşünce öteki ve Yerel Beyin sürer', async () => {
  const ask = async (packets, { settings }) => (settings.id === 'openai' ? { ok: false, reason: 'quota', legs: packets.map(() => ({ ok: false, reason: 'quota' })), spent: {} } : { ok: true, model: 'gemini-3.8-flash', legs: packets.map(() => ({ ok: true, answer })), spent: {} });
  const result = await hybrid.interpretCard([packet], { env, ask });
  assert.deepEqual([result.cloud, result.legs[0].source], ['ok', 'local']);
  assert.deepEqual(result.members.map(({ id, ok, reason }) => [id, ok, reason]), [['gemini', true, undefined], ['openai', false, 'quota']]);
  assert.doesNotMatch(JSON.stringify(result), /gizli-[go]/);
});

test('YOKLAMA: gerçek cevap yoksa üye aktif sayılmaz', async () => {
  const run = (member, answerOf) => engine.probe(member, { fetchImpl: async () => answerOf() });
  assert.equal((await run(gemini, () => fromGemini({ ok: true }))).active, true);
  assert.equal((await run(openai, () => fromOpenai({ ok: true }))).active, true);
  const states = [[openai, noQuota, 'quota'], [gemini, () => fromGemini({ ok: false }), 'invalid_answer'], [gemini, () => { throw new Error('x'); }, 'network_error']];
  for (const [member, answerOf, reason] of states) { const result = await run(member, answerOf); assert.deepEqual([result.active, result.reason], [false, reason]); assert.doesNotMatch(JSON.stringify(result), /gizli-[go]/); }
});

test('DURUM UCU: oturumsuz okunur, yoklama günde birkaç isteği geçmez, anahtar ve hesap kimliği sızdırmaz', async () => {
  let probes = 0;
  let now = Date.parse('2026-12-30T00:00:00Z');
  const store = memoryStore();
  const handlerOf = () => createAiStrategistHandler({ env: { ...keys, AI_STRATEGIST_UIDS: 'hesap-kimligi' }, store, clock: () => now, verify: async () => 'hesap-kimligi', ask: async (packets) => ({ ok: false, reason: 'quota', model: 'gemini-3.8-flash', legs: packets.map(() => ({ ok: false, reason: 'quota' })) }), probe: async ({ id, label, model }) => { probes += 1; return { id, label, model, active: true }; } });
  const call = async (handler, method = 'GET', body = null) => { const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(text) { this.body = text; } }; await handler({ method, url: '/api/ai-strategist?x=1', headers: { authorization: 'Bearer t' }, body }, res); return JSON.parse(res.body); };
  const first = handlerOf();
  const [body] = await Promise.all([call(first), call(first)]);
  assert.deepEqual([body.accountsConfigured, body.members.length, body.members[0].active, probes], [true, 1, true, 1]);
  assert.doesNotMatch(JSON.stringify(body), /gizli-[go]|hesap-kimligi/);
  now += 23 * 3_600_000;
  await call(handlerOf());
  assert.equal(probes, 1, 'yeni sunucu örneği de kayıtlı durumu okur');
  await call(first, 'POST', { packets: [packet] });
  const after = await call(handlerOf());
  assert.deepEqual([after.members[0].active, after.members[0].reason, probes], [false, 'quota', 1], 'gerçek sorunun sonucu durumu günceller');
  now += 8 * 3_600_000;
  assert.equal((await call(handlerOf())).members[0].reason, 'quota', 'kota Pasifik gece yarısına kadar kapalıdır');
  now += 2 * 3_600_000;
  assert.equal((await call(handlerOf())).members[0].active, true);
  assert.equal(probes, 2);
});
