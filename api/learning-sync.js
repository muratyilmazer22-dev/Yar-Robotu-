// ============================================================================
// v326.0 — ÖĞRENME HAFIZASI BULUT SENKRONİZASYONU (/api/learning-sync)
// ----------------------------------------------------------------------------
// Vercel deploy sonrası öğrenilen katsayıların sıfırlanmaması için hibrit kalıcı
// hafıza katmanının sunucu ucu.
//   * POSTGRES_URL / DATABASE_URL tanımlıysa: PostgreSQL'e yazar/okur; tablo ilk
//     kullanımda otomatik oluşturulur (CREATE TABLE IF NOT EXISTS).
//   * SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY /
//     SUPABASE_SECRET_KEY tanımlıysa: Supabase REST (learning_state tablosu)
//     üzerinden yazar/okur. Publishable anahtar yalnızca RLS izin veriyorsa çalışır.
//   * GET (anahtarsız) durum ucu tabloyu/anahtarı yoklar; eksik tablo veya yetki
//     hatası `cloud:false` + açıklayıcı kod olarak döner.
//   * Hiçbiri tanımlı değilse: { cloud:false } döner; istemci IndexedDB +
//     JSON yedek yoluna düşer ve kesintisiz çalışır.
//
// KİMLİK (v346.2): okuma ve yazma Firebase oturumu ister ve her hesap yalnız kendi kaydına
// erişir. Oturumsuz ziyaretçi yalnız durum ucunu görür, öğrenme hafızası cihazında kalır.
//
// Bu uç nokta YALNIZ öğrenme kayıtlarını saklar; puanlama, kupon ve arşiv
// verisine dokunmaz.
// ============================================================================
const crypto = require('node:crypto');
const { cloudConfig } = require('../lib/learning-storage');
const { verifyFirebaseIdToken } = require('../lib/history-import-security');

const MAX_VALUE_BYTES = 1_500_000;
// v346.2'den önce tüm ziyaretçiler TEK ortak kaydı paylaşıyordu. Kendi kaydı henüz olmayan
// hesap bu eski ortak kaydı bir kez başlangıç değeri olarak OKUR; ona bir daha yazılmaz.
const LEGACY_SEED_KEYS = new Set(['learning-state']);
const KEY_PATTERN = /^[A-Za-z0-9_-]{1,60}$/;
const TABLE = 'learning_state';

let postgresPool = null;

function jsonBody(req) {
  if (!req?.body) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(String(req.body)); } catch { return {}; }
}

function bearerToken(req) {
  const header = req?.headers?.authorization || req?.headers?.Authorization || '';
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
}

// Sabit zamanlı karşılaştırma: yönetici anahtarı uzunluk/önek sızdırmaz.
function sameSecret(actual, expected) {
  if (!actual || !expected) return false;
  const left = Buffer.from(String(actual));
  const right = Buffer.from(String(expected));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Hesap kaydının depo anahtarı. KEY_PATTERN ":" kabul etmediği için hiçbir istemci sorgusu
// başka bir hesabın kaydını adresleyemez.
function accountKey(ownerId, key) {
  return `u:${ownerId}:${key}`;
}

function valueBytes(value) {
  try { return Buffer.byteLength(JSON.stringify(value), 'utf8'); } catch { return Infinity; }
}

function createPostgresStore(connectionString) {
  const { Pool } = require('pg');
  if (!postgresPool) {
    postgresPool = new Pool({ connectionString, max: 2, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000 });
  }
  let ready = null;
  async function ensureTable() {
    if (!ready) {
      ready = postgresPool.query(`create table if not exists ${TABLE} (
        owner_key text primary key,
        value jsonb not null,
        updated_at timestamptz not null default now()
      )`).catch((error) => { ready = null; throw error; });
    }
    return ready;
  }
  return {
    provider: 'postgres',
    async ping() {
      await ensureTable();
      await postgresPool.query('select 1');
      return true;
    },
    async get(key) {
      await ensureTable();
      const result = await postgresPool.query(`select value, updated_at from ${TABLE} where owner_key = $1`, [key]);
      if (!result.rows.length) return null;
      return { value: result.rows[0].value, updatedAt: result.rows[0].updated_at };
    },
    async put(key, value) {
      await ensureTable();
      const result = await postgresPool.query(
        `insert into ${TABLE} (owner_key, value, updated_at) values ($1, $2::jsonb, now())
         on conflict (owner_key) do update set value = excluded.value, updated_at = now()
         returning updated_at`,
        [key, JSON.stringify(value)]
      );
      return result.rows[0]?.updated_at || null;
    },
    async del(key) {
      await ensureTable();
      await postgresPool.query(`delete from ${TABLE} where owner_key = $1`, [key]);
      return true;
    }
  };
}

function supabaseError(status, detail = '') {
  const error = new Error(`Supabase ${status}${detail ? `: ${detail}` : ''}`);
  if (status === 404) error.code = 'cloud_table_missing';
  else if (status === 401 || status === 403) error.code = 'cloud_auth_failed';
  else error.code = `supabase_${status}`;
  return error;
}

function createSupabaseStore({ url, key, fetchImpl }) {
  const base = String(url).replace(/\/+$/, '');
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json'
  };
  const endpoint = `${base}/rest/v1/${TABLE}`;
  async function readError(response) {
    const payload = await response.json().catch(() => null);
    const detail = payload?.message || payload?.hint || payload?.code || '';
    return supabaseError(response.status, String(detail).slice(0, 180));
  }
  return {
    provider: 'supabase',
    // Tablo yoksa veya anahtar yetkisizse durumu yazmadan önce görünür kılar.
    async ping() {
      const response = await fetchImpl(`${endpoint}?select=owner_key&limit=1`, { headers });
      if (!response.ok) throw await readError(response);
      return true;
    },
    async get(ownerKey) {
      const response = await fetchImpl(`${endpoint}?owner_key=eq.${encodeURIComponent(ownerKey)}&select=value,updated_at&limit=1`, { headers });
      if (!response.ok) throw await readError(response);
      const rows = await response.json();
      if (!Array.isArray(rows) || !rows.length) return null;
      return { value: rows[0].value, updatedAt: rows[0].updated_at };
    },
    async put(ownerKey, value) {
      const response = await fetchImpl(`${endpoint}?on_conflict=owner_key`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({ owner_key: ownerKey, value, updated_at: new Date().toISOString() })
      });
      if (!response.ok) throw await readError(response);
      return new Date().toISOString();
    },
    async del(ownerKey) {
      const response = await fetchImpl(`${endpoint}?owner_key=eq.${encodeURIComponent(ownerKey)}`, { method: 'DELETE', headers });
      if (!response.ok) throw await readError(response);
      return true;
    }
  };
}

