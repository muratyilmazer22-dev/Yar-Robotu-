// ANTI-HİLE KİLİDİ
// v309 motorunda at adı, hipodrom adı, tarih sabiti veya Math.random bulunamaz.
// Tüm hesaplamalar deterministik formüller ve sabit tohumlu FNV-1a PRNG ile yapılır.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import parser from '../../../parser.js';

const ENGINE_DIR = import.meta.dirname;
const SOURCES = fs.readdirSync(ENGINE_DIR)
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== 'testHelpers.ts' && file !== 'types.ts');

/** Yorumları siler: yasak desen taraması yalnızca çalışan kodu denetler. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((line) => {
      const index = line.indexOf('//');
      if (index < 0) return line;
      if (index > 0 && line[index - 1] === ':') return line;
      return line.slice(0, index);
    })
    .join('\n');
}

function readAll() {
  return SOURCES.map((file) => ({ file, text: stripComments(fs.readFileSync(path.join(ENGINE_DIR, file), 'utf8')) }));
}

test('the engine contains no Math.random and no wall-clock time source', () => {
  for (const { file, text } of readAll()) {
    assert.equal(/Math\.random/.test(text), false, `${file}: Math.random yasak`);
    assert.equal(/Date\.now/.test(text), false, `${file}: Date.now yasak`);
    assert.equal(/new Date\s*\(/.test(text), false, `${file}: new Date() yasak`);
    assert.equal(/performance\.now/.test(text), false, `${file}: performance.now yasak`);
  }
});

test('the engine contains no ISO date literal', () => {
  for (const { file, text } of readAll()) {
    const matches = text.match(/'(\d{4})-(\d{2})-(\d{2})'/g) || [];
    assert.deepEqual(matches, [], `${file}: tarih sabiti yasak (${matches.join(', ')})`);
  }
});

test('the engine contains no racecourse name', () => {
  const venues = new Set();
  for (const entry of parser.FOREIGN_VENUES) {
    if (entry?.city) venues.add(String(entry.city).toLocaleLowerCase('tr-TR'));
    for (const alias of entry?.aliases || []) venues.add(String(alias).toLocaleLowerCase('tr-TR'));
  }
  for (const file of fs.readdirSync(ENGINE_DIR).filter((name) => /^(lib|data|fixtures)$/.test(name))) {
    void file;
  }
  // Yerli pistler parser'ın ülke tablosundan gelir; burada ad listesi tutulmaz.
  for (const { file, text } of readAll()) {
    const lower = text.toLocaleLowerCase('tr-TR');
    for (const venue of venues) {
      if (venue.length < 4) continue;
      assert.equal(lower.includes(`'${venue}'`) || lower.includes(`"${venue}"`), false, `${file}: hipodrom sabiti yasak (${venue})`);
    }
  }
});

test('the engine contains no horse-name-like constant (all-caps multi-word literal)', () => {
  for (const { file, text } of readAll()) {
    const matches = text.match(/'[A-ZÇĞİÖŞÜ]{3,}(?:\s+[A-ZÇĞİÖŞÜ0-9]{2,})+'/g) || [];
    assert.deepEqual(matches, [], `${file}: at adı benzeri sabit yasak (${matches.join(', ')})`);
  }
});

test('the PRNG is the only randomness source and is seeded deterministically', async () => {
  const { createRng, fnv1a, raceSeed } = await import('./prng.ts');
  assert.equal(fnv1a('abc'), fnv1a('abc'));
  assert.notEqual(fnv1a('abc'), fnv1a('abd'));
  const first = createRng('seed');
  const second = createRng('seed');
  const left = Array.from({ length: 20 }, () => first.next());
  const right = Array.from({ length: 20 }, () => second.next());
  assert.deepEqual(left, right);
  for (const value of left) assert.ok(value >= 0 && value < 1);
  assert.equal(raceSeed({ date: 'x', city: 'y', raceNo: 1 }, ['a', 'b']), 'x#y#1#a|b');
});
