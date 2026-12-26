// ============================================================================
// v326.0 — ÖĞRENME HAFIZASI BULUT SENKRONİZASYONU (/api/learning-sync)
// ----------------------------------------------------------------------------
// Vercel deploy sonrası öğrenilen katsayıların sıfırlanmaması için hibrit kalıcı
// hafıza katmanının sunucu ucu.
//   * SUPABASE_URL (veya NEXT_PUBLIC_SUPABASE_URL) + SUPABASE_SECRET_KEY (veya
//     SUPABASE_SERVICE_ROLE_KEY) tanımlıysa Supabase REST üzerinden yazar/okur
//     (lib/cloud-store.js). Publishable anahtar yalnızca RLS izin veriyorsa çalışır.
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
const { createCloudStore } = require('../lib/cloud-store');
const { verifyFirebaseIdToken } = require('../lib/history-import-security');

const MAX_VALUE_BYTES = 1_500_000;
// v346.2'den önce tüm ziyaretçiler TEK ortak kaydı paylaşıyordu. Kendi kaydı henüz olmayan
// hesap bu eski ortak kaydı bir kez başlangıç değeri olarak OKUR; ona bir daha yazılmaz.
const LEGACY_SEED_KEYS = new Set(['learning-state']);
const KEY_PATTERN = /^[A-Za-z0-9_-]{1,60}$/;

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

function createLearningSyncHandler(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const clock = options.clock || (() => Date.now());
  const verifyToken = options.verifyToken || verifyFirebaseIdToken;
  const activeStore = createCloudStore({ env, fetchImpl });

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

    if (!activeStore) {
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
        return res.status(200).json({ cloud: true, configured: true, ready: true, provider: activeStore.provider, keyKind: activeStore.keyKind, time: new Date(clock()).toISOString() });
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
        await activeStore.remove(storeKey);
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
      const updatedAt = new Date(clock()).toISOString();
      await activeStore.put([{ key: storeKey, value: body.value, updatedAt }]);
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
module.exports.accountKey = accountKey;
module.exports.jsonBody = jsonBody;
module.exports.MAX_VALUE_BYTES = MAX_VALUE_BYTES;
