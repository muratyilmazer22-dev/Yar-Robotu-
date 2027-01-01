#!/usr/bin/env node
/*
 * Browser-level UI health gate. Uses the Chromium already present in the sandbox and speaks CDP
 * over the native WebSocket client (Node 22), so it adds no runtime dependency.
 *
 * It serves the app locally with deterministic API stubs, pastes the real domestic and foreign
 * fixtures, checks unit price, coupon safety, console/network errors, horizontal overflow,
 * scroll-height stability, layout shift and frame pacing.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const chromium = process.env.CHROMIUM_PATH || 'chromium';
const failures = [];
const report = { checks: [], consoleErrors: [], networkFailures: [], exceptions: [] };

function fail(name, detail) {
  failures.push({ name, detail });
  console.error(`✗ ${name}: ${detail}`);
}
function pass(name, detail) {
  report.checks.push({ name, ok: true, detail });
  console.log(`✓ ${name}${detail ? ` · ${detail}` : ''}`);
}
function assert(name, condition, detail) {
  if (condition) pass(name, detail);
  else fail(name, detail);
}

function contentType(file) {
  const ext = path.extname(file).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml'
  }[ext] || 'application/octet-stream';
}

// v340.0 — HAFIZA TURU: `/api/learning-sync` gerçek bir süreç içi depoya yazar/okur, böylece
// "yaz → sayfa yenile → hem yerel hem buluttan geri yükle" akışı uçtan uca sınanabilir.
const learningStoreStub = new Map();
function learningSyncResponse(method, url) {
  const key = url.searchParams.get('key');
  if (!key) return { cloud: true, ready: true, provider: 'stub', ok: true };
  if (method === 'PUT') {
    let body = {};
    try { body = JSON.parse(url.searchParams.get('__body') || 'null') || {}; } catch { body = {}; }
    return { cloud: true, ok: true, key };
  }
  if (method === 'DELETE') { learningStoreStub.delete(key); return { cloud: true, ok: true }; }
  const value = learningStoreStub.get(key) || null;
  return { cloud: true, ok: true, value };
}

function apiResponse(pathname) {
  if (pathname === '/api/firebase-config') return { apiKey: '', authDomain: '', projectId: '', appId: '' };
  if (pathname === '/api/race-history') return { rows: [], total: 0, scope: 'domestic', sources: { file: { quality: 'empty' } } };
  if (pathname === '/api/history') return { total: 0, scopeCounts: { domestic: 0, foreign: 0 }, quality: 'empty' };
  if (pathname === '/api/model-memory') return { source: 'file', automaticModel: null, analysisEligibleRaces: 0, raceCount: 0 };
  if (pathname === '/api/workouts') return { rows: [] };
  if (pathname === '/api/user-memory') return { memory: null };
  if (pathname === '/api/backtest') return { ok: true, evaluatedRaces: 0 };
  return {};
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/api/learning-sync') {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
          const method = String(req.method || 'GET').toUpperCase();
          const key = url.searchParams.get('key');
          const payload = learningSyncResponse(method, url);
          if (method === 'PUT' && key) {
            try {
              const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
              learningStoreStub.set(key, body.value ?? null);
              payload.ok = true;
            } catch {
              payload.ok = false;
            }
          }
          if (method === 'GET' && key) payload.value = learningStoreStub.get(key) ?? null;
          res.writeHead(payload.ok === false ? 400 : 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify(payload));
        });
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify(apiResponse(url.pathname)));
        return;
      }
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204); res.end(); return;
      }
      const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.resolve(root, relative);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return;
      }
      res.writeHead(200, { 'content-type': contentType(file), 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function waitForDevtools(port, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((target) => target.type === 'page');
          if (page?.webSocketDebuggerUrl) return resolve(page.webSocketDebuggerUrl);
        }
      } catch { /* Chrome is still starting. */ }
      if (Date.now() - started > timeoutMs) return reject(new Error('Chromium DevTools did not start'));
      setTimeout(tick, 100);
    };
    tick();
  });
}

class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      this.events.push(message);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch { /* noop */ } }
}

