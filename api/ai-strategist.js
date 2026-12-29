// AI YARIŞ BEYNİ UCU (/api/ai-strategist) — GÖLGE. İstek başına bir ayak yorumlar; puan, sıra ve kupon
// üretmez, veritabanına yazmaz. Her durumda Yerel Beyin cevap verir; bulut modeli ek bir katmandır.
// Bulut çağrısı hesap sahibine para harcatır, bu yüzden varsayılan KAPALIDIR ve üç şart ister:
//   1) ANTHROPIC_API_KEY ya da GEMINI_API_KEY  2) Firebase oturumu  3) hesabın AI_STRATEGIST_UIDS listesinde olması
// Şart eksikse cevap yereldir ve `cloud` alanı nedenini söyler: no_api_key · login_required · not_allowed · hourly_limit
const { clean } = require('../ai-strategist/packet');
const engine = require('../ai-strategist/engine');
const hybrid = require('../ai-strategist/hybrid');
const { verifyFirebaseIdToken } = require('../lib/history-import-security');

const MAX_BODY_BYTES = 48 * 1024;
const HOUR = 3_600_000;
const LEGS_PER_HOUR = 40;

function createAiStrategistHandler({ env = process.env, fetchImpl = globalThis.fetch, ask = engine.askLeg, verify = verifyFirebaseIdToken, clock = Date.now } = {}) {
  const calls = new Map();
  return async function handler(req, res) {
    const reply = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
    try {
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(405, { ok: false, reason: 'method_not_allowed' }); }
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
      if (!body || typeof body !== 'object') return reply(400, { ok: false, reason: 'bad_request' });
      if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) return reply(413, { ok: false, reason: 'too_large' });
      const packet = clean(body.packet);
      if (packet.horses.length < 2) return reply(400, { ok: false, reason: 'packet_invalid' });
      const local = (cloud, extra = {}) => reply(200, { ...hybrid.askLocal(packet), cloud, ...extra, shadow: true });
      const settings = engine.config(env);
      if (!settings.apiKey) return local('no_api_key');
      const token = /^Bearer (\S+)$/.exec(String(req.headers?.authorization || ''))?.[1];
      const uid = token ? await verify(token) : null;
      if (!uid) return local('login_required');
      const allowed = String(env.AI_STRATEGIST_UIDS || '').split(',').map((item) => item.trim()).filter(Boolean);
      if (!allowed.includes(uid)) return local('not_allowed', { uid });
      const recent = (calls.get(uid) || []).filter((time) => clock() - time < HOUR);
      if (recent.length >= LEGS_PER_HOUR) return local('hourly_limit');
      calls.set(uid, [...recent, clock()]);
      return reply(200, { ...await hybrid.interpret(packet, { env, settings, ask, fetchImpl, attempts: 2 }), shadow: true });
    } catch {
      return reply(200, { ok: false, reason: 'internal_error' });
    }
  };
}

module.exports = createAiStrategistHandler();
module.exports.createAiStrategistHandler = createAiStrategistHandler;
