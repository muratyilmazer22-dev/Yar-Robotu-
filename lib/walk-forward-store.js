// Geri testin ağır bölümü (ileri yürüyen doğrulama) günlük görevde hesaplanır ve ortak kayıtta
// saklanır; /api/backtest aynı örneklemi görürse yeniden hesaplamaz.
const { loadArchive } = require('./archive-store');
const { createCloudStore } = require('./cloud-store');
const { filterArchiveRows } = require('./archive-file');
const { computeWalkForwardReport } = require('./walk-forward-report');
const { sharedKey } = require('./automatic-learning');

const WALK_FORWARD_KEY = sharedKey('walk-forward');

async function readStoredWalkForward({ store = createCloudStore() } = {}) {
  const value = (await store?.get(WALK_FORWARD_KEY))?.value;
  return value?.fingerprint && value.report ? value : null;
}

async function computeAndStoreWalkForward({ store = createCloudStore(), archive = loadArchive, limit = 2000 } = {}) {
  if (!store) throw Object.assign(new Error('Supabase yapılandırılmadı.'), { code: 'cloud_not_configured' });
  const { rows } = await archive({ store });
  const result = computeWalkForwardReport(filterArchiveRows(rows, { scope: 'domestic' }).slice(0, limit).reverse());
  const payload = { fingerprint: result.fingerprint, computedAt: new Date().toISOString(), races: result.races, report: result.report };
  await store.put([{ key: WALK_FORWARD_KEY, value: payload }]);
  return payload;
}

module.exports = { WALK_FORWARD_KEY, readStoredWalkForward, computeAndStoreWalkForward };
