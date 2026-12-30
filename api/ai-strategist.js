// AI YARIŞ BEYNİ UCU (/api/ai-strategist) — GÖLGE. Puan, sıra ve kupon üretmez.
// POST { packets: [ayak paketi…] }: kartı yorumlar. Her durumda Yerel Beyin cevap verir; bulut üyeleri ek bir katmandır.
//   Bulut kotası sınırlıdır (ücretsiz Gemini: günde 20 istek), bu yüzden bir kart tek istektir ve üç şart ister:
//   1) GEMINI_API_KEY  2) Firebase oturumu  3) hesabın AI_STRATEGIST_UIDS listesinde olması
//   { auto: true }: ekranın kendiliğinden sorusu. Cevaplanmış ya da kotadan düşmüş ayak yeniden sorulmaz; o günün kotası
//   bitmişse Gemini'ye hiç gidilmez. Yalnız gerçekten atılacak istek saatlik sınırdan sayılır.
//   Şart eksikse `cloud` nedenini söyler: no_api_key · login_required · not_allowed · hourly_limit
// GET: üyelerin son gerçek istekteki durumu (oturum istemez; anahtar ve hesap kimliği yazmaz). Son bilgi eskiyse kısa bir
//   yoklama yapılır; sonuç Supabase'te tutulduğu için yoklama günde birkaç isteği geçmez.
const { clean } = require('../ai-strategist/packet');
const engine = require('../ai-strategist/engine');
const hybrid = require('../ai-strategist/hybrid');
const { createCloudStore } = require('../lib/cloud-store');
const { verifyFirebaseIdToken } = require('../lib/history-import-security');

const MAX_BODY_BYTES = 160 * 1024;
const MAX_LEGS = 14;
const HOUR = 3_600_000;
const CARDS_PER_HOUR = 6;
const FRESH_HOURS = { active: 24, failed: 6 };
// Ücretsiz günlük kota Pasifik saatiyle gece yarısı yenilenir.
const quotaDay = (time) => new Date(time).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const STATUS_KEY = 'shared:gemini-status';

function createAiStrategistHandler({ env = process.env, fetchImpl = globalThis.fetch, ask = engine.askCard, probe = engine.probe, verify = verifyFirebaseIdToken, store = createCloudStore({ env, fetchImpl }), clock = Date.now } = {}) {
  const calls = new Map();
  const allowedIds = () => String(env.AI_STRATEGIST_UIDS || '').split(',').map((item) => item.trim()).filter(Boolean);
  let known = null;
  let checking = null;

  async function remember(rows) {
    known = { ...known, ...rows };
    if (store) try { await store.put([{ key: STATUS_KEY, value: known }]); } catch { /* bellekteki durum yeter */ }
  }
  async function recallStatus() { if (store) try { known = (await store.get(STATUS_KEY))?.value || known; } catch { /* bellekteki durum yeter */ } }
  const quotaDone = (member) => { const row = known?.[member.id]; return row?.reason === 'quota' && row.model === member.model && quotaDay(Date.parse(row.at)) === quotaDay(clock()); };
  async function checkMembers(members) {
    await recallStatus();
    const fresh = (member) => { const row = known?.[member.id]; return row && row.model === member.model && (row.reason === 'quota' ? quotaDone(member) : clock() - Date.parse(row.at) < FRESH_HOURS[row.active ? 'active' : 'failed'] * HOUR); };
    const stale = members.filter((member) => !fresh(member));
    if (stale.length) {
      const at = new Date(clock()).toISOString();
      const rows = await Promise.all(stale.map((member) => probe(member, { fetchImpl })));
      await remember(Object.fromEntries(rows.map((row) => [row.id, { ...row, at }])));
    }
    return members.map((member) => known[member.id]);
  }

  return async function handler(req, res) {
    const reply = (code, body, cache = 'no-store') => { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', cache); res.end(JSON.stringify(body)); };
    try {
      const members = engine.members(env);
      if (req.method === 'GET') {
        checking ||= checkMembers(members).finally(() => { checking = null; });
        return reply(200, { ok: true, shadow: true, accountsConfigured: allowedIds().length > 0, members: await checking }, 'public, max-age=0, s-maxage=300');
      }
      if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return reply(405, { ok: false, reason: 'method_not_allowed' }); }
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
      if (!body || typeof body !== 'object') return reply(400, { ok: false, reason: 'bad_request' });
      if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) return reply(413, { ok: false, reason: 'too_large' });
      const packets = (Array.isArray(body.packets) ? body.packets.slice(0, MAX_LEGS) : [body.packet]).map(clean);
      if (!packets.length || packets.some((packet) => packet.horses.length < 2)) return reply(400, { ok: false, reason: 'packet_invalid' });
      const local = (cloud, extra = {}) => reply(200, { ok: true, cloud, members: [], legs: packets.map((packet) => ({ ...hybrid.askLocal(packet), members: [] })), ...extra, shadow: true });
      if (!members.length) return local('no_api_key');
      const token = /^Bearer (\S+)$/.exec(String(req.headers?.authorization || ''))?.[1];
      const uid = token ? await verify(token) : null;
      if (!uid) return local('login_required');
      if (!allowedIds().includes(uid)) return local('not_allowed', { uid });
      const auto = body.auto === true;
      const gate = async (member) => {
        if (auto) { await recallStatus(); if (quotaDone(member)) return 'quota'; }
        const recent = (calls.get(uid) || []).filter((time) => clock() - time < HOUR);
        if (recent.length >= CARDS_PER_HOUR) return 'hourly_limit';
        calls.set(uid, [...recent, clock()]);
        return null;
      };
      const { asked, ...result } = await hybrid.interpretCard(packets, { env, members, ask, store, clock, fetchImpl, auto, gate });
      const at = new Date(clock()).toISOString();
      const rows = members.filter((member) => asked[member.id]).map((member) => { const { ok, reason, model } = asked[member.id]; return [member.id, { id: member.id, label: member.label, model: member.model, active: ok, ...(ok ? { answeredBy: model } : { reason }), at }]; });
      if (rows.length) await remember(Object.fromEntries(rows));
      return reply(200, { ok: true, ...result, shadow: true });
    } catch {
      return reply(200, { ok: false, reason: 'internal_error' });
    }
  };
}

module.exports = createAiStrategistHandler();
module.exports.createAiStrategistHandler = createAiStrategistHandler;
