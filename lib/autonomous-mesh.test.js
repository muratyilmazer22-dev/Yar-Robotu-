const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const common = require('./autonomous-mesh/common');
const mesh = require('./autonomous-mesh/orchestrator');
const noise = require('./autonomous-mesh/noise-cleaner-bot');
const price = require('./autonomous-mesh/price-classifier-bot');
const scratch = require('./autonomous-mesh/scratch-filter-bot');
const workout = require('./autonomous-mesh/workout-linker-bot');
const form = require('./autonomous-mesh/form-momentum-bot');
const equipment = require('./autonomous-mesh/equipment-pedigree-bot');
const track = require('./autonomous-mesh/track-weather-bot');
const jockey = require('./autonomous-mesh/jockey-apprentice-bot');
const maiden = require('./autonomous-mesh/maiden-bot');
const handicap = require('./autonomous-mesh/handicap-bot');
const conditional = require('./autonomous-mesh/conditional-bot');
const stakes = require('./autonomous-mesh/stakes-group-bot');
const sales = require('./autonomous-mesh/sales-apprentice-bot');
const value = require('./autonomous-mesh/value-hunter-bot');
const budget = require('./autonomous-mesh/budget-balancer-bot');
const slot = require('./autonomous-mesh/slot-repair-bot');
const circuit = require('./autonomous-mesh/circuit-guardian-bot');
const blind = require('./autonomous-mesh/blind-trainer-bot');

test('29 mikro-robot kayıtlı ve sağlıklı', () => {
  const expected = ['noise-cleaner','price-classifier','scratch-filter','workout-linker','form-momentum','equipment-pedigree','track-weather','jockey-apprentice','maiden','handicap','conditional','stakes','sales','value-hunter','budget-balancer','slot-repair','circuit-guardian','blind-trainer','timing','domestic-weight','bulletin-drift','class-delta','last6-context','trackside-micro','pace-style','apprentice-weight','market-liquidity','gallop-quality','pedigree-track'];
  assert.equal(mesh.bots.length, 29);
  assert.deepEqual(mesh.bots.map((bot) => bot.id), expected);
  assert.equal(mesh.health().ok, true);
  assert.deepEqual(mesh.health().missing, []);
});

test('noise-cleaner TJK alt bilgi satırlarını temizler', () => {
  const text = '1. Koşu 14.00 ŞARTLI 1\nUluslararası At Nakil Rehberi\nBeyaz Masa\n3 - SİYAH SANCAK (Koşmaz)';
  const result = noise.clean(text);
  assert.match(result.text, /SİYAH SANCAK/);
  assert.doesNotMatch(result.text, /Beyaz Masa|Nakil Rehberi/);
  assert.equal(result.removed, 2);
});

test('price-classifier yerli 1.25 / yabancı 1.00 korur', () => {
  assert.equal(price.classify({ rawText: 'İZMİR 12.09.2026 Cumartesi' }).unit, 1.25);
  assert.equal(price.classify({ rawText: 'Gulfstream Park $ 19.845' }).unit, 1);
  assert.equal(price.classify({ rawText: 'İZMİR', foreign: true }).unit, 1);
});

test('scratch-filter "(Koşmaz)" atını ayıklar', () => {
  const ranked = [
    { number: 1, name: 'ÇILGINDAĞ' },
    { number: 3, name: 'SİYAH SANCAK (Koşmaz)' },
    { number: 7, name: 'FOÇA', scratched: true }
  ];
  const result = scratch.filter(ranked);
  assert.equal(result.removed, 2);
  assert.deepEqual(result.ranked.map((horse) => horse.number), [1]);
});

test('workout-linker isimle eşleştirir ve 800m 0.55.50 hızını çıkarır', () => {
  const races = [{ horses: [{ name: 'TRANSİSTHOR' }, { name: 'EŞLEŞMEYEN' }] }];
  const linked = workout.link(races, [{ horseName: 'TRANSISTHOR', distance: 800, time: '0.55.50' }]);
  assert.equal(linked.matched, 1);
  const horse = linked.races[0].horses[0];
  assert.equal(horse.workoutDistance, 800);
  assert.ok(Math.abs(common.parseWorkoutTime(horse.workoutTime) - 55.5) < 0.001);
  assert.equal(linked.races[0].horses[1].workoutTime, undefined);
});

