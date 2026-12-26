// v349 — KAPALI DEVRE ÖĞRENME: gerçek uygulama kodu (index.html'deki bütün betikler + script.js)
// hafif bir DOM taklidiyle çalıştırılır. Ağ ve bulut KAPALIDIR.
//   normal bülten → analiz → yerel kayıt → kısmi sonuç → tam sonuç → robot karnesi
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const parser = require('../parser.js');
const { loadBacktestRows } = require('../lib/archive-file');

const PROGRAM = `İstanbul 15.11.2026 Pazar\n${read('fixtures/istanbul-2026-11-15-r1-r6.txt')}`;

// Gerçek arşiv sonuçları, TJK sonuç sayfası sütunlarıyla. At numarası bültendeki numaradır.
const programRaces = parser.parseRacesDetailed(PROGRAM).races;
const archiveRows = loadBacktestRows({ scope: 'domestic' })
  .filter((row) => String(row.race_date).slice(0, 10) === '2026-11-15' && row.city === 'İstanbul' && Number(row.race_no) <= 6)
  .sort((a, b) => Number(a.race_no) - Number(b.race_no));
function resultRows(row) {
  const horses = programRaces.find((race) => Number(race.no) === Number(row.race_no)).horses;
  return row.results.runners.slice().sort((a, b) => a.finishPosition - b.finishPosition).map((runner) => {
    const horse = horses.find((item) => [item.name, runner.name].every((name) => name.replace(/ \([A-Z]+\)$/, '') === runner.name.replace(/ \([A-Z]+\)$/, '')));
    return { place: runner.finishPosition, name: horse.name, number: horse.horseNumber, time: runner.time || '' };
  });
}
function resultText(raceNos, rename = (name) => name) {
  return ['İstanbul 15.11.2026 Pazar', ...archiveRows.filter((row) => raceNos.includes(Number(row.race_no))).map((row) => [
    `${row.race_no}. Koşu 14.00`, row.program.title, 'S\tAt İsmi\tDerece',
    ...resultRows(row).map((item) => `${item.place}\t${rename(item.name, Number(row.race_no))}(${item.number})\t${item.time}`)
  ].join('\n'))].join('\n');
}
const winners = Object.fromEntries(archiveRows.map((row) => [Number(row.race_no), Number(resultRows(row)[0].number)]));

