// ============================================================================
// v338.0 — ÖRÜMCEK AĞI BAŞ ORKESTRATÖR ŞEF (/api/astra-orchestrator)
// ----------------------------------------------------------------------------
// ÜST KATMAN. Puanlama, kupon matematiği, birim fiyat ve arşiv şeması DEĞİŞMEZ:
// bu uç nokta yalnız deterministik robotların ürettiği KOMPAKT JSON özetini alır,
// bir dil modelinden danışmanlık raporu üretir ve istemciye döner. Kuponu kurmaz,
// kolon dağıtmaz, puan yazmaz.
//
// KOTA VE HATA KORUMASI (hepsi sessiz yedeğe düşer, istemci hata görmez):
//   * ham bülten ASLA gönderilmez — gövdede `rawText`/`bulletinText` gibi bir alan
//     varsa istek 400 `raw_text_rejected` ile reddedilir;
//   * OPENAI_API_KEY yoksa `ok:false, fallback:true, reason:"no_api_key"` (200);
//   * zaman aşımı (12 s), 429 / insufficient_quota, sağlayıcı hatası, model yok,
//     geçersiz JSON → `ok:false` + `reason` (200). İstemci deterministik çıktıyla
//     çalışmaya devam eder;
//   * aynı girdi ikinci kez modele sorulmaz: süreç içi önbellek (istemcide ayrıca
//     IndexedDB + Supabase `learning_state` katmanı vardır);
//   * modelin UYDURDUĞU at numarası rapora giremez (`sanitizeReport` girdiyle
//     doğrular; olmayan at/ayak atılır).
// ============================================================================
const DEFAULT_MODEL = 'gpt-6.3-astra';
const DEFAULT_FALLBACK_MODEL = 'gpt-4o-mini';
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
// İstemci 12 s'de deterministik yedeğe düşer ve isteği ABORT ETMEZ; sunucu 50 s'ye kadar
// çalışıp geç cevabı döndürebilir (panel `astra-late` ile tazelenir). Fonksiyon tavanı 60 s.
// Ölçüm: küçük özet 6,3 s / 333 çıktı tokenı; gerçek 6 ayaklık kart 26 s'yi aşıyor, bu yüzden
// çıktı `max_tokens=500` + "kısa yanıt" kuralıyla sınırlandı ve bütçe 50 s'ye çıkarıldı.
const TIMEOUT_MS = 50_000;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_PROMPT_CHARS = 24_000;
const MAX_LEGS = 12;
const MAX_HORSES_PER_LEG = 8;
// Ham bülten/bülten metni taşıyan alan adları: kota koruması gereği reddedilir.
const FORBIDDEN_KEYS = ['rawText', 'raw', 'bulletinText', 'bulletin', 'text', 'programText', 'bulletinRaw'];

function jsonBody(req) {
  if (!req?.body) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(String(req.body)); } catch { return {}; }
}

function bodyBytes(body) {
  try { return Buffer.byteLength(JSON.stringify(body), 'utf8'); } catch { return Infinity; }
}

