#!/usr/bin/env node
// Yerleşik arşiv dosyasını Supabase'teki bütün toplantılardan yeniden kurar
// (data/archive-domestic.json.gz). Uygulama internetsizken ve Supabase kapalıyken bunu okur.
//   npm run archive:export [-- --out=<dosya>]
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { archiveScopeOf } = require("../lib/archive-normalization");
const { partitionBacktestRows } = require("../lib/archive-quality");
const { loadArchive } = require("../lib/archive-store");
const { DEFAULT_FILE } = require("../lib/archive-file");

function buildSnapshot(rows, now = new Date()) {
  const domestic = rows.filter((row) => archiveScopeOf(row) === "domestic")
    .map(({ raceDate: _date, raceNo: _no, importedAt: _at, ...row }) => row);
  // Numarası doğrulanamayan koşu yanlış atı kazanan gösterebilir; dosyaya girmez.
  const { eligible } = partitionBacktestRows(domestic);
  if (!eligible.length) throw new Error("Dışa aktarılacak doğrulanmış yerli koşu yok.");
  const dates = eligible.map((row) => row.race_date).sort();
  return {
    meta: { generatedAt: now.toISOString(), source: "tjk-official-csv", rows: eligible.length, eligible: eligible.length, firstDate: dates[0], lastDate: dates.at(-1), complete: true },
    rows: eligible
  };
}

async function main() {
  const out = process.argv.find((value) => value.startsWith("--out="))?.slice(6) || path.join(__dirname, "..", DEFAULT_FILE);
  const archive = await loadArchive({ maxAgeMs: 0, full: true, file: () => null });
  if (!archive.cloud.ok) throw new Error(`Supabase okunamadı (${archive.cloud.error}); dosya değiştirilmedi.`);
  const snapshot = buildSnapshot(archive.rows);
  const gzip = zlib.gzipSync(Buffer.from(JSON.stringify(snapshot)), { level: 9 });
  fs.writeFileSync(out, gzip);
  console.log(JSON.stringify({ ...snapshot.meta, gzipBytes: gzip.length, out }, null, 2));
}

if (require.main === module) main().catch((error) => { console.error(error?.message || error); process.exit(1); });

module.exports = { buildSnapshot };
