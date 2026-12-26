const { createCloudStore } = require('../lib/cloud-store');
const { verifyFirebaseIdToken: defaultVerifyToken } = require('../lib/history-import-security');

const ALLOWED_ROLES = new Set(['sire', 'damSire']);
const MAX_QUEUE = 5000;

function cleanEntries(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 500) return [];
  const unique = new Map();
  for (const entry of entries) {
    const normalizedName = String(entry?.normalizedName || '').trim().slice(0, 100);
    const displayName = String(entry?.displayName || normalizedName).trim().slice(0, 100);
    if (!normalizedName || !displayName) continue;
    const roles = Array.isArray(entry.roles) ? [...new Set(entry.roles.filter((role) => ALLOWED_ROLES.has(role)))] : [];
    unique.set(normalizedName, { normalizedName, displayName, roles });
  }
  return [...unique.values()];
}

function createUserAncestorsHandler({ store, verifyToken = defaultVerifyToken } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    const authorization = req.headers?.authorization || req.headers?.Authorization;
    const idToken = typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const ownerId = await verifyToken(idToken);
    if (!ownerId) return res.status(401).json({ error: 'Kişisel pedigri kuyruğu için geçerli hesap oturumu gerekli.' });

    try {
      const activeStore = store || createCloudStore();
      if (!activeStore) throw Object.assign(new Error('Supabase yapılandırılmadı.'), { code: 'cloud_not_configured' });
      const key = `u:${ownerId}:unknown-ancestors`;
      const current = (await activeStore.get(key))?.value?.entries || [];
      if (req.method === 'GET') return res.status(200).json({ entries: current });

      const known = new Set(current.map((entry) => entry.normalizedName));
      const added = cleanEntries(req.body?.entries).filter((entry) => !known.has(entry.normalizedName));
      if (added.length) {
        const entries = [...current, ...added.map((entry) => ({ ...entry, createdAt: new Date().toISOString() }))].slice(-MAX_QUEUE)
          .sort((a, b) => a.normalizedName.localeCompare(b.normalizedName, 'tr'));
        await activeStore.put([{ key, value: { entries } }]);
      }
      return res.status(200).json({ added: added.length });
    } catch (error) {
      console.error('[user-ancestors] Supabase işlemi başarısız:', error?.code || error?.name || 'USER_ANCESTORS_FAILED');
      return res.status(503).json({ error: 'Supabase pedigri kuyruğu şu anda kullanılamıyor.' });
    }
  };
}

module.exports = createUserAncestorsHandler();
module.exports.createUserAncestorsHandler = createUserAncestorsHandler;
module.exports.cleanEntries = cleanEntries;
