// AI YARIŞ BEYNİ — MOTOR (yalnız sunucu ve kör test CLI'si; tarayıcıya yüklenmez)
//
// Ayak paketi → doğrulanmış yorum. ASLA hata fırlatmaz: anahtar yoksa, süre dolarsa, model reddederse ya da
// cevap doğrulamadan geçmezse { ok: false, reason } döner. İnternet aracı tanımlanmaz, sahte cevap üretilmez.
const { PROMPT_VERSION, SYSTEM, SCHEMA } = require('./doctrine');
const { validate } = require('./validate');

const API_URL = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-fable-5-2';
// Depodaki fotoğraf okuma ucunun kullandığı ad; daha güçlü bir Gemini AI_STRATEGIST_MODEL ile seçilir.
const DEFAULT_GEMINI = 'gemini-3-flash-preview';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MAX_TOKENS = 16_000;
// Güvenlik sınıflandırıcısı bir isteği reddederse sağlayıcı aynı çağrıda yedek modele geçer.
const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-[56])/;
// $/1M token: girdi, çıktı, önbellek okuma. Bilinmeyen model için maliyet null kalır.
const PRICES = { 'claude-fable-5-2': [8, 40, 0.2], 'claude-opus-5-6': [4, 20, 0.2], 'claude-opus-5-5': [4, 20, 0.2], 'claude-sonnet-5-6': [2, 10, 0.1] };

// Sağlayıcı: AI_STRATEGIST_MODEL "gemini" ile başlıyorsa Gemini; yoksa hangi anahtar varsa o (önce Anthropic).
function config(env = process.env) {
  const read = (name) => String(env[name] || '').trim();
  const effort = read('AI_STRATEGIST_EFFORT').toLowerCase();
  const wanted = read('AI_STRATEGIST_MODEL');
  const keys = { anthropic: read('ANTHROPIC_API_KEY'), gemini: read('GEMINI_API_KEY') };
  const family = wanted.startsWith('gemini') ? 'gemini' : wanted ? 'anthropic' : null;
  const provider = family || (keys.anthropic || !keys.gemini ? 'anthropic' : 'gemini');
  return { provider, apiKey: keys[provider], model: wanted || (provider === 'gemini' ? DEFAULT_GEMINI : DEFAULT_MODEL), effort: EFFORTS.includes(effort) ? effort : 'medium' };
}

function costOf(model, usage) {
  const price = PRICES[model];
  if (!price || !usage) return null;
  const input = (usage.input_tokens || 0) + 1.25 * (usage.cache_creation_input_tokens || 0);
  return (input * price[0] + (usage.output_tokens || 0) * price[1] + (usage.cache_read_input_tokens || 0) * price[2]) / 1e6;
}

function requestOf(packet, { provider, apiKey, model, effort }, errors = []) {
  const retry = errors.length ? `\n\nÖnceki cevap doğrulamadan geçmedi. Şunları düzelt:\n- ${errors.join('\n- ')}` : '';
  const content = `AYAK PAKETİ\n${JSON.stringify(packet)}${retry}`;
  if (provider === 'gemini') return {
    url: `${GEMINI_URL}${encodeURIComponent(model)}:generateContent`, headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: {
      systemInstruction: { parts: [{ text: `${SYSTEM}\n\nCevabın yalnız şu JSON şemasına uyan tek bir nesnedir:\n${JSON.stringify(SCHEMA)}` }] },
      contents: [{ role: 'user', parts: [{ text: content }] }], generationConfig: { maxOutputTokens: MAX_TOKENS, responseMimeType: 'application/json' }
    }
  };
  const fallback = FALLBACK_MODELS.test(model);
  return {
    url: API_URL, headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', ...(fallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}) },
    body: {
      model, max_tokens: MAX_TOKENS,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content }],
      output_config: { effort, format: { type: 'json_schema', schema: SCHEMA } },
      ...(fallback ? { fallbacks: 'default' } : {})
    }
  };
}

