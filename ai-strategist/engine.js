// AI YARIŞ BEYNİ — MOTOR (yalnız sunucu ve kör test CLI'si; tarayıcıya yüklenmez)
//
// Ayak paketi → doğrulanmış yorum. ASLA hata fırlatmaz: anahtar yoksa, süre dolarsa, model reddederse ya da
// cevap doğrulamadan geçmezse { ok: false, reason } döner. İnternet aracı tanımlanmaz, sahte cevap üretilmez.
const crypto = require('node:crypto');
const { PROMPT_VERSION, SYSTEM, SCHEMA } = require('./doctrine');
const { validate } = require('./validate');

const API_URL = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-fable-5-2';
const DEFAULT_GEMINI = 'gemini-3.8-flash';
// Şef ucunun (api/astra-orchestrator.js) kullandığı modelle aynı.
const DEFAULT_OPENAI = 'gpt-6.3-astra';
const OPENAI_URL = 'https://api.openai.com/v1';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MAX_TOKENS = 16_000;
// Güvenlik sınıflandırıcısı bir isteği reddederse sağlayıcı aynı çağrıda yedek modele geçer.
const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-[56])/;
// $/1M token: girdi, çıktı, önbellek okuma. Bilinmeyen model için maliyet null kalır.
const PRICES = { 'claude-fable-5-2': [8, 40, 0.2], 'claude-opus-5-6': [4, 20, 0.2], 'claude-opus-5-5': [4, 20, 0.2], 'claude-sonnet-5-6': [2, 10, 0.1], 'gemini-3.8-flash': [1.5, 7.5, 1.5], 'gpt-6.3-astra': [8, 40, 0.4] };

const LABELS = { anthropic: 'Claude', gemini: 'Gemini', openai: 'OpenAI' };
const DEFAULTS = { anthropic: DEFAULT_MODEL, gemini: DEFAULT_GEMINI, openai: DEFAULT_OPENAI };
const reader = (env) => (name) => String(env[name] || '').trim();
const effortOf = (read) => { const effort = read('AI_STRATEGIST_EFFORT').toLowerCase(); return EFFORTS.includes(effort) ? effort : 'medium'; };
const keyOf = (read, provider) => read({ anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY', openai: 'OPENAI_API_KEY' }[provider]);
const settingsOf = (read, provider, model) => ({ provider, apiKey: keyOf(read, provider), model: model || DEFAULTS[provider], effort: effortOf(read), ...(provider === 'openai' ? { baseUrl: (read('ASTRA_BASE_URL') || read('OPENAI_BASE_URL') || OPENAI_URL).replace(/\/+$/, '') } : {}) });

// KÖR TEST için tek model: AI_STRATEGIST_MODEL adı sağlayıcıyı seçer; yoksa hangi anahtar varsa o.
function config(env = process.env) {
  const read = reader(env);
  const wanted = read('AI_STRATEGIST_MODEL');
  const provider = wanted.startsWith('gemini') ? 'gemini' : wanted.startsWith('gpt') ? 'openai' : wanted ? 'anthropic' : ['anthropic', 'gemini', 'openai'].find((name) => keyOf(read, name)) || 'anthropic';
  return settingsOf(read, provider, wanted);
}

// CANLI KONSEYİN bulut üyesi Gemini'dir; anahtarı yoksa Anthropic. OpenAI hesabının kotası bittiği için kapalıdır:
// yalnız AI_STRATEGIST_OPENAI_MODEL yazılırsa katılır, aksi hâlde hiç sorulmaz ve ekranda görünmez.
function members(env = process.env) {
  const read = reader(env);
  const openai = read('AI_STRATEGIST_OPENAI_MODEL');
  const council = [['gemini'], ...(openai ? [['openai', openai]] : [])].filter(([provider]) => keyOf(read, provider));
  if (!council.length && keyOf(read, 'anthropic')) council.push(['anthropic']);
  // GEMINI_COMPAT=1: anahtarı yalnız "Authorization: Bearer" ile taşıyabilen ortamlar için Google'ın uyumlu adresi (yalnız sınav toplama).
  const compat = read('GEMINI_COMPAT') ? { provider: 'openai', baseUrl: `${GEMINI_URL.replace('/models/', '')}/openai` } : {};
  return council.map(([provider, model]) => ({ id: provider, label: LABELS[provider], ...settingsOf(read, provider, model), ...(provider === 'gemini' ? compat : {}) }));
}

function costOf(model, usage) {
  const price = PRICES[model];
  if (!price || !usage) return null;
  const input = (usage.input_tokens || 0) + 1.25 * (usage.cache_creation_input_tokens || 0);
  return (input * price[0] + (usage.output_tokens || 0) * price[1] + (usage.cache_read_input_tokens || 0) * price[2]) / 1e6;
}

const SCHEMA_TEXT = `${SYSTEM}\n\nCevabın yalnız şu JSON şemasına uyan tek bir nesnedir:\n${JSON.stringify(SCHEMA)}`;
function geminiRequest({ apiKey, model, effort }, { system, content, maxTokens }) {
  return {
    url: `${GEMINI_URL}${encodeURIComponent(model)}:generateContent`, headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: {
      systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: content }] }],
      generationConfig: { maxOutputTokens: maxTokens, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: { low: 'LOW', medium: 'MEDIUM' }[effort] || 'HIGH' } }
    }
  };
}
function openaiRequest({ apiKey, model, effort, baseUrl }, { system, content, maxTokens, schema }) {
  return {
    url: `${baseUrl}/chat/completions`, headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: {
      model, messages: [{ role: 'system', content: system }, { role: 'user', content }], max_completion_tokens: maxTokens,
      reasoning_effort: effort === 'max' ? 'xhigh' : effort, response_format: { type: 'json_schema', json_schema: { name: 'cevap', strict: true, schema } }
    }
  };
}

