// HİBRİT KAPI. Yerel Beyin her zaman cevap verir; bulut üyeleri bütün kartı TEK istekte, birbirini görmeden yorumlar.
// Otomatik soru (auto) aynı ayağı ikinci kez sormaz: sorulup geçersiz çıkan ya da süresi dolan ayak da işaretlenir.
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

// AYNI BÜLTEN: atlar, puan sırası ve AGF aynıysa ayak aynıdır. Sayfa yenilenince değişebilen dedektif işareti, geçmiş koşu
// ve AGF hareketi tek başına yeni bir otomatik istek açmaz; kayıt, asıl cevabın anahtarını gösterir.
const sameKeyOf = (settings, { leg: { pace, ...leg }, horses }) => `shared:${settings.id}-ayni:${engine.idOf(settings.model, { leg, horses: horses.map(({ number, rank, score, agf }) => [number, rank, score, agf]) })}`;

async function recall(store, settings, packet, auto) {
  if (!store) return null;
  const read = async (key) => (await store.get(key))?.value;
  try {
    const saved = await read(keyOf(settings, packet));
    if (saved && (saved.failed || validate(saved.answer, packet).ok)) return saved;
    const same = auto ? await read(sameKeyOf(settings, packet)) : null;
    const earlier = same ? await read(same.key) : null;
    return earlier && (earlier.failed || validate(earlier.answer, earlier.packet).ok) ? earlier : null;
  } catch { return null; }
}
// Kotadan harcanmış ama cevap getirmemiş soruların nedenleri.
const SPENT = ['invalid_answer', 'timeout', 'max_tokens', 'refusal'];

// → { cloud: 'ok' | neden, members: [{ id, label, ok, model, reason? }], legs: [yerel cevap + { members: [{ id, label, ok, model, answer | reason, saved }] }], asked }
// gate(settings): sağlayıcıya gitmeden hemen önce; neden dönerse istek atılmaz (biten kota, saatlik sınır).
async function interpretCard(packets, { env = process.env, members = engine.members(env), ask = engine.askCard, store = null, clock = Date.now, auto = false, gate = () => null, ...options } = {}) {
  const legs = packets.map((packet) => ({ ...askLocal(packet), members: [] }));
  if (!members.length) return { cloud: 'no_api_key', members: [], legs, asked: {} };
  const asked = {};
  const replies = await Promise.all(members.map(async (settings) => {
    const saved = await Promise.all(packets.map((packet) => recall(store, settings, packet, auto)));
    const open = packets.flatMap((packet, index) => (saved[index] && (auto || !saved[index].failed) ? [] : [index]));
    const barred = open.length ? await gate(settings) : null;
    const reply = open.length && !barred ? await ask(open.map((index) => packets[index]), { settings, ...options }) : null;
    if (reply) asked[settings.id] = { ok: reply.ok, reason: reply.reason || null, model: reply.model };
    const rows = packets.map((packet, index) => {
      if (saved[index]?.answer) return { ok: true, answer: saved[index].answer, model: saved[index].model, saved: true };
      if (!open.includes(index)) return { ok: false, reason: saved[index].failed, model: settings.model };
      if (barred) return { ok: false, reason: barred, model: settings.model };
      const { ok, answer, reason } = reply.legs[open.indexOf(index)];
      return ok ? { ok, answer, model: reply.model } : { ok: false, reason, model: settings.model };
    });
    if (store && reply) {
      const at = new Date(clock()).toISOString();
      try { await store.put(rows.flatMap((row, index) => {
        if (!open.includes(index)) return [];
        const value = row.ok ? { answer: row.answer, model: row.model, packet: packets[index], at } : SPENT.includes(row.reason) ? { failed: row.reason, at } : null;
        const key = keyOf(settings, packets[index]);
        return value ? [{ key, value }, { key: sameKeyOf(settings, packets[index]), value: { key, at } }] : [];
      })); } catch { /* cevap yine gösterilir; yalnız hatırlanmaz */ }
    }
    return { settings, rows, reason: barred || reply?.reason };
  }));
  replies.forEach(({ settings, rows }) => rows.forEach((row, index) => legs[index].members.push({ id: settings.id, label: settings.label, ...row })));
  const summary = replies.map(({ settings, rows, reason }) => { const ok = rows.some((row) => row.ok); return { id: settings.id, label: settings.label, ok, model: settings.model, ...(ok ? {} : { reason: reason || rows[0].reason }) }; });
  return { cloud: summary.some((member) => member.ok) ? 'ok' : summary[0].reason, members: summary, legs, asked };
}

module.exports = { interpretCard, askLocal, keyOf };
