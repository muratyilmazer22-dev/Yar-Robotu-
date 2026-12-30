#!/usr/bin/env node
// v338.0 — CORE LOCK: çekirdek dosyaların SHA-256 parmak izi.
//
// NEDEN: `lib/frozen-manifest.json` puanlama/kupon çekirdeğini, `lib/system-lock.json` tüm üretim
// yüzeyini kilitler. Karar ve öğrenme çekirdeğinin tek bayt değişmediğini onlardan bağımsız
// kanıtlamak için bu dosya CORE_LOCK.json üretir:
//   * `--write`  : mevcut hash'leri CORE_LOCK.json'a yazar.
//   * `--verify` : hash'leri yeniden hesaplar, CORE_LOCK.json ile karşılaştırır (varsayılan).
//   * `--approve` (v338.0 ONARIM): tek bir çekirdek dosya için kayıtlı hash'i günceller ve
//     `approvals` defterine {file, sha256, reason, by, date} yazar. `verify` ayrıca BASELINE
//     (Aşama 1 anlık görüntüsü) ile karşılaştırır: baseline'dan farklı her dosya için TAM
//     hash'i taşıyan bir onay kaydı yoksa kilit kırmızıdır. Böylece çekirdek değişikliği
//     sessizce yapılamaz; gerekçesi ve kim tarafından onaylandığı kayıtta durur.
// Fark varsa exit 1. Dosya listesi sabittir; yeni çekirdek dosyası eklemek bilinçli bir karardır.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const LOCK_FILE = 'CORE_LOCK.json';

// Aşama 1'de satır satır denetlenen yüzey: 20 dondurulmuş çekirdek dosyası + birim fiyat motoru
// + öğrenme hafızası (Supabase `learning_state`) ve bulut senkronizasyon ucu.
const CORE_FILES = [
  'scoring.js',
  'parser.js',
  'lib/coupon-optimizer.js',
  'lib/pipeline.js',
  'lib/ekuri.js',
  'lib/coupon-ladder.js',
  'lib/probability-calibration.js',
  'lib/harville.js',
  'lib/jockey-pair.js',
  'lib/coupon-protection.js',
  'scripts/model-gate.js',
  'lib/engine/normalize.js',
  'lib/engine/scoring-robot.js',
  'lib/engine/coupon-budget-robot.js',
  'lib/engine/index.js',
  'lib/state-schema.js',
  'lib/chaos-legs.js',
  'lib/column-allocation.js',
  'lib/parser-guard.js',
  'lib/master-audit-gate.js',
  // Aşama 1 denetim kapsamı (dondurulmuş listede olmayan ama üst katmanın ASLA dokunmadığı yüzey).
  'lib/unit-price.js',
  'lib/learning-storage.js',
  'lib/learning-engine.js',
  'api/learning-sync.js',
  'config/rules.json',
  // v364.0: karar yolu — kalibre olasılık motoru, arşivden damıtılmış bilgi tabanı, kupon ve strateji özeti.
  'lib/win-probability.js',
  'lib/win-model.js',
  'lib/race-knowledge.js',
  'lib/race-knowledge-data.js',
  'lib/value-ladder.js',
  'lib/strategy-summary.js'
];