function bootApp({ storage = new Map() } = {}) {
  const elements = new Map();
  const timers = new Set();
  const noop = () => {};
  function element(id = '') {
    const listeners = {};
    const node = {
      id, value: '', innerHTML: '', textContent: '', className: '', hidden: false, disabled: false, checked: false, open: false,
      dataset: {}, options: [], selectedOptions: [], children: [], childNodes: [], files: [],
      style: { setProperty: noop, removeProperty: noop },
      classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      addEventListener: (type, handler) => { (listeners[type] ||= []).push(handler); },
      removeEventListener: noop, dispatchEvent: () => true, setAttribute: noop, removeAttribute: noop,
      getAttribute: () => null, hasAttribute: () => false, append: noop, appendChild: (child) => child, prepend: noop, remove: noop,
      replaceChildren() { node.innerHTML = ''; }, insertAdjacentHTML(_where, html) { node.innerHTML += html; },
      querySelector: () => null, querySelectorAll: () => [], closest: () => null, matches: () => false,
      focus: noop, blur: noop, click: noop, scrollIntoView: noop, scrollTo: noop,
      content: null
    };
    return node;
  }
  const byId = (id) => { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); };
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)); },
    removeItem: (key) => { storage.delete(key); },
    key: (index) => [...storage.keys()][index] ?? null,
    get length() { return storage.size; }
  };
  const schedule = (run, delay = 0) => {
    const timer = setTimeout(() => { timers.delete(timer); run(); }, Math.min(Number(delay) || 0, 5));
    timers.add(timer);
    return timer;
  };
  const sandbox = {
    console: { log: noop, info: noop, warn: noop, error: noop, debug: noop }, performance, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, structuredClone,
    crypto: globalThis.crypto, localStorage, sessionStorage: localStorage, indexedDB: undefined,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
    setTimeout: schedule, clearTimeout: (timer) => { clearTimeout(timer); timers.delete(timer); },
    setInterval: () => 0, clearInterval: noop,
    requestAnimationFrame: (run) => schedule(() => run(performance.now())), cancelAnimationFrame: (timer) => clearTimeout(timer),
    navigator: { onLine: false, userAgent: 'node', language: 'tr-TR' },
    location: { href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:', pathname: '/', search: '', hash: '', reload: noop },
    history: { replaceState: noop, pushState: noop }, matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    addEventListener: noop, removeEventListener: noop, dispatchEvent: () => true, scrollTo: noop, confirm: () => true, alert: noop,
    Event: class { constructor(type) { this.type = type; } }, CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } }
  };
  sandbox.document = {
    readyState: 'complete', visibilityState: 'visible', body: element('body'), documentElement: element('html'), head: element('head'), activeElement: null,
    getElementById: byId, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, removeEventListener: noop,
    createElement: () => { const node = element(); node.content = element(); return node; }, createTextNode: (text) => ({ textContent: text }), createDocumentFragment: () => element()
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  const scripts = [...read('index.html').matchAll(/<script[^>]*src="\/([^"]+)"/g)].map((match) => match[1]).filter((file) => file !== 'firebase-memory-loader.js');
  assert.equal(scripts.at(-1), 'script.js');
  const run = (file) => vm.runInContext(read(file), sandbox, { filename: file });
  // Mikro robotlar sayfada race-edge-protection yükleyicisinin eklediği betik etiketleriyle gelir.
  sandbox.document.head.appendChild = (node) => { if (node.src) run(node.src.replace(/^\//, '')); return node; };
  for (const file of scripts.slice(0, -1)) run(file);
  return { sandbox, elements, byId, storage, run, evaluate: (code) => vm.runInContext(code, sandbox), close: () => { for (const timer of timers) clearTimeout(timer); timers.clear(); } };
}

// Bir oturum: aynı `storage` ile yeniden açmak sayfa yenilemesidir.
function session(storage) {
  const app = bootApp({ storage });
  app.run('script.js');
  const json = (code) => JSON.parse(app.evaluate(`JSON.stringify(${code} ?? null)`));
  return {
    ...app,
    json,
    async analyze(text) {
      app.byId('hamBultenInput').value = text;
      app.byId('butceInput').value = '300';
      app.byId('birimInput').value = '1.25';
      await app.evaluate('analyze()');
    },
    async learn(text) {
      app.byId('sonucluBultenInput').value = text;
      await app.evaluate('handleCompareResults()');
      await app.evaluate('runLearningUpdate()');
      for (let turn = 0; turn < 400 && app.evaluate('learningUpdateRunning || learningUpdatePending'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    },
    snapshot: () => json(`({
      predictions: state.predictions.length,
      outcomes: state.outcomes.map((o) => ({ date: o.date, no: Number(o.raceNo), winner: Number(o.winner), city: o.city })),
      ledger: state.robotLedger?.entries?.length ?? 0,
      processed: (state.learningState?.processed || []).filter((key) => key.startsWith('race:')).length,
      orchestrator: state.learningState?.orchestrator?.overall?.samples ?? 0,
      robots: Object.fromEntries(Object.entries(state.learningState?.robotScorecards || {}).map(([id, card]) => [id, card.overall.samples])),
      linked: (state.learningState?.bulletins || []).map((row) => row.result?.outcomes?.length ?? 0),
      message: document.getElementById('ogrenmeLogAlani').innerHTML
    })`)
  };
}
const total = (robots) => Object.values(robots).reduce((sum, value) => sum + value, 0);

test('kapalı devre: 6 koşuluk bülten → kısmi sonuç → tam sonuç → robot karnesi (bulut ve internet yok)', async (t) => {
  const storage = new Map();
  const app = session(storage);
  t.after(app.close);

  await t.test('normal bülten analizi otomatik kaydedilir', async () => {
    await app.analyze(PROGRAM);
    const saved = app.snapshot();
    assert.equal(saved.predictions, 6);
    assert.equal(saved.ledger, 6, 'karar defteri her koşuyu taşır');
    assert.deepEqual(saved.outcomes, []);
    assert.deepEqual(saved.linked, [0]);
    assert.ok([...storage.values()].some((value) => value.includes('EFE KAPTAN')), 'kayıt cihaz hafızasında');
  });

  await t.test('kısmi sonuç (3 koşu) yalnız o koşuları öğretir', async () => {
    await app.learn(resultText([1, 2, 3]));
    const partial = app.snapshot();
    assert.deepEqual(partial.outcomes.map((row) => row.no).sort(), [1, 2, 3]);
    for (const row of partial.outcomes) {
      assert.equal(row.date, '2026-11-15');
      assert.equal(row.winner, winners[row.no]);
    }
    assert.equal(partial.processed, 3);
    assert.equal(partial.orchestrator, 3);
    assert.ok(total(partial.robots) > 0, 'robot karnesi güncellenmeli');
    assert.deepEqual(partial.linked, [3], 'ham bülten kaydı 3 sonuca bağlanır');
  });

  await t.test('kalan sonuçlar eklenince her koşu bir kez sayılır', async () => {
    const before = app.snapshot();
    await app.learn(resultText([1, 2, 3, 4, 5, 6]));
    const full = app.snapshot();
    assert.deepEqual(full.outcomes.map((row) => row.no).sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(full.orchestrator, 6);
    assert.equal(full.processed, 6);
    assert.ok(total(full.robots) > total(before.robots));
    assert.deepEqual(full.linked, [6]);

    await app.learn(resultText([1, 2, 3, 4, 5, 6]));
    const repeat = app.snapshot();
    assert.equal(repeat.outcomes.length, 6);
    assert.deepEqual(repeat.robots, full.robots, 'aynı sonuç ikinci kez öğrenilmez');
    assert.equal(repeat.orchestrator, 6);
  });

  await t.test('sayfa yenilenince öğrenilenler cihazdan geri gelir', async (inner) => {
    const before = app.snapshot();
    const reopened = session(storage);
    inner.after(reopened.close);
    reopened.evaluate('state = loadLegacyState()');
    const after = reopened.snapshot();
    assert.equal(after.predictions, 6);
    assert.equal(after.outcomes.length, 6);
    assert.deepEqual(after.robots, before.robots);
  });
});

test('kimliği tutmayan koşu öğrenmeye girmez, doğrulanan koşular girer', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(PROGRAM);
  // 2. koşunun at isimleri başka bir karttan gelmiş gibi değiştirildi.
  await app.learn(resultText([1, 2, 3], (name, no) => (no === 2 ? `BAŞKA KART ${name.split(' ')[0]}` : name)));
  const result = app.snapshot();
  assert.deepEqual(result.outcomes.map((row) => row.no).sort(), [1, 3]);
  assert.equal(result.orchestrator, 2);
  assert.match(result.message, /2\. koşunun kimliği bültenle doğrulanamadı/);
});

test('eski kayıtlar: tarihi `at` alanında duran sonuçlar da karneye işlenir', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(PROGRAM);
  await app.learn(resultText([1, 2, 3]));
  // v348 kaydı: `date` yok, öğrenme durumu boş.
  app.evaluate('state.outcomes = state.outcomes.map(({ date, foreign, ...rest }) => rest); state.learningState = window.RaceLearningStorage.emptyState();');
  await app.evaluate('runLearningUpdate()');
  assert.equal(app.snapshot().orchestrator, 3);
});

test('analiz ekranı ölçüt durumunu gösterir; eksik değer 0 veya uydurma sayı olarak yazılmaz', async (t) => {
  const app = session(new Map());
  t.after(app.close);
  await app.analyze(PROGRAM);
  const markup = app.byId('kosuSonucAlani').innerHTML;
  assert.equal(markup.match(/data-criteria-status/g).length, 6);
  assert.match(markup, /Veri yok, ağırlığı çalışan ölçütlere devredildi/);
  assert.match(markup, /Dosaj mesafe uyumu ·/);
  assert.doesNotMatch(markup, /NaN|undefined/);
  const table = app.evaluate('analysisTableMarkup(window.RaceEkuri.selectionUnits(scoreRace(lastParsedRaces[0], { snapshot: analysisSnapshot })))');
  assert.doesNotMatch(table, /1885 m|NaN|undefined|37 koşuda|63 koşuda/);
  assert.equal(app.evaluate('percentText(null)'), '—');
});
