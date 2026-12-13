#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { normalizeArchiveRows, archiveScopeOf } = require("../lib/archive-normalization");
const { partitionBacktestRows } = require("../lib/archive-quality");

const ROOT = path.join(__dirname, "..");
const DEFAULT_OUT = path.join(ROOT, "data", "archive-domestic.json.gz");
const DEFAULT_SNAPSHOT = path.join(ROOT, "tmp", "archive-before-import.json");

function argValue(name) {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

async function rowsFromDatabase() {
  const { db } = require("../lib/db");
  const { raceHistory } = require("../lib/db/schema");
  const rows = await db.select().from(raceHistory);
  return { rows, source: "database" };
}

function rowsFromSnapshot(file) {
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const rows = Array.isArray(parsed) ? parsed : parsed?.rows;
  return Array.isArray(rows) ? { rows, source: `snapshot:${path.relative(ROOT, file)}` } : null;
}

function writeArchive(rows, outFile, source) {
  const domestic = normalizeArchiveRows(rows).filter((row) => archiveScopeOf(row) === "domestic");
  // Eski ithalatta program numarası sütunu bitiş sırasını taşıyor; numarayı isme göre
  // yeniden vermek etiketi nötrler, satır eğitime uygun hâle gelir (180 → 1.341).
  const numbering = require("../lib/archive-numbering");
  let repaired = 0;
  for (const row of domestic) if (numbering.repairFinishOrder(row)) repaired += 1;
  if (!domestic.length) throw new Error("No domestic rows to export.");
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const dates = domestic.map((row) => String(row.race_date || row.raceDate || "").slice(0, 10)).filter(Boolean).sort();
  const { eligible } = partitionBacktestRows(domestic);
  const meta = {
    generatedAt: new Date().toISOString(),
    source,
    rows: domestic.length,
    firstDate: dates[0] || null,
    lastDate: dates[dates.length - 1] || null,
    numberingRepaired: repaired,
    eligible: eligible.length,
    complete: eligible.length >= domestic.length * 0.8
  };
  const json = Buffer.from(JSON.stringify({ meta, rows: domestic }));
  const gzip = zlib.gzipSync(json, { level: 9 });
  fs.writeFileSync(outFile, gzip);
  console.log(JSON.stringify({
    ...meta,
    jsonBytes: json.length,
    gzipBytes: gzip.length,
    out: path.relative(ROOT, outFile)
  }, null, 2));
}

(async () => {
  const outFile = argValue("out") || DEFAULT_OUT;
  const snapshot = argValue("from-snapshot") || (process.argv.includes("--snapshot") ? DEFAULT_SNAPSHOT : null);
  let data = null;
  if (snapshot) data = rowsFromSnapshot(snapshot);
  else {
    try {
      data = await rowsFromDatabase();
    } catch (error) {
      console.error(`database export failed (${error?.code || error?.message || error}); trying the committed snapshot`);
      data = rowsFromSnapshot(DEFAULT_SNAPSHOT);
    }
  }
  if (!data) {
    console.error("No archive rows available: the database is unreachable and no snapshot was found.");
    process.exit(1);
  }
  writeArchive(data.rows, outFile, data.source);
})().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
