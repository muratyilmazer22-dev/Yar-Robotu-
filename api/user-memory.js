const { and, eq } = require('drizzle-orm');
const { userRaceMemory } = require('../lib/db/schema');
const { verifyFirebaseIdToken: defaultVerifyToken } = require('../lib/history-import-security');
const { isArchiveOutcome } = require('../lib/memory-compact');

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
    memory.outcomes = memory.outcomes.filter((item) => !isArchiveOutcome(item));
  }
  return memory;
}

function createUserMemoryHandler({ database, verifyToken = defaultVerifyToken, clock = Date.now } = {}) {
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
      const loadCurrentRecord = async () => {
        const [record] = await activeDatabase.select({
          memory: userRaceMemory.memory,
          updatedAt: userRaceMemory.updatedAt
        }).from(userRaceMemory).where(eq(userRaceMemory.ownerId, ownerId)).limit(1);
        return record || null;
      };
      if (req.method === 'GET') {
        const current = await loadCurrentRecord();
        return res.status(200).json({
          memory: current?.memory || null,
          updatedAt: current?.updatedAt?.toISOString?.() || null
        });
      }

      const memory = cleanMemory(req.body?.memory);
      if (!memory) return res.status(400).json({ error: 'Hafıza biçimi geçersiz veya kayıt boyutu sınırı aşıldı.' });
      const expectedUpdatedAt = req.body?.expectedUpdatedAt ?? null;
      const expectedDate = expectedUpdatedAt === null ? null : new Date(expectedUpdatedAt);
      if (expectedUpdatedAt !== null && (typeof expectedUpdatedAt !== 'string' || Number.isNaN(expectedDate.getTime()))) {
        return res.status(400).json({ error: 'Hafıza sürümü geçersiz.' });
      }

      const nextTimestamp = expectedDate ? expectedDate.getTime() + 1 : 0;
      const updatedAt = new Date(Math.max(clock(), nextTimestamp));
      let savedRecord;
      if (expectedDate) {
        [savedRecord] = await activeDatabase.update(userRaceMemory)
          .set({ memory, updatedAt })
          .where(and(eq(userRaceMemory.ownerId, ownerId), eq(userRaceMemory.updatedAt, expectedDate)))
          .returning({ updatedAt: userRaceMemory.updatedAt });
      } else {
        [savedRecord] = await activeDatabase.insert(userRaceMemory)
          .values({ ownerId, memory, updatedAt })
          .onConflictDoNothing({ target: userRaceMemory.ownerId })
          .returning({ updatedAt: userRaceMemory.updatedAt });
      }
      if (savedRecord) return res.status(200).json({ saved: true, updatedAt: savedRecord.updatedAt.toISOString() });

      const latest = await loadCurrentRecord();
      return res.status(409).json({
        error: 'Hafıza başka bir sekmede güncellendi.',
        memory: latest?.memory || null,
        updatedAt: latest?.updatedAt?.toISOString?.() || null
      });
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