// Sağlayıcı cevabı → { stop: 'done'|'refusal'|'max_tokens'|'other', text, usage, model }
function readReply(provider, body, model) {
  if (provider === 'gemini') {
    const candidate = body?.candidates?.[0];
    const stop = { STOP: 'done', MAX_TOKENS: 'max_tokens', SAFETY: 'refusal', PROHIBITED_CONTENT: 'refusal' }[candidate?.finishReason] || (body?.promptFeedback?.blockReason ? 'refusal' : 'other');
    const usage = body?.usageMetadata || {};
    return { stop, text: (candidate?.content?.parts || []).filter((part) => !part.thought && typeof part.text === 'string').map((part) => part.text).join(''), usage: { input_tokens: usage.promptTokenCount || 0, output_tokens: (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0) }, model: body?.modelVersion || model };
  }
  return { stop: { end_turn: 'done', refusal: 'refusal', max_tokens: 'max_tokens' }[body?.stop_reason] || 'other', text: (body?.content || []).filter((block) => block.type === 'text').at(-1)?.text || '', usage: body?.usage || {}, model: body?.model || model };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function askLeg(packet, { env = process.env, settings = config(env), fetchImpl = globalThis.fetch, timeoutMs = 55_000, attempts = 3, sleep = wait, clock = Date.now } = {}) {
  const started = clock();
  const spent = { calls: 0, usd: 0, inputTokens: 0, outputTokens: 0 };
  const fail = (reason, detail) => ({ ok: false, reason, ...(detail ? { detail } : {}), spent });
  try {
    if (!settings.apiKey) return fail('no_api_key');
    if (!packet?.horses || packet.horses.length < 2) return fail('packet_invalid');
    let reason = 'timeout';
    let errors = [];
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const left = timeoutMs - (clock() - started);
      if (left < 1000) return fail(attempt === 1 ? 'timeout' : reason, errors);
      let response;
      let body;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), left);
      spent.calls += 1;
      try {
        const request = requestOf(packet, settings, errors);
        response = await fetchImpl(request.url, { method: 'POST', signal: abort.signal, headers: request.headers, body: JSON.stringify(request.body) });
        body = await response.json();
      } catch (error) {
        if (error?.name === 'AbortError' || abort.signal.aborted) return fail('timeout');
        reason = response ? 'provider_error' : 'network_error';
        errors = [];
        if (attempt < attempts) await sleep(500 * 2 ** attempt);
        continue;
      } finally { clearTimeout(timer); }

      if (!response.ok) {
        const type = String(body?.error?.type || '').slice(0, 60);
        if (response.status === 401 || response.status === 403) return fail('auth_error', [type]);
        reason = response.status === 429 ? 'rate_limited' : 'provider_error';
        if (response.status !== 429 && response.status < 500) return fail(reason, [`${response.status} ${type}`]);
        errors = [];
        const after = Number(response.headers?.get?.('retry-after'));
        if (attempt < attempts) await sleep(Math.min(after > 0 ? after * 1000 : 500 * 2 ** attempt, 20_000));
        continue;
      }
      const reply = readReply(settings.provider, body, settings.model);
      spent.inputTokens += (reply.usage.input_tokens || 0) + (reply.usage.cache_creation_input_tokens || 0) + (reply.usage.cache_read_input_tokens || 0);
      spent.outputTokens += reply.usage.output_tokens || 0;
      const cost = costOf(reply.model, reply.usage) ?? costOf(settings.model, reply.usage);
      spent.usd = cost === null || spent.usd === null ? null : spent.usd + cost;
      if (reply.stop === 'refusal') return fail('refusal');
      if (reply.stop !== 'done') { reason = reply.stop === 'max_tokens' ? 'max_tokens' : 'invalid_answer'; errors = []; continue; }
      let answer = null;
      try { answer = JSON.parse(reply.text); } catch { /* aşağıda doğrulamadan kalır */ }
      const checked = validate(answer, packet);
      if (checked.ok) return { ok: true, answer: checked.value, model: String(reply.model), effort: settings.effort, prompt: PROMPT_VERSION, attempts: attempt, spent };
      reason = 'invalid_answer';
      errors = checked.errors;
    }
    return fail(reason, errors);
  } catch (error) {
    return fail('internal_error', [String(error?.name || 'Error')]);
  }
}

module.exports = { API_URL, DEFAULT_MODEL, MAX_TOKENS, PRICES, config, costOf, requestOf, askLeg };
