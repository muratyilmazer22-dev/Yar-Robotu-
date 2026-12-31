// v364.6 — kaos denetiminde bulunan kusurlar: açılışta kesilen internet, bozuk Türkçe karakter, "ÇIKTI" yazan at,
// temizlenen bültenin hayalet analizi, eksik okunan koşu, dev görsel, geçersiz bütçe, kapalı/dolu depolama, sürüm geçişi.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, read, session } = require('./app-harness.js');
const smart = require('../lib/smart-paste.js');
const sanity = require('../lib/data-sanity-bot.js');
const parser = require('../parser.js');

const PROGRAM = read('fixtures/izmir-2026-12-27-tjk-program.csv');
const FOREIGN = read('fixtures/penn-national-2026-12-18-tjk-copy.txt');
const misread = (text, label) => new TextDecoder(label).decode(Buffer.from(text, 'utf8'));
const plain = (app, id) => app.byId(id).innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const field = (app) => app.json('lastAnalysis.map((race) => race.horses.map((horse) => Number(horse.number ?? horse.horseNumber)).sort((a, b) => a - b))');

async function open(t, storage = new Map()) {
  const app = session(storage);
  t.after(app.close);
  await app.boot();
  return app;
}

test('bozuk Türkçe karakterli bülten harfi harfine eski hâline döner', () => {
  for (const [name, source] of [['yerli', PROGRAM], ['yabancı', FOREIGN]]) {
    for (const label of ['windows-1252', 'windows-1254']) {
      assert.equal(smart.repairEncoding(misread(source, label)).text, source, `${name} ${label}`);
    }
    assert.equal(smart.repairEncoding(Buffer.from(source, 'utf8').toString('latin1')).text, source, `${name} latin1`);
    assert.equal(smart.repairEncoding(misread(misread(source, 'windows-1252'), 'windows-1252')).text, source, `${name} iki kez bozuk`);
  }
  const latin5 = { ı: 'ý', ş: 'þ', ğ: 'ð', İ: 'Ý', Ş: 'Þ', Ğ: 'Ð' };
  const clean = PROGRAM.replace(/^\ufeff/, '');
  assert.equal(smart.repairEncoding(clean.replace(/[ışğİŞĞ]/g, (char) => latin5[char])).text, clean, 'Windows-1254 → Latin-1');
  assert.equal(smart.repairEncoding('2. Ko\ufffdu 14.30\n3;AT (Ko\ufffdmaz)').text, '2. Koşu 14.30\n3;AT (Koşmaz)');
  assert.equal(smart.repairEncoding('AT\ufffdM').lost, 1);
});

test('sağlam metinlere dokunulmaz', () => {
  const files = [...fs.readdirSync(path.join(ROOT, 'fixtures')).filter((file) => /\.(txt|csv)$/.test(file)).map((file) => `fixtures/${file}`),
    ...fs.readdirSync(path.join(ROOT, 'fixtures/days')).map((file) => `fixtures/days/${file}`)];
  assert.ok(files.length > 20);
  for (const file of files) {
    const source = read(file);
    assert.equal(smart.repairEncoding(source).text, source, file);
    assert.deepEqual(smart.markWithdrawn(source), { text: source, horses: [] }, file);
  }
  for (const name of ['ÂŞIK', 'SÃO PAULO', 'ÅNGSTRÖM', 'MÂNÂ', 'Þór']) assert.equal(smart.repairEncoding(`1;${name};4y`).repaired, 0, name);
});

test('"çıktı / çekildi" yazan at koşmaz sayılır, eküri ve benzer adlar sayılmaz', () => {
  const mark = (row) => smart.markWithdrawn(`3. Koşu 14.00\n${row}`);
  for (const row of ['10;AT ÇIKTI;5y', '10;AT;5y;ÇIKTI;57', '10\tAT KG (ÇIKTI)\t4y', '10 AT ÇIKTI 4y d e 57', '10;AT - çekildi;4y', '10;AT *ÇIKTI*;4y', '10;AT KOŞMAYACAK;4y', '10;AT ÇIKARILDI;4y']) {
    const result = mark(row);
    assert.match(result.text, /\(Koşmaz\)/, row);
    assert.deepEqual([result.horses[0].raceNo, result.horses[0].number], [3, 10], row);
  }
  for (const row of ['10;ÇIKTIM;4y', '10;AT (EKÜRİ);4y', '10;AT (Koşmaz) ÇIKTI;4y', 'Koşudan ÇIKTI diye not', '10;TIKTI ÇIKTIYSA;4y']) assert.equal(mark(row).horses.length, 0, row);
});