function requestOf(packet, settings, errors = []) {
  const { provider, apiKey, model, effort } = settings;
  const retry = errors.length ? `\n\nÖnceki cevap doğrulamadan geçmedi. Şunları düzelt:\n- ${errors.join('\n- ')}` : '';
  const content = `AYAK PAKETİ\n${JSON.stringify(packet)}${retry}`;
  if (provider === 'gemini') return geminiRequest(settings, { system: SCHEMA_TEXT, content, maxTokens: MAX_TOKENS });
  if (provider === 'openai') return openaiRequest(settings, { system: SYSTEM, content, maxTokens: MAX_TOKENS, schema: SCHEMA });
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
  if (provider === 'openai') {
    const choice = body?.choices?.[0];
    const usage = body?.usage || {};
    const cached = usage.prompt_tokens_details?.cached_tokens || 0;
    const stop = choice?.message?.refusal ? 'refusal' : { stop: 'done', length: 'max_tokens', content_filter: 'refusal' }[choice?.finish_reason] || 'other';
    return { stop, text: String(choice?.message?.content || ''), usage: { input_tokens: (usage.prompt_tokens || 0) - cached, cache_read_input_tokens: cached, output_tokens: usage.completion_tokens || 0 }, model: body?.model || model };
  }
  return { stop: { end_turn: 'done', refusal: 'refusal', max_tokens: 'max_tokens' }[body?.stop_reason] || 'other', text: (body?.content || []).filter((block) => block.type === 'text').at(-1)?.text || '', usage: body?.usage || {}, model: body?.model || model };
}

// HTTP hatası → neden. Biten günlük kota ya da bakiye beklemekle geçmez, dakikalık hız sınırı geçer.
function failureOf(status, reply) {
  const body = Array.isArray(reply) ? reply[0] : reply;
  const type = String(body?.error?.code || body?.error?.type || body?.error?.status || '').slice(0, 60);
  const text = `${type} ${body?.error?.type || ''} ${body?.error?.message || ''} ${JSON.stringify(body?.error?.details || '')}`;
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(text)) return { reason: 'auth_error', type };
  if (status === 402 || (status === 429 && /insufficient_quota|billing_hard_limit|PerDay|requests per day/i.test(text))) return { reason: 'quota', type };
  if (status === 404) return { reason: 'model_not_found', type };
  return { reason: status === 429 ? 'rate_limited' : 'provider_error', type, retry: status === 429 || status >= 500 };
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
        const failure = failureOf(response.status, body);
        reason = failure.reason;
        if (!failure.retry) return fail(reason, [`${response.status} ${failure.type}`.trim()]);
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

// Cevabın kimliği: aynı doktrin, model ve paket bir daha sorulmaz.
const idOf = (model, packet) => crypto.createHash('sha256').update(`${PROMPT_VERSION}|${model}|${JSON.stringify(packet)}`).digest('hex').slice(0, 24);

// BÜTÜN KART TEK İSTEKTE. Ücretsiz Gemini anahtarı günde 20 İSTEK verir; ayak ayak sormak iki kartta biter.
// Her ayak aynı doktrin ve şemayla ayrı ayrı yorumlanır, ayrı ayrı doğrulanır. Geçersiz ayak yeniden sorulmaz, oy kullanmaz.
const CARD_SYSTEM = `${SYSTEM}\n\nBİRDEN ÇOK AYAK\nSana numaralı ayak paketleri verilir. Her ayağı ötekilerden bağımsız, tek başına yorumla; bir ayaktaki bilgiyi başka ayakta kullanma. Hiçbir ayağı atlama ve her cevaba kendi id değerini yaz.`;
const CARD_SCHEMA = { type: 'object', additionalProperties: false, required: ['legs'], properties: { legs: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'answer'], properties: { id: { type: 'integer' }, answer: SCHEMA } } } } };
const CARD_TOKENS = 60_000;

