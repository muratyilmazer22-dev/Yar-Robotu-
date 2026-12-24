// v338.0 — BULUT YAZMA YOLU ONARIMI (regresyon).
//
// Gerçek kusur (canlıda ölçüldü): `createCloudAdapter().set()` PUT isteğini `?key=` SORGU
// DİZESİ olmadan gönderiyordu; `/api/learning-sync` anahtarı sorgudan okuduğu için her yazma
// 400 `invalid_key` ile reddediliyordu. GET `?key=` kullandığı için okuma çalışıyor, bu yüzden
// arıza "yazma sessizce düşüyor" biçiminde görünüyordu (tarayıcı konsolunda 400).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const storage = require('../lib/learning-storage.js');
const api = require('../api/learning-sync.js');

test('v338: bulut adaptörü PUT isteğinde anahtarı SORGU DİZESİNDE gönderir', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    return { ok: true, status: 200, json: async () => ({ ok: true, cloud: true, provider: 'supabase' }) };
  };
  const adapter = storage.createCloudAdapter({ endpoint: 'https://ornek.test/api/learning-sync', fetchImpl, configured: true });
  assert.ok(adapter, 'bulut adaptörü kuruldu');
  await adapter.set('astra-cache', { entries: {} });
  assert.equal(calls.length >= 1, true);
  const put = calls.find((call) => call.method === 'PUT');
  assert.ok(put, 'PUT çağrısı yapıldı');
  assert.match(put.url, /[?&]key=astra-cache(&|$)/, `sorgu anahtarı yok: ${put.url}`);
  assert.deepEqual(put.body, { key: 'astra-cache', value: { entries: {} } });
});

test('v338: kaynak düzeyinde PUT yolu `?key=` taşır (adaptör kapalıysa da pin)', () => {
  const source = read('lib/learning-storage.js');
  // Cloud adaptörü bölümü: createCloudAdapter tanımından sonraki set() gövdesi.
  const cloudStart = source.indexOf('function createCloudAdapter');
  assert.ok(cloudStart > 0, 'createCloudAdapter bulunamadı');
  const setBlock = source.slice(source.indexOf('async set(key, value)', cloudStart), source.indexOf('async set(key, value)', cloudStart) + 700);
  assert.match(setBlock, /\?key=\$\{encodeURIComponent\(key\)\}/, 'PUT sorgu anahtarı yok');
  assert.match(setBlock, /method: 'PUT'/);
});

test('v338: sunucu anahtarı sorgudan okur ve gövde anahtarıyla eşleşmesini ister', async () => {
  const source = read('api/learning-sync.js');
  assert.match(source, /const key = typeof query\.key === 'string' \? query\.key : ''/, 'anahtar sorgudan okunmalı');
  assert.match(source, /body\.key !== key/, 'gövde/sorgu anahtarı eşleşme denetimi');
  assert.match(read('api/learning-sync.js'), /const KEY_PATTERN = \/\^\[A-Za-z0-9_-\]\{1,60\}\$\//, 'anahtar deseni');
});
