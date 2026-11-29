const { asc, eq } = require('drizzle-orm');
const { userUnknownAncestors } = require('../lib/db/schema');
const { verifyFirebaseIdToken: defaultVerifyToken } = require('../lib/history-import-security');

const ALLOWED_ROLES = new Set(['sire', 'damSire']);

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

function createUserAncestorsHandler({ database, verifyToken = defaultVerifyToken } = {}) {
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
      const activeDatabase = database || require('../lib/db').db;
      if (req.method === 'GET') {
        const entries = await activeDatabase.select({
          normalizedName: userUnknownAncestors.normalizedName,
          displayName: userUnknownAncestors.displayName,
          roles: userUnknownAncestors.roles,
          createdAt: userUnknownAncestors.createdAt
        }).from(userUnknownAncestors)
          .where(eq(userUnknownAncestors.ownerId, ownerId))
          .orderBy(asc(userUnknownAncestors.normalizedName));
        return res.status(200).json({ entries });
      }

      const entries = cleanEntries(req.body?.entries);
      if (!entries.length) return res.status(200).json({ added: 0 });
      const inserted = await activeDatabase.insert(userUnknownAncestors)
        .values(entries.map((entry) => ({ ...entry, ownerId })))
        .onConflictDoNothing()
        .returning({ normalizedName: userUnknownAncestors.normalizedName });
      return res.status(200).json({ added: inserted.length });
    } catch (error) {
      console.error('[user-ancestors] Database operation failed:', error?.code || error?.name || 'USER_ANCESTORS_FAILED');
      return res.status(503).json({ error: 'Neon pedigri kuyruğu şu anda kullanılamıyor.' });
    }
  };
}

module.exports = createUserAncestorsHandler();
module.exports.createUserAncestorsHandler = createUserAncestorsHandler;
module.exports.cleanEntries = cleanEntries;
