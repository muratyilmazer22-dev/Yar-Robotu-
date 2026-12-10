#!/usr/bin/env node
const { verify, approve } = require('../lib/system-lock');

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : '';
};

const by = flag('--by');
const reason = flag('--approve');

if (reason) {
  if (!by || !reason.trim()) {
    console.error('Onay kaydı için --approve "<gerekçe>" --by "<onaylayan>" gerekir.');
    process.exit(2);
  }
  const date = new Date().toISOString().slice(0, 10);
  const payload = approve(process.cwd(), { by, reason, date });
  console.log(`Kilit güncellendi: ${Object.keys(payload.files).length} dosya · onay kaydı ${payload.approvals.length}`);
  process.exit(0);
}

const result = verify(process.cwd());
if (result.ok) {
  console.log(`Kilit sağlam: ${result.files.length} üretim dosyası kayıtlı${result.changed.length ? `, ${result.changed.length} onaylı değişiklik` : ''}.`);
  process.exit(0);
}
for (const file of result.added) console.error(`onaysız yeni dosya: ${file}`);
for (const file of result.missing) console.error(`kaybolan dosya: ${file}`);
for (const file of result.unapproved) console.error(`onaysız değişiklik: ${file}`);
console.error('Kilit kapalı. Onaylı değişiklik için: node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"');
process.exit(1);
