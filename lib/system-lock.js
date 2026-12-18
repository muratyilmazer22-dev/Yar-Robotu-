const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LOCK_FILE = 'lib/system-lock.json';
const ROOT_FILES = [
  'index.html',
  'vercel.json',
  'package.json',
  'package-lock.json',
  'manifest.webmanifest',
  'firestore.rules',
  'aygir_veritabani.json',
  'horse-icon-192.png',
  'horse-icon-512.png'
];
const DIRECTORIES = [
  // v300: merkezi kural kitabı da üretim yüzeyidir; parametre değişikliği onay kaydı ister.
  { path: 'config', extensions: ['.json'] },
  { path: 'api', extensions: ['.js'] },
  { path: 'lib', extensions: ['.js'] },
  // v310: izole v309 robotlari da uretim yuzeyidir; kilit disinda kalamaz.
  { path: 'src/engine', extensions: ['.ts', '.js', '.json'] },
  { path: 'scripts', extensions: ['.js'] },
  { path: 'kurgu', extensions: ['.js', '.html', '.css'] },
  { path: 'db/migrations', extensions: ['.sql'] },
  { path: '.github/workflows', extensions: ['.yml', '.yaml'] }
];

function projectRoot() {
  return path.join(__dirname, '..');
}

function walkProductionFiles(root, directory, extensions, prefix = '') {
  const absolute = path.join(root, directory, prefix);
  if (!fs.existsSync(absolute)) return [];
  const found = [];
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...walkProductionFiles(root, directory, extensions, relative));
      continue;
    }
    if (entry.name.endsWith('.test.js') || entry.name.endsWith('.test.ts')) continue;
    // v309 test yardimcisi uretimde kullanilmaz; kilit yuzeyine girmez.
    if (entry.name === 'testHelpers.ts') continue;
    if (!extensions.some((extension) => entry.name.endsWith(extension))) continue;
    found.push(`${directory}/${relative}`);
  }
  return found;
}

// Root scripts are discovered, not listed: a new importer or CLI at the repository root is
// production surface the moment it is committed, so it must not escape the lock by omission.
function rootScripts(root) {
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile()
      && entry.name.endsWith('.js')
      && !entry.name.endsWith('.test.js')
      && !entry.name.startsWith('.'))
    .map((entry) => entry.name);
}

function productionFiles(root = projectRoot()) {
  const files = new Set();
  for (const file of ROOT_FILES) {
    if (fs.existsSync(path.join(root, file))) files.add(file);
  }
  for (const file of rootScripts(root)) files.add(file);
  for (const directory of DIRECTORIES) {
    for (const file of walkProductionFiles(root, directory.path, directory.extensions)) files.add(file);
  }
  return [...files].sort();
}

function hashFile(root, file) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
}

function readLock(root = projectRoot()) {
  const file = path.join(root, LOCK_FILE);
  if (!fs.existsSync(file)) return { files: {}, approvals: [] };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isRecorded(approvals, file, sha256) {
  return (approvals || []).some((entry) => entry.file === file
    && entry.sha256 === sha256
    && String(entry.approvedBy || '').trim()
    && String(entry.date || '').trim()
    && String(entry.reason || '').trim());
}

function verify(root = projectRoot()) {
  const lock = readLock(root);
  const files = productionFiles(root);
  const locked = lock.files || {};
  const approvals = lock.approvals || [];
  const changed = [];
  const added = [];
  const missing = [];
  const unapproved = [];
  for (const file of files) {
    if (!(file in locked)) {
      added.push(file);
      continue;
    }
    const sha256 = hashFile(root, file);
    if (sha256 === locked[file]) continue;
    changed.push(file);
    if (!isRecorded(approvals, file, sha256)) unapproved.push(file);
  }
  for (const file of Object.keys(locked)) {
    if (!files.includes(file)) missing.push(file);
  }
  return {
    ok: added.length === 0 && missing.length === 0 && unapproved.length === 0,
    files,
    changed,
    added,
    missing,
    unapproved,
    lock
  };
}

function approve(root, { by, reason, date }) {
  const lock = readLock(root);
  const files = productionFiles(root);
  const next = {};
  const baseline = !lock.files || Object.keys(lock.files).length === 0;
  const approvals = [...(lock.approvals || [])];
  for (const file of files) {
    const sha256 = hashFile(root, file);
    next[file] = sha256;
    if (!baseline && lock.files[file] !== sha256) {
      approvals.push({ file, sha256, approvedBy: by, date, reason });
    }
  }
  const payload = {
    note: lock.note,
    approvedBy: lock.approvedBy,
    lockedAt: date,
    files: next,
    approvals
  };
  fs.writeFileSync(path.join(root, LOCK_FILE), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

module.exports = { LOCK_FILE, productionFiles, hashFile, readLock, verify, approve, isRecorded };
