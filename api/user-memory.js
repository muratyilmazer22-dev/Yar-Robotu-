const { eq } = require('drizzle-orm');
const { userRaceMemory } = require('../lib/db/schema');
const { verifyFirebaseIdToken: defaultVerifyToken } = require('../lib/history-import-security');

const MAX_MEMORY_BYTES = 3_500_000;
const MEMORY_FIELDS = new Set([
  'version', 'profiles', 'predictions', 'outcomes', 'coupons', 'shadowComparisons', 'bulletins', 'memoryNotes',
  'modelWeights', 'learningSource', 'trainingReport', 'lastGoodModelWeights', 'modelWeightVersions', 'contextWeights',
  'archiveRaceCount', 'archiveLatestDate', 'archiveSyncedAt', 'localUpdatedAt', 'contextReports'
]);
const ARRAY_FIELDS = ['predictions', 'outcomes', 'coupons', 'shadowComparisons', 'bulletins', 'memoryNotes', 'modelWeightVersions'];

function cleanMemory(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  let encoded;
  try {
    encoded = JSON.stringify(input);
  } catch {
    return null;
  }
  if (!encoded || Buffer.byteLength(encoded, 'utf8') > MAX_MEMORY_BYTES) return null;

  const memory = Object.fromEntries(Object.entries(input).filter(([key]) => MEMORY_FIELDS.has(key)));
  if (ARRAY_FIELDS.some((key) => memory[key] !== undefined && !Array.isArray(memory[key]))) return null;
  if (Array.isArray(memory.outcomes)) {
    memory.outcomes = memory.outcomes.filter((item) => !String(item?.sourceKey || '').startsWith('tjk:'));
  }
  return memory;
}

function createUserMemoryHandler({ database, verifyToken = defaultVerifyToken } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'PUT'].includes(req.method)) {
      res.setHeader('Allow', 'GET, PUT');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    const authorization = req.headers?.authorization || req.headers?.Authorization;
    const idToken = typeof authorization === 'string' && authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const ownerId = await verifyToken(idToken);
    if (!ownerId) return res.status(401).json({ error: 'Kişisel hafıza için geçerli hesap oturumu gerekli.' });

    try {
      const activeDatabase = database || require('../lib/db').db;
      if (req.method === 'GET') {
        const [record] = await activeDatabase.select({ memory: userRaceMemory.memory })
          .from(userRaceMemory)
          .where(eq(userRaceMemory.ownerId, ownerId))
          .limit(1);
        return res.status(200).json({ memory: record?.memory || null });
      }

      const memory = cleanMemory(req.body?.memory);
      if (!memory) return res.status(400).json({ error: 'Hafıza biçimi geçersiz veya kayıt boyutu sınırı aşıldı.' });
      const updatedAt = new Date();
      await activeDatabase.insert(userRaceMemory).values({ ownerId, memory, updatedAt }).onConflictDoUpdate({
        target: userRaceMemory.ownerId,
        set: { memory, updatedAt }
      });
      return res.status(200).json({ saved: true, updatedAt: updatedAt.toISOString() });
    } catch (error) {
      console.error('[user-memory] Database operation failed:', error?.code || error?.name || 'USER_MEMORY_FAILED');
      return res.status(503).json({ error: 'Neon kişisel hafızası şu anda kullanılamıyor.' });
    }
  };
}

module.exports = createUserMemoryHandler();
module.exports.createUserMemoryHandler = createUserMemoryHandler;
module.exports.cleanMemory = cleanMemory;
module.exports.config = { api: { bodyParser: { sizeLimit: '4mb' } } };
