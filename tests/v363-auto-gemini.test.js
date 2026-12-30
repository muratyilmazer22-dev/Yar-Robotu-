// v363.0 — Gemini'nin kendiliğinden sorulması: aynı bülten ikinci istek harcamaz, biten kota sessizce Yerel Beyin'e bırakır.
const test = require('node:test');
const assert = require('node:assert/strict');
const packets = require('../ai-strategist/packet');
const brain = require('../ai-strategist/local-brain');
const { createAiStrategistHandler } = require('../api/ai-strategist');

const legOf = (distance, extra = {}) => packets.clean({ leg: { surface: 'KUM', distance, type: 'Handikap' }, horses: Array.from({ length: 8 }, (_, index) => ({ number: index + 11, rank: index + 1, score: 70 - 4 * index, agf: 24 - 2.5 * index, agfRank: index + 1, weight: 57, ...extra })) });
const answerOf = (packet) => ({ ok: true, answer: brain.interpret(packet, { weights: { market: 1 } }).answer });
const card = [legOf(1400), legOf(1600)];

function setup(askLeg = answerOf) {
  const rows = new Map();
  const box = { asked: [], now: Date.parse('2026-12-30T12:00:00Z'), rows, askLeg };
  const store = { get: async (key) => (rows.has(key) ? { value: rows.get(key) } : null), put: async (entries) => { for (const { key, value } of entries) rows.set(key, structuredClone(value)); } };
  const ask = async (list) => { box.asked.push(list.length); const legs = list.map(box.askLeg); const ok = legs.some((leg) => leg.ok); return { ok, ...(ok ? {} : { reason: legs[0].reason }), model: 'gemini-3.8-flash', legs, spent: {} }; };
  const make = () => createAiStrategistHandler({ env: { GEMINI_API_KEY: 'k', AI_STRATEGIST_UIDS: 'ben' }, store, ask, clock: () => box.now, verify: async (token) => token, probe: async ({ id, label, model }) => ({ id, label, model, active: true }) });
  box.post = async (body, { uid = 'ben', handler = make() } = {}) => { const res = { setHeader() {}, end(text) { this.body = text; } }; await handler({ method: 'POST', headers: { authorization: `Bearer ${uid}` }, body }, res); return JSON.parse(res.body); };
  box.make = make;
  return box;
}

test('ÖNBELLEK: aynı bülten, sayfa yenilenip işaretler değişse de yeniden sorulmaz; AGF değişince sorulur', async () => {
  const box = setup();
  assert.equal((await box.post({ packets: card, auto: true })).cloud, 'ok');
  const again = await box.post({ packets: card, auto: true });
  assert.ok(again.legs.every((leg) => leg.members[0].saved));
  const reloaded = [1400, 1600].map((distance) => legOf(distance, { agfMove: 0, signals: [{ id: 'trip_jockey' }], runs: [{ daysAgo: 20 }] }));
  assert.notDeepEqual(reloaded[0].horses[0], card[0].horses[0]);
  assert.ok((await box.post({ packets: reloaded, auto: true })).legs.every((leg) => leg.members[0].ok));
  assert.deepEqual(box.asked, [2]);
  await box.post({ packets: [legOf(1400, { agf: 12 }), card[1]], auto: true });
  assert.deepEqual(box.asked, [2, 1], 'yalnız değişen ayak gider');
});

test('KOTA: 429 günü kapanır; otomatik soru Gemini\'ye gitmez, hata yerine yerel cevap gelir, yeni günde sürer', async () => {
  const box = setup(() => ({ ok: false, reason: 'quota' }));
  for (let turn = 0; turn < 3; turn += 1) {
    const result = await box.post({ packets: card, auto: true });
    assert.deepEqual([result.ok, result.cloud, result.legs.map((leg) => leg.source).join(), result.members[0].reason], [true, 'quota', 'local,local', 'quota']);
  }
  assert.deepEqual(box.asked, [2], 'kota bitince yeni sunucu örneği de sormaz');
  box.askLeg = answerOf;
  assert.equal((await box.post({ packets: card })).cloud, 'ok', 'elle soru her zaman dener');
  box.now += 24 * 3_600_000;
  assert.equal((await box.post({ packets: [legOf(1900)], auto: true })).cloud, 'ok');
});

test('İSRAF: cevabı geçersiz ya da süresi dolan ayak otomatik yeniden sorulmaz, elle sorulur; ağ hatası yeniden denenir', async () => {
  for (const [reason, again] of [['invalid_answer', 1], ['timeout', 1], ['network_error', 2]]) {
    const box = setup((packet) => (packet.leg.distance === 1600 ? { ok: false, reason } : answerOf(packet)));
    await box.post({ packets: card, auto: true });
    const second = await box.post({ packets: card, auto: true });
    assert.deepEqual([box.asked.length, second.legs[1].members[0].reason], [again, reason]);
    box.askLeg = answerOf;
    assert.equal((await box.post({ packets: card })).legs[1].members[0].ok, true);
  }
});

test('YETKİ VE SAATLİK SINIR: izinsiz hesap istek attırmaz; kayıtlı cevap sınırdan sayılmaz', async () => {
  const box = setup();
  assert.equal((await box.post({ packets: card, auto: true }, { uid: 'baskasi' })).cloud, 'not_allowed');
  assert.deepEqual(box.asked, []);
  const handler = box.make();
  for (let turn = 0; turn < 10; turn += 1) await box.post({ packets: card, auto: true }, { handler });
  for (let turn = 0; turn < 5; turn += 1) assert.equal((await box.post({ packets: [legOf(1000 + turn)], auto: true }, { handler })).cloud, 'ok');
  const over = await box.post({ packets: [legOf(3000)], auto: true }, { handler });
  assert.deepEqual([over.cloud, over.legs[0].source, box.asked.length], ['hourly_limit', 'local', 6]);
});
