#!/usr/bin/env node
// v309 motorunu tarayıcı için tek dosyaya paketler: lib/v309-engine.js
//
// - Tip sıyırma Node'un kendi `module.stripTypeScriptTypes` API'siyle yapılır (ek bağımlılık yok).
// - Motorun v308'e olan iki bağımlılığı tarayıcıdaki GLOBAL karşılıklarına bağlanır:
//     ../../../scoring.js        → window.RaceScoring
//     ../../../lib/race-context.js → window.RaceContextPerformance
// - Çıktı `window.RaceV309` olarak yayınlanır. 1.349 koşuluk ağır döngü BURADA ÇALIŞMAZ.

const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'engine', 'v309');
const OUT = path.join(ROOT, 'lib', 'v309-engine.js');

// Bağımlılık sırası (üstte olan altta kullanılır).
const MODULES = [
  'prng',
  'config',
  'context',
  'workoutSpeedRobot',
  'paceTrackPostRobot',
  'pedigreeClassRobot',
  'jockeyTrainerRobot',
  'ambushValueRobot',
  'budgetMathRobot',
  'crossCouponInsurance',
  'postRaceAudit',
  'masterOrchestrator'
];

const BROWSER_DEPS = {
  '../../../scoring.js': 'root.RaceScoring',
  '../../../lib/race-context.js': 'root.RaceContextPerformance',
  '../../../lib/form-parser.js': "(root.RaceFormParser || (typeof require === 'function' ? require('./form-parser') : null))"
};

function exportedNames(code) {
  const names = new Set();
  const decl = /^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
  let match;
  while ((match = decl.exec(code))) names.add(match[1]);
  const bare = /^export\s*\{([^}]*)\};?/gm;
  while ((match = bare.exec(code))) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop();
      if (name) names.add(name);
    }
  }
  return [...names];
}

function convertModule(name) {
  const file = path.join(SRC, `${name}.ts`);
  const source = fs.readFileSync(file, 'utf8');
  let code = stripTypeScriptTypes(source, { mode: 'strip' });

  // 1) v308 bağımlılıkları → tarayıcı global'i
  code = code.replace(/^import\s+([A-Za-z_$][\w$]*)\s+from\s+'([^']+)';?$/gm, (line, ident, spec) => {
    const mapped = BROWSER_DEPS[spec];
    if (!mapped) throw new Error(`${name}: bilinmeyen v308 bağımlılığı ${spec}`);
    return `const ${ident} = ${mapped};`;
  });

  // 2) motor içi import'lar → modül kapsayıcısından çözüm
  code = code.replace(/^import\s*\{([^}]*)\}\s*from\s*'\.\/([\w.-]+)\.ts';?$/gm, (line, names, dep) => {
    const clean = names.split(',').map((part) => part.trim()).filter(Boolean).join(', ');
    return `const { ${clean} } = __modules['${dep}'];`;
  });

  // 3) export anahtar kelimelerini kaldır (isimler sonda tek tek yayınlanır)
  code = code.replace(/^export\s+(async\s+)?(function|const|let|var|class)\s+/gm, '$1$2 ');
  code = code.replace(/^export\s*\{[^}]*\};?\s*$/gm, '');

  const names = exportedNames(source);
  return { name, code, names };
}

function build() {
  const map = moduleMap();
  const parts = [];
  parts.push('/* v309 izole motoru — OTOMATİK ÜRETİLDİ (scripts/build-v309-browser.js). Elle düzenlemeyin. */');
  parts.push('(function (root) {');
  parts.push("  'use strict';");
  parts.push('  const __modules = {};');
  const exported = [];
  for (const name of MODULES) {
    const mod = convertModule(name);
    parts.push(`  // ---- ${name}.ts ----`);
    parts.push(`  __modules['${name}'] = (function () {`);
    parts.push(mod.code.trimEnd());
    parts.push(`    return { ${mod.names.join(', ')} };`);
    parts.push('  })();');
    exported.push(...mod.names);
  }
  const unique = [...new Set(exported)].sort();
  parts.push('  const api = {};');
  for (const name of unique) {
    parts.push(`  api.${name} = __modules[__MODULE_OF_${name}]?.${name} ?? undefined;`);
  }
  parts.push('  api.VERSION = (api.BASE || {}).version || null;');
  parts.push('  root.RaceV309 = api;');
  parts.push("  if (typeof module !== 'undefined' && module.exports) module.exports = api;");
  parts.push('})(typeof window !== \'undefined\' ? window : globalThis);');
  const bundle = parts.join('\n') + '\n';
  return bundle.replace(/__MODULE_OF_([A-Za-z_$][\w$]*)/g, (whole, symbol) => `'${map.get(symbol) || 'masterOrchestrator'}'`);
}

// Her sembolün hangi modülden geldiğini bul (son yayın için).
function moduleMap() {
  const map = new Map();
  for (const name of MODULES) {
    const source = fs.readFileSync(path.join(SRC, `${name}.ts`), 'utf8');
    for (const symbol of exportedNames(source)) {
      if (!map.has(symbol)) map.set(symbol, name);
    }
  }
  return map;
}

module.exports = { build, MODULES, moduleMap, OUT };

if (require.main === module) {
  const bundle = build();
  fs.writeFileSync(OUT, bundle);
  const size = fs.statSync(OUT).size;
  console.log(`v309 tarayıcı paketi yazıldı: lib/v309-engine.js · ${(size / 1024).toFixed(1)} KB · ${moduleMap().size} sembol`);
}
