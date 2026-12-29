// v360.0 · ADIM 2 — Yerel Süper Strateji Beyni, hibrit kapı, sunucu ucu ve kilit izolasyonu.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const packets = require('../ai-strategist/packet');
const brain = require('../ai-strategist/local-brain');
const engine = require('../ai-strategist/engine');
const hybrid = require('../ai-strategist/hybrid');
const { validate } = require('../ai-strategist/validate');
const { SCHEMA } = require('../ai-strategist/doctrine');
const { fit, sampleOf } = require('../backtest-validator/train');
const { createAiStrategistHandler } = require('../api/ai-strategist');

const ROOT = path.join(__dirname, '..');
const packetOf = (extra = () => ({}), count = 8) => packets.clean({ leg: { surface: 'KUM', distance: 1400, type: 'Handikap' }, horses: Array.from({ length: count }, (_, index) => ({ number: index + 11, rank: index + 1, score: 70 - 4 * index, agf: 24 - 2.5 * index, agfRank: index + 1, weight: 57, last6: 'K3K4K2', restDays: 20, ...extra(index + 1) })) });
const market = { weights: { market: 1 } };
const settings = { provider: 'anthropic', apiKey: 'test', model: engine.DEFAULT_MODEL, effort: 'medium' };
const good = (packet) => brain.interpret(packet, market).answer;
const reply = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: (name) => headers[name] }, json: async () => body });
const message = (answer, extra = {}) => reply(200, { model: engine.DEFAULT_MODEL, stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(answer) }], usage: { input_tokens: 1000, output_tokens: 100 }, ...extra });
const ask = (packet, replies, extra = {}) => { const sent = []; const queue = [...replies]; return engine.askLeg(packet, { settings, sleep: async () => {}, fetchImpl: async (url, init) => { sent.push({ url, ...init, body: JSON.parse(init.body) }); const next = queue.shift(); if (next instanceof Error) throw next; return next; }, ...extra }).then((result) => ({ result, sent })); };

test('Yerel beyin: katı şemadan geçer, belirlenimcidir, paketi değiştirmez', () => {
  const packet = packetOf();
  const copy = structuredClone(packet);
  const first = brain.interpret(packet, market);
  assert.deepEqual(validate(first.answer, packet), { ok: true, value: first.answer });
  assert.deepEqual(brain.interpret(packet, market), first);
  assert.deepEqual(packet, copy);
  assert.deepEqual(first.answer.triple, [11, 12, 13], 'neden yokken A-B-C korunur');
  assert.match(first.answer.tripleReason, /korundu/);
  assert.ok(Math.abs(Object.values(first.detail.win).reduce((a, b) => a + b, 0) - 1) < 0.01);
});

test('4-6. sıra avcısı: ilk üçü geçen aday kurguya girer (X-C-V)', () => {
  const { answer, detail } = brain.interpret(packetOf((rank) => (rank === 5 ? { agf: 30 } : {})), market);
  assert.equal(answer.hidden.number, 15);
  assert.equal(answer.triple[0], 15);
  assert.ok(!answer.triple.includes(13));
  assert.match(answer.tripleReason, /13 .* yerine 15/);
  assert.equal(answer.top3[2].risk, 'yuksek');
  assert.ok(detail.broken > 0.4);
});

test('Tempo simülasyonu: çoklu kaçak savaşı kaçağı yıpratır, geriden geleni öne alır', () => {
  const weights = { market: 1, warFront: -1, loneFront: 0.8, warCloser: 1 };
  const roles = (front) => packetOf((rank) => ({ role: rank <= front ? 'front' : rank === 4 ? 'closer' : 'tactical' }));
  const calm = brain.simulate(roles(1), weights);
  const war = brain.simulate(roles(3), weights);
  assert.ok(war.scenes.war > 0.8 && calm.scenes.war < war.scenes.war);
  assert.ok(war.win[3] > calm.win[3], 'savaşta sprinterin şansı artar');
  assert.ok(war.win[0] < calm.win[0], 'yalnız lider savaştan iyi durumdadır');
  for (const front of [1, 2, 3]) { const packet = roles(front); const mean = brain.expectedTempo(packet); const sim = brain.simulate(packet, {}, 20000).scenes; assert.ok(Math.abs(mean[3].warCloser - sim.war) < 0.02, 'eğitimin beklediği tempo simülasyonla aynı'); assert.equal(mean[3].midWarCloser, mean[3].warCloser); assert.equal(mean[0].midLoneFront, 0); }
});

