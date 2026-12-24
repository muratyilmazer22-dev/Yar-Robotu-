// Canlı üretim DOM sondası (v339.0): gerçek bülteni yapıştırır, Şef panelini bekler ve
// motor rozetini/sürpriz radarını/4 adım bloğunu okur. Konsol hataları ve istisnalar toplanır.
const { spawn } = require('child_process');
const fs = require('fs');

const URL_LIVE = process.env.PROBE_URL || 'https://yaris-robotu.vercel.app/';
const fixture = fs.readFileSync(process.argv[2] || 'fixtures/izmir-2026-09-12-r1-r6.txt', 'utf8');

function waitForDevtools(port, timeoutMs = 20000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (response.ok) {
          const targets = await response.json();
          const page = targets.find((t) => t.type === 'page');
          if (page?.webSocketDebuggerUrl) return resolve(page.webSocketDebuggerUrl);
        }
      } catch { /* chrome starting */ }
      if (Date.now() - started > timeoutMs) return reject(new Error('devtools timeout'));
      setTimeout(tick, 100);
    };
    tick();
  });
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.consoleErrors = []; this.exceptions = []; }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.consoleErrors.push((message.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
      }
      if (message.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(String(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text).slice(0, 300));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

(async () => {
  const port = 9515;
  const profile = `/tmp/live-probe-profile-${Date.now()}`;
  const child = spawn(process.env.CHROMIUM_PATH || 'chromium', [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new',
    '--no-sandbox', '--disable-dev-shm-usage', '--window-size=390,844', 'about:blank'
  ], { stdio: 'ignore' });
  try {
    const wsUrl = await waitForDevtools(port);
    const cdp = new CDP(wsUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Page.navigate', { url: URL_LIVE });
    await new Promise((r) => setTimeout(r, 6000));

    const evalJs = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'eval error');
      return result.result?.value;
    };

    const version = await evalJs(`document.querySelector('#buildVersion')?.textContent?.trim() || ''`);
    const sw = await evalJs(`navigator.serviceWorker?.controller?.scriptURL || ''`);

    await evalJs(`(() => {
      const input = document.getElementById('hamBultenInput');
      input.value = ${JSON.stringify(fixture)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const button = document.getElementById('analyzeButton');
      if (button) button.click();
      return true;
    })()`);

    const panel = await evalJs(`(async () => {
      const deadline = Date.now() + 70000;
      let card = null;
      while (Date.now() < deadline) {
        card = document.querySelector('#astraPanelKurgu .astra-card');
        const state = card?.getAttribute('data-astra-state');
        if (state === 'done') break;
        await new Promise((r) => setTimeout(r, 500));
      }
      const text = document.querySelector('#astraPanelKurgu')?.textContent || '';
      const cards = document.querySelectorAll('#kosuSonucAlani .race').length;
      const coupons = document.querySelectorAll('#kurguCoupons .kurgu-pool').length;
      return {
        state: card?.getAttribute('data-astra-state') || '',
        engine: card?.getAttribute('data-astra-engine') || '',
        source: card?.getAttribute('data-astra-source') || '',
        badge: /Aktif motor:/.test(text),
        badgeText: (text.match(/Aktif motor: [^·]+/) || [''])[0].trim(),
        radar: /Gizli Sürpriz Radarı/.test(text),
        steps: /Uzman kopyasının 4 adımı/.test(text),
        risks: /Favori tuzağı denetimi \\((\\d+)\\)/.exec(text)?.[1] || '0',
        sleepers: /sürpriz radarı \\((\\d+)\\)/.exec(text)?.[1] || '0',
        races: cards,
        coupons,
        shifted: document.documentElement.scrollWidth > document.documentElement.clientWidth
      };
    })()`);

    console.log(JSON.stringify({ version, serviceWorker: sw, panel, consoleErrors: cdp.consoleErrors, exceptions: cdp.exceptions }, null, 2));
  } finally {
    child.kill('SIGKILL');
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  }
})().catch((error) => { console.error('PROBE HATA:', error.message); process.exit(1); });
