const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Worker } = require('node:worker_threads');
const { session } = require('../../tests/app-harness');
const validate = require('./validate');
const snapshots = require('./snapshot');
const engine = require('./engine');
const host = require('./host');
const prompt = require('./prompt');
const text = require('./text-tr');

const ROOT = path.join(__dirname, '..', '..');
const blindSummary = require('../../data/coupon-blind-summary.json');

// ---------------------------------------------------------------- düzenek
const horse = (number, score, extra = {}) => ({
  number, name: `AT ${number}`, score, agf: 40 - number * 5, odds: 1 + number, handicapPoints: 60, daysSinceLastRace: 20, weight: 57,
  last6: '213456', workoutTime: '0.50.20', coverage: 80, independentCoverage: 70, reasoning: { withoutMarketRank: number },
  features: { workoutFit: 70, trackFit: 70, distanceFit: 70 }, ...extra
});
const field = () => [horse(1, 70), horse(2, 62), horse(3, 55), horse(4, 50)];
// counts: ayak başına seçilen at; değişiklikler tek tek verilir, geri kalan kart temizdir.
function card({ counts = [1, 2, 2, 2, 2, 2], ranked = {}, coupon = {}, ...input } = {}) {
  const races = counts.map((_count, index) => ({ no: index + 1, type: 'Handikap 15', surface: 'Kum', distance: 1400, horses: field() }));
  const picks = races.map((race, index) => ({ no: race.no, count: counts[index], ranked: ranked[race.no] || field() }));
  const columns = counts.reduce((total, count) => total * count, 1);
  return { races, coupon: { picks, columns, total: columns * 1.25, ...coupon }, meta: { date: '2026-11-15', city: 'İstanbul', unitPrice: 1.25, budgetTL: 300 }, ...input };
}
const think = (input) => {
  const snapshot = snapshots.capture(input);
  const output = engine.run(snapshot);
  // Motorun kendi çıktısı da dışarıdan gelen çıktıyla aynı kapıdan eksilmeden geçmelidir.
  if (output.status !== 'unavailable') assert.deepEqual(validate.sanitize(output, snapshot, text.render), output);
  return { snapshot, output };
};
const codes = (output) => output.contradictions.map((row) => row.code);
const fieldsOf = (rows) => rows.map((row) => row.path);

// worker.js dosyasının kendisini, tarayıcıdaki gibi ayrı bir ortamda çalıştırır.
function pageWorker() {
  const worker = { onmessage: null, onerror: null, terminated: false, terminate() { worker.terminated = true; } };
  const self = {};
  const context = vm.createContext(self);
  Object.assign(self, { self, postMessage: (data) => setImmediate(() => worker.onmessage({ data: structuredClone(data) })) });
  self.importScripts = (...files) => files.forEach((file) => vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context));
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'worker.js'), 'utf8'), context);
  worker.postMessage = (data) => self.onmessage({ data: structuredClone(data) });
  return worker;
}
const stubWorker = (reply) => () => {
  const worker = { terminate() {}, postMessage: (snapshot) => setImmediate(() => reply(worker, snapshot)) };
  return worker;
};

