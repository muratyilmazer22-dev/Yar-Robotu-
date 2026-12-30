// Gerçek uygulama kodunu (index.html'deki bütün betikler + script.js) hafif bir DOM taklidiyle
// çalıştıran ortak test düzeneği. Ağ ve bulut KAPALIDIR.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// İşaretli açılan kutular (kolon dağıtımı) sayfadaki gibi işaretli başlar; yoksa testler başka kuponu ölçerdi.
const CHECKED = new Set([...read('index.html').matchAll(/<input id="([^"]+)"[^>]*\schecked/g)].map((match) => match[1]));

function bootApp({ storage = new Map() } = {}) {
  const elements = new Map();
  const timers = new Set();
  const documentListeners = {};
  const noop = () => {};
  function element(id = '') {
    const listeners = {};
    const node = {
      id, value: '', innerHTML: '', textContent: '', className: '', hidden: false, disabled: false, checked: CHECKED.has(id), open: false,
      dataset: {}, options: [], selectedOptions: [], children: [], childNodes: [], files: [],
      style: { setProperty: noop, removeProperty: noop },
      classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      addEventListener: (type, handler) => { (listeners[type] ||= []).push(handler); },
      removeEventListener: noop, dispatchEvent: () => true, setAttribute: noop, removeAttribute: noop,
      getAttribute: () => null, hasAttribute: () => false, append: noop, appendChild: (child) => child, prepend: noop, remove: noop,
      replaceChildren() { node.innerHTML = ''; }, insertAdjacentHTML(_where, html) { node.innerHTML += html; },
      querySelector: () => null, querySelectorAll: () => [], closest: () => null, matches: () => false,
      focus: noop, blur: noop, click: noop, scrollIntoView: noop, scrollTo: noop,
      content: null, get childElementCount() { return node.innerHTML ? 1 : 0; }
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
    getElementById: byId, querySelector: () => null, querySelectorAll: () => [], addEventListener: (type, handler) => { (documentListeners[type] ||= []).push(handler); }, removeEventListener: noop,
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
  return { sandbox, documentListeners, elements, byId, storage, run, evaluate: (code) => vm.runInContext(code, sandbox), close: () => { for (const timer of timers) clearTimeout(timer); timers.clear(); } };
}

// Bir oturum: aynı `storage` ile yeniden açmak sayfa yenilemesidir.
function session(storage) {
  const app = bootApp({ storage });
  app.run('script.js');
  const json = (code) => JSON.parse(app.evaluate(`JSON.stringify(${code} ?? null)`));
  return {
    ...app,
    json,
    // Tarayıcının sayfayı açması: DOMContentLoaded işleyicileri ve arka plan kuyruğu.
    async boot() {
      for (const handler of app.documentListeners.DOMContentLoaded || []) await handler();
      for (let turn = 0; turn < 600 && app.evaluate('!startupHeavyDone'); turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    },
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

module.exports = { ROOT, read, session };