async function main() {
  const { server, port } = await startServer();
  const chromePort = 9300 + Math.floor(Math.random() * 500);
  const userDataDir = fs.mkdtempSync('/tmp/yr-ui-health-');
  const chrome = spawn(chromium, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--hide-scrollbars', `--remote-debugging-port=${chromePort}`, `--user-data-dir=${userDataDir}`,
    '--window-size=390,844', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore'] });

  let cdp;
  try {
    const wsUrl = await waitForDevtools(chromePort);
    cdp = new CDP(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__bootStart = performance.now(); window.__yrCls = 0; window.__yrClsEntries = []; window.__yrLong = [];
        // v342 — HAZIR DURUMU GÜNLÜĞÜ: durum metni bir kez "Hazır" olduktan sonra geri düşmemeli.
        window.__yrStatusLog = [];
        document.addEventListener('DOMContentLoaded', () => {
          const statusNode = document.getElementById('appStatus');
          if (!statusNode) return;
          window.__yrStatusLog.push(statusNode.textContent || '');
          try { new MutationObserver(() => window.__yrStatusLog.push(statusNode.textContent || '')).observe(statusNode, { childList: true, characterData: true, subtree: true }); } catch {}
        });
        try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) { window.__yrCls += e.value; window.__yrClsEntries.push({ value: e.value, sources: (e.sources || []).map((s) => ({ node: s.node?.nodeName || '', previousRect: s.previousRect, currentRect: s.currentRect })) }); } }).observe({ type: 'layout-shift', buffered: true }); } catch {}
        try { new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__yrLong.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch {}
      `
    });

    const consoleErrors = report.consoleErrors;
    const networkFailures = report.networkFailures;
    const exceptions = report.exceptions;
    const requestUrls = new Map();
    const blockedHosts = new Set();
    cdp.ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push(message.params.args.map((arg) => arg.value || arg.description || '').join(' ').slice(0, 400));
      }
      if (message.method === 'Runtime.exceptionThrown') {
        exceptions.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'exception');
      }
      if (message.method === 'Network.requestWillBeSent') requestUrls.set(message.params.requestId, message.params.request.url);
      if (message.method === 'Network.loadingFailed') {
        const url = requestUrls.get(message.params.requestId) || '';
        // Test ortamının vekil sunucusu dış adresi (Google yazı tipi / Firebase) kapatmışsa bu uygulama hatası
        // değildir: ayrı sayılır ve yazılır. Uygulamanın kendi adresindeki her hata kapıyı kırmızı yapar.
        if (/ERR_TUNNEL_CONNECTION_FAILED/.test(message.params.errorText || '') && /^https:/.test(url)) blockedHosts.add(new URL(url).hostname);
        else networkFailures.push(`${message.params.errorText || 'failed'} ${url || message.params.requestId}`);
      }
      if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
        networkFailures.push(`HTTP ${message.params.response.status} ${message.params.response.url}`);
      }
    });

    const evalJs = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result?.value;
    };

    const navigate = async (url) => {
      const loaded = new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), 20000);
        const onEvent = (event) => {
          const message = JSON.parse(String(event.data));
          if (message.method === 'Page.loadEventFired') { clearTimeout(timer); resolve(true); }
        };
        cdp.ws.addEventListener('message', onEvent);
      });
      await cdp.send('Page.navigate', { url });
      const ok = await loaded;
      if (!ok) throw new Error('page load timed out');
      await new Promise((resolve) => setTimeout(resolve, 800));
    };

    const clickElement = async (selector) => {
      const point = await evalJs(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return null; element.scrollIntoView({ block: 'center' }); const rect = element.getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; })()`);
      if (!point) throw new Error(`element not found: ${selector}`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    };

    const setBulletin = async (text) => {
      const encoded = JSON.stringify(text);
      await clickElement('#tab-bulten');
      await evalJs(`(() => { const input = document.getElementById('hamBultenInput'); input.value = ${encoded}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await clickElement('#analyzeButton');
    };

    const waitForAnalysis = async () => {
      return evalJs(`(async () => {
        const started = performance.now();
        for (let i = 0; i < 240; i += 1) {
          const button = document.getElementById('analyzeButton');
          const target = document.getElementById('kurguCoupons');
          const text = target?.textContent || '';
          if (button && !button.disabled && /altılı|kolon|kupon/i.test(text)) {
            // v336 — CLS penceresi: yeni bülten = yeni görünüm (gezinme eşdeğeri). Kart
            // yerleştikten sonra sayaç sıfırlanır; ölçüm AYNI kart üzerindeki etkileşimlerin
            // (birim fiyat, bütçe, kupon yeniden çizimi) kaymasını ölçer.
            window.__yrCls = 0;
            return { ok: true, ms: Math.round(performance.now() - started), text: text.slice(0, 240) };
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return { ok: false, ms: Math.round(performance.now() - started), text: document.getElementById('kurguCoupons')?.textContent?.slice(0, 240) || '' };
      })()`);
    };

    // v310 bülten izolasyonu: analizin gerçekten çizildiği ana kadar bekler (kupon alanındaki
    // "kupon" ipucu analiz başlamadan da görünür, bu yüzden yalnız ona güvenilmez).
    const waitForRenderedAnalysis = () => evalJs(`(async () => {
      const started = performance.now();
      for (let i = 0; i < 240; i += 1) {
        const button = document.getElementById('analyzeButton');
        const text = document.getElementById('kosuSonucAlani')?.textContent || '';
        if (button && !button.disabled && text.length > 0) { window.__yrCls = 0; return { ok: true, ms: Math.round(performance.now() - started), text }; }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return { ok: false, ms: Math.round(performance.now() - started), text: document.getElementById('kosuSonucAlani')?.textContent || '' };
    })()`);

    const base = `http://127.0.0.1:${port}`;
    const bootState = () => evalJs(`(() => { const shell = document.querySelector('.shell'); const status = document.getElementById('appStatus'); const progress = document.getElementById('bootProgress'); const now = performance.now(); return { inert: shell?.hasAttribute('inert'), status: status?.textContent || '', progress: progress?.getAttribute('aria-valuenow') || '', handlerMs: Math.round(((window.__bootInertAt || now) - (window.__bootHandlerStart || now)) * 10) / 10, navMs: Math.round((now - (window.__bootStart || now)) * 10) / 10 }; })()`);
    const slowIdb = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { const proto = IDBFactory.prototype; const originalOpen = proto.open; proto.open = function (name, ...args) { if (name === 'race-analysis-memory') return { onsuccess: null, onerror: null, onupgradeneeded: null, result: null }; return originalOpen.call(this, name, ...args); }; } catch {}`
    });
    await navigate(`${base}/index.html?boot=slow-idb`);
    const slowBoot = await bootState();
    assert('slow IndexedDB cannot keep the shell inert', slowBoot.inert === false, `status=${slowBoot.status} · handler=${slowBoot.handlerMs} ms`);
    assert('slow IndexedDB boot finishes under 800 ms after handler start', slowBoot.handlerMs < 800, `handler=${slowBoot.handlerMs} ms · nav=${slowBoot.navMs} ms`);
    assert('boot status is never left at Başlatılıyor/Hazırlanıyor', !/Başlatılıyor|Hazırlanıyor/i.test(slowBoot.status), slowBoot.status);
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: slowIdb.identifier });
    await navigate(`${base}/index.html`);
    const normalBoot = await bootState();
    assert('hard refresh opens the UI under 800 ms after handler start', normalBoot.inert === false && normalBoot.handlerMs < 800, `handler=${normalBoot.handlerMs} ms · nav=${normalBoot.navMs} ms · ${normalBoot.status}`);
    assert('boot progress reaches 100 and fades', normalBoot.progress === '100' && (await evalJs(`document.getElementById('bootProgress')?.classList.contains('done')`)) === true, `progress=${normalBoot.progress}`);
    // v342 — "HAZIR" DURUMU: arka plan eşitlemesi ve geç hafıza birleşmesi durum metnini geri
    // çekmemeli. Durum günlüğü 3,2 s beklendikten sonra okunur (eski 3 s'lik zamanlayıcı burada
    // "arka plan eşitleniyor"a düşürüyordu).
    await new Promise((resolve) => setTimeout(resolve, 3200));
    const bootStability = await evalJs(`(() => ({
      log: window.__yrStatusLog || [],
      status: document.getElementById('appStatus')?.textContent || '',
      inert: document.querySelector('.shell')?.hasAttribute('inert')
    }))()`);
    // "Hazır" göründükten SONRA durum metni değişmemeli (eski kod "Yerel hafıza yüklendi"ye
    // düşüp 5 s orada kalıyordu; 3 s'lik zamanlayıcı da "arka plan eşitleniyor"a çekiyordu).
    const readyIndex = bootStability.log.findIndex((text) => /Hazır\s*$/.test(text) && !/Hazırlanıyor/.test(text));
    const afterReady = readyIndex >= 0 ? bootStability.log.slice(readyIndex) : [];
    assert('"Hazır" durumu geri düşmez ve arayüz ilk karede etkileşimdedir',
      bootStability.inert === false && /Hazır/.test(bootStability.status) && readyIndex >= 0
      && afterReady.every((text) => !/eşitleniyor|Yerel hafıza yüklendi|Başlatılıyor|Hazırlanıyor/i.test(text)),
      `status=${bootStability.status} · log=${(bootStability.log || []).join(' › ')}`);
    const initialCls = await evalJs(`window.__yrCls || 0`);
    assert('initial layout shift stays below the 0.02 CLS budget', initialCls < 0.02, `CLS=${initialCls.toFixed(4)}`);
    await evalJs(`window.__yrCls = 0`);
    assert('app booted with parser and scoring modules', await evalJs(`Boolean(window.RaceParser && window.RaceScoring && window.CouponOptimizer)`), 'RaceParser/RaceScoring/CouponOptimizer present');

    const bursa = fs.readFileSync(path.join(root, 'fixtures/bursa-2026-12-14-excerpt.txt'), 'utf8');
    await setBulletin(bursa);
    const domesticRun = await waitForAnalysis();
    assert('domestic bulletin completes without blocking', domesticRun.ok, `${domesticRun.ms} ms · ${domesticRun.text}`);
    const domesticUnit = await evalJs(`document.getElementById('birimInput')?.value`);
    assert('domestic unit price is 1.25 TL', Number(domesticUnit) === 1.25, `value=${domesticUnit}`);
    const domesticBody = await evalJs(`document.body.innerText`);
    assert('domestic coupon contains no NaN/undefined', !/NaN|undefined/.test(domesticBody), 'no NaN/undefined in rendered text');
    assert('domestic race cards rendered', (await evalJs(`document.querySelectorAll('.race').length`)) > 0, 'race cards > 0');

    // v319.2 P0: resmî TJK CSV'si İkramiye satırı taşımaz; idman ayırma toplantı başlığını
    // düşürünce fiyat 1.00 TL'ye iniyordu. Analiz sonrası birim 1.25 kalmalı ve kupon bütçeyi aşmamalı.
    const izmir = fs.readFileSync(path.join(root, 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8');
    await evalJs(`(() => { const input = document.getElementById('butceInput'); if (input) { input.value = '300'; input.dispatchEvent(new Event('input', { bubbles: true })); } return input?.value || ''; })()`);
    await setBulletin(izmir);
    const izmirRun = await waitForRenderedAnalysis();
    assert('official İzmir CSV analyzes after the workout split', izmirRun.ok, `${izmirRun.ms} ms`);
    await waitForAnalysis();
    const izmirUnit = await evalJs(`document.getElementById('birimInput')?.value`);
    assert('official İzmir CSV keeps 1.25 TL after analysis', Number(izmirUnit) === 1.25, `value=${izmirUnit}`);
    const izmirCoupons = await evalJs(`[...document.querySelectorAll('#kurguCoupons .coupon-total strong')].map((node) => (node.closest('.split-coupon') ? 'parçalı ' : '') + (node.textContent || ''))`);
    // Parçalı kartın tutarını sistem seçer, bütçenin en çok %125'i (v375); tek kupon bütçeyi hiç aşmaz.
    const parsedCoupons = izmirCoupons.map((text) => {
      const match = text.match(/([\d.]+) kolon · ([\d.]+) TL/);
      return match ? { columns: Number(match[1]), total: Number(match[2]), limit: text.startsWith('parçalı ') ? 375 : 300 } : null;
    }).filter(Boolean);
    assert('official İzmir CSV renders coupon totals', parsedCoupons.length > 0, izmirCoupons.join(' | '));
    assert('official İzmir CSV coupons stay within the 300 TL budget', parsedCoupons.some((coupon) => coupon.limit === 300) && parsedCoupons.every((coupon) => coupon.total <= coupon.limit), JSON.stringify(parsedCoupons));
    assert('official İzmir CSV coupon columns × 1.25 = total', parsedCoupons.every((coupon) => Math.abs(coupon.columns * 1.25 - coupon.total) < 0.01), JSON.stringify(parsedCoupons));

    const scroll = await evalJs(`(async () => {
      const doc = document.documentElement;
      const before = doc.scrollHeight;
      window.scrollTo(0, before);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const after = doc.scrollHeight;
      const frames = [];
      let last = performance.now();
      for (let i = 0; i < 30; i += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const now = performance.now(); frames.push(now - last); last = now;
      }
      window.scrollTo(0, 0);
      return { before, after, scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, frames };
    })()`);
    assert('scroll height stays stable while scrolling', Math.abs(scroll.after - scroll.before) <= 2, `${scroll.before} -> ${scroll.after}`);
    assert('no horizontal page overflow on mobile', scroll.scrollWidth <= scroll.clientWidth + 1, `${scroll.scrollWidth}/${scroll.clientWidth}`);
    const averageFrame = scroll.frames.reduce((sum, value) => sum + value, 0) / scroll.frames.length;
    assert('scroll frame pacing stays near 60 FPS', averageFrame <= 25, `${averageFrame.toFixed(1)} ms/frame`);

    const fullDomestic = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
    await setBulletin(fullDomestic);
    const fullRun = await waitForAnalysis();
    assert('six-race domestic card builds a coupon', fullRun.ok && /kolon/i.test(fullRun.text), `${fullRun.ms} ms · ${fullRun.text}`);

    await clickElement('#tab-bulten');
    await evalJs(`(() => { const input = document.getElementById('butceInput'); input.focus(); input.select(); return true; })()`);
    await cdp.send('Input.insertText', { text: '300' });
    const budget = await evalJs(`(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const text = document.getElementById('kurguCoupons')?.textContent || '';
      // v336 — bütçe şeffaflık satırı kartın ortasında olabilir: kontrol TAM metinde arar,
      // mesaj için ilk 300 karakter gösterilir (önceki sürümde 300 karakterlik dilim kontrol
      // edildiği için satır dilim dışında kalıp yanlış kırmızı üretiyordu).
      return { text, head: text.slice(0, 300), hasColumns: /kolon/i.test(text), hasNaN: /NaN|undefined/.test(text) };
    })()`);
    assert('budget change rebuilds the coupon without NaN', budget.hasColumns && !budget.hasNaN, budget.head);
    // P0-1: bütçe şeffaflığı satırı görünür olmalı (kullanılmayan tutar + sonraki adım).
    assert('coupon card reports the unused budget and the next step', /kullanılmayan|bütçenin %100|Bütçe tamamen kullanıldı|tüm ayaklar tam kapsamda/i.test(budget.text), budget.head);

    // v350: "en verimli dağıtım" anahtarı varsayılan AÇIK; kapatılınca kademeli dağıtıma döner,
    // yeniden açılınca aynı kupon gelir ve bütçe hiçbir durumda aşılmaz (KURAL A).
    const fill = await evalJs(`(async () => {
      const read = () => ({
        text: document.getElementById('kurguCoupons')?.textContent || '',
        strong: document.querySelector('#kurguCoupons .coupon-total strong')?.textContent || ''
      });
      const toggle = document.getElementById('fullFillToggle');
      const defaultOn = toggle.checked;
      const before = read();
      toggle.checked = false;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 700));
      const after = read();
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 700));
      const restored = read();
      return { defaultOn, before, after, restored, hasNaN: /NaN|undefined/.test(after.text) };
    })()`);
    const parseCard = (entry) => {
      const columns = Number((String(entry?.strong || '').match(/(\d+)\s*kolon/) || [])[1]);
      const total = Number((String(entry?.strong || '').match(/([\d.]+)\s*TL/) || [])[1]);
      return { columns: Number.isFinite(columns) ? columns : 0, total: Number.isFinite(total) ? total : 0 };
    };
    const fillBefore = parseCard(fill.before);
    const fillAfter = parseCard(fill.after);
    const fillRestored = parseCard(fill.restored);
    assert('the efficient allocation toggle is on by default and switching it off and on is reversible',
      fill.defaultOn && fillBefore.columns > 0 && fillAfter.columns > 0 && fillRestored.columns > 0
        && fillBefore.columns === fillRestored.columns && fillBefore.total === fillRestored.total,
      `${fillBefore.columns}/${fillBefore.total} -> ${fillAfter.columns}/${fillAfter.total} -> ${fillRestored.columns}/${fillRestored.total}`);
    assert('both allocations stay inside the budget and the default one covers at least as much',
      fillAfter.total > 0 && Math.max(fillBefore.total, fillAfter.total) <= 300 + 1e-6 && fillBefore.columns >= fillAfter.columns && !fill.hasNaN,
      `${fillAfter.columns} kolon · ${fillAfter.total} TL (varsayılan ${fillBefore.columns}/${fillBefore.total})`);

    await clickElement('#clearButton');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const zia = fs.readFileSync(path.join(root, 'fixtures/zia-park-2026-12-14-excerpt.txt'), 'utf8');
    await setBulletin(zia);
    const foreignRun = await waitForAnalysis();
    assert('foreign bulletin completes without blocking', foreignRun.ok, `${foreignRun.ms} ms · ${foreignRun.text}`);
    const foreignUnit = await evalJs(`document.getElementById('birimInput')?.value`);
    assert('foreign unit price is 1.00 TL', Number(foreignUnit) === 1, `value=${foreignUnit}`);
    const foreignBody = await evalJs(`document.getElementById('bultenOnizleme')?.textContent || document.body.innerText`);
    assert('foreign preview reports (Koşmaz) removal', /çıkarıldı/i.test(foreignBody), 'removal note present');
    assert('foreign coupon contains no NaN/undefined', !/NaN|undefined/.test(foreignBody), 'no NaN/undefined in rendered text');
    const foreignHint = await evalJs(`document.getElementById('birimFiyatOneri')?.textContent || ''`);
    assert('foreign hint names the tariff as Yabancı - Otomatik', /Yabancı - Otomatik/.test(foreignHint) && /1\.00 TL/.test(foreignHint), foreignHint.slice(0, 120));

    // v300 onarımı: "temizle"ye basmadan yeni bülten yapıştırmak da tarifeyi değiştirir
    // (1,00 → 1,25) ve elle yazılmış eski bir değer yeni kartı kilitlemez.
    await setBulletin(bursa);
    const flipBack = await waitForAnalysis();
    const flipBackUnit = await evalJs(`document.getElementById('birimInput')?.value`);
    const flipBackHint = await evalJs(`document.getElementById('birimFiyatOneri')?.textContent || ''`);
    assert('pasting a domestic card right after a foreign one switches the price back to 1.25 TL',
      flipBack.ok && Number(flipBackUnit) === 1.25 && /Yerli - Otomatik/.test(flipBackHint), `value=${flipBackUnit} · ${flipBackHint.slice(0, 80)}`);
    // v310 bülten izolasyonu (ters yön): yabancı karttan sonra yerli karta dönüşte
    // yabancı bültenin atları/kuponu ekranda kalmaz.
    const flipBackAnalysis = await evalJs(`document.getElementById('kosuSonucAlani')?.textContent || ''`);
    const flipBackCoupons = await evalJs(`document.getElementById('kurguCoupons')?.textContent || ''`);
    assert('domestic card after a foreign one carries no foreign horse or coupon',
      flipBackAnalysis.length > 0
        && !/HONOR THE GIANTS|KISS FOR LULU|KING ADOLIS/.test(flipBackAnalysis)
        && !/HONOR THE GIANTS|KISS FOR LULU|KING ADOLIS/.test(flipBackCoupons),
      `analysis=${flipBackAnalysis.length} · coupons=${flipBackCoupons.length}`);

    // v310 bülten izolasyonu (tam kart): 6 koşuluk yabancı kart analiz edilir; analiz ve kupon
    // alanında önceki yerli bültenin tek bir atı kalmaz. Sonra yerliye dönülür ve ters yön sınanır.
    const tampa = fs.readFileSync(path.join(root, 'fixtures/tampa-bay-downs-2026-12-16-sim.txt'), 'utf8');
    // Güvenli tabanın üstünde bir bütçe: 6 koşuluk kartta kupon gerçekten kurulsun.
    await evalJs(`(() => { const input = document.getElementById('butceInput'); input.value = '1200'; input.dispatchEvent(new Event('input', { bubbles: true })); return input.value; })()`);
    await setBulletin(tampa);
    const tampaRun = await waitForRenderedAnalysis();
    const tampaCoupons = await evalJs(`(async () => {
      for (let i = 0; i < 60; i += 1) {
        const text = document.getElementById('kurguCoupons')?.textContent || '';
        if (/kolon/.test(text)) return text;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return document.getElementById('kurguCoupons')?.textContent || '';
    })()`);
    assert('a full foreign card analyzes after a domestic one', tampaRun.ok, `${tampaRun.ms} ms · analysis=${tampaRun.text.length}`);
    assert('foreign analysis carries no horse from the previous domestic bulletin',
      tampaRun.ok && !/ZENG|KÜÇÜK HASO|İLBERK HAN/.test(tampaRun.text), `len=${tampaRun.text.length}`);
    assert('foreign coupon carries no horse from the previous domestic bulletin',
      /kolon/.test(tampaCoupons) && !/ZENG|KÜÇÜK HASO|İLBERK HAN/.test(tampaCoupons), `coupons=${tampaCoupons.length}`);
    // v310 zinciri: Yabancı AGF'siz kart (Gny 999.99 / AGF %0) çökmemeli, "bekleniyor"
    // etiketiyle kupon kurmalı ve önceki bültenin atlarını taşımamalı.
    const tampaNoMarket = tampa.split('\n').map((line) => {
      const cells = line.split('|');
      if (cells.length < 11 || !/^\s*\d+\s*$/.test(cells[0])) return line;
      cells[8] = ' 999.99 ';
      cells[9] = ' %0 ';
      return cells.join('|');
    }).join('\n');
    await setBulletin(tampaNoMarket);
    const noMarketRun = await waitForRenderedAnalysis();
    const noMarketBody = await evalJs(`document.body.innerText`);
    const noMarketCoupons = await evalJs(`(async () => {
      for (let i = 0; i < 60; i += 1) {
        const text = document.getElementById('kurguCoupons')?.textContent || '';
        if (/kolon|bekleniyor|Veri Eksik/i.test(text)) return text;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return document.getElementById('kurguCoupons')?.textContent || '';
    })()`);
    assert('foreign card without AGF/odds analyzes without crashing', noMarketRun.ok, `${noMarketRun.ms} ms · analysis=${noMarketRun.text.length}`);
    assert('missing market is labelled AGF/Ganyan Bekleniyor instead of an error',
      /AGF\/Ganyan Bekleniyor/.test(noMarketBody), 'pending label present');
    assert('missing-market card still builds a coupon', /kolon/.test(noMarketCoupons), `coupons=${noMarketCoupons.length}`);
    assert('missing-market card carries no domestic horse',
      !/ZENG|KÜÇÜK HASO|İLBERK HAN/.test(noMarketRun.text) && !/ZENG|KÜÇÜK HASO/.test(noMarketCoupons), 'no domestic names');
    assert('no NaN/undefined on any tab after the bulletin chain',
      !/NaN|undefined/.test(await evalJs(`document.body.innerText`)), 'clean text');
    await setBulletin(bursa);
    const domesticAgainRun = await waitForRenderedAnalysis();
    assert('domestic analysis after a foreign one carries no foreign horse',
      domesticAgainRun.ok && !/WICKED LEGACY|DUELA DENT|DEBT CEILING/.test(domesticAgainRun.text), `len=${domesticAgainRun.text.length}`);

    // DÜŞÜK BÜTÇE ÇİFT KURGU: Cranbourne kartında güvenli tabana (iki tek + dört ayakta 2 at = 16 TL) yetmeyen 10 TL.
    // Ekran boş kalmaz: üstte bilgi notu, altta bütçe içi kurgu + güvenli taban kartı.
    const cranbourne = fs.readFileSync(path.join(root, 'fixtures/cranbourne-2026-12-18-sim.txt'), 'utf8');
    await evalJs(`(() => { const input = document.getElementById('butceInput'); input.value = '10'; input.dispatchEvent(new Event('input', { bubbles: true })); return input.value; })()`);
    await setBulletin(cranbourne);
    const lowRun = await waitForRenderedAnalysis();
    const lowCoupon = await evalJs(`(async () => {
      for (let i = 0; i < 80; i += 1) {
        const text = document.getElementById('kurguCoupons')?.textContent || '';
        if (/Güvenli Taban Kuponu/.test(text)) {
          const cards = [...document.querySelectorAll('#kurguCoupons .coupon-detail')].map((card) => card.textContent || '');
          return { text, cards, note: Boolean(document.querySelector('#kurguCoupons [data-budget-fit="1"]')), errors: document.querySelectorAll('#kurguCoupons .alert.error').length };
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return { text: document.getElementById('kurguCoupons')?.textContent || '', cards: [], note: false, errors: 0, timeout: true };
    })()`);
    assert('a low budget still renders a coupon instead of an empty screen',
      lowRun.ok && !lowCoupon.timeout && lowCoupon.errors === 0 && lowCoupon.cards.length >= 2,
      `${lowRun.ms} ms · cards=${lowCoupon.cards.length}`);
    assert('the budget-fit note names the safe floor and the fitted coupon',
      lowCoupon.note && /Girilen bütçe güvenli tabanın \(\d+\.\d{2} TL\) altındadır/.test(lowCoupon.text), 'budget-fit note');
    const fitted = lowCoupon.cards
      .map((card) => /(\d+) kolon · (\d+\.\d{2}) TL/.exec(card))
      .filter(Boolean)
      .map((match) => ({ columns: Number(match[1]), total: Number(match[2]) }))
      .find((entry) => entry.total <= 10 && Math.abs(entry.columns * 1 - entry.total) < 0.01);
    assert('the budget-fit card fits the entered 10 TL',
      Boolean(fitted) && fitted.total <= 10,
      fitted ? `${fitted.columns} kolon · ${fitted.total.toFixed(2)} TL` : 'no card within budget');
    const floorTotal = Number(/güvenli tabanın \((\d+\.\d{2}) TL\)/.exec(lowCoupon.text)?.[1]);
    assert('the safe-floor card is offered at exactly the named floor',
      floorTotal > 10 && lowCoupon.cards.some((card) => card.includes(`· ${floorTotal.toFixed(2)} TL`)), `${floorTotal} TL`);

    // v310 — (KOŞMAZ): satır başındaki işaretli at analiz listesine ve kupona girmez.
    const scratchedCard = cranbourne.replace(
      '1 | CRAN R1 H1 (AUS) | 4y | 56 | J.RIDER | 59 | 1 | 21 | 2,50 | %40(1) | 1',
      '(KOŞMAZ) 1 - MR JAMESON (AUS)'
    );
    await evalJs(`(() => { const input = document.getElementById('butceInput'); input.value = '600'; input.dispatchEvent(new Event('input', { bubbles: true })); return input.value; })()`);
    await setBulletin(scratchedCard);
    const scratchRun = await waitForRenderedAnalysis();
    const scratchCoupon = await evalJs(`(async () => {
      for (let i = 0; i < 80; i += 1) {
        const text = document.getElementById('kurguCoupons')?.textContent || '';
        if (/kolon/.test(text)) return text;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return document.getElementById('kurguCoupons')?.textContent || '';
    })()`);
    const scratchTable = await evalJs(`document.querySelector('#kosuSonucAlani .analysis-table')?.textContent || ''`);
    assert('a scratched horse is removed from the analysis table and the coupon',
      scratchRun.ok && !/MR JAMESON/.test(scratchTable) && !/MR JAMESON/.test(scratchCoupon),
      `analysis=${scratchRun.text.length} · coupons=${scratchCoupon.length}`);
    assert('the coupon still builds after the scratched row is removed',
      /kolon/.test(scratchCoupon), `coupons=${scratchCoupon.length}`);

    const manual = await evalJs(`(async () => {
      const input = document.getElementById('birimInput');
      input.value = '2.00';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return input.dataset.auto;
    })()`);
    assert('typing a custom unit price marks the field as manual', manual === 'false', `dataset.auto=${manual}`);
    await setBulletin(zia);
    await waitForAnalysis();
    const afterManual = await evalJs(`document.getElementById('birimInput')?.value`);
    assert('a new foreign card overrides the stale manual price and returns to 1.00 TL', Number(afterManual) === 1, `value=${afterManual}`);

    const perf = await evalJs(`({ cls: window.__yrCls || 0, longTasks: window.__yrLong || [] })`);
    const longest = perf.longTasks.length ? Math.max(...perf.longTasks) : 0;
    assert('user-driven layout shift stays below the 0.02 CLS budget', perf.cls < 0.02, `CLS=${perf.cls.toFixed(4)}`);
    assert('no long task blocks the UI for more than 700 ms', longest < 700, `longest=${longest.toFixed(0)} ms`);

    // Olasılık motoru sırayı kurduysa ekranda tek olasılık vardır: eski katmanların yüzdesi yazılmaz.
    const domesticAgain = fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8');
    await setBulletin(domesticAgain);
    await waitForAnalysis();
    const priced = await evalJs(`(() => {
      const horses = [...document.querySelectorAll('#kosuSonucAlani .horse')];
      return { horses: horses.length, chance: horses.filter((row) => /KAZANMA%/.test(row.querySelector('.score')?.textContent || '')).length, old: document.querySelectorAll('#kosuSonucAlani .v309-drawer, #kosuSonucAlani .v309-strategy').length };
    })()`);
    assert('fiyatlanan kartta her at tek kazanma olasılığı taşır, eski robot dökümü yoktur', priced.horses > 0 && priced.chance === priced.horses && priced.old === 0, JSON.stringify(priced));
    // v309: 8 robot dökümü ve motor anahtarı AGF'siz kartta (ölçüt puanı sırası) görünür.
    await setBulletin(tampaNoMarket);
    await waitForRenderedAnalysis();
    await waitForAnalysis();
    const v309Dom = await evalJs(`(() => {
      const analysis = document.getElementById('kosuSonucAlani')?.textContent || '';
      const drawers = document.querySelectorAll('#kosuSonucAlani .v309-drawer').length;
      const badges = document.querySelectorAll('#kosuSonucAlani .v309-badge').length;
      const strategy = document.querySelectorAll('#kosuSonucAlani .v309-strategy').length;
      return { drawers, badges, strategy, hasOrchestrator: /Baş Orkestratör/.test(analysis), engine: window.RaceV309?.VERSION || null };
    })()`);
    assert('v309 robot dump renders per horse in an accordion', v309Dom.drawers > 0 && v309Dom.hasOrchestrator && v309Dom.engine === 'v309.1',
      `drawers=${v309Dom.drawers} · badges=${v309Dom.badges} · strategy=${v309Dom.strategy} · engine=${v309Dom.engine}`);
    const engineRow = await evalJs(`(() => { const row = document.querySelector('.engine-row'); return { exists: Boolean(row), display: row ? getComputedStyle(row).display : 'yok', visible: row ? row.getClientRects().length > 0 : false }; })()`);
    assert('engine switch stays in the DOM but is hidden from the UI', engineRow.exists && engineRow.display === 'none' && !engineRow.visible,
      `display=${engineRow.display} · visible=${engineRow.visible}`);
    assert('v309 badges stay capped at two per horse row', await evalJs(`Array.from(document.querySelectorAll('#kosuSonucAlani .horse')).every((row) => row.querySelectorAll('.v309-badge').length <= 2)`),
      `badges=${v309Dom.badges}`);
    // v332: kapalı blokların gövdesi ekrana gelirken kurulmaz; açılınca tek seferde basılır.
    const lazy = await evalJs(`(async () => {
      const drawers = Array.from(document.querySelectorAll('#kosuSonucAlani .v309-drawer'));
      const emptyBefore = drawers.length > 0 && drawers.every((d) => d.querySelectorAll('li').length === 0);
      const drawer = drawers[0] || null;
      const notes = document.querySelector('#kurguCoupons .coupon-notes');
      const notesEmpty = notes ? notes.querySelectorAll('p, table').length === 0 : true;
      if (drawer) { drawer.open = true; drawer.dispatchEvent(new Event('toggle')); }
      if (notes) { notes.open = true; notes.dispatchEvent(new Event('toggle')); }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        emptyBefore,
        notesEmpty,
        hasNotes: Boolean(notes),
        drawerRows: drawer ? drawer.querySelectorAll('li').length : 0,
        notesParagraphs: notes ? notes.querySelectorAll('p, table').length : 0,
        stillEmpty: drawers.filter((d) => d.querySelectorAll('li').length === 0).length,
        filled: document.querySelectorAll('[data-lazy-filled="1"]').length
      };
    })()`);
    assert('collapsed drawer and coupon bodies are built only when opened',
      lazy.emptyBefore && lazy.drawerRows > 0 && lazy.filled === (lazy.hasNotes ? 2 : 1) && lazy.stillEmpty > 0 && (!lazy.hasNotes || lazy.notesParagraphs > 0),
      `rows=${lazy.drawerRows} · filled=${lazy.filled} · stillEmpty=${lazy.stillEmpty} · notes=${lazy.notesParagraphs}`);
    // v336 — programatik açma kullanıcı girdisi sayılmaz: `hadRecentInput` false olduğu için
    // akordeon açılışının yarattığı kayma CLS'e yazılıyordu. Gerçek kullanıcı açılışında tarayıcı
    // bunu "son girdi" sayıp CLS dışında bırakır; sayaç burada sıfırlanır ki ölçüm kullanıcı
    // kaynaklı kaymayı ölçsün (v275 sözleşmesi: kullanıcı CLS'i ≈ 0).
    await evalJs(`(() => { window.__yrCls = 0; return true; })()`);

    const switchBack = await evalJs(`(async () => {
      const before = document.querySelectorAll('#kosuSonucAlani .v309-drawer').length;
      document.getElementById('engineV308').click();
      await new Promise((resolve) => setTimeout(resolve, 400));
      const v308 = document.querySelectorAll('#kosuSonucAlani .v309-drawer').length;
      document.getElementById('engineV309').click();
      await new Promise((resolve) => setTimeout(resolve, 400));
      const v309 = document.querySelectorAll('#kosuSonucAlani .v309-drawer').length;
      return { before, v308, v309, pressed: document.getElementById('engineV309')?.getAttribute('aria-pressed') };
    })()`);
    assert('engine switch turns the v309 layer off and back on', switchBack.before > 0 && switchBack.v308 === 0 && switchBack.v309 > 0 && switchBack.pressed === 'true',
      `${switchBack.before} -> ${switchBack.v308} -> ${switchBack.v309}`);

    // İki havuzlu kart: ortak ayaklarda aynı çekirdek (dar seçim, geniş seçimin ilk atlarıdır).
    const twoPools = fs.readFileSync(path.join(root, 'fixtures/tjk-all-select-v302.txt'), 'utf8').replaceAll(' (devam)', '');
    await setBulletin(twoPools);
    await waitForAnalysis();
    const shared = await evalJs(`(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      const [first, second] = Object.values(lastCoupons).map((coupon) => new Map((coupon.picks || []).map((pick) => [Number(pick.no), pick.ranked.slice(0, pick.count).map((horse) => horse.number)])));
      const legs = [...(first || new Map()).keys()].filter((no) => second?.has(no));
      return { legs: legs.length, same: legs.every((no) => { const a = first.get(no), b = second.get(no); const [small, big] = a.length <= b.length ? [a, b] : [b, a]; return small.every((number, index) => big[index] === number); }) };
    })()`);
    assert('both altılı coupons keep the same core on shared legs', shared.legs > 0 && shared.same, `ortak ayak=${shared.legs}`);

    // USTA STRATEJİ ÖZETİ: her altılı için bir özet; Kurgu ve Analiz aynı metni taşır, ayrı sekme yoktur.
    const strategy = await evalJs(`(() => {
      const kurgu = document.getElementById('strategySummaryKurgu');
      const analiz = document.getElementById('strategySummaryAnaliz');
      const first = Object.values(lastCoupons)[0];
      const chance = first.picks.reduce((product, pick) => product * pick.coverChance[pick.count - 1], 1);
      return {
        cards: kurgu.querySelectorAll('[data-strategy-summary]').length,
        coupons: Object.values(lastCoupons).filter((coupon) => coupon.picks).length,
        same: kurgu.innerHTML === analiz.innerHTML,
        rows: kurgu.querySelectorAll('.strategy-table tbody tr').length,
        lines: [...kurgu.querySelectorAll('[data-strategy-line]')].map((node) => node.dataset.strategyLine),
        chance: Math.abs(chance - first.sixLegProbability) < 1e-12,
        text: kurgu.textContent,
        tabs: [...document.querySelectorAll('.section-tab')].map((node) => node.textContent.trim())
      };
    })()`);
    assert('Usta Strateji Özeti Kurgu ve Analiz ekranında aynı metinle durur',
      strategy.cards > 0 && strategy.cards === strategy.coupons && strategy.same && strategy.rows === strategy.cards * 6 && strategy.lines.includes('plan') && strategy.lines.includes('chance'),
      `özet=${strategy.cards} · satır=${strategy.rows} · ${[...new Set(strategy.lines)].join(',')}`);
    assert('özetteki 6/6 ihtimali kuponun kendi olasılığıdır; NaN/undefined yok', strategy.chance && !/NaN|undefined|null/.test(strategy.text), strategy.text.slice(0, 160));
    assert('ana ekranda dört sekme var', JSON.stringify(strategy.tabs) === JSON.stringify(['Bülten', 'Kurgu', 'Analiz', 'Sonuç']), strategy.tabs.join(' · '));

    // v340.0 — HIZ BÜTÇELERİ: yapıştırma→kupon, sekme geçişleri ve tekrarlı analizde bellek/DOM.
    const pasteTiming = await evalJs(`(async () => {
      const box = document.getElementById('hamBultenInput');
      const text = box.value;
      const started = performance.now();
      box.value = '';
      box.value = text;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('paste', { bubbles: true }));
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        const cards = document.querySelectorAll('#kosuSonucAlani .race').length;
        const coupons = document.querySelectorAll('#kurguCoupons .coupon-card, #kurguCoupons .coupon-detail, #kurguCoupons article').length;
        if (cards > 0 && coupons > 0) return { ms: Math.round(performance.now() - started), cards, coupons };
      }
      return { ms: -1, cards: 0, coupons: 0 };
    })()`);
    assert('yapıştırma→analiz+kupon süresi bütçede (≤ 2500 ms) ve arayüz kilitlenmiyor',
      pasteTiming.ms > 0 && pasteTiming.ms <= 2500 && pasteTiming.cards > 0 && pasteTiming.coupons > 0,
      `paste=${pasteTiming.ms} ms · cards=${pasteTiming.cards} · coupons=${pasteTiming.coupons}`);

    const tabTiming = await evalJs(`(async () => {
      const out = {};
      const tabs = ['bulten', 'kurgu', 'analiz', 'ogrenme'];
      for (const id of tabs.concat(tabs.slice(0, 2))) {
        const button = document.getElementById('tab-' + id);
        if (!button) continue;
        const started = performance.now();
        button.click();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const ms = Math.round(performance.now() - started);
        out[id] = Math.max(out[id] || 0, ms);
      }
      return out;
    })()`);
    const worstTab = Object.values(tabTiming).reduce((max, value) => Math.max(max, Number(value) || 0), 0);
    assert('sekme geçişleri ana iş parçacığını kilitlemez (her geçiş ≤ 400 ms)',
      worstTab > 0 && worstTab <= 400 && Object.keys(tabTiming).length >= 4,
      `worst=${worstTab} ms · ${JSON.stringify(tabTiming)}`);

    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const snapMemory = () => evalJs(`(() => ({
      nodes: document.getElementsByTagName('*').length,
      heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null
    }))()`);
    const memoryBefore = await snapMemory();
    await evalJs(`(async () => {
      for (let round = 0; round < 3; round += 1) {
        document.getElementById('analyzeButton').click();
        const deadline = Date.now() + 20000;
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          if (!document.getElementById('analyzeButton').disabled) break;
        }
      }
      return true;
    })()`);
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    const memoryAfter = await snapMemory();
    const memoryStability = {
      before: memoryBefore,
      after: memoryAfter,
      races: await evalJs("document.querySelectorAll('#kosuSonucAlani .race').length")
    };
    const nodeGrowth = memoryStability.before.nodes ? (memoryStability.after.nodes - memoryStability.before.nodes) / memoryStability.before.nodes : 1;
    const heapGrowth = memoryStability.before.heap === null || memoryStability.after.heap === null ? 0 : memoryStability.after.heap - memoryStability.before.heap;
    assert('tekrarlı analizde DOM ve bellek şişmez (GC sonrası düğüm +%15, heap +30 MB sınırı)',
      nodeGrowth <= 0.15 && heapGrowth <= 30 && memoryStability.races > 0,
      `nodes ${memoryStability.before.nodes}→${memoryStability.after.nodes} (${(nodeGrowth * 100).toFixed(1)}%) · heap ${memoryStability.before.heap}→${memoryStability.after.heap} MB · races=${memoryStability.races}`);

    // v340.0 — HAFIZA TURU: yaz → sayfa yenile → hem BULUTTAN hem YERELDEN geri yükle.
    const memoryWrite = await evalJs(`(async () => {
      const LS = window.RaceLearningStorage;
      if (!LS) return { ok: false };
      const store = LS.createHybridStore({
        local: LS.createLocalStorageAdapter({ prefix: 'v340-e2e:' }),
        cloud: LS.createCloudAdapter({ endpoint: '/api/learning-sync' })
      });
      const saved = await store.save({
        version: 1,
        samples: { races: 3, outcomes: 2, bots: 1 },
        robotScorecards: { 'form-momentum': { botId: 'form-momentum', overall: { samples: 24, hits: 18, top3: 20, factor: 1.28, updatedAt: '2026-12-24T00:00:00Z' } } },
        ledger: [{ id: 'v340-e2e' }]
      });
      const cloudPayload = await fetch('/api/learning-sync?key=learning-state').then((response) => response.json()).catch(() => null);
      return {
        ok: true,
        savedLocal: saved.savedLocal,
        savedCloud: saved.savedCloud,
        source: saved.source,
        cloudFactor: cloudPayload?.value?.robotScorecards?.['form-momentum']?.overall?.factor ?? null
      };
    })()`);
    assert('öğrenme kaydı hem yerel hem bulut (learning_state) katmanına yazılır',
      memoryWrite.ok && memoryWrite.savedLocal === true && memoryWrite.savedCloud === true && memoryWrite.cloudFactor === 1.28,
      `local=${memoryWrite.savedLocal} · cloud=${memoryWrite.savedCloud} · source=${memoryWrite.source} · cloudFactor=${memoryWrite.cloudFactor}`);

    await navigate(`${base}/index.html`);
    const memoryReload = await evalJs(`(async () => {
      const LS = window.RaceLearningStorage;
      if (!LS) return { ok: false };
      const read = async (cloud) => {
        const store = LS.createHybridStore({
          local: LS.createLocalStorageAdapter({ prefix: 'v340-e2e:' }),
          cloud
        });
        const loaded = await store.load();
        return { source: loaded.source, factor: loaded.state?.robotScorecards?.['form-momentum']?.overall?.factor ?? null, ledger: loaded.state?.ledger?.length || 0 };
      };
      const withCloud = await read(LS.createCloudAdapter({ endpoint: '/api/learning-sync' }));
      const localOnly = await read(LS.createCloudAdapter({ fetchImpl: null }));
      return { ok: true, withCloud, localOnly };
    })()`);
    assert('sayfa yenilendikten sonra kayıt BULUTTAN ve YERELDEN eksiksiz geri yüklenir',
      memoryReload.ok && memoryReload.withCloud.source === 'cloud' && memoryReload.withCloud.factor === 1.28
      && memoryReload.localOnly.source === 'local' && memoryReload.localOnly.factor === 1.28,
      `cloud=${memoryReload.withCloud?.source}/${memoryReload.withCloud?.factor} · local=${memoryReload.localOnly?.source}/${memoryReload.localOnly?.factor}`);

    // v342 — SEKME GEÇİŞİ: mobil sınıfı cihazda (deviceMemory = 4 GB) panel DOM ağacı korunur
    // (unmount/remount yok) ve Kurgu sekmesine tekrar basmak kuponu yeniden çizmez.
    const lowMemory = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 4, configurable: true }); } catch {}`
    });
    await navigate(`${base}/index.html?tab=warm`);
    await setBulletin(fs.readFileSync(path.join(root, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8'));
    await waitForAnalysis();
    const tabWarmth = await evalJs(`(async () => {
      const waitSignature = async () => {
        let previous = '';
        for (let index = 0; index < 80; index += 1) {
          const current = window.couponViewSignature?.() || '';
          if (current && current === previous) return current;
          previous = current;
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        return previous;
      };
      await waitSignature();
      document.getElementById('tab-kurgu').click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const pool = document.querySelector('#kurguCoupons .kurgu-pool');
      const rendersBefore = window.__yrCouponRenders || 0;
      document.getElementById('tab-analiz').click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const hiddenChildren = document.getElementById('kurguCoupons')?.childElementCount || 0;
      document.getElementById('tab-kurgu').click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      document.getElementById('tab-kurgu').click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        device: navigator.deviceMemory ?? null,
        same: Boolean(pool) && pool === document.querySelector('#kurguCoupons .kurgu-pool'),
        hiddenChildren,
        rendersBefore,
        rendersAfter: window.__yrCouponRenders || 0
      };
    })()`);
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: lowMemory.identifier });
    assert('mobil sınıfı cihazda (4 GB) sekme geçişi panel DOM ağacını yeniden kurmaz',
      tabWarmth.device === 4 && tabWarmth.same === true && tabWarmth.hiddenChildren > 0,
      `device=${tabWarmth.device} GB · same=${tabWarmth.same} · nodesKept=${tabWarmth.hiddenChildren}`);
    assert('Kurgu sekmesine tekrar basmak kuponu yeniden çizmez (mükerrer plan/DOM yok)',
      tabWarmth.rendersAfter === tabWarmth.rendersBefore,
      `renders=${tabWarmth.rendersBefore}→${tabWarmth.rendersAfter}`);

    // v364 — UÇTAN UCA: gerçek İzmir kartı (27.12.2026) → kupon → strateji özeti → resmî sonuç → hafıza →
    // sayfa yenileme → bir sonraki haftanın olasılığı. Kart, yayındaki bilgi tabanının son gününden sonraya
    // taşınır; kazananlar resmî sonuç dosyasından gelir, uygulama onları yapıştırılana kadar görmez.
    const card = (file, day) => fs.readFileSync(path.join(root, file), 'utf8').replace('27/12/2026', day);
    const program = 'fixtures/izmir-2026-12-27-tjk-program.csv';
    const official = card('fixtures/izmir-2026-12-27-tjk-sonuc.csv', '03/01/2027');
    const winners = [...official.matchAll(/(?:^|[,.\]]\s*)GANYAN\((\d{1,2})\)/gm)].map((match) => Number(match[1]));
    const idle = () => evalJs(`(async () => { for (let i = 0; i < 300; i += 1) { if (!document.getElementById('analyzeButton').disabled && !learningUpdateRunning && !learningUpdatePending && document.getElementById('strategySummaryKurgu').textContent) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
    const learnedState = () => evalJs(`(() => { const now = raceKnowledge.at('domestic', '2027-01-10'); const same = raceKnowledge.at('domestic', '2027-01-03'); return { races: now.races, sameDay: same.races, total: now.facts.races, outcomes: state.outcomes.filter((row) => row.date === '2027-01-03').sort((a, b) => a.raceNo - b.raceNo).map((row) => Number(row.winner)) }; })()`);
    const probabilities = () => evalJs(`lastAnalysis.flatMap((race) => race.horses.map((horse) => race.no + '/' + horse.number + ':' + horse.modelShare.toFixed(9)))`);

    await navigate(`${base}/index.html?e2e=1`);
    await setBulletin(card(program, '10/01/2027'));
    await idle();
    const untaught = await probabilities();
    await setBulletin(card(program, '03/01/2027'));
    await idle();
    const e2eView = await evalJs(`(() => ({
      tabs: [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim()),
      kurgu: document.getElementById('strategySummaryKurgu').innerText || document.getElementById('strategySummaryKurgu').textContent,
      analiz: document.getElementById('strategySummaryAnaliz').textContent,
      sums: lastAnalysis.map((race) => race.horses.reduce((sum, horse) => sum + horse.modelShare, 0)),
      unit: Number(document.getElementById('birimFiyatInput')?.value || 0)
    }))()`);
    assert('E2E: dört sekme var, deney sekmesi yok', JSON.stringify(e2eView.tabs) === JSON.stringify(['Bülten', 'Kurgu', 'Analiz', 'Sonuç']), e2eView.tabs.join(' · '));
    assert('E2E: Usta Strateji Özeti Kurgu ve Analiz ekranında aynı metindir', /Usta Strateji Özeti/i.test(e2eView.kurgu) && e2eView.analiz.replace(/\s+/g, '') === e2eView.kurgu.replace(/\s+/g, ''), `${e2eView.kurgu.length} karakter`);
    assert('E2E: her koşuda kazanma olasılıkları toplamı 1', e2eView.sums.length >= 6 && e2eView.sums.every((sum) => Math.abs(sum - 1) < 1e-6), `${e2eView.sums.length} koşu`);
    const beforeLearning = await learnedState();

    await clickElement('#tab-ogrenme');
    const entry = await evalJs(`(() => { const input = document.getElementById('sonucluBultenInput'); const box = input.getBoundingClientRect(); const first = document.querySelector('#panel-ogrenme .card'); return { height: Math.round(box.height), first: first?.id, visible: input.checkVisibility() }; })()`);
    assert('E2E: sonuç yapıştırma kutusu Sonuç sekmesinin ilk kartında ve açıktadır', entry.visible && entry.height > 40 && entry.first === 'resultEntryCard', JSON.stringify(entry));
    await evalJs(`(() => { const input = document.getElementById('sonucluBultenInput'); input.value = ${JSON.stringify(official)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await clickElement('#learnButton');
    await evalJs(`(async () => { for (let i = 0; i < 300; i += 1) { if (state.outcomes.filter((row) => row.date === '2027-01-03').length >= ${winners.length} && !learningUpdateRunning && !learningUpdatePending) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
    const afterLearning = await learnedState();
    assert('E2E: yapıştırılan resmî sonucun her kazananı doğru kaydedilir', JSON.stringify(afterLearning.outcomes) === JSON.stringify(winners), `${afterLearning.outcomes.join('-')} = ${winners.join('-')}`);
    assert('E2E: bilgi tabanı tam sonuç sayısı kadar büyür, aynı güne sızmaz',
      beforeLearning.races === 0 && afterLearning.races === winners.length && afterLearning.total === beforeLearning.total + winners.length && afterLearning.sameDay === 0,
      `yeni ${afterLearning.races} · toplam ${beforeLearning.total}→${afterLearning.total} · aynı gün ${afterLearning.sameDay}`);

    await evalJs('persistStateLocally()');
    await navigate(`${base}/index.html?e2e=2`);
    await evalJs(`(async () => { for (let i = 0; i < 200 && !(state.outcomes || []).length; i += 1) await new Promise((r) => setTimeout(r, 100)); return true; })()`);
    await setBulletin(card(program, '10/01/2027'));
    await idle();
    await evalJs(`(async () => { for (let i = 0; i < 100 && lastAnalysis[0]?.date !== '2027-01-10' && !/10[./]01[./]2027|2027-01-10/.test(document.getElementById('kosuSonucAlani').textContent + document.getElementById('kurguCoupons').textContent); i += 1) await new Promise((r) => setTimeout(r, 50)); return true; })()`);
    const reloaded = await learnedState();
    assert('E2E: sayfa yenilenince öğrenilen sonuç tarayıcı hafızasından geri gelir', JSON.stringify(reloaded) === JSON.stringify(afterLearning), `${reloaded.outcomes.length} sonuç · yeni ${reloaded.races}`);
    const taught = await probabilities();
    const old = new Map(untaught.map((row) => row.split(':')));
    const moved = taught.filter((row) => { const [key, value] = row.split(':'); return old.has(key) && Math.abs(Number(old.get(key)) - Number(value)) > 1e-6; }).length;
    assert('E2E: bir sonraki haftanın olasılıkları öğrenilen sonuçla değişir', taught.length === untaught.length && moved > 0, `${moved}/${taught.length} at`);

    assert('zero browser console errors', consoleErrors.length === 0, consoleErrors.join(' | ') || '0');
    assert('zero unhandled browser exceptions', exceptions.length === 0, exceptions.join(' | ') || '0');
    assert('zero failed network requests', networkFailures.length === 0, networkFailures.join(' | ') || `0${blockedHosts.size ? ` · ortamın kapattığı dış adres: ${[...blockedHosts].join(', ')}` : ''}`);

    console.log(`\nUI BROWSER HEALTH: ${failures.length === 0 ? 'PASS' : 'FAIL'} · ${report.checks.length} checks · ${failures.length} failure(s)`);
    if (process.argv.includes('--json')) console.log(JSON.stringify({ ...report, failures }, null, 2));
  } finally {
    cdp?.close();
    chrome.kill('SIGTERM');
    server.close();
  }
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(`UI BROWSER HEALTH: FAIL · ${error.message}`);
  process.exit(1);
});
