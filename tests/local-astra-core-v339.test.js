// v345.0 — YEREL UZMAN KOPYASI (`localAstraCore`) + ikili mimari testleri.
//
// Kapsam: (1) determinizm ve saflık, (2) tempo kuralı `race-dynamics-engine` ile BİREBİR,
// (3) favori tuzağı kanıtları, (4) sürpriz radarı bandı/eşiği, (5) Supabase `learning_state`
// adaptasyonu (eşik + sınır), (6) rapor şeması ve uydurma yasağı, (7) `/api/astra-orchestrator`
// kesintisiz devir teslimi, (8) kablolama/sürüm hizası, (9) gerçek arşiv satırında tempo ölçümü.
//
// Sentetik atlar yalnız KURAL testlerinde kullanılır ve açıkça SIMÜLASYON olarak işaretlenir;
// gerçek veri testleri `data/archive-domestic.json.gz` + `fixtures/izmir-2026-09-12-r1-r6.txt`.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const core = require('../lib/local-astra-core.js');
const astra = require('../lib/astra-orchestrator.js');
const api = require('../api/astra-orchestrator.js');
const parser = require('../parser.js');
const scoring = require('../scoring.js');
const dynamics = require('../lib/race-dynamics-engine.js');

function digestHorse(overrides = {}) {
  const base = {
    rank: 1,
    n: 1,
    name: 'AT',
    score: 60,
    agf: 20,
    odds: 4,
    kg: 56,
    kgs: 20,
    form: '123',
    jockey: 'JOKEY',
    stall: 4,
    coverage: 80,
    marketRank: 1,
    timePace: null,
    flags: [],
    features: {}
  };
  return { ...base, ...overrides };
}

function leg(overrides = {}) {
  const base = {
    leg: 1,
    race: 1,
    type: 'Handikap 15',
    distance: 1600,
    surface: 'Kum',
    fieldSize: 8,
    top2AgfShare: 55,
    horses: []
  };
  return { ...base, ...overrides };
}

function input(legs, learning) {
  return { schema: 'orchestrator-input@1', meta: { city: 'İzmir', date: '2026-09-12' }, legs, couponDraft: [], deterministic: {}, learning: learning || {} };
}