// → { ok, legs: [{ ok, answer | reason }], model, spent } · ok:false ise hiçbir ayak cevaplanmadı ve reason yazılıdır.
async function askCard(packets, { settings, fetchImpl = globalThis.fetch, timeoutMs = 280_000 } = {}) {
  const spent = { calls: 0, usd: null, inputTokens: 0, outputTokens: 0 };
  const fail = (reason, detail) => ({ ok: false, reason, ...(detail ? { detail } : {}), legs: packets.map(() => ({ ok: false, reason })), model: settings.model, spent });
  try {
    const ask = { system: settings.provider === 'gemini' ? `${CARD_SYSTEM}\n\nCevabın yalnız şu JSON şemasına uyan tek bir nesnedir:\n${JSON.stringify(CARD_SCHEMA)}` : CARD_SYSTEM, content: `AYAK PAKETLERİ\n${JSON.stringify(packets.map((packet, index) => ({ id: index + 1, packet })))}`, maxTokens: CARD_TOKENS, schema: CARD_SCHEMA };
    const request = settings.provider === 'gemini' ? geminiRequest(settings, ask) : settings.provider === 'openai' ? openaiRequest(settings, ask) : null;
    if (!request) return fail('not_supported');
    spent.calls = 1;
    const response = await fetchImpl(request.url, { method: 'POST', signal: AbortSignal.timeout(timeoutMs), headers: request.headers, body: JSON.stringify(request.body) });
    const body = await response.json();
    if (!response.ok) { const failure = failureOf(response.status, body); return fail(failure.reason, [`${response.status} ${failure.type}`.trim()]); }
    const reply = readReply(settings.provider, body, settings.model);
    Object.assign(spent, { usd: costOf(reply.model, reply.usage) ?? costOf(settings.model, reply.usage), inputTokens: (reply.usage.input_tokens || 0) + (reply.usage.cache_read_input_tokens || 0), outputTokens: reply.usage.output_tokens || 0 });
    if (reply.stop !== 'done') return fail(reply.stop === 'other' ? 'invalid_answer' : reply.stop);
    let rows = null;
    try { rows = JSON.parse(reply.text).legs; } catch { /* geçersiz cevap */ }
    if (!Array.isArray(rows)) return fail('invalid_answer');
    const legs = packets.map((packet, index) => {
      const own = rows.filter((row) => row?.id === index + 1);
      const checked = own.length === 1 ? validate(own[0].answer, packet) : { ok: false };
      return checked.ok ? { ok: true, answer: checked.value } : { ok: false, reason: 'invalid_answer', ...(checked.errors ? { detail: checked.errors } : {}) };
    });
    return { ok: legs.some((leg) => leg.ok), ...(legs.some((leg) => leg.ok) ? {} : { reason: 'invalid_answer' }), legs, model: String(reply.model), spent };
  } catch (error) { return fail(error?.name === 'TimeoutError' ? 'timeout' : 'network_error'); }
}

// YOKLAMA: üyenin gerçekten cevap üretip üretmediği. Yarış verisi gitmez; aynı istek biçimiyle çok kısa bir cevap istenir.
// Yalnız anahtarın varlığına bakmak yetmez: kotası bitmiş anahtar da "var" görünür.
const PROBE = { system: 'Yalnız {"ok":true} JSON nesnesini yaz.', content: 'yoklama', maxTokens: 1024, schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } } };
async function probe(member, { fetchImpl = globalThis.fetch, timeoutMs = 25_000 } = {}) {
  const own = { id: member.id, label: member.label, model: member.model };
  try {
    const settings = { ...member, effort: 'low' };
    const request = member.provider === 'gemini' ? geminiRequest(settings, PROBE) : member.provider === 'openai' ? openaiRequest(settings, PROBE) : null;
    if (!request) return { ...own, active: null, reason: 'not_probed' };
    const response = await fetchImpl(request.url, { method: 'POST', signal: AbortSignal.timeout(timeoutMs), headers: request.headers, body: JSON.stringify(request.body) });
    const body = await response.json().catch(() => null);
    if (!response.ok) return { ...own, active: false, reason: failureOf(response.status, body).reason, status: response.status };
    const reply = readReply(member.provider, body, member.model);
    let ok = false;
    try { ok = JSON.parse(reply.text).ok === true; } catch { /* geçersiz cevap */ }
    return ok ? { ...own, active: true, answeredBy: String(reply.model) } : { ...own, active: false, reason: reply.stop === 'done' ? 'invalid_answer' : reply.stop };
  } catch (error) { return { ...own, active: false, reason: error?.name === 'TimeoutError' ? 'timeout' : 'network_error' }; }
}

module.exports = { API_URL, DEFAULT_MODEL, MAX_TOKENS, PRICES, config, members, costOf, requestOf, askLeg, askCard, idOf, probe };