function sha256(file) {
  const absolute = path.join(ROOT, file);
  if (!fs.existsSync(absolute)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
}

function fingerprints() {
  const files = {};
  for (const file of CORE_FILES) files[file] = sha256(file);
  return files;
}

function write(options = {}) {
  const previous = fs.existsSync(path.join(ROOT, LOCK_FILE))
    ? JSON.parse(fs.readFileSync(path.join(ROOT, LOCK_FILE), 'utf8'))
    : null;
  const payload = {
    version: 1,
    baseline: previous?.baseline || previous?.files || fingerprints(),
    approvals: Array.isArray(previous?.approvals) ? previous.approvals : [],
    note: 'Çekirdek parmak izi; `npm run core:verify` ile kanıtlanır. Değişiklik ancak bilinçli, onaylı bir çekirdek sürümüyle olur.',
    createdAt: new Date().toISOString().slice(0, 10),
    files: fingerprints()
  };
  fs.writeFileSync(path.join(ROOT, LOCK_FILE), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

function approve(file, reason, by, options = {}) {
  if (!CORE_FILES.includes(file)) throw new Error(`çekirdek dosya listesinde yok: ${file}`);
  if (!reason || !by) throw new Error('onay için --reason ve --by zorunlu');
  const absolute = path.join(ROOT, LOCK_FILE);
  const recorded = fs.existsSync(absolute) ? JSON.parse(fs.readFileSync(absolute, 'utf8')) : null;
  const baseline = options.baseline || recorded?.baseline || recorded?.files || fingerprints();
  const files = { ...(recorded?.files || {}), [file]: sha256(file) };
  const approvals = (Array.isArray(recorded?.approvals) ? recorded.approvals : [])
    .filter((entry) => entry.file !== file);
  approvals.push({ file, sha256: files[file], reason, by, date: new Date().toISOString().slice(0, 10) });
  const payload = { version: 1, baseline, approvals, files };
  fs.writeFileSync(absolute, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

function verify() {
  const absolute = path.join(ROOT, LOCK_FILE);
  if (!fs.existsSync(absolute)) {
    return { ok: false, reason: 'missing-lock-file', changed: [], missing: [], added: [] };
  }
  const recorded = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  const expected = recorded && typeof recorded.files === 'object' && recorded.files ? recorded.files : {};
  const current = fingerprints();
  const baseline = recorded && typeof recorded.baseline === 'object' && recorded.baseline ? recorded.baseline : null;
  const approvals = Array.isArray(recorded?.approvals) ? recorded.approvals : [];
  const changed = [];
  const unapproved = [];
  const missing = [];
  const added = [];
  for (const [file, hash] of Object.entries(expected)) {
    if (!(file in current)) added.push(file);
    else if (current[file] === null) missing.push(file);
    else if (current[file] !== hash) changed.push(file);
  }
  for (const file of Object.keys(current)) if (!(file in expected)) added.push(file);
  // BASELINE denetimi: Aşama 1'den bu yana değişen her çekirdek dosyanın TAM hash'i onaylı olmalı.
  if (baseline) {
    for (const [file, hash] of Object.entries(baseline)) {
      if (!(file in current) || current[file] === hash) continue;
      const approved = approvals.filter((entry) => entry.file === file && entry.sha256 === current[file]);
      if (!approved.length) unapproved.push(file);
    }
  }
  return {
    ok: !changed.length && !missing.length && !added.length && !unapproved.length,
    changed, missing, added, unapproved, approvals, files: expected
  };
}

module.exports = { CORE_FILES, LOCK_FILE, sha256, fingerprints, write, approve, verify };

if (require.main === module) {
  const flag = (name) => {
    const index = process.argv.indexOf(name);
    return index > -1 ? String(process.argv[index + 1] || '') : '';
  };
  if (process.argv.includes('--approve')) {
    const payload = approve(flag('--file'), flag('--reason'), flag('--by'));
    console.log(`Çekirdek onayı kaydedildi: ${flag('--file')} · onay ${payload.approvals.length}.`);
    process.exit(0);
  }
  const mode = process.argv.includes('--write') ? 'write' : 'verify';
  if (mode === 'write') {
    const payload = write();
    console.log(`CORE_LOCK.json yazıldı: ${Object.keys(payload.files).length} çekirdek dosya.`);
    process.exit(0);
  }
  const result = verify();
  if (result.ok) {
    const approved = (result.approvals || []).length;
    console.log(`Çekirdek kilit sağlam: ${Object.keys(result.files || {}).length} dosya hash birebir`
      + `${approved ? ` · ${approved} onaylı çekirdek güncellemesi` : ''}.`);
    process.exit(0);
  }
  for (const file of result.changed) console.error(`çekirdek değişti: ${file}`);
  for (const file of result.missing) console.error(`çekirdek kayıp: ${file}`);
  for (const file of result.added) console.error(`çekirdek kilitte yok: ${file}`);
  for (const file of result.unapproved || []) console.error(`çekirdek ONaysız baseline değişikliği: ${file}`);
  if (result.reason) console.error(result.reason);
  console.error('Çekirdek kilit kapalı. Bilinçli değişiklik için --approve --file … --reason … --by … kullanın.');
  process.exit(1);
}
