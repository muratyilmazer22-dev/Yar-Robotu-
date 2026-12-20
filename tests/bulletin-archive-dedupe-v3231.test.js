// v323.1 — Bülten arşivi içerik bazlı tekilleştirme (upsert) sözleşmesi.
// Gerçek script.js kaynağından çıkarılan fonksiyonlar sanal kutuda çalıştırılır; kopya kod yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8');

function extract(name) {
  const start = SCRIPT.indexOf(`function ${name}(`);
  assert.ok(start > -1, `${name} script.js içinde bulunamadı`);
  let depth = 0;
  let paren = 0;
  let index = SCRIPT.indexOf('(', start);
  for (; index < SCRIPT.length; index += 1) {
    if (SCRIPT[index] === '(') paren += 1;
    else if (SCRIPT[index] === ')') {
      paren -= 1;
      if (paren === 0) { index = SCRIPT.indexOf('{', index); break; }
    }
  }
  const bodyStart = index;
  for (; index < SCRIPT.length; index += 1) {
    if (SCRIPT[index] === '{') depth += 1;
    else if (SCRIPT[index] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  assert.ok(index > bodyStart, `${name} gövdesi okunamadı`);
  return SCRIPT.slice(start, index + 1);
}

function harness() {
  const saved = [];
  let uuid = 0;
  const context = {
    state: { bulletins: [] },
    bulletinSaveTimer: null,
    clearTimeout: () => {},
    setTimeout: (fn) => fn,
    saveState: () => { saved.push(Date.now()); },
    imageForMemory: (image) => image,
    window: { crypto: { randomUUID: () => `uuid-${++uuid}` } },
    Date,
    Math,
    String,
    Number,
    Object,
    Array,
    JSON
  };
  vm.createContext(context);
  for (const name of ['normalize', 'bulletinFingerprint', 'archiveBulletin']) {
    vm.runInContext(extract(name), context, { filename: `${name}.js` });
  }
  return { context, saved };
}

const PROGRAM = [
  '1. Koşu 14.00 Handikap 15, 1900m Kum',
  'At No\tAt İsmi\tSıklet\tJokey\tHP\tSon 6\tGny\tAGF',
  '1\tFELIX PERLA\t58\tM.KAYA\t45\t213\t3,20\t%18',
  '2\tLOVE WAY\t56\tA.ÇELİK\t40\t541\t4,80\t%12'
].join('\n');

test('aynı program bülteni iki kez arşivlenirse kayıt sayısı artmaz (upsert)', () => {
  const { context, saved } = harness();
  const first = context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  const second = context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  assert.equal(context.state.bulletins.length, 1, 'mükerrer bülten kaydı oluştu');
  assert.equal(second.id, first.id, 'upsert mevcut kimliği korumalı');
  assert.equal(second.savedAt, first.savedAt, 'ilk kayıt zamanı korunmalı');
  assert.ok(second.updatedAt >= first.updatedAt, 'updatedAt tazelenmeli');
  assert.equal(second.fingerprint, first.fingerprint);
  assert.equal(second.status, 'saved');
  assert.equal(saved.length, 2, 'her çağrı kalıcı yazmayı tetiklemeli');
});

test('aynı sonuç metni iki kez arşivlenirse kayıt sayısı artmaz', () => {
  const { context } = harness();
  const details = { text: PROGRAM, date: '2026-09-12', city: 'İzmir' };
  context.archiveBulletin('result', details);
  context.archiveBulletin('result', details);
  assert.equal(context.state.bulletins.length, 1);
  assert.equal(context.state.bulletins[0].kind, 'result');
});

test('program ve sonuç aynı metni taşısa bile ayrı kayıt kalır (tür farkı)', () => {
  const { context } = harness();
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  context.archiveBulletin('result', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  assert.equal(context.state.bulletins.length, 2);
  assert.equal(context.state.bulletins.map((item) => item.kind).sort().join(','), 'program,result');
});

test('farklı tarih, farklı hipodrom veya farklı metin ayrı kayıt olur', () => {
  const { context } = harness();
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-13', city: 'İzmir' });
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'Bursa' });
  context.archiveBulletin('program', { text: `${PROGRAM}\n3\tYENİ AT\t55\tB.KAYA\t38\t000\t9,90\t%5`, date: '2026-09-12', city: 'İzmir' });
  assert.equal(context.state.bulletins.length, 4);
});

test('boşluk / satır sonu farkı tekilleştirmeyi bozmaz', () => {
  const { context } = harness();
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  context.archiveBulletin('program', { text: PROGRAM.replace(/\n/g, '\r\n').replace(/\t/g, '  '), date: '2026-09-12', city: 'izmir ' });
  assert.equal(context.state.bulletins.length, 1);
});

test('draft kaydı upsert sonrası kalmaz ve metin yoksa kayıtlar birleşmez', () => {
  const { context } = harness();
  context.state.bulletins.push({ id: 'draft-program', kind: 'program', status: 'draft', text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  context.archiveBulletin('program', { text: PROGRAM, date: '2026-09-12', city: 'İzmir' });
  assert.equal(context.state.bulletins.length, 1);
  assert.equal(context.state.bulletins.some((item) => item.id === 'draft-program'), false);
  const empty = harness();
  empty.context.archiveBulletin('result', { text: '', date: '2026-09-12', city: 'İzmir' });
  empty.context.archiveBulletin('result', { text: '   ', date: '2026-09-12', city: 'İzmir' });
  assert.equal(empty.context.state.bulletins.length, 2, 'metinsiz kayıtlar birleştirilmemeli');
});

test('script.js sözleşmesi: parmak izi kullanılır, mevcut kimlik korunur, updatedAt yazılır', () => {
  const source = extract('archiveBulletin');
  assert.match(source, /bulletinFingerprint\(kind, merged\)/);
  assert.match(source, /bulletinFingerprint\(kind, item\) === fingerprint/);
  assert.match(source, /existing\?\.id \|\| window\.crypto\?\.randomUUID\?\.\(\)/);
  assert.match(source, /updatedAt: new Date\(\)\.toISOString\(\)/);
  assert.match(extract('bulletinFingerprint'), /Math\.imul\(hash, 0x01000193\)/);
});