test('uygulama: bozuk metin ve ÇIKTI işareti temiz bültenle aynı sahayı ve kuponu verir', async (t) => {
  const clean = await open(t);
  await clean.analyze(PROGRAM);
  const horses = field(clean);
  assert.equal(horses.flat().length, 62);

  const broken = await open(t);
  await broken.analyze(misread(PROGRAM, 'windows-1252'));
  assert.deepEqual(field(broken), horses);
  assert.match(plain(broken, 'dogrulamaRaporuAlani'), /bozuk Türkçe karakterlerle yapıştırılmıştı; \d+ yer düzeltildi/);
  assert.doesNotMatch(broken.byId('hamBultenInput').value, /Å|Ã/);

  // Son koşunun ilk koşan atı çıktı: sahadan düşer ve adıyla söylenir.
  const lines = PROGRAM.split('\n');
  const last = lines.findLastIndex((line) => /^\s*\d+\s*\.\s*Ko[sş]u/.test(line));
  const row = lines.findIndex((line, index) => index > last && /^\s*"?\d+"?;/.test(line) && !/ko[sş]maz/i.test(line));
  const [number, name] = lines[row].split(';');
  lines[row] = lines[row].replace(name, `${name.replace(/"$/, '')} ÇIKTI${name.endsWith('"') ? '"' : ''}`);
  const withdrawn = await open(t);
  await withdrawn.analyze(lines.join('\n'));
  assert.deepEqual(field(withdrawn), horses.map((race, index) => (index === horses.length - 1 ? race.filter((no) => no !== Number(number)) : race)));
  assert.match(plain(withdrawn, 'dogrulamaRaporuAlani'), new RegExp(`koşmaz sayıldı, kupona alınmadı:.*#${Number(number)}`));
});

test('analiz sürerken temizlenen ya da değişen bülten hayalet kart bırakmaz', async (t) => {
  for (const step of ['saveState', 'renderAnalysis']) {
    for (const [label, action] of [['temizle', "document.getElementById('hamBultenInput').value = ''; resetBulletinSession();"], ['değiştir', "document.getElementById('hamBultenInput').value = 'yeni'; resetBulletinSession();"]]) {
      const app = await open(t);
      app.evaluate(`(() => {
        const original = ${step};
        const show = showMessage;
        const tab = setTab;
        globalThis.after = null;
        showMessage = (area, text, ...rest) => { globalThis.after?.push(String(text)); return show(area, text, ...rest); };
        setTab = (name, ...rest) => { globalThis.after?.push('sekme:' + name); return tab(name, ...rest); };
        ${step} = function (...args) {
          const pending = original.apply(this, args);
          if (!globalThis.after && analysisInProgress && lastAnalysis.length) { ${action} globalThis.after = []; }
          return pending;
        };
      })()`);
      await app.analyze(PROGRAM);
      const view = app.json("({ after: globalThis.after, active: lastAnalyzedBulletin, races: lastAnalysis.length, coupons: Object.keys(lastCoupons).length, card: document.getElementById('kosuSonucAlani').innerHTML })");
      assert.deepEqual(view, { after: [], active: '', races: 0, coupons: 0, card: '' }, `${step} ${label}`);
    }
  }
});

