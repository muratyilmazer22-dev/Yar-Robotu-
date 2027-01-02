// Sunucunun TEK bulut deposu: Supabase REST üzerinden `learning_state` tablosu
// (db/migrations/20261221_learning_state.sql). Tablo anahtar → JSON kaydıdır; RLS açık ve
// herkese açık politika yoktur, yalnız sunucudaki gizli anahtar okuyup yazar.
//
// Anahtar aileleri:
//   u:<hesap>:<ad>            kişisel kayıt (öğrenme, analiz hafızası, pedigri kuyruğu)
//   archive:<gün>:<hipodrom>  resmî sonuç arşivi (toplantı başına bir kayıt)
//   workout:<gün>:<hipodrom>  galop arşivi (toplantı başına bir kayıt)
//   foreign:<gün>             yabancı koşu sonuçları, kısa biçimde (lib/foreign-form-store.js)
//   shared:<ad>               ortak model raporu ve geri test raporu
const { cloudConfig } = require('./learning-storage');

const TABLE = 'learning_state';
const PAGE = 100;
const TIMEOUT_MS = 12_000;

class CloudStoreError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'CloudStoreError';
    this.code = code;
  }
}

function errorCode(status) {
  if (status === 404) return 'cloud_table_missing';
  if (status === 401 || status === 403) return 'cloud_auth_failed';
  return `supabase_${status}`;
}

// Yapılandırma yoksa null döner; çağıran yerleşik dosyayla çalışmaya devam eder.
function createCloudStore({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = cloudConfig(env);
  if (!config.configured) return null;
  const endpoint = `${config.url.replace(/\/+$/, '')}/rest/v1/${TABLE}`;
  // Yeni anahtarlar (sb_secret_…) JWT değildir ve yalnız `apikey` ile gönderilir.
  const headers = { apikey: config.key, 'Content-Type': 'application/json', ...(config.key.startsWith('eyJ') ? { Authorization: `Bearer ${config.key}` } : {}) };

  async function request(params, init = {}, prefer = '') {
    let response;
    try {
      response = await fetchImpl(`${endpoint}?${new URLSearchParams(params)}`, {
        ...init,
        headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (error) {
      throw new CloudStoreError(`Supabase'e ulaşılamadı: ${error?.name || 'ağ hatası'}`, 'cloud_unavailable');
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new CloudStoreError(`Supabase ${response.status}: ${String(payload?.message || '').slice(0, 180)}`, errorCode(response.status));
    }
    const text = await response.text();
    return text ? JSON.parse(text) : [];
  }

  const rowOf = (key, value, updatedAt) => ({ owner_key: key, value, updated_at: updatedAt || new Date().toISOString() });
  const recordOf = (row) => ({ key: row.owner_key, value: row.value, updatedAt: new Date(row.updated_at).toISOString() });

  return {
    provider: config.provider,
    keyKind: config.keyKind,
    async ping() {
      await request({ select: 'owner_key', limit: '1' });
    },
    async get(key) {
      const [row] = await request({ owner_key: `eq.${key}`, select: 'owner_key,value,updated_at', limit: '1' });
      return row ? recordOf(row) : null;
    },
    // Bir önekin kayıtları, anahtara göre yeniden eskiye; `since` anahtarından eskiler okunmaz.
    async list(prefix, { limit = 1000, since = '' } = {}) {
      const records = [];
      for (let offset = 0; offset < limit; offset += PAGE) {
        const size = Math.min(PAGE, limit - offset);
        const page = await request({ owner_key: `like.${prefix}*`, select: 'owner_key,value,updated_at', order: 'owner_key.desc', limit: String(size), offset: String(offset) });
        const wanted = page.map(recordOf).filter((record) => record.key >= since);
        records.push(...wanted);
        if (wanted.length < size) break;
      }
      return records;
    },
    async put(entries) {
      const rows = entries.map(({ key, value, updatedAt }) => rowOf(key, value, updatedAt));
      if (rows.length) await request({ on_conflict: 'owner_key' }, { method: 'POST', body: JSON.stringify(rows) }, 'resolution=merge-duplicates,return=minimal');
      return rows.length;
    },
    // Yalnız kayıt yoksa yazar; başka sekme önce davrandıysa false.
    async insert(key, value, updatedAt) {
      const saved = await request({ on_conflict: 'owner_key', select: 'owner_key' }, { method: 'POST', body: JSON.stringify([rowOf(key, value, updatedAt)]) }, 'resolution=ignore-duplicates,return=representation');
      return saved.length > 0;
    },
    // Yalnız beklenen sürümün üstüne yazar (iyimser kilit).
    async replace(key, value, { expectedUpdatedAt, updatedAt }) {
      const saved = await request({ owner_key: `eq.${key}`, updated_at: `eq.${expectedUpdatedAt}`, select: 'owner_key' }, {
        method: 'PATCH', body: JSON.stringify({ value, updated_at: updatedAt })
      }, 'return=representation');
      return saved.length > 0;
    },
    async remove(key) {
      await request({ owner_key: `eq.${key}` }, { method: 'DELETE' }, 'return=minimal');
    }
  };
}

module.exports = { TABLE, CloudStoreError, createCloudStore };
