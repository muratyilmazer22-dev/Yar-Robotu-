// HİBRİT KAPI. Anahtar varsa bulut modeli, yoksa ya da bulut başarısızsa Yerel Beyin cevap verir.
// İki kaynak aynı şemayı ve aynı doğrulamayı kullanır; cevabın kaynağı her zaman yazılır.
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

async function interpret(packet, { env = process.env, settings = engine.config(env), ask = engine.askLeg, ...options } = {}) {
  if (!settings.apiKey) return { ...askLocal(packet), cloud: 'no_api_key' };
  const cloud = await ask(packet, { env, settings, ...options });
  return cloud.ok ? { ...cloud, source: 'cloud', cloud: 'ok' } : { ...askLocal(packet), cloud: cloud.reason, spent: cloud.spent };
}

module.exports = { interpret, askLocal };
