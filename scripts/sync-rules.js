#!/usr/bin/env node
// config/rules.json -> lib/rules-config.js MIRROR bloğunu yeniden üretir.
// Tarayıcı JSON'u senkron okuyamadığı için ayna gerekir; aynanın kitaptan
// kaymadığını `lib/rules-config.test.js` doğrular. Kitabı elle düzenledikten
// sonra `npm run rules:sync` çalıştırın.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const rulesPath = path.join(root, 'config', 'rules.json');
const targetPath = path.join(root, 'lib', 'rules-config.js');
const START = '  // --- rules:sync başlangıç (bu blok config/rules.json\'dan üretilir) ---';
const END = '  // --- rules:sync bitiş ---';

function block(value) {
  const body = JSON.stringify(value, null, 2)
    .split('\n')
    .map((line, index) => (index === 0 ? `  const MIRROR = ${line}` : `  ${line}`))
    .join('\n');
  return `${START}\n${body};\n${END}`;
}

const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
const source = fs.readFileSync(targetPath, 'utf8');
const startIndex = source.indexOf(START);
const endIndex = source.indexOf(END);
if (startIndex < 0 || endIndex < 0 || endIndex < startIndex) {
  console.error('rules:sync — lib/rules-config.js içinde MIRROR işaretleri bulunamadı.');
  process.exit(1);
}
const next = `${source.slice(0, startIndex)}${block(rules)}${source.slice(endIndex + END.length)}`;
const check = process.argv.includes('--check');
if (next === source) {
  console.log('rules:sync — ayna zaten güncel.');
  process.exit(0);
}
if (check) {
  console.error('rules:sync --check — lib/rules-config.js aynası config/rules.json ile eşit DEĞİL. `npm run rules:sync` çalıştırın.');
  process.exit(1);
}
fs.writeFileSync(targetPath, next);
console.log('rules:sync — lib/rules-config.js aynası config/rules.json ile eşitlendi.');