test('form-momentum 9895 yükselişini efektif 38+ forma çeker', () => {
  const rising = form.adjust({ form: '9895' });
  assert.ok(rising.delta >= 7.5 && rising.delta <= 8, String(rising.delta));
  assert.ok(rising.effectiveForm >= 38, String(rising.effectiveForm));
  assert.ok(rising.labels.includes('Yükseliş ivmesi'));
  assert.ok(rising.labels.some((label) => /Efektif form/.test(label)));
  const falling = form.adjust({ form: '1239' });
  assert.ok(falling.delta < 0, String(falling.delta));
  assert.equal(common.rawFormPlaces({ form: '0' })[0], 10);
  assert.equal(common.rawFormPlaces({ form: '-' })[0], null);
});

test('equipment-pedigree takı ve pedigri sinyalini uyandırır', () => {
  const result = equipment.adjust({ tack: ['KG', 'DB'], features: { pedigree: 70 }, damSire: 'SADLER\'S WELLS' }, { raceType: 'Maiden' });
  assert.ok(result.delta >= 2.5, String(result.delta));
  assert.ok(result.labels.some((label) => /Takı/.test(label)));
  assert.ok(result.labels.some((label) => /Pedigri katkısı/.test(label)));
});

test('track-weather KGS/s20/kulvar sinyallerini uygular', () => {
  const long = track.adjust({ daysSinceLastRace: 130 });
  assert.equal(long.delta, 0, 'uzun ara puanı yalnız lib/rest-policy.js içindedir');
  const short = track.adjust({ daysSinceLastRace: 20, s20: 20, startStall: 3 }, { distance: 1400 });
  assert.ok(short.delta > 0);
});

test('jockey-apprentice apranti adını temizler ve ≤54 kg puanlar', () => {
  const result = jockey.adjust({ jockey: 'İ.S.SÖĞÜT AP', weight: 54 });
  assert.ok(result.delta >= 2.5);
  assert.ok(result.labels.some((label) => /Apranti/.test(label)));
  assert.equal(common.jockeyName({ jockey: 'İ.S.SÖĞÜT AP' }), 'İ.S.SÖĞÜT');
});

test('budget-balancer bankosuz Maiden ayağını 2 seçime düşürmez', () => {
  const budget = mesh.bots.find((bot) => bot.id === 'budget-balancer');
  const picks = [
    { raceType: 'Maiden', ranked: [{ number: 1, agf: 10 }, { number: 2, agf: 8 }, { number: 3, agf: 6 }] },
    { raceType: 'Handikap 15', ranked: [{ number: 4, agf: 60 }, { number: 5, agf: 20 }, { number: 6, agf: 10 }] }
  ];
  const floored = budget.withRiskFloor(picks);
  assert.equal(floored.changed, 1);
  assert.equal(floored.picks[0].minPicks, 3);
  assert.equal(floored.picks[1].minPicks, undefined);
});

test('maiden 3-4 startlı son 4/5 + iyi galop atına +4.5 verir', () => {
  const result = maiden.adjust({ form: '9895', workoutTime: '0.55.50', workoutDistance: 800, workoutFit: 75 }, { raceType: 'Maiden' }, { maxAgf: 100 });
  assert.ok(result.delta >= 4.5, String(result.delta));
  assert.ok(result.labels.includes('Yükselen Maiden Tay'));
});

test('handicap ≤54 kg tabelalı ata +3.0 verir', () => {
  const result = handicap.adjust({ form: '123', weight: 54, features: { weightFit: 70 } }, { raceType: 'Handikap 15' }, { weightMedian: 57 });
  assert.ok(result.delta >= 3);
  assert.ok(result.labels.includes('≤54 kg + son 2 tabela'));
});

test('conditional / stakes / sales robotları tür eşleşmesi ve politika üretir', () => {
  assert.equal(conditional.id, 'conditional');
  assert.equal(stakes.policy({ raceType: 'Grup 3' }).bankoAgf, 45);
  assert.equal(sales.policy({ raceType: 'Satış' }).minFavoriteAgf, 5);
  assert.equal(sales.adjust({ daysSinceLastRace: 130, form: '123', weight: 54 }, { raceType: 'Satış' }, {}).delta, 0, 'KGS iki kez cezalandırılmaz');
});