test('okunamayan at söylenir; gerçek kartlarda yanlış alarm yok', () => {
  const inspect = (text, foreign = false) => {
    const { races } = parser.parseRacesDetailed(text);
    return sanity.inspect({ races, text, foreign, printed: sanity.printedNumbers(races) }).warnings.filter((line) => /okunamadı\. |eksik at var/.test(line));
  };
  for (const file of fs.readdirSync(path.join(ROOT, 'fixtures/days'))) assert.deepEqual(inspect(read(`fixtures/days/${file}`)), [], file);
  assert.deepEqual(inspect(PROGRAM), []);
  assert.deepEqual(inspect(FOREIGN, true), []);

  const race = (horses, extra = {}) => ({ no: 4, horses: horses.map(([number, agf]) => ({ number, name: `AT ${number}`, agf })), ...extra });
  const warn = (value, printed = null) => sanity.inspect({ races: [value], printed }).warnings.filter((line) => /Kupon bu atlar olmadan kuruldu/.test(line));
  assert.match(warn(race([[1, 30], [2, 20], [3, 10]]))[0], /4\. koşu: Okunan 3 atın AGF toplamı %60; eksik at var/);
  assert.match(warn(race([[1, 60], [2, 30], [5, 10]]))[0], /3\., 4\. numaralı at okunamadı/);
  assert.equal(warn(race([[1, 60], [2, 30], [3, 10]])).length, 0);
  assert.equal(warn(race([[1, 60], [2, null], [3, null]])).length, 0, 'yarısı yayımlanmış AGF eksik at sayılmaz');
  assert.equal(warn(race([[1, 60], [3, 10]]), new Map([[4, [1, 2, 3]]])).length, 0, 'koşmaz diye süzülen at okunmuştur');
  assert.equal(warn(race([[1, 60], [5, 10]], { finished: true })).length, 0);
});

test('görselin boyutu açılmadan başlıktan okunur', async (t) => {
  const app = await open(t);
  const size = (bytes) => app.json(`imageDimensions(new Uint8Array(${JSON.stringify([...bytes])}))`);
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  png.write('IHDR', 12, 'latin1');
  png.writeUInt32BE(20000, 16);
  png.writeUInt32BE(3000000000, 20);
  assert.deepEqual(size(png), { width: 20000, height: 3000000000 });
  const icon = fs.readFileSync(path.join(ROOT, 'horse-icon-192.png'));
  assert.deepEqual(size(icon.subarray(0, 64)), { width: 192, height: 192 });
  // JPEG: APP0 bölümü atlanır, SOF2'den okunur.
  assert.deepEqual(size([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc2, 0, 11, 8, 0x0b, 0xb8, 0x0f, 0xa0, 1, 1, 0x11, 0, 0, 0]), { width: 4000, height: 3000 });
  const webp = (kind, body) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'), Buffer.from(kind, 'latin1'), Buffer.alloc(4), Buffer.from(body)]);
  assert.deepEqual(size(webp('VP8X', [0, 0, 0, 0, 0x1f, 0x4e, 0, 0x0f, 0x27, 0])), { width: 20000, height: 10000 });
  assert.deepEqual(size(webp('VP8L', [0x2f, 0x63, 0xc0, 0x31, 0])), { width: 100, height: 200 });
  assert.deepEqual(size(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x02, 0xe0, 0x01])), { width: 640, height: 480 });
  assert.equal(size([1, 2, 3]), null);
  assert.equal(size([0xff, 0xd8, 0xff]), null);
  const huge = (value) => app.evaluate(`oversizedImage(new Blob([new Uint8Array(${JSON.stringify([...value])})]))`);
  assert.equal((await huge(png)).width, 20000);
  assert.equal(await huge(icon.subarray(0, 64)), null);
});

test('geçersiz bütçe söylenir, kurulamayan kuponun eskisi yaşamaz', async (t) => {
  const app = await open(t);
  await app.analyze(PROGRAM);
  const draw = (budget, unit = '1.25') => {
    app.byId('butceInput').value = budget;
    app.byId('birimInput').value = unit;
    app.evaluate('renderKurguCouponsSafe()');
    return { text: plain(app, 'kurguCoupons'), coupons: app.json('Object.values(lastCoupons).map((coupon) => ({ total: coupon.total, budget: coupon.budget, error: coupon.error }))') };
  };
  for (const budget of ['0', '-50', 'abc', '100 TL']) {
    const view = draw(budget);
    assert.match(view.text, new RegExp(`“${budget}” geçerli bir bütçe değil`), budget);
    assert.doesNotMatch(view.text, /Bütçe girilmedi|NaN|Infinity|undefined/, budget);
    assert.ok(view.coupons.length && view.coupons.every((coupon) => coupon.total <= coupon.budget), budget);
  }
  assert.match(draw('').text, /Bütçe girilmedi; varsayılan/);
  assert.ok(draw('1').coupons.every((coupon) => /en az 1\.25 TL/.test(coupon.error)));
  assert.ok(draw('150,75').coupons.every((coupon) => coupon.total === 150));
  assert.ok(draw('300').coupons.every((coupon) => coupon.total <= 300 && coupon.total > 150));
  assert.deepEqual(draw('300', '0').coupons, [], 'birim fiyat 0 iken önceki kupon kalmaz');
});