function findForbiddenKey(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return null;
  for (const [key, inner] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.includes(key)) return key;
    const nested = findForbiddenKey(inner, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function clampNumber(value, min, max, fallback = null) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function clip(value, length = 240) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

const { createHash } = require('node:crypto');

// ---------------------------------------------------------------- prompt
// Yalnız sayı/etiket taşır. Uzunluk sınırı aşılırsa at sayısı ve ayak sayısı kırpılır:
// kota koruması, "ham bülten gönderme" kuralının ikinci ayağıdır.
// v340.0 — YEREL UZMAN KOPYASI (`localAstraCore`). Uç, canlı modelden ÖNCE deterministik
// uzman raporunu üretir: (a) modele denetlenecek somut kanıt olarak verilir, (b) model/anahtar/
// kota/zaman aşımı yoksa AYNI rapor istemciye döner (kesintisiz devir teslim).
const LOCAL_CORE = require('../lib/local-astra-core.js');
// v344.0 — ÜÇ KURAL metni tek kaynaktan (lib/astra-orchestrator.js) sisteme eklenir.
const ASTRA_LIB = require('../lib/astra-orchestrator.js');

function localCoreReport(input, reason = 'server-local') {
  try {
    return LOCAL_CORE.buildReport(input, reason);
  } catch (error) {
    console.error('[astra] Yerel uzman raporu üretilemedi:', error?.message || error);
    return null;
  }
}

// v340.0 — Canlı modda da panelin kapsam bloğunu basabilmesi için özet (tam rapor değil).
// Sayılar yerel uzmanın kendi hesabıdır; canlı Şef bunları denetler, kupon matematiğine dokunmaz.
function localCoreSummary(report) {
  if (!report) return null;
  const coverage = report.coverage && typeof report.coverage === 'object' ? report.coverage : null;
  return {
    engine: report.engine,
    verdict: report.verdict,
    traps: (report.favoriteRisks || []).length,
    sleepers: (report.sleepers || []).length,
    flexible: report.flexible ? { initiatives: (report.flexible.initiatives || []).length } : null,
    coverage: coverage
      ? {
        unitPrice: coverage.unitPrice,
        budget: coverage.budget,
        columnsNow: coverage.columnsNow,
        columnsSuggested: coverage.columnsSuggested,
        costNow: coverage.costNow,
        costSuggested: coverage.costSuggested,
        withinBudget: coverage.withinBudget,
        rows: (coverage.rows || []).slice(0, 8).map((row) => ({
          leg: row.leg,
          mode: clip(row.mode, 40),
          risk: row.risk,
          countNow: row.countNow,
          countSuggested: row.countSuggested,
          reason: clip(row.reason, 120)
        }))
      }
      : null
  };
}

function localCoreDigest(report) {
  if (!report) return null;
  return {
    engine: report.engine,
    verdict: report.verdict,
    tempo: (report.steps?.tempoModel?.legs || []).map((leg) => ({ leg: leg.leg, scenario: leg.scenario, front: leg.front, closer: leg.closer })),
    contradictions: (report.steps?.contradictionAudit?.rows || []).slice(0, 6),
    traps: (report.favoriteRisks || []).slice(0, 6).map((row) => ({ leg: row.leg, number: row.number, severity: row.severity, riskScore: row.riskScore, risks: (row.risks || []).slice(0, 2) })),
    sleepers: (report.sleepers || []).slice(0, 6).map((row) => ({ leg: row.leg, number: row.number, sleeperScore: row.sleeperScore, evidence: (row.evidence || []).slice(0, 3) })),
    coupon: report.coupon,
    // v340.0: esnek tartım + ayak kapsamı (canlı Şef bunları denetler; matematik değişmez).
    flexible: report.flexible
      ? {
        initiatives: (report.flexible.initiatives || []).slice(0, 4).map((row) => ({ leg: row.leg, number: row.number, balance: row.balance, families: row.families })),
        conflicts: (report.flexible.legs || []).map((entry) => ({ leg: entry.leg, conflicts: (entry.conflicts || []).slice(0, 3) }))
      }
      : null,
    coverage: report.coverage
      ? {
        unitPrice: report.coverage.unitPrice,
        budget: report.coverage.budget,
        columnsNow: report.coverage.columnsNow,
        columnsSuggested: report.coverage.columnsSuggested,
        costNow: report.coverage.costNow,
        costSuggested: report.coverage.costSuggested,
        withinBudget: report.coverage.withinBudget,
        rows: (report.coverage.rows || []).map((row) => ({ leg: row.leg, mode: row.mode, risk: row.risk, countNow: row.countNow, countSuggested: row.countSuggested, reason: clip(row.reason, 90) }))
      }
      : null
  };
}

// Ölçülemeyen değer modele "0" diye gitmez: 0 puan/AGF/ölçüt bir ölçüm sonucudur, yokluk değildir.
function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function promptPayload(input, localDigest = null) {
  const legs = Array.isArray(input?.legs) ? input.legs.slice(0, MAX_LEGS) : [];
  const compact = legs.map((leg) => ({
    leg: Number(leg?.leg) || 0,
    race: Number(leg?.race) || 0,
    type: clip(leg?.type, 40),
    distance: Number(leg?.distance) || null,
    surface: clip(leg?.surface, 16),
    fieldSize: numberOrNull(leg?.fieldSize),
    agfMass: numberOrNull(leg?.agfMass),
    top2AgfShare: numberOrNull(leg?.top2AgfShare),
    horses: (Array.isArray(leg?.horses) ? leg.horses : []).slice(0, MAX_HORSES_PER_LEG).map((horse) => ({
      n: Number(horse?.n) || 0,
      name: clip(horse?.name, 28),
      score: numberOrNull(horse?.score),
      share: numberOrNull(horse?.share),
      agf: numberOrNull(horse?.agf),
      odds: numberOrNull(horse?.odds),
      kg: numberOrNull(horse?.kg),
      kgs: numberOrNull(horse?.kgs),
      hp: numberOrNull(horse?.hp),
      form: clip(horse?.form, 20),
      jockey: clip(horse?.jockey, 24),
      flags: Array.isArray(horse?.flags) ? horse.flags.slice(0, 4).map((flag) => clip(flag, 28)) : [],
      features: horse?.features && typeof horse.features === 'object'
        ? Object.fromEntries(Object.entries(horse.features).slice(0, 12).map(([key, value]) => [clip(key, 20), numberOrNull(value)]))
        : {}
    }))
  }));
  const payload = {
      schema: 'orchestrator-input@1',
      meta: {
        city: clip(input?.meta?.city, 40),
        date: clip(input?.meta?.date, 12),
        country: clip(input?.meta?.country, 12),
        foreign: Boolean(input?.meta?.foreign),
        unitPrice: Number(input?.meta?.unitPrice) || null,
        budget: Number(input?.meta?.budget) || null,
        poolOrdinals: Array.isArray(input?.meta?.poolOrdinals) ? input.meta.poolOrdinals.slice(0, 2) : []
      },
      legs: compact,
      couponDraft: (Array.isArray(input?.couponDraft) ? input.couponDraft : []).slice(0, 2).map((coupon) => ({
        ordinal: Number(coupon?.ordinal) || 0,
        columns: Number(coupon?.columns) || 0,
        total: Number(coupon?.total) || 0,
        picks: (Array.isArray(coupon?.picks) ? coupon.picks : []).slice(0, MAX_LEGS).map((pick) => ({
          leg: Number(pick?.leg) || 0,
          count: Number(pick?.count) || 0,
          numbers: (Array.isArray(pick?.numbers) ? pick.numbers : []).slice(0, 20)
        }))
      })),
      deterministic: {
        favoriteRisks: (Array.isArray(input?.deterministic?.favoriteRisks) ? input.deterministic.favoriteRisks : []).slice(0, MAX_LEGS),
        sleepers: (Array.isArray(input?.deterministic?.sleepers) ? input.deterministic.sleepers : []).slice(0, MAX_LEGS)
      },
      // Yerel uzman kopyasının bulguları: canlı model bunları DENETLER (çelişki arar), körü körüne kopyalamaz.
      local_core: localDigest,
      learning: {
        recent_patterns: (Array.isArray(input?.learning?.recent_patterns) ? input.learning.recent_patterns : []).slice(0, 8),
        traps: (Array.isArray(input?.learning?.traps) ? input.learning.traps : []).slice(0, 8),
        upset_patterns: (Array.isArray(input?.learning?.upset_patterns) ? input.learning.upset_patterns : []).slice(0, 8),
        samples: Number(input?.learning?.samples) || 0
      }
  };
  // Kota koruması: 14.000 karakteri aşarsa at sayısını azalt (bülten DEĞİL, özet kırpılır).
  let guard = 0;
  while (JSON.stringify(payload).length > MAX_PROMPT_CHARS && guard < 40) {
    const widest = payload.legs.reduce((best, leg) => (leg.horses.length > (best?.horses.length || 0) ? leg : best), null);
    if (widest && widest.horses.length > 3) widest.horses.pop();
    else if (payload.legs.length > 6) payload.legs.pop();
    else break;
    guard += 1;
  }
  return payload;
}

const SYSTEM_PROMPT = [
  'Sen "Örümcek Ağı Baş Orkestratör Şef"sin (kod adı Astra). Türk at yarışı (TJK) 6 ayaklı Altılı Ganyan için',
  'danışmanlık raporu üretirsin. Sana yalnız deterministik robotların süzülmüş JSON özeti verilir; ham bülten YOKTUR.',
  'KESİN KURALLAR:',
  '1. Yalnızca verilen ayak (leg) ve at numaralarını (n) kullan. Olmayan at/ayak uydurma.',
  '2. Puanlama, kolon dağıtımı ve kupon matematiği SENİN kararın değildir; onları değiştirmeyi önerme. Kupon',
  '   önerisi yalnız "çatı/banko + ciddi rakip + sürpriz adayı" dengesi hakkında danışmanlıktır.',
  '3. Favori tuzağı: yüksek puanlı ilk sıralardaki atların zayıf karnını denetle (ters pist/mesafe, aşırı tempo',
  '   baskısı, uzun KGS, ağır kilo, ilk kez pist). Kanıt sayılarıyla yaz.',
  '4. Gizli kazanan radarı: puan sıralamasında 5-10. sıralarda kalmış atları tara; (a) sevdiği pist/mesafeye',
  '   dönen, (b) temposundan tek başına faydalanacak (rakiplerin yıpranması / rakipsiz kaçak), (c) kilo düşen,',
  '   formda jokey alan veya galop sıçraması yapan, (d) az koşmuş pedigri avantajlı atları kanıtla öne çıkar.',
  '5. Öğrenme bağlamı (recent_patterns/traps/upset_patterns) verilirse dikkate al; yoksa uydurma.',
  '6. Yanıt SADECE JSON olsun, şu şemada:',
  '{"verdict":{"status":"onay|dikkat|riskli","confidence":0-100,"summary":"..."},',
  ' "favorite_risks":[{"leg":1,"number":3,"severity":"yüksek|orta|düşük","risks":["..."],"note":"..."}],',
  ' "sleepers":[{"leg":1,"number":7,"confidence":0-100,"evidence":["..."],"note":"..."}],',
  ' "coupon":{"anchors":[{"leg":1,"number":3}],"core_races":[1,2],"sleeper_moves":[{"leg":1,"number":7}],"advice":["..."]},',
  ' "notes":["..."]}',
  '7. Türkçe, kısa ve somut yaz. Kanıt yoksa liste boş kalsın; boş liste uydurmaktan iyidir.',
  '8. KISA YANIT ZORUNLU: en fazla 2 favorite_risks, 2 sleepers; her maddede en fazla 2 kanıt cümlesi,',
  '   summary ve note en fazla 1 cümle, advice ve notes en fazla 2 madde. Uzun açıklama yazma.',
  '9. `local_core` alanı yerel uzman kopyasının (deterministik) bulgularıdır. Onu DENETLE: katılmadığın',
  '   maddeyi gerekçesiyle düzelt, katıldığın maddeyi kanıtıyla güçlendir. Veride olmayan at/ayak ekleme.',
  '10. ESNEK MUHAKEME (v340.0): ağır sıklet, tempo baskısı, sınıf farkı ve pist şartlarını TEK bir kurala',
  '   bağlı kalarak değerlendirme; aileleri BİRLİKTE tart. En az üç aile aynı atı destekliyorsa (ör. hafif kilo +',
  '   tempodan fayda + pist/mesafe uyumu) inisiyatif al ve gerekçeyi sayıyla yaz. Aileler çelişiyorsa ısrar etme;',
  '   çelişkiyi ve hangi verinin eksik olduğunu söyle. Veri yoksa o aileyi hiç kullanma.',
  '11. AYAK KAPSAMI (v340.0): `local_core.coverage` ayak bazında kapsam önerisidir (temiz onaylı ayakta',
  '   daraltma/banko, riskli ayakta sürpriz adayı veya güvenli alternatif). Onu DENETLE ve hangi ayakta kapsamın',
  '   daraltılması/genişletilmesi gerektiğini söyle. Kolon sayısını, bütçeyi ve kupon matematiğini SEN değiştirme.',
  // v344.0 — 12-16: kaos ayak, son yarış tuzağı, sürpriz, yabancı ve Maiden (tek kaynak).
  ASTRA_LIB.V344_CHAOS_RULES,
  // v345.0 — 17: kasa koruma / PAS GEÇ (danışmanlık).
  ASTRA_LIB.V345_KASA_RULES,
  // v359.0 — 18: alanların okunuşu. Modelin kuponu, eksik veriyi ve Son 6 yönünü yanlış okuması önlenir.
  '18. ALANLARIN OKUNUŞU: `couponDraft.picks.numbers` kuponda yazılı atlardır, `count` o ayaktaki seçim sayısıdır (1 =',
  '   tek/banko; eküri tek seçimdir). `form` soldan sağa ESKİDEN YENİYE yazılır, son yarış en sağdaki hanedir;',
  '   0 = 10. ve sonrası. null = veri gelmedi, 0 = ölçülmüş sıfır; null alanı "0" ya da "%0" diye yazma.'
].filter(Boolean).join('\n');

// ---------------------------------------------------------------- provider
function providerError(reason, status, detail = '') {
  const error = new Error(`${reason}${detail ? `: ${detail}` : ''}`);
  error.reason = reason;
  error.status = status;
  return error;
}

function classifyProviderFailure(status, payload) {
  const code = String(payload?.error?.code || payload?.code || '');
  const message = String(payload?.error?.message || payload?.message || '');
  if (status === 429 || /insufficient_quota|quota|rate limit/i.test(`${code} ${message}`)) return 'quota';
  if (status === 404 || /model_not_found|does not exist|unknown model/i.test(`${code} ${message}`)) return 'model_unavailable';
  if (status === 401 || status === 403) return 'auth';
  if (status === 400 && /response_format/i.test(message)) return 'response_format_unsupported';
  return 'provider_error';
}

async function callModel({ env, fetchImpl, payload, model, variant = 'full', signal }) {
  const baseUrl = String(env.ASTRA_BASE_URL || env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const body = {
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `OrchestratorInput (JSON):\n${JSON.stringify(payload)}` }
    ]
  };
  if (variant === 'full') {
    body.temperature = 0.2;
    body.max_tokens = 500;
    body.response_format = { type: 'json_object' };
  }
  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.OPENAI_API_KEY}`
    },
    body: JSON.stringify(body),
    signal
  });
  let parsed = null;
  try { parsed = await response.json(); } catch { parsed = null; }
  if (!response.ok) {
    throw providerError(classifyProviderFailure(response.status, parsed), response.status, clip(parsed?.error?.message, 160));
  }
  const content = parsed?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw providerError('empty_output', 200);
  return { content, model: parsed?.model || model, usage: parsed?.usage || null };
}

// ---------------------------------------------------------------- report guard
// Modelin uydurduğu at/ayak rapora GİREMEZ: her satır girdiyle eşleştirilir.
function sanitizeReport(raw, payload) {
  const legs = new Map();
  for (const leg of payload.legs || []) {
    legs.set(Number(leg.leg), new Set((leg.horses || []).map((horse) => Number(horse.n))));
  }
  const numbersOf = (legNo) => legs.get(Number(legNo)) || null;
  const source = raw && typeof raw === 'object' ? raw : {};
  const verdict = source.verdict && typeof source.verdict === 'object' ? source.verdict : {};
  const status = ['onay', 'dikkat', 'riskli'].includes(String(verdict.status)) ? String(verdict.status) : 'dikkat';
  const favoriteRisks = [];
  for (const row of Array.isArray(source.favorite_risks) ? source.favorite_risks : []) {
    const legNo = Number(row?.leg);
    const numbers = numbersOf(legNo);
    const number = Number(row?.number);
    if (!numbers || !numbers.has(number)) continue;
    const risks = (Array.isArray(row?.risks) ? row.risks : []).map((risk) => clip(risk, 120)).filter(Boolean).slice(0, 5);
    if (!risks.length) continue;
    favoriteRisks.push({
      leg: legNo,
      number,
      severity: ['yüksek', 'orta', 'düşük'].includes(String(row?.severity)) ? String(row.severity) : 'orta',
      risks,
      note: clip(row?.note, 200)
    });
    if (favoriteRisks.length >= MAX_LEGS) break;
  }
  const sleepers = [];
  for (const row of Array.isArray(source.sleepers) ? source.sleepers : []) {
    const legNo = Number(row?.leg);
    const numbers = numbersOf(legNo);
    const number = Number(row?.number);
    if (!numbers || !numbers.has(number)) continue;
    const evidence = (Array.isArray(row?.evidence) ? row.evidence : []).map((item) => clip(item, 120)).filter(Boolean).slice(0, 5);
    if (!evidence.length) continue;
    sleepers.push({
      leg: legNo,
      number,
      confidence: clampNumber(row?.confidence, 0, 100, 50),
      evidence,
      note: clip(row?.note, 200)
    });
    if (sleepers.length >= MAX_LEGS) break;
  }
  const couponSource = source.coupon && typeof source.coupon === 'object' ? source.coupon : {};
  const pickRow = (row) => {
    const legNo = Number(row?.leg);
    const numbers = numbersOf(legNo);
    const number = Number(row?.number);
    return numbers && numbers.has(number) ? { leg: legNo, number } : null;
  };
  const anchors = (Array.isArray(couponSource.anchors) ? couponSource.anchors : []).map(pickRow).filter(Boolean).slice(0, 6);
  const sleeperMoves = (Array.isArray(couponSource.sleeper_moves) ? couponSource.sleeper_moves : []).map(pickRow).filter(Boolean).slice(0, 6);
  const coreRaces = (Array.isArray(couponSource.core_races) ? couponSource.core_races : [])
    .map((legNo) => Number(legNo))
    .filter((legNo) => legs.has(legNo))
    .slice(0, 6);
  const advice = (Array.isArray(couponSource.advice) ? couponSource.advice : []).map((item) => clip(item, 200)).filter(Boolean).slice(0, 8);
  const notes = (Array.isArray(source.notes) ? source.notes : []).map((item) => clip(item, 200)).filter(Boolean).slice(0, 8);
  return {
    verdict: {
      status,
      confidence: clampNumber(verdict.confidence, 0, 100, 50),
      summary: clip(verdict.summary, 400)
    },
    favoriteRisks,
    sleepers,
    coupon: { anchors, coreRaces, sleeperMoves, advice },
    notes
  };
}

// ---------------------------------------------------------------- handler
function createAstraOrchestratorHandler(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const clock = options.now || (() => Date.now());
  const cache = new Map(); // süreç içi ikinci katman: aynı özet iki kez modele sorulmaz
  const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
  const hits = [];

  function rememberFetch(key) {
    hits.push(clock());
    while (hits.length && clock() - hits[0] > 60_000) hits.shift();
    return hits.length;
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const method = String(req.method || 'POST').toUpperCase();
    if (method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ ok: false, error: 'Yalnız POST.', code: 'method_not_allowed' });
    }
    const body = jsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ ok: false, error: 'Gövde bir nesne olmalı.', code: 'invalid_body' });
    }
    if (bodyBytes(body) > MAX_BODY_BYTES) {
      return res.status(413).json({ ok: false, error: 'Özet boyutu sınırı aştı.', code: 'body_too_large' });
    }
    const forbidden = findForbiddenKey(body.input || body);
    if (forbidden) {
      return res.status(400).json({
        ok: false,
        error: 'Ham bülten metni gönderilemez; yalnız deterministik özet (OrchestratorInput) kabul edilir.',
        code: 'raw_text_rejected',
        field: forbidden
      });
    }
    const input = body.input && typeof body.input === 'object' ? body.input : body;
    // Yerel uzman kopyası her istekte çalışır (deterministik, ~ms): modelin denetleyeceği kanıt.
    const localReport = localCoreReport(input, 'server-local');
    const payload = promptPayload(input, localCoreDigest(localReport));
    // Anahtar istemciden ALINMAZ, modele giden özetten hesaplanır: istemcinin seçtiği anahtarla bir
    // bültenin raporu başka bültene (veya başka kullanıcıya) dönebilirdi.
    const cacheKey = body.cacheKey ? createHash('sha256').update(JSON.stringify(payload)).digest('hex') : null;
    if (cacheKey) {
      const entry = cache.get(cacheKey);
      if (entry && clock() - entry.at < CACHE_TTL_MS) {
        return res.status(200).json({ ok: true, cached: true, model: entry.model, report: entry.report, modelEvaluated: entry.modelEvaluated });
      }
    }
    const apiKey = String(env.OPENAI_API_KEY || '').trim();
    if (!apiKey) {
      return res.status(200).json({
        ok: false,
        fallback: true,
        reason: 'no_api_key',
        engine: localReport ? 'localAstraCore' : null,
        report: localReport,
        message: 'OPENAI_API_KEY tanımlı değil; rapor yerel uzman kopyasından (localAstraCore) üretildi.'
      });
    }
    if (rememberFetch() > 30) {
      return res.status(200).json({
        ok: false,
        fallback: true,
        reason: 'rate_limited',
        engine: localReport ? 'localAstraCore' : null,
        report: localReport,
        message: 'Dakikada 30 istek sınırı aşıldı; rapor yerel uzman kopyasından üretildi.'
      });
    }
    if (typeof fetchImpl !== 'function') {
      return res.status(200).json({ ok: false, fallback: true, reason: 'no_fetch', engine: localReport ? 'localAstraCore' : null, report: localReport });
    }
    const model = String(env.ASTRA_MODEL || DEFAULT_MODEL);
    const fallbackModel = String(env.ASTRA_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { controller?.abort(); } catch { /* ignore */ }
        reject(providerError('timeout', 0));
      }, Number(env.ASTRA_TIMEOUT_MS) || TIMEOUT_MS);
    });
    try {
      const scopedEnv = { ...env, OPENAI_API_KEY: apiKey };
      const attempts = [
        { model, variant: 'full' },
        { model, variant: 'minimal' }
      ];
      if (fallbackModel !== model) attempts.push({ model: fallbackModel, variant: 'minimal' });
      let result = null;
      let lastError = null;
      for (const attempt of attempts) {
        try {
          result = await Promise.race([
            callModel({ env: scopedEnv, fetchImpl, payload, model: attempt.model, variant: attempt.variant, signal: controller?.signal }),
            timeout
          ]);
          break;
        } catch (error) {
          lastError = error;
          if (error?.reason === 'timeout') break;
        }
      }
      if (!result) throw lastError || providerError('provider_error', 0);
      let parsed = null;
      // Bazı modeller JSON'u ```json çiti içinde döndürür; çit temizlenir (içerik uydurulmaz).
      const cleaned = String(result.content).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
      try { parsed = JSON.parse(cleaned); } catch { parsed = null; }
      if (!parsed || typeof parsed !== 'object') {
        return res.status(200).json({ ok: false, fallback: true, reason: 'invalid_output', model: result.model, engine: localReport ? 'localAstraCore' : null, report: localReport });
      }
      const report = sanitizeReport(parsed, payload);
      if (cacheKey) cache.set(cacheKey, { at: clock(), model: result.model, report, modelEvaluated: true });
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      return res.status(200).json({
        ok: true,
        model: result.model,
        report,
        modelEvaluated: true,
        usage: result.usage || null,
        // Denetim izi: canlı Şef'in gördüğü yerel uzman özeti istemciye de döner (panelde gösterilir).
        localCore: localCoreSummary(localReport)
      });
    } catch (error) {
      const reason = error?.reason || 'provider_error';
      return res.status(200).json({
        ok: false,
        fallback: true,
        reason,
        // Teşhis: sağlayıcı HTTP durumu (gizli bilgi yok). İstemci yalnız günlük/etiket için okur.
        status: Number(error?.status) || null,
        // Kesintisiz devir teslim: canlı model yoksa YEREL UZMAN KOPYASI raporu döner.
        engine: localReport ? 'localAstraCore' : null,
        report: localReport,
        message: reason === 'timeout'
          ? 'Baş Orkestratör zamanında yanıt veremedi; rapor yerel uzman kopyasından üretildi.'
          : 'Baş Orkestratör şu an yanıt veremiyor; rapor yerel uzman kopyasından üretildi.'
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

module.exports = createAstraOrchestratorHandler();
module.exports.createAstraOrchestratorHandler = createAstraOrchestratorHandler;
module.exports.promptPayload = promptPayload;
module.exports.localCoreSummary = localCoreSummary;
module.exports.localCoreReport = localCoreReport;
module.exports.localCoreDigest = localCoreDigest;
module.exports.sanitizeReport = sanitizeReport;
module.exports.classifyProviderFailure = classifyProviderFailure;
module.exports.findForbiddenKey = findForbiddenKey;
module.exports.SYSTEM_PROMPT = SYSTEM_PROMPT;
module.exports.DEFAULT_MODEL = DEFAULT_MODEL;
module.exports.DEFAULT_FALLBACK_MODEL = DEFAULT_FALLBACK_MODEL;
module.exports.MAX_BODY_BYTES = MAX_BODY_BYTES;
module.exports.TIMEOUT_MS = TIMEOUT_MS;
