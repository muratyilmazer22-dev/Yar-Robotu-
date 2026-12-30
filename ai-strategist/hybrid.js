// HİBRİT KAPI. Yerel Beyin her zaman cevap verir; bulut üyeleri bütün kartı TEK istekte, birbirini görmeden yorumlar.
// Her bulut cevabı gerekçesiyle Supabase'e yazılır (`shared:gemini:<kimlik>`): aynı ayak bir daha sorulmaz, kota
// harcanmaz ve voltron-council/duel-cli.js kopyayı bu cevaplardan damıtır. Hafıza yoksa ya da yazılamazsa cevap yine verilir.
const engine = require('./engine');
const local = require('./local-brain');
const { validate } = require('./validate');

const keyOf = (settings, packet) => `shared:${settings.id}:${engine.idOf(settings.model, packet)}`;

function askLocal(packet) {
  try {
    const { answer, detail } = local.interpret(packet);
    const checked = validate(answer, packet);
    return checked.ok ? { ok: true, source: 'local', answer, detail, model: local.VERSION } : { ok: false, source: 'local', reason: 'invalid_answer', detail: checked.errors };
  } catch (error) { return { ok: false, source: 'local', reason: 'internal_error', detail: [String(error?.message || error)] }; }
}

async function recall(store, settings, packet) {
  if (!store) return null;
  try { const saved = (await store.get(keyOf(settings, packet)))?.value; return saved && validate(saved.answer, packet).ok ? saved : null; } catch { return null; }
}

// → { cloud: 'ok' | neden, members: [{ id, label, ok, model, reason? }], legs: [yerel cevap + { members: [{ id, label, ok, model, answer | reason, saved }] }], asked }
async function interpretCard(packets, { env = process.env, members = engine.members(env), ask = engine.askCard, store = null, clock = Date.now, ...options } = {}) {
  const legs = packets.map((packet) => ({ ...askLocal(packet), members: [] }));
  if (!members.length) return { cloud: 'no_api_key', members: [], legs, asked: {} };
  const asked = {};
  const replies = await Promise.all(members.map(async (settings) => {
    const saved = await Promise.all(packets.map((packet) => recall(store, settings, packet)));
    const open = packets.flatMap((packet, index) => (saved[index] ? [] : [index]));
    const reply = open.length ? await ask(open.map((index) => packets[index]), { settings, ...options }) : null;
    if (reply) asked[settings.id] = { ok: reply.ok, reason: reply.reason || null, model: reply.model };
    const rows = packets.map((packet, index) => {
      if (saved[index]) return { ok: true, answer: saved[index].answer, model: saved[index].model, saved: true };
      const { ok, answer, reason } = reply.legs[open.indexOf(index)];
      return ok ? { ok, answer, model: reply.model } : { ok: false, reason, model: settings.model };
    });
    if (store && reply?.ok) {
      const at = new Date(clock()).toISOString();
      try { await store.put(rows.flatMap((row, index) => (row.ok && !row.saved ? [{ key: keyOf(settings, packets[index]), value: { answer: row.answer, model: row.model, packet: packets[index], at } }] : []))); } catch { /* cevap yine gösterilir; yalnız hatırlanmaz */ }
    }
    return { settings, rows, reason: reply?.reason };
  }));
  replies.forEach(({ settings, rows }) => rows.forEach((row, index) => legs[index].members.push({ id: settings.id, label: settings.label, ...row })));
  const summary = replies.map(({ settings, rows, reason }) => { const ok = rows.some((row) => row.ok); return { id: settings.id, label: settings.label, ok, model: settings.model, ...(ok ? {} : { reason: reason || 'invalid_answer' }) }; });
  return { cloud: summary.some((member) => member.ok) ? 'ok' : summary[0].reason, members: summary, legs, asked };
}

module.exports = { interpretCard, askLocal, keyOf };
