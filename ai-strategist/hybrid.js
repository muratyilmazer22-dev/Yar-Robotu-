// HİBRİT KAPI. Yerel Beyin her zaman cevap verir; anahtarı olan bulut üyeleri aynı anda, birbirini görmeden sorulur.
// Bütün üyeler aynı şemayı ve aynı doğrulamayı kullanır. Cevap veremeyen üye oy kullanmaz ve nedeni yazılır.
const engine = require('./engine');
const local = require('./local-brain');
const { validate } = require('./validate');

function askLocal(packet) {
  try {
    const { answer, detail } = local.interpret(packet);
    const checked = validate(answer, packet);
    return checked.ok ? { ok: true, source: 'local', answer, detail, model: local.VERSION } : { ok: false, source: 'local', reason: 'invalid_answer', detail: checked.errors };
  } catch (error) { return { ok: false, source: 'local', reason: 'internal_error', detail: [String(error?.message || error)] }; }
}

// → yerel cevap + { cloud: 'ok' | neden, members: [{ id, label, ok, model, answer | reason, spent }] }
async function interpret(packet, { env = process.env, members = engine.members(env), ask = engine.askLeg, ...options } = {}) {
  if (!members.length) return { ...askLocal(packet), cloud: 'no_api_key', members: [] };
  const replies = await Promise.all(members.map(async (settings) => {
    const { ok, answer, model, reason, spent } = await ask(packet, { env, settings, ...options });
    return { id: settings.id, label: settings.label, ok, model: model || settings.model, ...(ok ? { answer } : { reason }), spent };
  }));
  return { ...askLocal(packet), cloud: replies.some((reply) => reply.ok) ? 'ok' : replies[0].reason, members: replies };
}

module.exports = { interpret, askLocal };