test('depolaması kapalı tarayıcıda okuma boş döner, yazma hata verir ama uygulama durmaz', async (t) => {
  const app = await open(t);
  app.evaluate(`for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(globalThis, name, { configurable: true, get() { throw new Error('SecurityError'); } });`);
  assert.equal(app.evaluate(`rememberedEmail('a@b.c')`), '');
  assert.equal(await app.evaluate(`resilientLearningLocalAdapter().get('state')`), null);
  assert.equal(await app.evaluate(`resilientLearningLocalAdapter().set('state', {})`), false);
  await app.analyze(PROGRAM);
  assert.equal(field(app).flat().length, 62);
  // Yanıt vermeyen IndexedDB arşivi sonsuza dek bekletmez.
  app.evaluate(`Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => ({}) } })`);
  app.evaluate('archiveCacheDbPromise = null');
  assert.equal(await app.evaluate('openArchiveCacheDatabase()'), null);
});

// index.html'deki açılış bekçisini tek başına çalıştırır.
function bootGuard({ storage = new Map(), online = true, text = '', closed = false } = {}) {
  const code = read('index.html').match(/<script>\s*(\/\/ AÇILIŞ BEKÇİSİ[\s\S]*?)<\/script>/)[1];
  const listeners = {};
  const timers = [];
  const nodes = new Map();
  const node = (id = '') => ({ id, value: '', textContent: '', children: [], clicks: 0, setAttribute() {}, addEventListener(type, run) { this[`on${type}`] = run; }, append(...items) { this.children.push(...items); }, get firstChild() { return this.children[0]; }, remove() { nodes.delete(this.id); }, click() { this.clicks += 1; } });
  for (const id of ['appStatus', 'hamBultenInput', 'analyzeButton', 'tab-kurgu']) nodes.set(id, node(id));
  nodes.get('hamBultenInput').value = text;
  const page = { reloads: 0, online };
  const sandbox = {
    URL, Set, Number, String, Math, Boolean, Error,
    location: { origin: 'https://site', reload: () => { page.reloads += 1; } },
    sessionStorage: { getItem: (key) => { if (closed) throw new Error('kapalı'); return storage.get(key) ?? null; }, setItem: (key, value) => { if (closed) throw new Error('kapalı'); storage.set(key, String(value)); }, removeItem: (key) => storage.delete(key) },
    document: { getElementById: (id) => nodes.get(id) || null, createElement: () => node(), body: { prepend: (item) => nodes.set(item.id, item) } },
    fetch: async (url, options) => { page.probe = [url, options.method, options.cache]; if (!page.online) throw new TypeError('offline'); return { ok: true }; },
    addEventListener: (type, run) => { (listeners[type] ||= []).push(run); },
    setTimeout: (run, delay) => { const timer = { run, delay, live: true }; timers.push(timer); return timer; },
    clearTimeout: (timer) => { if (timer) timer.live = false; }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(code, sandbox);
  const fire = (type, event = {}) => (listeners[type] || []).forEach((run) => run(event));
  return {
    page, storage, nodes, sandbox, fire,
    fail: (file = '/lib/ekuri.js') => fire('error', { target: { tagName: 'SCRIPT', src: `https://site${file}` } }),
    delays: () => timers.filter((timer) => timer.live).map((timer) => timer.delay),
    async tick(delay) { const timer = timers.find((item) => item.live && item.delay === delay); assert.ok(timer, `${delay} ms zamanlayıcısı`); timer.live = false; timer.run(); await new Promise((resolve) => setImmediate(resolve)); },
    notice: () => nodes.get('bootNotice')?.firstChild.textContent || ''
  };
}

test('açılışta internet kesilirse sayfa söyler, bağlantı gelince kendini yeniler', async () => {
  const guard = bootGuard({ online: false });
  guard.fail();
  assert.match(guard.nodes.get('appStatus').textContent, /Bağlantı bekleniyor/);
  assert.match(guard.notice(), /yüklenemedi/);
  await guard.tick(1500);
  assert.deepEqual(guard.page.probe, ['/service-worker.js', 'HEAD', 'no-store']);
  assert.equal(guard.page.reloads, 0);
  await guard.tick(3000);
  assert.ok(guard.delays().includes(6000), 'aralık her denemede iki katına çıkar');
  guard.page.online = true;
  guard.fire('online');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(guard.page.reloads, 1);
});

test('açılış bekçisi döngüye girmez, metni korur ve sağlam açılışta görünmez', async () => {
  const storage = new Map();
  for (let load = 1; load <= 5; load += 1) {
    const guard = bootGuard({ storage });
    guard.fail();
    await guard.tick(1500);
    assert.equal(guard.page.reloads, load <= 3 ? 1 : 0, `${load}. açılış`);
    if (load > 3) assert.match(guard.notice(), /1 dosyası yüklenemedi/);
  }
  const withText = bootGuard({ text: '1. Koşu' });
  withText.fail();
  await withText.tick(1500);
  assert.equal(withText.page.reloads, 1);
  assert.equal(bootGuard({ storage: withText.storage }).sandbox.RaceBoot.carried(), '1. Koşu');
  assert.equal(bootGuard({ storage: withText.storage }).sandbox.RaceBoot.carried(), '', 'metin bir kez geri konur');

  const closed = bootGuard({ closed: true, text: '1. Koşu' });
  closed.fail();
  await closed.tick(1500);
  assert.equal(closed.page.reloads, 0, 'sayaç tutulamıyorsa kendiliğinden yenilenmez');
  assert.equal(closed.sandbox.RaceBoot.carry('x'), false);

  const healthy = bootGuard();
  healthy.fire('click', { target: { closest: () => healthy.nodes.get('tab-kurgu') } });
  healthy.fire('input', { target: { id: 'hamBultenInput' } });
  assert.equal(healthy.sandbox.RaceBoot.typed(), true);
  healthy.sandbox.RaceBoot.ready();
  assert.equal(healthy.nodes.get('tab-kurgu').clicks, 1);
  healthy.fire('load');
  await healthy.tick(5000);
  await healthy.tick(25000);
  assert.equal(healthy.notice(), '');
  const foreignScript = bootGuard();
  foreignScript.fire('error', { target: { tagName: 'SCRIPT', src: 'https://baska.site/x.js' } });
  foreignScript.fire('error', { target: { tagName: 'IMG', src: 'https://site/x.png' } });
  assert.equal(foreignScript.notice(), '');
  // Sürüm geçişi: yeni sayfa bir an önbellekteki eski script.js ile çalışır.
  const mixed = bootGuard();
  mixed.sandbox.__bootInertAt = 12;
  mixed.fire('load');
  await mixed.tick(5000);
  assert.equal(mixed.notice(), '');
});

test('bekçi betiklerden önce gelir; açılış ve sürüm geçişi metni ona emanet eder', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('AÇILIŞ BEKÇİSİ') < html.search(/<script[^>]*src=/));
  assert.match(html, /\.results-tools-content\{display:grid;grid-template-columns:minmax\(0,1fr\)/, 'mobilde Sonuç araçları ekrandan taşmaz');
  const script = read('script.js');
  assert.match(script, /pendingText && !window\.RaceBoot\?\.carry\(text\)\) window\.setTimeout\(reloadWhenIdle/);
  assert.match(script, /window\.setInterval\(checkForUpdate, 30 \* 60 \* 1000\)/);
  assert.match(script, /window\.RaceBoot\?\.ready\(\)/);
});