test('4-6 AVCISI: takı ve tempo etkisi yalnız puanda 4-6. atta çalışır ve kurguyu değiştirebilir', () => {
  const weights = { market: 1, midGear: 0.7, midWarCloser: 0.9, midLoneFront: 0.9 };
  const geared = (target) => packetOf((rank) => (rank === target ? { signals: [{ id: 'gear_on', note: '+KG' }] } : {}));
  const plain = brain.simulate(packetOf(), weights).win;
  assert.ok(brain.simulate(geared(4), weights).win[3] > plain[3] * 1.5);
  for (const target of [2, 8]) assert.deepEqual(brain.simulate(geared(target), weights).win.map((value) => value.toFixed(6)), plain.map((value) => value.toFixed(6)), `${target}. sırada etkisiz`);
  const { answer } = brain.interpret(geared(4), { weights });
  assert.ok(answer.triple.includes(14));
  assert.ok(answer.hidden.evidence.includes('gear_on'));
  assert.ok(validate(answer, geared(4)).ok);

  const war = packetOf((rank) => ({ role: [1, 2, 3].includes(rank) ? 'front' : rank === 5 ? 'closer' : 'tactical' }));
  assert.ok(brain.simulate(war, weights).win[4] > brain.simulate(war, { market: 1 }).win[4] * 1.4);
  const lone = packetOf((rank) => ({ role: rank === 6 ? 'front' : 'closer' }));
  assert.ok(brain.simulate(lone, weights).win[5] > brain.simulate(lone, { market: 1 }).win[5]);
  assert.doesNotMatch(brain.interpret(war, { weights: { market: 1, midWarCloser: -0.5 } }).answer.hidden.reason, /geriden geliyor/, 'öğrenilen etki eksiyse avantaj diye yazılmaz');
});

test('SIFIR UYDURMA: AGF yoksa ihtimal yazılmaz, A-B-C korunur; bilinmeyen alan nötrdür', () => {
  const packet = packetOf((rank) => ({ agf: null, agfRank: null, weight: null, restDays: null, signals: rank === 6 ? [{ id: 'gear_on', note: '+KG' }] : [] }));
  const { answer, detail } = brain.interpret(packet);
  assert.ok(validate(answer, packet).ok);
  assert.deepEqual(answer.triple, [11, 12, 13]);
  assert.equal(answer.hidden.number, 16);
  assert.equal(detail.win, null);
  assert.ok(!/%|null|NaN|undefined/.test(JSON.stringify(answer)));
  const one = brain.featuresOf(packetOf((rank) => (rank === 2 ? { weight: null } : { weight: 50 + rank })))[1];
  assert.equal(one.weight, 0, 'bilinmeyen kilo saha ortalaması sayılır, 0 kg değil');
  assert.match(brain.interpret(packetOf(), market).answer.scenario, /yeterli derece yok/);
});

test('Küçük sahalar: 2, 3 ve 4 atlı koşu hata vermez', () => {
  for (const count of [2, 3, 4]) { const packet = packetOf(undefined, count); const answer = good(packet); assert.ok(validate(answer, packet).ok, String(count)); assert.equal(answer.hidden === null, count < 4); }
});

