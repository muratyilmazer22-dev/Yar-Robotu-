// Resmî sonuç PDF'inden koşu başına "Son 800" süreleri. TJK'nın CSV dosyaları bunu yazmaz.
// Yalnız Node'un kendi zlib'i: sayfa metinleri açılır, yazı tiplerinin ToUnicode tablolarıyla harfe çevrilir.
// Okunamayan dosya ya da değer boş kalır, tahmin yazılmaz. Kullanan: import-tjk-history.js, scripts/long-history.
const zlib = require('node:zlib');

// PDF'in yazı taşıyan akışları: [{ id, text }]. Resimler atlanır.
function streamsOf(raw, buffer) {
  const found = [];
  for (let from = raw.indexOf('stream'); from >= 0;) {
    let start = from + 6;
    if (raw[start] === '\r') start += 1;
    if (raw[start] === '\n') start += 1;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    const head = raw.slice(Math.max(0, from - 400), from);
    const id = [...head.matchAll(/(\d+) 0 obj/g)].at(-1)?.[1];
    const options = head.slice(head.lastIndexOf('obj'));
    if (/FlateDecode/.test(options) && !/Image/.test(options)) {
      try { found.push({ id, text: zlib.inflateSync(buffer.subarray(start, end), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('latin1') }); } catch { /* bozuk akış okunmaz */ }
    } else if (!/Filter/.test(options)) found.push({ id, text: raw.slice(start, end) });
    from = raw.indexOf('stream', end + 9);
  }
  return found;
}

// ToUnicode tablosu: yazı tipindeki harf numarası → harf.
function lettersOf(text) {
  const letters = new Map();
  const word = (hex) => String.fromCharCode(...(hex.match(/.{4}/g) || []).map((code) => parseInt(code, 16)));
  for (const [, block] of text.matchAll(/beginbfchar([^]*?)endbfchar/g)) for (const [, code, letter] of block.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) letters.set(parseInt(code, 16), word(letter));
  for (const [, block] of text.matchAll(/beginbfrange([^]*?)endbfrange/g)) {
    for (const [, low, high, target] of block.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(\[[^\]]*\]|<[0-9a-f]+>)/gi)) {
      const [first, last] = [parseInt(low, 16), parseInt(high, 16)];
      if (target[0] === '[') [...target.matchAll(/<([0-9a-f]+)>/gi)].forEach(([, letter], index) => letters.set(first + index, word(letter)));
      else for (let code = first; code <= last; code += 1) letters.set(code, String.fromCharCode(parseInt(target.slice(1, -1), 16) + code - first));
    }
  }
  return letters;
}

function textOf(buffer) {
  const raw = buffer.toString('latin1');
  const streams = streamsOf(raw, buffer);
  const byId = new Map(streams.map(({ id, text }) => [id, text]));
  const fonts = new Map();
  for (const match of raw.matchAll(/\/ToUnicode (\d+) 0 R/g)) {
    const font = [...raw.slice(Math.max(0, match.index - 300), match.index).matchAll(/(\d+) 0 obj/g)].at(-1)?.[1];
    if (font && byId.has(match[1])) fonts.set(`F${font}`, lettersOf(byId.get(match[1])));
  }
  let text = '';
  for (const stream of streams) {
    if (!/Tj|TJ/.test(stream.text) || /beginbf/.test(stream.text)) continue;
    let letters = null;
    for (const [, font, single, several, end] of stream.text.matchAll(/\/(F\d+) [\d.]+ Tf|<([0-9a-f]+)>\s*Tj|\[([^\]]*)\]\s*TJ|(ET)\b/gi)) {
      if (font) letters = fonts.get(font);
      else if (end) text += '\n';
      else for (const hex of single ? [single] : [...several.matchAll(/<([0-9a-f]+)>/gi)].map((part) => part[1])) for (const code of hex.match(/.{4}/g) || []) text += letters?.get(parseInt(code, 16)) ?? '';
    }
    text += '\n';
  }
  return text;
}

const secondsOf = (value) => { const [minutes, seconds, hundredths] = value.split('.').map(Number); return Math.round((minutes * 60 + seconds + hundredths / 100) * 100) / 100; };

// { koşu no: [kazananın son 800'ü, öndekinin 800 girişinden kazananın bitişine] } (sn). Kazanan öndeyse TJK tek değer yazar: [x].
// Eski yıllarda iki değerin sırası değişiyor; küçük olan her zaman kazananınkidir.
function last800Of(text) {
  const parts = String(text || '').replace(/\s+/g, ' ').split(/(?<!\d)(\d{1,2})\. Koşu \d{1,2}[.:]\d\d/);
  const found = {};
  for (let index = 1; index < parts.length; index += 2) {
    // Bitişik ya da yarım yazılmış süre ("0.57.841.00.16") tek değer sanılmaz, okunmamış sayılır.
    const match = /Son ?800 ?: ?0?(\d\.\d\d\.\d\d)(?: ?- ?0?(\d\.\d\d\.\d\d))?(?!\d| ?-)/.exec(parts[index + 1]);
    if (match && match[1] !== '0.00.00') found[Number(parts[index])] = [match[1], match[2]].filter(Boolean).map(secondsOf).sort((a, b) => a - b);
  }
  return found;
}

// PDF baytları → koşuların Son 800'ü. PDF değilse boş döner.
function readLast800(bytes) {
  const buffer = Buffer.from(bytes);
  return buffer.subarray(0, 1024).includes('%PDF') ? last800Of(textOf(buffer)) : {};
}

module.exports = { textOf, last800Of, readLast800 };
