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

test('KONSEY: üyeler aynı paketi ayrı ayrı alır; biri düşünce öteki ve Yerel Beyin sürer', async () => {
  const seen = [];
  const ask = async (own, { settings }) => { seen.push(own); return settings.id === 'openai' ? { ok: false, reason: 'quota', spent: {} } : { ok: true, answer, model: 'gemini-3.8-flash', spent: {} }; };
  const result = await hybrid.interpret(packet, { env, ask });
  assert.deepEqual([result.ok, result.source, result.cloud], [true, 'local', 'ok']);
  assert.deepEqual(result.members.map(({ id, ok, reason }) => [id, ok, reason]), [['gemini', true, undefined], ['openai', false, 'quota']]);
  assert.ok(seen.every((own) => own === packet));
  assert.doesNotMatch(JSON.stringify(result), /gizli-[go]/);
  assert.equal((await hybrid.interpret(packet, { env, ask: async () => ({ ok: false, reason: 'quota', spent: {} }) })).cloud, 'quota');
});

test('YOKLAMA: gerçek cevap yoksa üye aktif sayılmaz', async () => {
  const run = (member, answerOf) => engine.probe(member, { fetchImpl: async () => answerOf() });
  assert.equal((await run(gemini, () => fromGemini({ ok: true }))).active, true);
  assert.equal((await run(openai, () => fromOpenai({ ok: true }))).active, true);
  const states = [[openai, noQuota, 'quota'], [gemini, () => fromGemini({ ok: false }), 'invalid_answer'], [gemini, () => { throw new Error('x'); }, 'network_error']];
  for (const [member, answerOf, reason] of states) { const result = await run(member, answerOf); assert.deepEqual([result.active, result.reason], [false, reason]); assert.doesNotMatch(JSON.stringify(result), /gizli-[go]/); }
});

test('DURUM UCU: oturumsuz okunur, önbelleği aşılamaz, anahtar ve hesap kimliği sızdırmaz', async () => {
  let probes = 0;
  let now = 0;
  const handler = createAiStrategistHandler({ env: { ...env, AI_STRATEGIST_UIDS: 'hesap-kimligi' }, clock: () => now, probe: async ({ id, label, model }) => { probes += 1; return { id, label, model, active: id === 'gemini', ...(id === 'openai' ? { reason: 'quota' } : {}) }; } });
  const call = async (url) => { const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(text) { this.body = text; } }; await handler({ method: 'GET', url, headers: {} }, res); return res; };
  const [first] = await Promise.all([call('/api/ai-strategist'), call('/api/ai-strategist')]);
  assert.equal(probes, 2, 'eşzamanlı istekler tek yoklamayı paylaşır');
  const body = JSON.parse(first.body);
  assert.deepEqual([body.accountsConfigured, body.members.map((member) => member.active)], [true, [true, false]]);
  assert.doesNotMatch(first.body, /gizli-[go]|hesap-kimligi/);
  assert.match(first.headers['Cache-Control'], /s-maxage=300/);
  assert.equal((await call('/api/ai-strategist?x=1')).statusCode, 400);
  now = 299_000; await call('/api/ai-strategist'); assert.equal(probes, 2);
  now = 301_000; await call('/api/ai-strategist'); assert.equal(probes, 4);
});