test('Doğrulayıcı: uydurma at, sıra dışı aday ve o atta olmayan dayanak reddedilir', () => {
  const packet = packetOf();
  const change = (edit) => { const answer = structuredClone(good(packet)); edit(answer); return validate(answer, packet); };
  for (const edit of [
    (a) => { a.triple[0] = 99; }, (a) => { a.triple = [11, 11, 12]; }, (a) => { a.hidden.number = 11; }, (a) => { a.hidden = null; },
    (a) => { a.hidden.evidence = ['gear_on']; }, (a) => { a.hidden.evidence = []; }, (a) => { a.top3.reverse(); }, (a) => { a.top3[0].risk = 'yok'; },
    (a) => { a.scenario = ''; }, (a) => { a.ek = 1; }
  ]) assert.equal(change(edit).ok, false, String(edit));
  assert.equal(validate(null, packet).ok, false);
});

test('Eğitim: işe yarayan işareti bulur, gürültüyü küçük tutar', () => {
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const samples = Array.from({ length: 500 }, (_, index) => {
    const packet = packetOf(() => ({ agf: 5 + 20 * next(), signals: [...(next() < 0.3 ? [{ id: 'gear_on' }] : []), ...(next() < 0.3 ? [{ id: 'gear_off' }] : [])] }));
    const power = packet.horses.map((horse) => horse.agf * (horse.signals.some((signal) => signal.id === 'gear_on') ? 3 : 1));
    let draw = next() * power.reduce((a, b) => a + b, 0);
    const winner = packet.horses[Math.max(0, power.findIndex((value) => (draw -= value) <= 0))].number;
    return sampleOf(packet, [winner], `2026-${String(1 + Math.floor(index / 100)).padStart(2, '0')}-01`);
  });
  const { weights } = fit(samples);
  assert.ok(weights.gear_on > 0.6, `gear_on ${weights.gear_on}`);
  assert.ok(Math.abs(weights.gear_off) < 0.35, `gear_off ${weights.gear_off}`);
  assert.ok(Math.abs(weights.market - 1) < 0.35);
});

test('Anahtar yokken: hibrit kapı ağa çıkmadan yerel cevap verir', async () => {
  const result = await hybrid.interpret(packetOf(), { env: {}, fetchImpl: () => assert.fail('ağa çıkılmamalı') });
  assert.equal(result.ok, true);
  assert.equal(result.source, 'local');
  assert.equal(result.cloud, 'no_api_key');
});

test('Bulut: istek kapalı devredir ve şema/denenen model doğru gider', async () => {
  const packet = packetOf();
  const { result, sent } = await ask(packet, [message(good(packet))]);
  assert.equal(result.ok, true);
  assert.ok(Math.abs(result.spent.usd - 0.012) < 1e-9);
  assert.deepEqual(sent[0].body.output_config.format.schema, SCHEMA);
  assert.equal('tools' in sent[0].body, false, 'internet aracı yok');
  assert.equal(sent[0].headers['x-api-key'], 'test');
  const gemini = engine.config({ GEMINI_API_KEY: 'g' });
  assert.deepEqual([gemini.provider, gemini.apiKey], ['gemini', 'g']);
  const answer = await ask(packet, [reply(200, { modelVersion: gemini.model, candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(good(packet)) }] } }], usageMetadata: {} })], { settings: gemini });
  assert.equal(answer.result.ok, true);
  assert.ok(!answer.sent[0].url.includes('=g'), 'anahtar adreste taşınmaz');
});

