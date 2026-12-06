const { getDatabaseUrl } = require('../lib/db/connection-string');

async function main() {
  if (!getDatabaseUrl()) {
    console.log('[archive-maintenance] No database URL in the build environment; skipping.');
    return;
  }
  const { pool } = require('../lib/db');
  const { repairArchiveDatabase } = require('../lib/archive-repair-db');
  try {
    const repair = await repairArchiveDatabase();
    console.log('[archive-maintenance]', JSON.stringify(repair));
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error('[archive-maintenance] failed:', error?.code || error?.message || 'UNKNOWN_ERROR');
  process.exitCode = 1;
});