function createLearningSyncHandler(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const clock = options.clock || (() => Date.now());
  const verifyToken = options.verifyToken || verifyFirebaseIdToken;
  let storePromise = null;

  function store() {
    if (storePromise) return storePromise;
    storePromise = (async () => {
      const config = cloudConfig(env);
      if (config.provider === 'postgres') {
        return createPostgresStore(env.POSTGRES_URL || env.DATABASE_URL || env.SUPABASE_POSTGRES_URL_NON_POOLING || env.SUPABASE_POSTGRES_URL || env.SUPABASE_DB_URL);
      }
      if (config.provider === 'supabase') {
        if (typeof fetchImpl !== 'function') throw new Error('Supabase için fetch kullanılamıyor.');
        return createSupabaseStore({ url: config.url, key: config.key, fetchImpl });
      }
      return null;
    })().catch((error) => { storePromise = null; throw error; });
    return storePromise;
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const method = String(req.method || 'GET').toUpperCase();
    if (!['GET', 'PUT', 'DELETE'].includes(method)) {
      res.setHeader('Allow', 'GET, PUT, DELETE');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const expectedToken = String(env.LEARNING_SYNC_TOKEN || '');
    // v346.2 — KİMLİK: (a) LEARNING_SYNC_TOKEN = yönetici, ortak ham kaydı görür; (b) Firebase
    // oturumu = yalnız kendi hesabının kaydı; (c) oturumsuz = yalnız durum ucu.
    const token = bearerToken(req);
    const isAdmin = sameSecret(token, expectedToken);
    const ownerId = token && !isAdmin ? await verifyToken(token) : null;
    if (expectedToken && !isAdmin && !ownerId) {
      return res.status(401).json({ error: 'Öğrenme senkronizasyonu için yetki gerekli.' });
    }
    const query = req.query || {};
    const key = typeof query.key === 'string' ? query.key : '';

    let activeStore = null;
    let storeError = null;
    try { activeStore = await store(); } catch (error) { storeError = error; }
    if (!activeStore) {
      if (storeError) {
        return res.status(503).json({ cloud: false, error: 'Öğrenme bulut deposuna ulaşılamadı.', code: storeError.code || 'cloud_unavailable' });
      }
      return res.status(200).json({
        cloud: false,
        provider: null,
        message: 'Bulut veritabanı tanımlı değil; öğrenme kayıtları IndexedDB ve JSON yedeği ile korunuyor.',
        time: new Date(clock()).toISOString()
      });
    }

    try {
      if (method === 'GET' && !key) {
        // Durum ucu tabloyu/anahtarı gerçekten yoklar; böylece arayüz "bulut bağlı"
        // derken eksik tablo veya yetkisiz publishable anahtar gizlenmez.
        if (typeof activeStore.ping === 'function') {
          try {
            await activeStore.ping();
          } catch (error) {
            const code = error?.code || 'cloud_unavailable';
            return res.status(200).json({
              cloud: false,
              configured: true,
              provider: activeStore.provider,
              ready: false,
              error: code === 'cloud_table_missing'
                ? 'Supabase learning_state tablosu yok. db/migrations/20261221_learning_state.sql dosyasını Supabase SQL Editor’da çalıştırın.'
                : code === 'cloud_auth_failed'
                  ? 'Supabase anahtarı yazma yetkisine sahip değil. Vercel’e SUPABASE_SERVICE_ROLE_KEY (veya SUPABASE_SECRET_KEY) ekleyin.'
                  : 'Bulut öğrenme deposu şu an yanıt vermiyor; yerel IndexedDB/JSON yedeği kullanılıyor.',
              code,
              time: new Date(clock()).toISOString()
            });
          }
        }
        return res.status(200).json({ cloud: true, configured: true, ready: true, provider: activeStore.provider, time: new Date(clock()).toISOString() });
      }
      if (!KEY_PATTERN.test(key)) {
        return res.status(400).json({ cloud: true, error: 'Geçersiz anahtar.', code: 'invalid_key' });
      }
      const storeKey = isAdmin ? key : ownerId ? accountKey(ownerId, key) : null;
      if (method === 'GET') {
        if (!storeKey) {
          return res.status(200).json({
            cloud: true, provider: activeStore.provider, key, value: null, updatedAt: null, code: 'login_required'
          });
        }
        let record = await activeStore.get(storeKey);
        if (!record && ownerId && LEGACY_SEED_KEYS.has(key)) record = await activeStore.get(key);
        return res.status(200).json({
          cloud: true,
          provider: activeStore.provider,
          key,
          value: record?.value ?? null,
          updatedAt: record?.updatedAt || null
        });
      }
      if (method === 'DELETE') {
        // v330/v346.2 — YETKİSİZ SİLME KAPALI (fail-closed): hesap yalnız kendi kaydını,
        // yönetici anahtarı ham kaydı silebilir.
        if (!storeKey) {
          return res.status(403).json({
            cloud: true,
            provider: activeStore.provider,
            key,
            error: 'Yetkisiz silme reddedildi. Öğrenme kaydını silmek için hesabınıza giriş yapın.',
            code: 'delete_requires_token'
          });
        }
        await activeStore.del(storeKey);
        return res.status(200).json({ ok: true, cloud: true, provider: activeStore.provider, key });
      }
      if (!storeKey) {
        return res.status(401).json({
          cloud: true,
          provider: activeStore.provider,
          key,
          error: 'Buluta kaydetmek için hesabınıza giriş yapın; kayıt bu cihazda korunuyor.',
          code: 'login_required'
        });
      }
      const body = jsonBody(req);
      if (!body || typeof body !== 'object' || body.key !== key) {
        return res.status(400).json({ cloud: true, error: 'Gövde { key, value } biçiminde olmalı.', code: 'invalid_body' });
      }
      if (body.value === undefined || body.value === null) {
        return res.status(400).json({ cloud: true, error: 'Değer boş olamaz.', code: 'invalid_value' });
      }
      if (valueBytes(body.value) > MAX_VALUE_BYTES) {
        return res.status(413).json({ cloud: true, error: 'Öğrenme kaydı boyut sınırını aştı.', code: 'value_too_large' });
      }
      const updatedAt = await activeStore.put(storeKey, body.value);
      return res.status(200).json({ ok: true, cloud: true, provider: activeStore.provider, key, updatedAt });
    } catch (error) {
      const code = error?.code || 'cloud_error';
      console.error('learning-sync error', code, String(error?.message || error).slice(0, 200));
      return res.status(503).json({
        cloud: true,
        provider: activeStore.provider,
        error: code === 'cloud_table_missing'
          ? 'Bulut tablosu (learning_state) henüz oluşturulmadı.'
          : code === 'cloud_auth_failed'
            ? 'Supabase anahtarı bu tabloya yazma yetkisine sahip değil.'
            : 'Öğrenme bulut deposu geçici olarak kullanılamıyor.',
        code
      });
    }
  };
}

module.exports = createLearningSyncHandler();
module.exports.createLearningSyncHandler = createLearningSyncHandler;
module.exports.createPostgresStore = createPostgresStore;
module.exports.createSupabaseStore = createSupabaseStore;
module.exports.accountKey = accountKey;
module.exports.jsonBody = jsonBody;
module.exports.MAX_VALUE_BYTES = MAX_VALUE_BYTES;
