// AI YARIŞ BEYNİ — KATI DOĞRULAMA. Şemaya uyan ama pakette karşılığı olmayan cevap da reddedilir:
// olmayan at, 4-6 dışından "gizli aday", o atta bulunmayan dayanak. Hiçbir şey düzeltilmez ya da tamamlanmaz.
const { evidenceOf } = require('./packet');

const MAX_TEXT = 700;
const isText = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_TEXT;
const sameKeys = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join() === [...keys].sort().join();

// → { ok: true, value } ya da { ok: false, errors: [metin] }
function validate(answer, packet) {
  const errors = [];
  if (!sameKeys(answer, ['scenario', 'top3', 'hidden', 'triple', 'tripleReason'])) return { ok: false, errors: ['kök alanlar şemaya uymuyor'] };
  const byNumber = new Map(packet.horses.map((horse) => [horse.number, horse]));
  const checkEvidence = (row, name) => {
    const known = byNumber.has(row.number) ? evidenceOf(byNumber.get(row.number)) : new Set();
    if (!Array.isArray(row.evidence) || !row.evidence.length) return errors.push(`${name}: evidence boş`);
    for (const key of row.evidence) if (!known.has(key)) errors.push(`${name}: "${String(key).slice(0, 40)}" bu atta yazılı değil`);
    return undefined;
  };
  if (!isText(answer.scenario)) errors.push('scenario boş ya da çok uzun');
  if (!isText(answer.tripleReason)) errors.push('tripleReason boş ya da çok uzun');

  const expected = packet.horses.filter((horse) => horse.rank <= 3).map((horse) => horse.number);
  if (!Array.isArray(answer.top3) || answer.top3.map((row) => row?.number).join() !== expected.join()) errors.push(`top3 sırayla ${expected.join(', ')} olmalı`);
  else for (const row of answer.top3) {
    if (!sameKeys(row, ['number', 'risk', 'reason', 'evidence'])) { errors.push('top3 satırı şemaya uymuyor'); continue; }
    if (!['dusuk', 'orta', 'yuksek'].includes(row.risk)) errors.push(`top3 ${row.number}: risk geçersiz`);
    if (!isText(row.reason)) errors.push(`top3 ${row.number}: reason boş ya da çok uzun`);
    checkEvidence(row, `top3 ${row.number}`);
  }

  const middle = packet.horses.filter((horse) => horse.rank >= 4 && horse.rank <= 6).map((horse) => horse.number);
  if (answer.hidden === null) { if (middle.length) errors.push(`hidden boş bırakılamaz; aday: ${middle.join(', ')}`); }
  else if (!sameKeys(answer.hidden, ['number', 'reason', 'evidence'])) errors.push('hidden şemaya uymuyor');
  else if (!middle.includes(answer.hidden.number)) errors.push(`hidden 4-6. sıradan olmalı: ${middle.join(', ')}`);
  else {
    if (!isText(answer.hidden.reason)) errors.push('hidden: reason boş ya da çok uzun');
    checkEvidence(answer.hidden, `hidden ${answer.hidden.number}`);
  }

  const width = Math.min(3, packet.horses.length);
  if (!Array.isArray(answer.triple) || answer.triple.length !== width || new Set(answer.triple).size !== width) errors.push(`triple ${width} farklı at olmalı`);
  else for (const number of answer.triple) if (!byNumber.has(number)) errors.push(`triple: ${number} numaralı at bu koşuda yok`);
  return errors.length ? { ok: false, errors: errors.slice(0, 12) } : { ok: true, value: answer };
}

module.exports = { validate };
