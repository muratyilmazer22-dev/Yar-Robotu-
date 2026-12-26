// ============================================================================
// v326.0 — HİBRİT ÖĞRENME HAFIZASI (window.RaceLearningStorage)
// ----------------------------------------------------------------------------
// Öğrenilen robot katsayıları, orkestratör kalibrasyonu, risk eşikleri ve karar
// defteri için kalıcı depolama katmanı. İki yol birlikte çalışır:
//   * Bulut: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY veya POSTGRES_URL tanımlıysa
//     /api/learning-sync üzerinden kalıcı veritabanına yazar/okur.
//   * Yerel: bulut tanımlı değilse veya ulaşılamazsa IndexedDB, o da yoksa
//     localStorage ve JSON Dışa/İçe Aktar (Yedekle/Geri Yükle) kullanılır.
//
// KIRMIZI ÇİZGİ: bu modül puanlama ağırlıklarını, KURAL A bütçe dağıtımını,
// arşiv veri şemasını ve kupon matematiğini DEĞİŞTİRMEZ. Yalnız kendi öğrenme
// kayıtlarını saklar. Saf yardımcılar deterministiktir; saat ve depolama
// adaptörleri dışarıdan enjekte edilir.
// ============================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RaceLearningStorage = factory(root);
})(typeof globalThis === 'undefined' ? this : globalThis, function (root) {
  const VERSION = 'learning-storage-1.0.0';
  const STATE_KEY = 'learning-state';
  const PROBE_KEY = 'learning-probe';
  const DB_NAME = 'race-learning-memory';
  const DB_STORE = 'learning';
  const MAX_LEDGER_ENTRIES = 600;
  const MAX_STATE_BYTES = 1_500_000;
  const MAX_BULLETINS = 20;
  const MAX_BULLETIN_TEXT = 400_000;
  const MAX_BULLETIN_TOTAL_CHARS = 1_200_000;
  const PROBE_TIMEOUT_MS = 6000;

  const EMPTY_STATE = Object.freeze({
    version: 1,
    updatedAt: null,
    samples: Object.freeze({ races: 0, outcomes: 0, bots: 0 }),
    robotScorecards: Object.freeze({}),
    orchestrator: Object.freeze({ contexts: {}, overall: null }),
    riskThresholds: Object.freeze({}),
    ledger: Object.freeze([]),
    bulletins: Object.freeze([]),
    diagnostics: Object.freeze([]),
    processed: Object.freeze([])
  });

  function num(value, fallback = null) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function clamp(value, min, max) {
    const parsed = num(value, min);
    return Math.min(max, Math.max(min, parsed));
  }

  // Ani sapma koruması: her güncelleme adımı ±%15 ile sınırlıdır. Nihai katsayı
  // 0.50–1.50 aralığının dışına çıkamaz (aşırı güven/aşırı silme yok).
  //
  // v340.0 — ÖLÇÜLMÜŞ KUSUR: bu fonksiyon ADIM sınırını (1 ± %15) SAKLANAN değere de
  // uyguluyordu, çünkü `normalizeBucket` de onu çağırıyordu. Sonuç: ulaşılabilir katsayı
  // aralığı 0,50–1,50 değil **0,85–1,15** oluyordu ve kayıt her normalize edildiğinde
  // öğrenilmiş değer sessizce kırpılıyordu. Ölçüm (gerçek motor, 40 kusursuz gözlem):
  // motor katsayısı **1,175** üretti → `save()` sonrası **1,15**'e düştü; aynı şekilde
  // 0,80 olan bir katsayı 0,85'e YÜKSELTİLİYORDU. Düzeltme: adım sınırı güncelleme anında
  // kalır (`learning-engine` `stepFactor`), saklanan değer yalnız nihai bantla sınırlanır.
  function clampFactor(value, { min = 0.5, max = 1.5, step = 0.15 } = {}) {
    const parsed = num(value, 1);
    const bounded = Math.min(1 + step, Math.max(1 - step, parsed));
    return Math.round(clamp(bounded, min, max) * 1000) / 1000;
  }

  // Saklanan katsayı: yalnız nihai bant (0,50–1,50). Adım sınırı burada UYGULANMAZ.
  function finalFactor(value, { min = 0.5, max = 1.5 } = {}) {
    return Math.round(clamp(num(value, 1), min, max) * 1000) / 1000;
  }

  function fnv1a(text) {
    let hash = 0x811c9dc5;
    const value = String(text ?? '');
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  // Anahtar sırasından bağımsız deterministik JSON (hash karşılaştırması için).
  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
    }
    return JSON.stringify(value ?? null);
  }

  function hashPayload(value) {
    return fnv1a(stableStringify(value)).toString(16).padStart(8, '0');
  }

  function fold(value) {
    return String(value ?? '')
      .toLocaleLowerCase('tr-TR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'genel';
  }

  function contextKey({ venue, surface, raceType, foreign } = {}) {
    return [fold(venue), fold(surface), fold(raceType), foreign ? 'yabanci' : 'yerli'].join('|');
  }

  function normalizeBucket(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      samples: Math.max(0, Math.round(num(raw.samples, 0))),
      hits: Math.max(0, Math.round(num(raw.hits, 0))),
      top3: Math.max(0, Math.round(num(raw.top3, 0))),
      ...(num(raw.expected, null) === null ? {} : { expected: Math.max(0, num(raw.expected, 0)) }),
      factor: finalFactor(num(raw.factor, 1)),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    };
  }

  function normalizeContexts(raw) {
    const contexts = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return contexts;
    for (const [key, value] of Object.entries(raw)) {
      const bucket = normalizeBucket(value);
      if (bucket) contexts[String(key)] = bucket;
    }
    return contexts;
  }

  function normalizeScorecard(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      botId: String(raw.botId || '').slice(0, 60),
      contexts: normalizeContexts(raw.contexts),
      overall: normalizeBucket(raw.overall)
    };
  }

  function normalizePool(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const scorecards = {};
    if (source.robotScorecards && typeof source.robotScorecards === 'object' && !Array.isArray(source.robotScorecards)) {
      for (const [botId, card] of Object.entries(source.robotScorecards)) {
        const normalized = normalizeScorecard({ ...card, botId });
        if (normalized && normalized.botId) scorecards[normalized.botId] = normalized;
      }
    }
    const riskThresholds = {};
    if (source.riskThresholds && typeof source.riskThresholds === 'object' && !Array.isArray(source.riskThresholds)) {
      for (const [key, value] of Object.entries(source.riskThresholds)) {
        if (!value || typeof value !== 'object') continue;
        riskThresholds[String(key)] = {
          minPicks: clamp(num(value.minPicks, 2), 1, 6),
          samples: Math.max(0, Math.round(num(value.samples, 0))),
          losses: Math.max(0, Math.round(num(value.losses, 0))),
          updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null
        };
      }
    }
    return {
      robotScorecards: scorecards,
      orchestrator: {
        contexts: normalizeContexts(source.orchestrator?.contexts),
        overall: normalizeBucket(source.orchestrator?.overall)
      },
      riskThresholds,
      samples: {
        races: Math.max(0, Math.round(num(source.samples?.races, 0))),
        outcomes: Math.max(0, Math.round(num(source.samples?.outcomes, 0))),
        bots: Math.max(0, Math.round(num(source.samples?.bots, 0)))
      }
    };
  }

  function normalizeBulletin(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = String(raw.text || raw.rawText || '');
    if (!raw.id || !text.trim()) return null;
    const races = Array.isArray(raw.races) ? raw.races.slice(0, 40) : [];
    const analysis = Array.isArray(raw.analysis) ? raw.analysis.slice(0, 40) : [];
    const result = raw.result && typeof raw.result === 'object' ? raw.result : null;
    return {
      id: String(raw.id).slice(0, 100),
      fingerprint: String(raw.fingerprint || raw.id).slice(0, 100),
      date: String(raw.date || '').slice(0, 10),
      city: String(raw.city || '').slice(0, 80),
      countryCode: String(raw.countryCode || '').toLocaleUpperCase('tr-TR').slice(0, 8),
      foreign: raw.foreign === true,
      text: text.slice(0, MAX_BULLETIN_TEXT),
      textLength: Math.max(0, Math.round(num(raw.textLength, text.length) || 0)),
      races,
      analysis,
      telemetry: raw.telemetry && typeof raw.telemetry === 'object' ? raw.telemetry : null,
      result,
      resultLinked: raw.resultLinked === true,
      savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null
    };
  }

  function normalizeBulletins(raw) {
    const rows = (Array.isArray(raw) ? raw : [])
      .map(normalizeBulletin)
      .filter(Boolean)
      .sort((a, b) => String(b.updatedAt || b.savedAt || '').localeCompare(String(a.updatedAt || a.savedAt || '')));
    const kept = [];
    let chars = 0;
    for (const row of rows) {
      const charsOfRow = String(row.text || '').length;
      if (kept.length >= MAX_BULLETINS) break;
      if (kept.length && chars + charsOfRow > MAX_BULLETIN_TOTAL_CHARS) break;
      kept.push(row);
      chars += charsOfRow;
    }
    return kept;
  }

  function normalizeLearningState(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const scorecards = {};
    if (source.robotScorecards && typeof source.robotScorecards === 'object' && !Array.isArray(source.robotScorecards)) {
      for (const [botId, card] of Object.entries(source.robotScorecards)) {
        const normalized = normalizeScorecard({ ...card, botId });
        if (normalized && normalized.botId) scorecards[normalized.botId] = normalized;
      }
    }
    const riskThresholds = {};
    if (source.riskThresholds && typeof source.riskThresholds === 'object' && !Array.isArray(source.riskThresholds)) {
      for (const [key, value] of Object.entries(source.riskThresholds)) {
        if (!value || typeof value !== 'object') continue;
        riskThresholds[String(key)] = {
          minPicks: clamp(num(value.minPicks, 2), 1, 6),
          samples: Math.max(0, Math.round(num(value.samples, 0))),
          losses: Math.max(0, Math.round(num(value.losses, 0))),
          updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null
        };
      }
    }
    const ledger = Array.isArray(source.ledger)
      ? source.ledger.filter((entry) => entry && typeof entry === 'object').slice(-MAX_LEDGER_ENTRIES)
      : [];
    const diagnostics = Array.isArray(source.diagnostics)
      ? source.diagnostics.filter((entry) => entry && typeof entry === 'object').slice(-40)
      : [];
    const processed = Array.isArray(source.processed)
      ? [...new Set(source.processed.filter((key) => typeof key === 'string').map((key) => key.slice(0, 160)))].slice(-5000)
      : [];
    return {
      version: 1,
      updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null,
      samples: {
        races: Math.max(0, Math.round(num(source.samples?.races, 0))),
        outcomes: Math.max(0, Math.round(num(source.samples?.outcomes, 0))),
        bots: Math.max(0, Math.round(num(source.samples?.bots, 0)))
      },
      robotScorecards: scorecards,
      orchestrator: {
        contexts: normalizeContexts(source.orchestrator?.contexts),
        overall: normalizeBucket(source.orchestrator?.overall)
      },
      riskThresholds,
      pools: {
        domestic: normalizePool(source.pools?.domestic),
        foreign: normalizePool(source.pools?.foreign)
      },
      ledger,
      bulletins: normalizeBulletins(source.bulletins),
      diagnostics,
      processed
    };
  }

  function emptyState(nowIso = null) {
    return normalizeLearningState({ ...EMPTY_STATE, updatedAt: nowIso });
  }

  function newerBucket(left, right) {
    if (!left) return right || null;
    if (!right) return left;
    const leftAt = String(left.updatedAt || '');
    const rightAt = String(right.updatedAt || '');
    if (leftAt === rightAt) {
      // Aynı zaman damgasında daha büyük örneklem gerçeği temsil eder.
      return (num(right.samples, 0) > num(left.samples, 0)) ? right : left;
    }
    return rightAt > leftAt ? right : left;
  }

  function mergePool(baseRaw, incomingRaw) {
    const base = normalizePool(baseRaw);
    const incoming = normalizePool(incomingRaw);
    const merged = normalizePool(base);
    merged.samples = {
      races: Math.max(base.samples.races, incoming.samples.races),
      outcomes: Math.max(base.samples.outcomes, incoming.samples.outcomes),
      bots: Math.max(base.samples.bots, incoming.samples.bots)
    };
    for (const [botId, card] of Object.entries(incoming.robotScorecards)) {
      const current = merged.robotScorecards[botId] || { botId, contexts: {}, overall: null };
      const contexts = { ...current.contexts };
      for (const [key, bucket] of Object.entries(card.contexts)) contexts[key] = newerBucket(contexts[key], bucket);
      merged.robotScorecards[botId] = { botId, contexts, overall: newerBucket(current.overall, card.overall) };
    }
    const contexts = { ...merged.orchestrator.contexts };
    for (const [key, bucket] of Object.entries(incoming.orchestrator.contexts)) contexts[key] = newerBucket(contexts[key], bucket);
    merged.orchestrator = { contexts, overall: newerBucket(merged.orchestrator.overall, incoming.orchestrator.overall) };
    for (const [key, value] of Object.entries(incoming.riskThresholds)) {
      const current = merged.riskThresholds[key];
      if (!current || String(value.updatedAt || '') >= String(current.updatedAt || '')) merged.riskThresholds[key] = value;
    }
    return merged;
  }

  // Yerel ve bulut kopyalarını birleştirir: her bağlam için en yeni kayıt kazanır,
  // karar defteri kimlikle tekilleştirilir. Sayaçlar toplanmaz (mükerrer sayım yok).
  function mergeLearningStates(baseRaw, incomingRaw) {
    const base = normalizeLearningState(baseRaw);
    const incoming = normalizeLearningState(incomingRaw);
    const merged = normalizeLearningState(base);
    merged.samples = {
      races: Math.max(base.samples.races, incoming.samples.races),
      outcomes: Math.max(base.samples.outcomes, incoming.samples.outcomes),
      bots: Math.max(base.samples.bots, incoming.samples.bots)
    };
    for (const [botId, card] of Object.entries(incoming.robotScorecards)) {
      const current = merged.robotScorecards[botId] || { botId, contexts: {}, overall: null };
      const contexts = { ...current.contexts };
      for (const [key, bucket] of Object.entries(card.contexts)) {
        contexts[key] = newerBucket(contexts[key], bucket);
      }
      merged.robotScorecards[botId] = { botId, contexts, overall: newerBucket(current.overall, card.overall) };
    }
    const orchestratorContexts = { ...merged.orchestrator.contexts };
    for (const [key, bucket] of Object.entries(incoming.orchestrator.contexts)) {
      orchestratorContexts[key] = newerBucket(orchestratorContexts[key], bucket);
    }
    merged.orchestrator = {
      contexts: orchestratorContexts,
      overall: newerBucket(merged.orchestrator.overall, incoming.orchestrator.overall)
    };
    for (const [key, value] of Object.entries(incoming.riskThresholds)) {
      const current = merged.riskThresholds[key];
      if (!current || String(value.updatedAt || '') >= String(current.updatedAt || '')) merged.riskThresholds[key] = value;
    }
    merged.pools = {
      domestic: mergePool(merged.pools?.domestic, incoming.pools?.domestic),
      foreign: mergePool(merged.pools?.foreign, incoming.pools?.foreign)
    };
    const bulletinMap = new Map();
    for (const row of [...(merged.bulletins || []), ...(incoming.bulletins || [])]) {
      const current = bulletinMap.get(row.id);
      if (!current || String(row.updatedAt || row.savedAt || '') >= String(current.updatedAt || current.savedAt || '')) bulletinMap.set(row.id, row);
    }
    merged.bulletins = normalizeBulletins([...bulletinMap.values()]);
    const seen = new Set();
    const ledger = [];
    for (const entry of [...merged.ledger, ...incoming.ledger]) {
      const id = String(entry.id || hashPayload(entry));
      if (seen.has(id)) continue;
      seen.add(id);
      ledger.push({ ...entry, id });
    }
    merged.ledger = ledger.slice(-MAX_LEDGER_ENTRIES);
    merged.diagnostics = [...merged.diagnostics, ...incoming.diagnostics].slice(-40);
    merged.processed = [...new Set([...(base.processed || []), ...(incoming.processed || [])])].slice(-5000);
    const baseAt = String(base.updatedAt || '');
    const incomingAt = String(incoming.updatedAt || '');
    merged.updatedAt = incomingAt > baseAt ? incoming.updatedAt : base.updatedAt;
    return merged;
  }

  function exportJson(state) {
    return JSON.stringify(normalizeLearningState(state), null, 2);
  }

  function importJson(text) {
    try {
      const parsed = JSON.parse(String(text || ''));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Yedek biçimi geçersiz: kök nesne bekleniyor.' };
      }
      const state = normalizeLearningState(parsed);
      if (!state.robotScorecards || typeof state.robotScorecards !== 'object') {
        return { ok: false, error: 'Yedek biçimi geçersiz: robot karneleri okunamadı.' };
      }
      return { ok: true, state };
    } catch (error) {
      return { ok: false, error: error?.message || 'Yedek dosyası JSON olarak okunamadı.' };
    }
  }

  // ------------------------------------------------------------------ adapters
  function createMemoryAdapter(seed = {}) {
    const store = new Map(Object.entries(seed || {}));
    return {
      name: 'memory',
      available: true,
      async get(key) { return store.has(key) ? JSON.parse(JSON.stringify(store.get(key))) : null; },
      async set(key, value) { store.set(key, JSON.parse(JSON.stringify(value))); return true; },
      async del(key) { store.delete(key); return true; }
    };
  }

  function createIndexedDbAdapter(options = {}) {
    const idb = options.indexedDB || root?.indexedDB || null;
    const dbName = options.dbName || DB_NAME;
    const storeName = options.storeName || DB_STORE;
    let dbPromise = null;
    function open() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve) => {
        if (!idb) { resolve(null); return; }
        try {
          const request = idb.open(dbName, 1);
          request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains(storeName)) {
              request.result.createObjectStore(storeName, { keyPath: 'id' });
            }
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
      return dbPromise;
    }
    async function run(mode, action) {
      const db = await open();
      if (!db) throw new Error('IndexedDB kullanılamıyor.');
      return new Promise((resolve, reject) => {
        try {
          const transaction = db.transaction(storeName, mode);
          const store = transaction.objectStore(storeName);
          const request = action(store);
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => reject(request.error || new Error('IndexedDB isteği başarısız.'));
        } catch (error) { reject(error); }
      });
    }
    return {
      name: 'indexeddb',
      available: Boolean(idb),
      async get(key) {
        const row = await run('readonly', (store) => store.get(key));
        return row?.value ?? null;
      },
      async set(key, value) {
        await run('readwrite', (store) => store.put({ id: key, value }));
        return true;
      },
      async del(key) {
        await run('readwrite', (store) => store.delete(key));
        return true;
      }
    };
  }

  function createLocalStorageAdapter(options = {}) {
    const storage = options.storage || root?.localStorage || null;
    const prefix = options.prefix || 'race-learning:';
    return {
      name: 'localstorage',
      available: Boolean(storage),
      async get(key) {
        if (!storage) throw new Error('localStorage kullanılamıyor.');
        const raw = storage.getItem(prefix + key);
        return raw ? JSON.parse(raw) : null;
      },
      async set(key, value) {
        if (!storage) throw new Error('localStorage kullanılamıyor.');
        storage.setItem(prefix + key, JSON.stringify(value));
        return true;
      },
      async del(key) {
        if (!storage) throw new Error('localStorage kullanılamıyor.');
        storage.removeItem(prefix + key);
        return true;
      }
    };
  }

  function createCloudAdapter(options = {}) {
    const fetchImpl = options.fetchImpl === null ? null : (options.fetchImpl || root?.fetch || null);
    const endpoint = options.endpoint || '/api/learning-sync';
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const timeoutMs = num(options.timeoutMs, PROBE_TIMEOUT_MS);
    // v346.2 — bulut kaydı hesaba bağlıdır. `getAuthToken` verilmişse oturum yokken kayıt
    // isteği HİÇ gönderilmez: okuma null, yazma/silme `cloud_login_required` döner.
    const getAuthToken = typeof options.getAuthToken === 'function' ? options.getAuthToken : null;
    let configured = true;
    async function authHeaders(purpose) {
      if (!getAuthToken) return {};
      // Oturum yok → null (yerel yol). Oturum VAR ama anahtar alınamadı → hata: "kayıt boş"
      // sanılıp hesabın bulut kaydının üzerine yazılmasın.
      const token = await getAuthToken(purpose);
      return token ? { Authorization: `Bearer ${token}` } : null;
    }
    async function requireAuth() {
      const auth = await authHeaders('write');
      if (auth) return auth;
      const error = new Error('Buluta kaydetmek için hesabınıza giriş yapın.');
      error.code = 'cloud_login_required';
      throw error;
    }
    async function request(path, init = {}, auth = {}) {
      if (!fetchImpl) throw new Error('Bulut istemcisi yok.');
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        const response = await fetchImpl(path, { ...init, headers: { ...headers, ...auth }, signal: controller?.signal });
        const payload = await response.json().catch(() => null);
        if (payload && payload.cloud === false) configured = false;
        if (!response.ok) {
          const error = new Error(payload?.error || `Bulut isteği ${response.status} döndü.`);
          error.code = payload?.code || `http_${response.status}`;
          throw error;
        }
        return payload;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    return {
      name: 'cloud',
      available: Boolean(fetchImpl),
      async status() {
        try {
          const payload = await request(endpoint, { method: 'GET' });
          return { ok: true, cloud: payload?.cloud === true, provider: payload?.provider || null };
        } catch (error) {
          return { ok: false, cloud: false, provider: null, error: error?.code || error?.message || 'bulut_erisilemedi' };
        }
      },
      async get(key) {
        const auth = await authHeaders('read');
        if (!auth) return null;
        const payload = await request(`${endpoint}?key=${encodeURIComponent(key)}`, { method: 'GET' }, auth);
        if (payload?.cloud !== true) return null;
        if (getAuthToken && payload.code === 'login_required') {
          const error = new Error('Hesap oturumu sunucuda doğrulanamadı.');
          error.code = 'cloud_login_required';
          throw error;
        }
        return payload.value ?? null;
      },
      async set(key, value) {
        // ONARIM (v338.0): sunucu anahtarı SORGU DİZESİNDEN okur (`?key=`); gövdedeki `key`
        // yalnız eşleşme denetimidir. Sorgu gönderilmediği için her bulut YAZMASI 400
        // `invalid_key` ile reddediliyordu (GET çalışıyordu, bu yüzden okuma varmış gibi
        // görünüyordu). Ölçüm: PUT /api/learning-sync → 400; `?key=` eklendi → 200.
        const payload = await request(`${endpoint}?key=${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ key, value }) }, await requireAuth());
        if (payload?.cloud === false) {
          const error = new Error('Bulut yapılandırılmadı.');
          error.code = 'cloud_not_configured';
          throw error;
        }
        if (payload?.ok !== true) throw new Error(payload?.error || 'Bulut yazma reddedildi.');
        return true;
      },
      async del(key) {
        const payload = await request(`${endpoint}?key=${encodeURIComponent(key)}`, { method: 'DELETE' }, await requireAuth());
        return payload?.ok === true;
      },
      isConfigured() { return configured; }
    };
  }

  async function probeAdapter(adapter, options = {}) {
    const clock = options.clock || (() => Date.now());
    const started = clock();
    const steps = [];
    const at = new Date(clock()).toISOString();
    const payload = { id: PROBE_KEY, at, nonce: hashPayload({ at, key: PROBE_KEY, version: VERSION }) };
    let firstError = null;
    const record = (step, ok, note = '') => steps.push({ step, ok: Boolean(ok), note });
    try {
      await adapter.set(PROBE_KEY, payload);
      record('WRITE', true);
    } catch (error) {
      firstError = error;
      record('WRITE', false, error?.message || 'yazma hatası');
    }
    let readBack = null;
    try {
      readBack = await adapter.get(PROBE_KEY);
      record('READ', Boolean(readBack));
    } catch (error) {
      firstError = firstError || error;
      record('READ', false, error?.message || 'okuma hatası');
    }
    const verified = Boolean(readBack) && hashPayload(readBack) === hashPayload(payload);
    record('VERIFY', verified, verified ? 'hash eşleşti' : 'hash uyuşmadı');
    let persisted = null;
    try {
      persisted = await adapter.get(PROBE_KEY);
      record('PERSIST', Boolean(persisted) && hashPayload(persisted) === hashPayload(payload));
    } catch (error) {
      firstError = firstError || error;
      record('PERSIST', false, error?.message || 'kalıcılık okuması başarısız');
    }
    try {
      await adapter.del(PROBE_KEY);
      record('CLEANUP', true);
    } catch (error) {
      firstError = firstError || error;
      record('CLEANUP', false, error?.message || 'temizlik başarısız');
    }
    return {
      adapter: adapter.name,
      ok: steps.every((step) => step.ok),
      steps,
      latencyMs: Math.max(0, Math.round(clock() - started)),
      error: firstError ? String(firstError.message || firstError) : null
    };
  }

  // --------------------------------------------------------------- hybrid store
  function createHybridStore(options = {}) {
    const local = options.local || createMemoryAdapter();
    const cloud = options.cloud === undefined ? createCloudAdapter({ fetchImpl: null }) : options.cloud;
    const clock = options.clock || (() => Date.now());
    const maxLedger = num(options.maxLedger, MAX_LEDGER_ENTRIES);
    let lastSource = 'empty';
    let lastCloudError = null;

    async function load() {
      let localState = null;
      let localError = null;
      try { localState = await local.get(STATE_KEY); } catch (error) { localError = error; }
      let cloudState = null;
      lastCloudError = null;
      const cloudUsable = cloud?.available && (typeof cloud.isConfigured !== 'function' || cloud.isConfigured());
      if (cloudUsable) {
        try { cloudState = await cloud.get(STATE_KEY); } catch (error) { lastCloudError = error?.code || error?.message || 'bulut_okunamadi'; }
      }
      const base = normalizeLearningState(localState);
      const state = cloudState ? mergeLearningStates(base, cloudState) : base;
      state.ledger = state.ledger.slice(-maxLedger);
      lastSource = cloudState ? 'cloud' : (localState ? 'local' : 'empty');
      return { state, source: lastSource, localError: localError ? String(localError.message || localError) : null, cloudError: lastCloudError };
    }

    async function save(nextState) {
      const state = normalizeLearningState(nextState);
      state.ledger = state.ledger.slice(-maxLedger);
      state.updatedAt = new Date(clock()).toISOString();
      const encoded = JSON.stringify(state);
      if (BufferByteLength(encoded) > MAX_STATE_BYTES) {
        // Aşırı büyüme: karar defterini kırp, öğrenme kayıtlarını koru (veri kaybı yok).
        state.ledger = state.ledger.slice(-Math.max(50, Math.floor(maxLedger / 3)));
      }
      let savedLocal = false;
      let savedCloud = false;
      let localError = null;
      let cloudError = null;
      try { savedLocal = (await local.set(STATE_KEY, state)) !== false; } catch (error) { localError = error?.message || String(error); }
      const cloudUsable = cloud?.available && (typeof cloud.isConfigured !== 'function' || cloud.isConfigured());
      if (cloudUsable) {
        try { savedCloud = (await cloud.set(STATE_KEY, state)) !== false; } catch (error) { cloudError = error?.code || error?.message || 'bulut_yazilamadi'; }
      } else if (cloud?.available) {
        cloudError = 'cloud_not_configured';
      }
      lastCloudError = cloudError;
      lastSource = savedCloud ? 'cloud' : (savedLocal ? 'local' : 'none');
      return { savedLocal, savedCloud, source: lastSource, localError, cloudError };
    }

    async function probe(context = {}) {
      const localProbe = await probeAdapter(local, { clock });
      const cloudUsable = cloud?.available && (typeof cloud.isConfigured !== 'function' || cloud.isConfigured());
      const cloudProbe = cloudUsable ? await probeAdapter(cloud, { clock }) : null;
      let loaded = null;
      try { loaded = await load(); } catch { loaded = null; }
      const state = loaded?.state || emptyState(new Date(clock()).toISOString());
      const recordCount = {
        races: state.samples?.races || 0,
        outcomes: state.samples?.outcomes || 0,
        robots: Object.keys(state.robotScorecards || {}).length,
        ledger: Array.isArray(state.ledger) ? state.ledger.length : 0,
        bulletins: Array.isArray(state.bulletins) ? state.bulletins.length : 0,
        linkedBulletins: Array.isArray(state.bulletins) ? state.bulletins.filter((row) => row.resultLinked).length : 0
      };
      const active = cloudProbe?.ok ? 'Bulut DB Bağlı' : (localProbe.ok ? 'Yerel IndexedDB/Depolama Aktif' : 'Depolama Yok');
      return {
        ok: Boolean(localProbe.ok || cloudProbe?.ok),
        active,
        source: loaded?.source || lastSource,
        latencyMs: cloudProbe?.latencyMs ?? localProbe.latencyMs,
        cloud: cloudProbe ? { available: true, ok: cloudProbe.ok, latencyMs: cloudProbe.latencyMs, error: cloudProbe.error } : { available: false, ok: false, latencyMs: null, error: lastCloudError },
        local: { ok: localProbe.ok, adapter: localProbe.adapter, latencyMs: localProbe.latencyMs, error: localProbe.error },
        steps: [...localProbe.steps.map((step) => ({ ...step, layer: localProbe.adapter })), ...((cloudProbe?.steps || []).map((step) => ({ ...step, layer: 'cloud' })))],
        recordCount,
        checkedAt: new Date(clock()).toISOString(),
        ...(context || {})
      };
    }

    return {
      name: 'hybrid',
      local,
      cloud,
      load,
      save,
      probe,
      get lastSource() { return lastSource; },
      get lastCloudError() { return lastCloudError; }
    };
  }

  function BufferByteLength(text) {
    try {
      if (typeof Buffer !== 'undefined') return Buffer.byteLength(text, 'utf8');
    } catch { /* browser */ }
    return new TextEncoder().encode(text).length;
  }

  function cloudConfig(env = {}) {
    // Vercel/Supabase panelinde iki adlandırma biçimi de yaygın: klasik
    // SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY ve yeni NEXT_PUBLIC_SUPABASE_URL +
    // publishable/secret key. Sunucu tarafı gizli anahtarı tercih eder; publishable
    // anahtar yalnızca tabloda buna izin veren bir RLS politikası varsa çalışır.
    const supabaseUrl = String(env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    // Yeni Supabase anahtar biçimi (sb_secret_...) eski service-role değerinden önce gelir;
    // Vercel'de iki değişken birlikte kalmışsa yeni anahtar kullanılır. Boşluk/newline temizlenir.
    const secretKey = String(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || '').trim();
    const publishableKey = String(env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '').trim();
    const supabaseKey = secretKey || publishableKey;
    const postgresUrl = env.POSTGRES_URL || env.DATABASE_URL || env.SUPABASE_POSTGRES_URL_NON_POOLING || env.SUPABASE_POSTGRES_URL || env.SUPABASE_DB_URL || '';
    // Öğrenme katmanı için Supabase REST açıkça verilmişse onu tercih et; arşiv
    // Neon'da kalabilir. LEARNING_STORE=postgres ile eski davranışa dönülür.
    if (supabaseUrl && supabaseKey && String(env.LEARNING_STORE || '').toLowerCase() !== 'postgres') {
      return {
        provider: 'supabase',
        configured: true,
        url: supabaseUrl,
        key: supabaseKey,
        keyKind: secretKey ? 'secret' : 'publishable'
      };
    }
    if (postgresUrl) return { provider: 'postgres', configured: true };
    return { provider: null, configured: false };
  }

  return {
    VERSION,
    STATE_KEY,
    PROBE_KEY,
    DB_NAME,
    DB_STORE,
    MAX_LEDGER_ENTRIES,
    MAX_STATE_BYTES,
    EMPTY_STATE,
    clamp,
    clampFactor,
    finalFactor,
    fnv1a,
    stableStringify,
    hashPayload,
    contextKey,
    normalizeBucket,
    normalizeLearningState,
    emptyState,
    mergeLearningStates,
    exportJson,
    importJson,
    createMemoryAdapter,
    createIndexedDbAdapter,
    createLocalStorageAdapter,
    createCloudAdapter,
    createHybridStore,
    probeAdapter,
    cloudConfig
  };
});