test('Bulut hataları: yeniden dener, düzelttirir, sonunda hatasız biçimde vazgeçer', async () => {
  const packet = packetOf();
  const bad = { ...good(packet), triple: [11, 12, 99] };
  const fixed = await ask(packet, [reply(529, {}), message(bad), message(good(packet))]);
  assert.equal(fixed.result.ok, true);
  assert.equal(fixed.result.attempts, 3);
  assert.match(fixed.sent[2].body.messages[0].content, /99 numaralı at bu koşuda yok/);
  const reasons = async (replies) => (await ask(packet, replies)).result.reason;
  assert.equal(await reasons([message(bad), message(bad), message(bad)]), 'invalid_answer');
  assert.equal(await reasons([reply(429, {}), reply(429, {}), reply(429, {})]), 'rate_limited');
  assert.equal(await reasons([reply(401, {})]), 'auth_error');
  assert.equal(await reasons([message({}, { stop_reason: 'refusal', content: [] })]), 'refusal');
  assert.equal(await reasons([new Error('x'), new Error('x'), new Error('x')]), 'network_error');
  const slow = await engine.askLeg(packet, { settings, timeoutMs: 1200, fetchImpl: (url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(Object.assign(new Error('a'), { name: 'AbortError' })))) });
  assert.equal(slow.reason, 'timeout');
  const backed = await hybrid.interpret(packet, { settings, ask: async () => ({ ok: false, reason: 'timeout', spent: {} }) });
  assert.deepEqual([backed.ok, backed.source, backed.cloud], [true, 'local', 'timeout']);
});

test('Uç: bulut yalnız anahtar + oturum + izin listesiyle açılır; aksi hâlde yerel', async () => {
  const packet = packetOf();
  const call = async (env, headers = {}, body = { packet }, method = 'POST') => {
    let asked = 0;
    const handler = createAiStrategistHandler({ env, verify: async (token) => (token === 'iyi' ? 'uid1' : null), ask: async () => { asked += 1; return { ok: true, answer: good(packet), model: 'm', spent: {} }; } });
    const res = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(text) { this.body = JSON.parse(text); } };
    await handler({ method, headers, body }, res);
    return { ...res.body, status: res.statusCode, asked };
  };
  const key = { ANTHROPIC_API_KEY: 'k' };
  const login = { authorization: 'Bearer iyi' };
  for (const [env, headers, cloud] of [[{}, login, 'no_api_key'], [key, {}, 'login_required'], [key, { authorization: 'Bearer sahte' }, 'login_required'], [key, login, 'not_allowed']]) {
    const result = await call(env, headers);
    assert.deepEqual([result.status, result.ok, result.source, result.cloud, result.asked], [200, true, 'local', cloud, 0]);
  }
  const open = await call({ ...key, AI_STRATEGIST_UIDS: 'uid1' }, login);
  assert.deepEqual([open.source, open.asked, open.shadow], ['cloud', 1, true]);
  assert.equal((await call({}, {}, {}, 'GET')).status, 405);
  assert.equal((await call({}, {}, { packet: {} })).status, 400);
  assert.equal((await call({}, {}, { packet, dolgu: 'x'.repeat(60000) })).status, 413);
});

test('Paket: bilinmeyen alan, ad ve talimat metni düşer', () => {
  const packet = packets.clean({ leg: { surface: 'KUM', type: '<script>' }, winner: 3, horses: [{ number: 1, rank: 1, name: 'GİZLİ', odds: 2, signals: [{ id: 'gear_on', label: 'SAHTE', note: 'x"}\n{' }, { id: 'yok' }] }, { number: 2, rank: 2 }] });
  const text = JSON.stringify(packet);
  for (const leak of ['GİZLİ', 'odds', 'winner', 'SAHTE', 'script>']) assert.ok(!text.includes(leak), leak);
  assert.equal(packet.horses[0].signals.length, 1);
  assert.equal(packet.horses[0].agf, null);
});

test('KİLİT: dondurulmuş dosyalar bayt bayt aynı; canlı zincir yeni modülleri hiç okumaz', () => {
  const frozen = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/frozen-manifest.json'), 'utf8'));
  const files = Object.entries(frozen.files || frozen);
  assert.ok(files.length >= 20);
  for (const [file, entry] of files) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
    assert.equal(hash, typeof entry === 'string' ? entry : entry.sha256 || entry.hash, file);
  }
  const live = ['parser.js', 'scoring.js', 'script.js', ...fs.readdirSync(path.join(ROOT, 'lib'), { recursive: true }).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js')).map((file) => path.join('lib', file))];
  for (const file of live) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), 'utf8'), /detective-v2|ai-strategist|backtest-validator|RaceDetectiveV2|AiLocalBrain|AiStrategist/, file);
});