// ---------------------------------------------------------------- determinizm / saflık
test('v339: yerel uzman kopyası deterministiktir (aynı girdi → birebir aynı rapor)', () => {
  const legs = [leg({ horses: [
    digestHorse({ rank: 1, n: 3, kg: 60, kgs: 95, timePace: 60.2, features: { trackFit: 30, distanceFit: 45, form: 55 } }),
    digestHorse({ rank: 5, n: 7, kg: 53, timePace: 61.5, features: { distanceFit: 72, jockeyFit: 66, form: 40 } }),
    digestHorse({ rank: 6, n: 9, kg: 54, timePace: 61.9, features: { trackFit: 68, pedigree: 60, form: 45 } })
  ] })];
  const first = core.buildReport(input(legs), 'test');
  const second = core.buildReport(input(legs), 'test');
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test('v339: kaynakta rastgelelik/saat yok (deterministik uzman)', () => {
  const source = read('lib/local-astra-core.js')
    .replace(/\/\*[\s\S]*?\*\//g, '') // blok yorumlar
    .split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n'); // satır yorumları
  assert.ok(!/Math\.random/.test(source), 'Math.random yasak');
  assert.ok(!/Date\.now/.test(source), 'Date.now yasak');
  assert.ok(!/new Date\(/.test(source), 'new Date yasak');
  assert.ok(!/\bfetch\(/.test(source), 'ağ erişimi yok');
});

// ---------------------------------------------------------------- tempo kuralı parity
test('v339: tempo senaryosu race-dynamics-engine ile BİREBİR aynı kuralı uygular', () => {
  // SIMÜLASYON (kural parity): aynı timePace dizisi iki motora da verilir.
  const paces = [58.1, 58.9, 59.6, 60.4, 61.2, 62.0];
  const horses = paces.map((timePace, index) => digestHorse({
    rank: index + 1,
    n: index + 1,
    timePace,
    stall: index <= 1 ? 2 : 9,
    features: { form: index >= 4 ? 60 : 30 }
  }));
  const digest = leg({ horses });
  const model = core.paceModel(digest);
  const rawHorses = horses.map((horse) => ({ number: horse.n, name: horse.name, timePace: horse.timePace, startStall: horse.stall, features: horse.features }));
  const engine = dynamics.summarizeRace({ no: 1, distance: 1600, surface: 'Kum' }, rawHorses);
  assert.equal(model.scenario, engine.scenario, `senaryo farkı: ${model.scenario} vs ${engine.scenario}`);
  assert.equal(model.front, engine.front);
  assert.equal(model.closer, engine.closer);
});

test('v339: tempo verisi yoksa senaryo uydurulmaz (veri-yetersiz)', () => {
  const model = core.paceModel(leg({ horses: [digestHorse({ rank: 1 }), digestHorse({ rank: 2, n: 2 })] }));
  assert.equal(model.scenario, 'veri-yetersiz');
  assert.equal(model.front, null);
  assert.match(model.note, /rolü gerçek tempo verisinden belirlenebildi/);
});

// ---------------------------------------------------------------- favori tuzağı
test('v339: ağır sıklet + uzun mesafe favori tuzağı olarak kanıtla yazılır', () => {
  const horses = [
    digestHorse({ rank: 1, n: 4, kg: 62, features: { trackFit: 70, distanceFit: 70 } }),
    digestHorse({ rank: 2, n: 5, kg: 54 }),
    digestHorse({ rank: 3, n: 6, kg: 55 })
  ];
  const model = core.analyzeLeg(leg({ distance: 1900, horses }), core.adaptiveWeights({}));
  const trap = model.traps.find((row) => row.number === 4);
  assert.ok(trap, 'favori tuzağı yazılmalı');
  assert.match(trap.risks.join(' '), /ağır sıklet \+ uzun mesafe/);
  assert.match(trap.risks.join(' '), /1900 m/);
  assert.ok(['orta', 'yüksek'].includes(trap.severity), `beklenmeyen şiddet: ${trap.severity}`);
});

test('v339: uzun KGS + pist geçmişi yok favori tuzağı; veri varsa susar', () => {
  const risky = core.analyzeLeg(leg({ horses: [
    digestHorse({ rank: 1, n: 2, kgs: 140, features: { distanceFit: 65 } }),
    digestHorse({ rank: 2, n: 3, kg: 55 })
  ] }), core.adaptiveWeights({}));
  assert.match(risky.traps.find((row) => row.number === 2).risks.join(' '), /uzun ara \+ pist geçmişi yok/);
  const calm = core.analyzeLeg(leg({ horses: [
    digestHorse({ rank: 1, n: 2, kgs: 20, features: { trackFit: 78, distanceFit: 75 } }),
    digestHorse({ rank: 2, n: 3, kg: 55 })
  ] }), core.adaptiveWeights({}));
  assert.equal((calm.traps || []).some((row) => row.number === 2), false, 'kanıt yoksa tuzak yazılmaz');
});

test('v339: favori tuzağı yalnız 1.-2. sırayı tarar (3. sıra yalnız çok yüksek riskle)', () => {
  const horses = [
    digestHorse({ rank: 1, n: 1, kg: 54, features: { trackFit: 70, distanceFit: 70 } }),
    digestHorse({ rank: 2, n: 2, kg: 54, features: { trackFit: 70, distanceFit: 70 }, marketRank: 1 }),
    digestHorse({ rank: 3, n: 3, kg: 54, marketRank: 6 })
  ];
  const model = core.analyzeLeg(leg({ horses }), core.adaptiveWeights({}));
  assert.equal(model.traps.some((row) => row.rank === 3), false, '3. sıra düşük riskle listelenmemeli');
});

// ---------------------------------------------------------------- sürpriz radarı
test('v339: sürpriz radarı 5.-10. sırayı tarar, en az 2 kanıt ister, favoriyi asla yazmaz', () => {
  const horses = [
    digestHorse({ rank: 1, n: 1, kg: 58, marketRank: 1, features: { distanceFit: 90, jockeyFit: 80 } }),
    digestHorse({ rank: 2, n: 2, kg: 57, marketRank: 2 }),
    digestHorse({ rank: 3, n: 3, kg: 57, marketRank: 3 }),
    digestHorse({ rank: 4, n: 4, kg: 57, marketRank: 4, features: { distanceFit: 88, jockeyFit: 75 } }),
    digestHorse({ rank: 5, n: 5, kg: 53, marketRank: 5, features: { distanceFit: 74, jockeyFit: 68 } }),
    digestHorse({ rank: 6, n: 6, kg: 57, marketRank: 6, features: { distanceFit: 70 } }),
    digestHorse({ rank: 11, n: 11, kg: 50, marketRank: 11, features: { distanceFit: 90, jockeyFit: 90 } })
  ];
  const model = core.analyzeLeg(leg({ horses }), core.adaptiveWeights({}));
  const numbers = model.sleepers.map((row) => row.number);
  assert.deepEqual(numbers, [5], `yalnız 5 numara (>=2 kanıt); bulunan: ${numbers.join(',')}`);
  assert.ok(model.sleepers[0].evidence.length >= 2);
  assert.equal(numbers.includes(1), false, 'favori sürpriz olamaz');
  assert.equal(numbers.includes(4), false, '4. sıra bant dışı (brief 5.-10.)');
  assert.equal(numbers.includes(11), false, '11. sıra bant dışı');
});

test('v339: tempodan fayda kanıtı sürpriz skorunu yükseltir (yüksek tempo + kapanışçı)', () => {
  const build = (paceCloser) => core.analyzeLeg(leg({ horses: [
    digestHorse({ rank: 1, n: 1, timePace: 57.0, stall: 2, marketRank: 1, features: { form: 60 } }),
    digestHorse({ rank: 2, n: 2, timePace: 57.4, stall: 3, marketRank: 2, features: { form: 60 } }),
    digestHorse({ rank: 3, n: 3, timePace: 59.0, stall: 4, marketRank: 3, features: { form: 60 } }),
    digestHorse({ rank: 4, n: 4, timePace: 63.0, stall: 9, marketRank: 4, features: { form: 70 } }),
    digestHorse({ rank: 5, n: 5, timePace: 63.4, stall: 10, marketRank: 5, features: { form: 70, distanceFit: 70 } })
  ] }), core.adaptiveWeights({}));
  const withPace = build(true);
  assert.equal(withPace.pace.scenario, 'yuksek-tempo');
  const sleeper = withPace.sleepers.find((row) => row.number === 5);
  assert.ok(sleeper, 'sürpriz adayı bulunmalı');
  assert.match(sleeper.evidence.join(' '), /tempodan tek başına fayda/);
});

// ---------------------------------------------------------------- öğrenme adaptasyonu
test('v339: Supabase learning_state boşken çarpan 1.0 ve dürüst not', () => {
  const adaptive = core.adaptiveWeights({});
  assert.equal(adaptive.factors.sleeper, 1);
  assert.equal(adaptive.factors.trap, 1);
  assert.equal(adaptive.source, 'empty');
  assert.match(adaptive.notes[0], /Öğrenme çarpanı uygulanmadı/);
});

test('v339: ≥12 örneklemli robot karnesi çarpanı uygular ve 0,5-1,5 sınırında tutar', () => {
  const learning = {
    samples: { outcomes: 40 },
    robotScorecards: {
      'form-momentum': { botId: 'form-momentum', overall: { factor: 1.3, samples: 20 } },
      'jockey-apprentice': { botId: 'jockey-apprentice', overall: { factor: 0.7, samples: 15 } },
      'handicap': { botId: 'handicap', overall: { factor: 9, samples: 30 } },
      'az-ornek': { botId: 'pedigree', overall: { factor: 1.4, samples: 3 } }
    },
    riskThresholds: { 'maiden-genis': { minPicks: 2, losses: 4, samples: 9 } },
    orchestrator: { contexts: { 'handikap-dagink': { samples: 20, hits: 2, top3: 8 } } }
  };
  const adaptive = core.adaptiveWeights(learning);
  assert.equal(adaptive.source, 'learning_state');
  assert.equal(adaptive.factors.sleeper, 1); // 1.3 ve 0.7 ortalaması = 1.0
  assert.equal(adaptive.factors.trap, 1.5); // 9 → 1.5'e kırpılır
  assert.equal(adaptive.traps.length, 1);
  assert.equal(adaptive.traps[0].context, 'maiden-genis');
  assert.equal(adaptive.contexts[0].hitRate, 10);
  assert.match(adaptive.notes.join(' '), /Zayıf bağlam/);
});

// ---------------------------------------------------------------- rapor şeması / uydurma yasağı
test('v339: rapor şeması geçerli, at numaraları girdiden gelir, karar/güven sınırlı', () => {
  const horses = [
    digestHorse({ rank: 1, n: 3, kg: 61, features: { distanceFit: 70, trackFit: 70 } }),
    digestHorse({ rank: 5, n: 8, kg: 53, features: { distanceFit: 72, jockeyFit: 66 } }),
    digestHorse({ rank: 6, n: 10, kg: 54, features: { trackFit: 66, pedigree: 58 } })
  ];
  const report = core.buildReport(input([leg({ distance: 1900, horses })]), 'test');
  assert.ok(['onay', 'dikkat', 'riskli'].includes(report.verdict.status));
  assert.ok(report.verdict.confidence >= 30 && report.verdict.confidence <= 85);
  assert.equal(report.engine, 'localAstraCore');
  assert.equal(report.deterministic, true);
  const allowed = new Set(horses.map((horse) => horse.n));
  for (const row of report.favoriteRisks) assert.ok(allowed.has(row.number), `uydurma at: ${row.number}`);
  for (const row of report.sleepers) assert.ok(allowed.has(row.number));
  for (const pick of [...report.coupon.anchors, ...report.coupon.sleeperMoves]) assert.ok(allowed.has(pick.number));
  for (const legNo of report.coupon.coreRaces) assert.equal(legNo, 1);
  assert.ok(report.coupon.advice.length >= 1);
  assert.ok(report.steps.contradictionAudit && report.steps.tempoModel && report.steps.matching && report.steps.output);
});

test('v339: her iddia sayı taşır (kanıtsız cümle yok)', () => {
  const horses = [
    digestHorse({ rank: 1, n: 2, kg: 62, kgs: 130, features: { distanceFit: 65 } }),
    digestHorse({ rank: 6, n: 9, kg: 52, features: { distanceFit: 76, jockeyFit: 71, form: 60 } })
  ];
  const report = core.buildReport(input([leg({ distance: 2000, horses })]), 'test');
  const sentences = [...report.favoriteRisks.flatMap((row) => row.risks), ...report.sleepers.flatMap((row) => row.evidence)];
  assert.ok(sentences.length >= 2);
  for (const sentence of sentences) assert.match(sentence, /\d/, `sayı yok: ${sentence}`);
});

// ---------------------------------------------------------------- API devir teslimi
test('v339: /api/astra-orchestrator anahtar yokken yerel uzman raporunu döndürür', async () => {
  const races = parser.parseRaces(fs.readFileSync(path.join(ROOT, 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8'));
  const payloadInput = astra.buildInput({ races, rankedByRace: races.map((race) => scoring.analyzeBulletinRace(race, [])) });
  const calls = [];
  const res = { status(code) { calls.push(code); return this; }, json(body) { this.body = body; return this; }, setHeader() { } };
  await api({ method: 'POST', body: { input: payloadInput } }, res);
  assert.equal(calls[0], 200);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'no_api_key');
  assert.equal(res.body.engine, 'localAstraCore');
  assert.ok(res.body.report && res.body.report.steps, 'yerel rapor 4 adımıyla dönmeli');
  assert.equal(res.body.report.engine, 'localAstraCore');
});

test('v339: canlı Şef istemi yerel uzman bulgularını denetim için taşır (local_core)', async () => {
  const races = parser.parseRaces(fs.readFileSync(path.join(ROOT, 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8'));
  const payloadInput = astra.buildInput({ races, rankedByRace: races.map((race) => scoring.analyzeBulletinRace(race, [])) });
  const localReport = api.localCoreReport(payloadInput);
  const payload = api.promptPayload(payloadInput, api.localCoreDigest(localReport));
  assert.ok(payload.local_core, 'local_core alanı istemde olmalı');
  assert.equal(payload.local_core.engine, 'localAstraCore');
  assert.ok(Array.isArray(payload.local_core.tempo) && payload.local_core.tempo.length);
  assert.match(api.SYSTEM_PROMPT, /local_core/);
});

test('v339: istemci analizi sağlayıcı hatasında yerel rapora düşer (source=local-core)', async () => {
  const races = parser.parseRaces(fs.readFileSync(path.join(ROOT, 'fixtures/izmir-2026-09-12-r1-r6.txt'), 'utf8'));
  const payloadInput = astra.buildInput({ races, rankedByRace: races.map((race) => scoring.analyzeBulletinRace(race, [])) });
  const result = await astra.analyze({ input: payloadInput, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(result.source, 'local-core');
  assert.equal(result.degraded, true);
  assert.equal(result.report.engine, 'localAstraCore');
  assert.ok(result.report.steps);
});

// ---------------------------------------------------------------- gerçek arşiv (tempo ölçümü)
test('v339: gerçek arşiv satırında tempo matrisi ölçülür (timePace gerçek veriden)', () => {
  const { loadArchiveRows } = require('../lib/archive-file.js');
  const { createArchiveIndexes, buildScoringRace } = require('../lib/archive-scoring.js');
  const rows = loadArchiveRows().filter((row) => row && row.program && Array.isArray(row.program.runners) && row.program.runners.length >= 8);
  assert.ok(rows.length > 20, 'arşiv yeterli');
  const indexes = createArchiveIndexes(rows);
  let measured = 0;
  let checked = 0;
  for (const row of rows.slice(0, 40)) {
    const { scoringRace } = buildScoringRace(row, indexes);
    const ranked = scoring.analyzeRace(scoringRace);
    if (!Array.isArray(ranked) || ranked.length < 3) continue;
    const digestLeg = astra.legDigest(scoringRace, ranked, 1);
    const model = core.paceModel(digestLeg);
    checked += 1;
    if (model.scenario !== 'veri-yetersiz') measured += 1;
  }
  assert.ok(checked >= 20, `kontrol edilen koşu: ${checked}`);
  assert.ok(measured >= checked * 0.5, `tempo ölçülen koşu ${measured}/${checked} (timePace gerçek veriden gelmeli)`);
});

// ---------------------------------------------------------------- kablolama / sürüm
test('v339: kablolama — script sırası, ön önbellek, sürüm hizası', () => {
  const html = read('index.html');
  const localIndex = html.indexOf('/lib/local-astra-core.js');
  const astraIndex = html.indexOf('/lib/astra-orchestrator.js');
  assert.ok(localIndex > 0 && astraIndex > localIndex, 'yerel kopya Astra istemcisinden önce yüklenmeli');
  assert.match(read('service-worker.js'), /".\/lib\/local-astra-core.js"/);
  const sw = read('service-worker.js').match(/CACHE_NAME = "([^"]+)"/)[1];
  assert.equal(sw, 'race-analysis-shell-v348.0');
  assert.match(read('script.js'), /const APP_VERSION = "v348.0";/);
  assert.match(html, /Sürüm v348\.0/);
  assert.match(read('AGENTS.md'), /- Cache: `race-analysis-shell-v348\.0`/);
});

test('v339: arayüzde aktif motor rozeti ve 4 adım bloğu kablolu', () => {
  const source = read('script.js');
  assert.match(source, /data-astra-engine="\$\{engineIsLocal \? "localAstraCore" : "gpt-6\.3-astra"\}"/);
  assert.match(source, /Aktif motor: /);
  assert.match(source, /Uzman kopyasının 4 adımı/);
  assert.match(source, /report\.steps/);
  assert.match(source, /result\.source === "local-core"/);
});

test('v339: çekirdek kilit korunur (CORE_LOCK.json + onay defteri)', () => {
  const { verify } = require('../scripts/core-lock.js');
  const result = verify();
  assert.equal(result.ok, true, `çekirdek kilit kapalı: ${(result.unapproved || []).join(',')} ${(result.changed || []).join(',')}`);
  const lock = JSON.parse(read('CORE_LOCK.json'));
  assert.equal(Object.keys(lock.files).length, 25);
  // v345.0 yeni çekirdek dosyası EKLEMEZ: çekirdek listesi v338.0 ile aynı kalmalı.
  assert.equal(Object.keys(lock.baseline).length, 25);
});
