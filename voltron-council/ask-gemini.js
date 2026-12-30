#!/usr/bin/env node
// GEMINI SINAV KÂĞITLARI → fixtures/blind/gemini-answers.jsonl (kaldığı yerden sürer; anahtar yoksa çalışmaz)
//   node voltron-council/ask-gemini.js --requests=16
// Ücretsiz anahtar günde 20 istek verir, bu yüzden bir istekte ~48 koşu sorulur; en yeni günlerden geriye gidilir.
// Paket canlıda gidenin aynısıdır: kör maskeden geçer, sonuç, tarih ve ad taşımaz. Bir atın iki ayrı günkü koşusu
// aynı isteğe konmaz: sonraki koşunun geçmişi, önceki koşunun sonucunu ele verebilirdi.
// Bir istek ~450 KB'tır: dakikalık sınıra takılmamak için istekler sırayla, en az 65 sn arayla gider; ilk hatada durulur.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../backtest-validator/dataset');
const { itemsOf } = require('../backtest-validator/cli');
const walk = require('../backtest-validator/walk-forward');
const { horseKey } = require('../detective-v2/history');
const engine = require('../ai-strategist/engine');

const FILE = path.join(__dirname, '..', 'fixtures', 'blind', 'gemini-answers.jsonl');
const LEGS = 48;
const GAP = Number(process.env.GEMINI_GAP_MS ?? 65_000);
const load = (file = FILE) => new Map(fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).map((row) => [row.id, row]) : []);
const arg = (name, fallback) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

// items: [{ key, date, packet, horses }] (en yeni önce) → istekler
function batches(items, size = LEGS) {
  const list = [];
  let batch = [];
  let seen = new Map();
  for (const item of items) {
    if (batch.length >= size || item.horses.some((horse) => seen.has(horse) && seen.get(horse) !== item.date)) { list.push(batch); batch = []; seen = new Map(); }
    batch.push(item);
    for (const horse of item.horses) seen.set(horse, item.date);
  }
  if (batch.length) list.push(batch);
  return list;
}

// Akışla gelen parçaları tek cevaba toplar: bekleyen bağlantı 300 saniyede kesildiği için cevap akışla istenir.
function joinStream(text) {
  const parts = text.split('\n').filter((line) => /^data: ?\{/.test(line)).map((line) => JSON.parse(line.replace(/^data: ?/, '')));
  const last = (pick) => parts.map(pick).filter(Boolean).at(-1);
  return {
    ...(last((part) => part.error) ? { error: last((part) => part.error) } : {}),
    model: last((part) => part.model), usage: last((part) => part.usage),
    choices: [{ finish_reason: last((part) => part.choices?.[0]?.finish_reason) ?? null, message: { content: parts.map((part) => part.choices?.[0]?.delta?.content ?? '').join('') } }]
  };
}

// Node'un fetch'i cevap 5 dakikada başlamazsa bağlantıyı keser; 48 koşuluk cevap daha uzun sürebilir.
function curl(url, { headers, body }) {
  const stream = url.endsWith('/chat/completions');
  if (stream) body = JSON.stringify({ ...JSON.parse(body), stream: true, stream_options: { include_usage: true } });
  return new Promise((resolve, reject) => {
    const child = spawn('curl', ['-sS', '-m', '900', '-w', '\n%{http_code}', '-K', '-', url]);
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code) { reject(new Error(`curl ${code}`)); return; }
      const cut = out.lastIndexOf('\n');
      const status = Number(out.slice(cut + 1));
      if (status >= 400) console.log(`  ${status}: ${out.slice(0, 400).replace(/\s+/g, ' ')}`);
      resolve({ ok: status < 400, status, json: async () => (stream && status < 400 ? joinStream(out.slice(0, cut)) : JSON.parse(out.slice(0, cut))) });
    });
    // Anahtar komut satırında görünmesin diye başlıklar ve gövde standart girdiden verilir.
    const quote = (value) => `"${value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`;
    child.stdin.end([...Object.entries(headers).map(([name, value]) => `header = ${quote(`${name}: ${value}`)}`), `data-binary = ${quote(body)}`].join('\n'));
  });
}

async function main() {
  const requests = Number(arg('requests', NaN));
  if (!(requests > 0)) throw new Error('--requests=<sayı> zorunludur (ücretsiz anahtar günde 20 istek verir).');
  const [settings] = engine.members().filter((item) => item.id === 'gemini');
  if (!settings) throw new Error('GEMINI_API_KEY yok.');
  const data = await build();
  const items = itemsOf(data);
  const from = walk.folds(items)[0][0];
  const inPool = new Set(data.windows.flatMap((window) => window.legs.map((leg) => leg.join('|'))));
  const known = load();
  const wanted = items.filter((item) => item.date >= from && inPool.has(item.key)).map((item) => ({ ...item, horses: data.cards[item.key].race.horses.map((horse) => horseKey(horse.name)) }));
  const open = wanted.filter((item) => !known.has(engine.idOf(settings.model, item.packet))).sort((a, b) => (a.key < b.key ? 1 : -1));
  const queue = batches(open);
  console.log(`Sınavdaki koşu ${wanted.length} · cevaplanmış ${wanted.length - open.length} · kalan istek ${queue.length}`);
  if (process.argv.includes('--plan')) return;
  for (const batch of queue.slice(0, requests)) {
    const started = Date.now();
    const result = await engine.askCard(batch.map((item) => item.packet), { settings, timeoutMs: 900_000, fetchImpl: curl });
    const rows = result.legs.flatMap((leg, index) => (leg.ok ? [{ id: engine.idOf(settings.model, batch[index].packet), key: batch[index].key, model: result.model, answer: leg.answer }] : []));
    if (rows.length) fs.appendFileSync(FILE, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
    console.log(`${batch.at(-1).date} – ${batch[0].date} · ${rows.length}/${batch.length} koşu · ${Math.round((Date.now() - started) / 1000)} sn${result.ok ? '' : ` · ${result.reason} ${(result.detail || []).join(' ')}`} · ${JSON.stringify(result.spent)}`);
    if (!result.ok) { console.log('Durdu: kalan istekler harcanmadı.'); return; }
    if (batch !== queue[Math.min(requests, queue.length) - 1]) await new Promise((resolve) => setTimeout(resolve, Math.max(0, GAP - (Date.now() - started))));
  }
}

module.exports = { FILE, LEGS, load, batches, joinStream, curl };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