// ---------------------------------------------------------------- 1
test('1 · gerçek 0 korunur, null ve hiç gelmemiş alan eksik veri olarak ayrılır', () => {
  const input = card();
  // Puanlama hattı AGF 0 ve HP 0'ı null yapar; ham atta 0 durur.
  input.coupon.picks[0].ranked = [
    horse(1, 70, { agf: null, handicapPoints: null, last6: '234567' }),
    horse(2, 62, { agf: null, odds: null, daysSinceLastRace: undefined }),
    horse(3, 55, { agf: '-', weight: 0, features: { workoutFit: 0, trackFit: null } })
  ];
  input.races[0].horses = [{ number: 1, agf: 0, hp: 0 }, { number: 2, agf: null, odds: null }, { number: 3 }];
  const { snapshot, output } = think(input);
  const [first, second, third] = snapshot.races[0].horses;
  assert.deepEqual([first.agf, first.hp, first.wins], [0, 0, 0]);
  assert.deepEqual([second.agf, second.nullReasons.agf, second.kgs, second.nullReasons.kgs], [null, 'empty', null, 'absent']);
  assert.deepEqual([third.agf, third.weightKg, third.nullReasons.weightKg, third.workoutFit, third.trackFit, third.distanceFit], [null, null, 'invalid', 0, null, null]);
  assert.deepEqual([third.nullReasons.trackFit, third.nullReasons.distanceFit], ['empty', 'absent']);
  for (const key of ['0/agf', '0/hp', '0/wins', '2/workoutFit']) assert.ok(fieldsOf(output.dataHonesty.trueZero).includes(`/races/0/horses/${key}`), key);
  for (const key of ['1/agf', '1/kgs', '2/agf', '2/weightKg']) assert.ok(fieldsOf(output.dataHonesty.missing).includes(`/races/0/horses/${key}`), key);
  assert.equal(fieldsOf(output.dataHonesty.missing).some((item) => fieldsOf(output.dataHonesty.trueZero).includes(item)), false);
  // Metinde "AGF %0" yalnız gerçek sıfır için yazılır.
  assert.match(output.textTr, /1\. koşu #1 AT 1 banko\nDestek: AGF %0,/);
  input.races[0].horses[0].agf = null;
  assert.doesNotMatch(think(input).output.textTr, /AGF %0/);
});

test('1b · iki altılılı kartta öteki havuzun AGF değeri alınmaz, basılmış 0 korunur', () => {
  const input = card();
  input.coupon.picks[0].ranked = [horse(1, 70, { agf: null }), horse(2, 62, { agf: null })];
  input.races[0].horses = [{ number: 1, agf: 12, agfValues: [12, 9] }, { number: 2, agf: 12, agfValues: [12, 0] }];
  const [first, second] = think(input).snapshot.races[0].horses;
  assert.deepEqual([first.agf, first.nullReasons.agf], [null, 'empty']);
  assert.equal(second.agf, 0);
});

// ---------------------------------------------------------------- 2
test('2 · eksik bültende partial / no_snapshot döner; çökme ve uydurma çelişki yok', () => {
  for (const input of [undefined, null, {}, { races: null }, { races: [{ no: 1, horses: [] }] }, { races: [null, {}] }]) {
    const { output } = think(input);
    assert.deepEqual([output.status, output.reason, output.textTr], ['unavailable', 'no_snapshot', '']);
    assert.ok(validate.outputOk(output));
  }
  const noAgf = card({ ranked: { 1: field().map((row) => ({ ...row, agf: null, odds: null })) } });
  noAgf.races[0].horses = [];
  const partial = think(noAgf).output;
  assert.equal(partial.status, 'partial');
  assert.equal(codes(partial).some((code) => /AGF/.test(code)), false);
  assert.match(partial.textTr, /Kart eksik/);
  // Kupon kurulamayan kısa kart: kupon kuralı hiç konuşmaz.
  const races = card().races.slice(0, 4);
  const short = think({ races, rankedByRace: Object.fromEntries(races.map((race) => [race.no, field()])), coupon: { error: '6 koşu gerekli' } });
  assert.equal(short.output.status, 'partial');
  assert.deepEqual([short.snapshot.coupons, short.output.scenarios], [[], []]);
  // Kupondaki koşu programda yoksa kart eksiktir.
  const lost = card();
  lost.races.pop();
  assert.equal(think(lost).output.status, 'partial');
});

// ---------------------------------------------------------------- 3
test('3 · bütçe taşması ve kupon matematiği yakalanır; tam bütçede uyarı yok', () => {
  const over = think(card({ counts: [2, 3, 2, 4, 3, 2] })).output;
  const row = over.contradictions.find((item) => item.code === 'BUDGET_OVER');
  assert.deepEqual([row.severity, row.evidence.map((item) => item.value)], ['HIGH', [360, 300, 60]]);
  assert.equal(over.scenarios[0].question.code, 'FIT_BUDGET');
  assert.match(over.textTr, /Tutar 360 TL, bütçe 300 TL; aşım 60 TL\./);
  assert.match(over.textTr, /Ayaklardaki seçim: 2-3-2-4-3-2\./);

  const exact = think(card({ counts: [2, 2, 2, 2, 3, 5], ranked: { 6: [...field(), horse(5, 45)] } }));
  assert.equal(exact.snapshot.coupons[0].totalTL, 300);
  assert.deepEqual(codes(exact.output), []);

  const wrongColumns = think(card({ coupon: { columns: 40, total: 50 } })).output;
  assert.deepEqual(wrongColumns.contradictions.map((item) => [item.code, item.evidence.map((entry) => entry.value)]), [['COLUMN_MISMATCH', [40, 32]]]);
  const wrongTotal = think(card({ coupon: { total: 55 } })).output;
  assert.deepEqual(wrongTotal.contradictions.map((item) => [item.code, item.evidence.map((entry) => entry.value)]), [['COLUMN_MISMATCH', [55, 40]]]);
});

test('3b · eküri tek seçimdir: iki at kolonu ikiye katlamaz', () => {
  const [a, b, c] = field();
  const input = card({ ranked: { 1: [{ ...a, isCoupled: true, members: [a, b] }, c] } });
  const { snapshot, output } = think(input);
  assert.deepEqual([snapshot.coupons[0].legs[0].units, snapshot.coupons[0].legs[0].selected, snapshot.coupons[0].legs[0].isSingle], [1, [1, 2], true]);
  assert.equal(codes(output).includes('COLUMN_MISMATCH'), false);
  assert.match(output.textTr, /#1 AT 1 \+ #2 AT 2 banko/);
});

// ---------------------------------------------------------------- 4
test('4 · çelişkili banko HIGH olur ve üç parçalı senaryo üretir', () => {
  const units = [horse(3, 55, { independentCoverage: 20, features: { workoutFit: 25, trackFit: 70, distanceFit: 70 } }), horse(1, 70), horse(2, 62)];
  const { output } = think(card({ ranked: { 1: units }, singles: { hits: 189, total: 332 } }));
  assert.deepEqual(output.contradictions.filter((row) => row.raceNo === 1).map((row) => [row.code, row.severity, row.horseNo]), [['SINGLE_NOT_TOP', 'HIGH', 3], ['SINGLE_THIN_EVIDENCE', 'HIGH', 3]]);
  assert.equal(output.scenarios.length, 1);
  const [scenario] = output.scenarios;
  assert.deepEqual([scenario.support.code, scenario.risk.code, scenario.question.code], ['SINGLE_CASE', 'SINGLE_NOT_TOP', 'KEEP_SINGLE']);
  assert.match(output.textTr, /Destek: .+\nRisk: Banko, puanda 3\. sırada \(55\)\.\nKarar: Kör testte 332 bankonun 189 tanesi tuttu\. #1 eklenirse 32 yerine 64 kolon, 40 yerine 80 TL olur, bütçe 300 TL yeter\. Banko kalsın mı\?/);
  // Aynı zayıf galop, banko olmayan ayakta MEDIUM; bankoda bir basamak yüksek.
  const weak = () => [horse(1, 70, { features: { workoutFit: 25, trackFit: 30, distanceFit: 70 } }), horse(2, 62), horse(3, 55)];
  const both = think(card({ ranked: { 1: weak(), 2: weak() } })).output;
  assert.deepEqual(both.contradictions.map((row) => [row.raceNo, row.code, row.severity]), [
    [1, 'SCORE_WORKOUT_WEAK', 'HIGH'], [1, 'TRACK_MISFIT', 'HIGH'], [2, 'SCORE_WORKOUT_WEAK', 'MEDIUM'], [2, 'TRACK_MISFIT', 'MEDIUM']
  ]);
  // Temiz bankoda risk uydurulmaz.
  const clean = think(card()).output;
  assert.deepEqual(clean.contradictions, []);
  assert.equal(clean.scenarios[0].risk.code, 'NO_MEASURED_CONFLICT');
});

test('4b · piyasa sapması, kupon dışı lider, eksik galop ve geçmiş risk kuralları', () => {
  const market = [horse(1, 70, { odds: 9 }), horse(2, 62, { features: { workoutFit: null } }), horse(3, 55), horse(4, 50)];
  const left = [horse(1, 70), horse(3, 55), horse(2, 62), horse(4, 50)];
  const { output } = think(card({ ranked: { 2: market, 3: left } }));
  assert.deepEqual(output.contradictions.map((row) => [row.raceNo, row.code, row.severity, row.horseNo]), [
    [2, 'AGF_ODDS_GAP', 'MEDIUM', 1], [3, 'TOP_SCORE_LEFT_OUT', 'MEDIUM', 2], [2, 'SCORE_WORKOUT_MISSING', 'LOW', 2]
  ]);
  const gap = think(card({ ranked: { 2: [horse(1, 70, { agf: 1 }), horse(2, 62), horse(3, 55), horse(4, 50)] } })).output;
  assert.ok(codes(gap).includes('AGF_SCORE_GAP'));

  // Anahtar uygulamanın öğrenme motoruyla aynı olmalı; kayıp oranı tabandan belirgin kötü olmalı.
  const source = fs.readFileSync(path.join(ROOT, 'lib/learning-engine.js'), 'utf8');
  const learned = vm.runInNewContext(`${['fold', 'riskKey'].map((name) => source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n  }`))[0]).join('\n')}; riskKey`);
  const key = `domestic|${learned({ type: 'Handikap 15', surface: 'Kum', city: 'İstanbul' })}`;
  const risk = (samples, losses) => codes(think(card({ riskThresholds: { [key]: { samples, losses }, 'domestic|x|y|z': { samples: 50, losses: 50 } } })).output).filter((code) => code === 'HISTORY_RISK').length;
  assert.deepEqual([risk(12, 12), risk(40, 28), risk(11, 11), risk(0, 0)], [6, 0, 0, 0]);
});

test('4c · gerçek kart: İstanbul 15.11.2026, 300 TL', async () => {
  const app = session(new Map());
  try {
    await app.boot();
    await app.analyze(fs.readFileSync(path.join(ROOT, 'fixtures/istanbul-2026-11-15-r1-r6.txt'), 'utf8'));
    const input = app.json(`({ races: lastParsedRaces, coupon: Object.values(lastCoupons)[0], riskThresholds: state.learningState?.riskThresholds,
      meta: { date: '2026-11-15', city: 'İstanbul', unitPrice: 1.25, budgetTL: 300 } })`);
    const measured = blindSummary.domestic.budgets.find((row) => row.budget === 300);
    input.singles = { hits: measured.singleHits, total: measured.singles };
    const before = JSON.stringify(input);
    const { snapshot, output } = think(input);
    assert.equal(JSON.stringify(input), before);
    assert.deepEqual(snapshot.coupons[0].legs.map((leg) => leg.units), [3, 3, 1, 4, 4, 1]);
    assert.equal(output.status, 'ok');
    const single = output.contradictions.find((row) => row.raceNo === 3 && row.code === 'SINGLE_THIN_EVIDENCE');
    assert.deepEqual([single.severity, single.horseNo], ['HIGH', 2]);
    assert.match(output.textTr, /#\d+ eklenirse 144 yerine 288 kolon, 180 yerine 360 TL olur, bütçe 300 TL aşılır/);
    assert.deepEqual(output.scenarios.map((row) => row.raceNo), [3, 6]);
  } finally { app.close(); }
});

// ---------------------------------------------------------------- 5
test('5 · zaman aşımı, hata, boş, bozuk çıktı unavailable döner; söz hiç reddedilmez', async () => {
  const input = card();
  const before = JSON.stringify(input);
  const ok = await host.explain(input, { createWorker: pageWorker });
  assert.deepEqual(ok, think(input).output);

  const cases = [
    ['engine_error', () => { throw new Error('Worker yok'); }],
    ['engine_error', stubWorker((worker) => worker.onerror(new Error('motor çöktü')))],
    ['empty_output', stubWorker((worker) => worker.onmessage({ data: null }))],
    ['invalid_output', stubWorker((worker) => worker.onmessage({ data: '{bozuk' }))],
    ['invalid_output', stubWorker((worker) => worker.onmessage({ data: { ...ok, coupon: [] } }))],
    ['invalid_output', stubWorker((worker) => worker.onmessage({ data: { ...ok, snapshotId: 'baska-kart' } }))]
  ];
  for (const [reason, createWorker] of cases) {
    const output = await host.explain(input, { createWorker });
    assert.deepEqual([output.status, output.reason, output.textTr], ['unavailable', reason, '']);
    assert.ok(validate.outputOk(output));
  }
  assert.equal((await host.explain(null, { createWorker: pageWorker })).reason, 'no_snapshot');
  // Node'da Worker yoktur: varsayılan açıcı da güvenle düşer.
  assert.equal((await host.explain(input)).reason, 'engine_error');
  assert.equal(JSON.stringify(input), before);
});

test('5b · sonsuz döngüdeki motor gerçekten kapatılır', async () => {
  let thread;
  const createWorker = () => {
    thread = new Worker("require('node:worker_threads').parentPort.on('message', () => { for (;;) {} })", { eval: true });
    return { postMessage: (data) => thread.postMessage(data), terminate: () => thread.terminate() };
  };
  const started = Date.now();
  const output = await host.explain(card(), { timeoutMs: 150, createWorker });
  assert.equal(output.reason, 'timeout');
  assert.ok(Date.now() - started < 1500);
  await new Promise((resolve) => { if (thread.threadId === -1) resolve(); else thread.once('exit', resolve); });
});

test('5c · uydurma sayı taşıyan iddia atılır, metin doğrulanmış JSON\'dan yazılır', async () => {
  const snapshot = snapshots.capture(card({ counts: [2, 3, 2, 4, 3, 2] }));
  const good = engine.run(snapshot);
  const forged = structuredClone(good);
  forged.contradictions.push(
    { code: 'AGF_SCORE_GAP', severity: 'HIGH', raceNo: 1, horseNo: 1, evidence: [{ path: '/races/0/horses/0/agf', value: 99 }] },
    { code: 'TRACK_MISFIT', severity: 'HIGH', raceNo: 1, horseNo: 77, evidence: [{ path: '/races/0/no', value: 1 }] },
    { code: 'TRACK_MISFIT', severity: 'HIGH', raceNo: 1, horseNo: 1, evidence: [] },
    { code: 'BUDGET_OVER', severity: 'HIGH', raceNo: null, horseNo: null, evidence: [{ op: 'diff', from: ['/coupons/0/totalTL', '/coupons/0/budgetTL'], value: 61 }] }
  );
  forged.dataHonesty.trueZero.push({ path: '/races/0/horses/0/agf', value: 0 });
  forged.textTr = 'Bu at kesin kazanır.';
  const clean = validate.sanitize(forged, snapshot, text.render);
  assert.equal(clean.status, 'partial');
  assert.deepEqual([clean.contradictions, clean.scenarios, clean.dataHonesty], [good.contradictions, good.scenarios, good.dataHonesty]);
  assert.doesNotMatch(clean.textTr, /kesin kazanır/);
  assert.equal(validate.resolve(snapshot, '/races/0/constructor'), undefined);
});

// ---------------------------------------------------------------- izolasyon
test('izolasyon · aynı girdi aynı çıktı; girdi değişmez; snapshot dondurulmuş', () => {
  const input = card({ counts: [2, 3, 2, 4, 3, 2] });
  const before = JSON.stringify(input);
  const first = think(input);
  const second = think(structuredClone(input));
  assert.equal(JSON.stringify(first.output), JSON.stringify(second.output));
  assert.equal(JSON.stringify(input), before);
  assert.ok(Object.isFrozen(first.snapshot) && Object.isFrozen(first.snapshot.races[0].horses[0]));
  assert.equal(validate.snapshotOk({ ...first.snapshot, fazla: 1 }), false);
});

test('izolasyon · katman ağ, DOM, depolama ve saat kullanmaz; uygulama katmanı yüklemez; model kapalı', () => {
  const files = fs.readdirSync(__dirname).filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'));
  const codeOf = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  for (const file of files) {
    const code = codeOf(file);
    assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|\bdocument\.|localStorage|indexedDB|Math\.random|Date\.now|new Date|process\.env/, file);
    const outside = [...code.matchAll(/require\('([^']+)'\)/g)].map((match) => match[1]).filter((name) => !name.startsWith('./'));
    assert.deepEqual(outside, file === 'snapshot.js' ? ['../../lib/form-parser'] : [], file);
    if (file !== 'prompt.js') assert.doesNotMatch(code, /\.\/prompt|prompt\.js/, file);
  }
  // Uygulama yalnız host kapısını kullanır; motor sayfaya değil Worker'a yüklenir, model talimatı hiç yüklenmez.
  const app = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
  assert.deepEqual([...new Set(app.match(/RaceReasoning\w+(?:\.\w+)?/g))].sort(), ['RaceReasoningHost', 'RaceReasoningHost.explain']);
  const page = [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/src="\/src\/reasoning\/([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(page, ['validate.js', 'snapshot.js', 'text-tr.js', 'host.js']);
  assert.equal(prompt.ENABLED, false);
  for (const code of validate.CODES) { assert.ok(prompt.SYSTEM.includes(code), code); assert.ok(text.CODES.includes(code), code); }
});