test('value-hunter #11 profilini AGF %4-9 bandında değer olarak işaretler', () => {
  const horse = { agf: 5, form: '9895', workoutFit: 75, features: { pedigree: 53 } };
  assert.equal(value.isValue(horse), true);
  const result = value.adjust(horse, { raceType: 'Maiden' });
  assert.ok(result.delta > 0);
  assert.ok(result.labels.some((label) => /Gizli değer/.test(label)));
});

test('budget-balancer canlı planlayıcıya delege eder', () => {
  assert.equal(budget.id, 'budget-balancer');
  assert.equal(typeof budget.plan, 'function');
  const result = budget.plan([], 300, 1.25);
  assert.equal(typeof result.ok, 'boolean');
});

test('slot-repair #11 TRANSİSTHOR\'u 3. slota taşır', () => {
  const ranked = [
    { number: 7, name: 'FOÇA', score: 74.8, agf: 30, form: '123' },
    { number: 3, name: 'SİYAH SANCAK', score: 71.1, agf: 20, form: '234' },
    { number: 1, name: 'ÇILGINDAĞ', score: 69.6, agf: 15, form: '345' },
    { number: 12, name: 'ÖZASYALI', score: 63.8, agf: 10, form: '456' },
    { number: 11, name: 'TRANSİSTHOR', score: 50.8, agf: 5, form: '9895', workoutFit: 75, workoutTime: '0.55.50', workoutDistance: 800 }
  ];
  const promoted = mesh.promoteThirdSlot(ranked, { raceType: 'Maiden' }, { kind: 'maiden' });
  assert.equal(Number(promoted[2].number), 11);
});

test('circuit-guardian 29 robotu ve devre kesiciyi denetler', () => {
  assert.equal(circuit.id, 'circuit-guardian');
  assert.equal(mesh.health().bots, 29);
  const guarded = circuit.guard(() => { throw new Error('test'); }, 'safe');
  assert.equal(guarded, 'safe');
});

test('kalibrasyon dosyası geçerli ve 18 robotla uyumlu', () => {
  const calibration = require('./autonomous-mesh/calibration');
  assert.equal(calibration.version, 'v319');
  assert.equal(typeof calibration.soften, 'object');
  for (const key of Object.keys(calibration.soften)) {
    assert.ok(mesh.bots.some((bot) => bot.id === key), key);
    assert.ok(calibration.soften[key] >= 0 && calibration.soften[key] <= 1, key);
  }
});

test('blind-trainer Node/CI betiğine bağlıdır', () => {
  assert.equal(blind.id, 'blind-trainer');
  const script = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'blind-backtest.js'), 'utf8');
  assert.match(script, /autonomous-mesh\/orchestrator/);
});

test('18.12.2026 İzmir 3. Koşu #11 TRANSİSTHOR 3. slota terfi eder', () => {
  globalThis.RACE_BOTS_ENABLED = true;
  const scoring = require('../scoring');
  const { createArchiveIndexes, buildScoringRace } = require('./archive-scoring');
  const pipeline = require('./pipeline');
  const coupon = require('./coupon-protection');
  const engine = require('./coupon-engine');
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'izmir-2026-12-18-r3-sim.json'), 'utf8'));
  const archive = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tmp', 'archive-before-import.json'), 'utf8'));
  const indexes = createArchiveIndexes(archive.filter((row) => String(row.race_date) < fixture.date));
  const legs = fixture.races.map((row) => {
    const { scoringRace } = buildScoringRace({ ...row, results: undefined }, indexes);
    const base = scoring.analyzeRace(scoringRace);
    const bot = mesh.apply(scoringRace, base, { ignoreCalibration: true });
    return pipeline.buildCouponLeg({ no: Number(row.race_no), raceType: scoringRace.type }, bot, { foreignContext: false });
  });
  const picks = coupon.legsToPicks(legs);
  const audit = engine.audit(picks, { counts: [2, 2, 3, 2, 2, 2] }, 300, 1.25, { requireBudgetUse: false });
  assert.equal(audit.ok, true);
  assert.equal(Number(audit.picks[2].ranked[2].number), 11);
});

test('mikro-robot kaynakları DOM/ağ/depolama/Math.random içermez', () => {
  const dir = path.join(__dirname, 'autonomous-mesh');
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(source, /Math\.random|fetch\(|XMLHttpRequest|localStorage|document\./, file);
  }
});
