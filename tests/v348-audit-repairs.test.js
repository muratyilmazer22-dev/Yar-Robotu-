// v348 — 17 maddelik denetim onarımının davranış testleri. Kaynak metni değil sonuç sınanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const parser = require('../parser');
const scoring = require('../scoring');
const optimizer = require('../lib/coupon-optimizer');
const chain = require('../lib/live-chain');
const ladder = require('../lib/coupon-ladder');
const hierarchy = require('../lib/race-class-hierarchy');
const rest = require('../lib/rest-policy');
const raceDay = require('../lib/race-day');
const workoutBulletin = require('../lib/workout-bulletin');
globalThis.RaceScoring = scoring;
globalThis.RaceContextPerformance = require('../lib/race-context');
const v309 = require('../lib/v309-engine');
const learning = require('../lib/learning-engine');

const CARDS = [
  { file: 'izmir-2026-09-12-r1-r6.txt', foreign: false, unit: 1.25 },
  { file: 'istanbul-2026-12-16-altili2-sim.txt', foreign: false, unit: 1.25 },
  { file: 'cranbourne-2026-12-18-real.txt', foreign: true, unit: 1 },
  { file: 'tampa-bay-downs-2026-12-16-sim.txt', foreign: true, unit: 1 }
];
const cards = new Map();
function cardOf({ file, foreign }) {
  if (cards.has(file)) return cards.get(file);
  const races = parser.parseRacesDetailed(read(`fixtures/${file}`)).races.slice(0, 6);
  const core = new Map(races.map((race) => [race, scoring.analyzeBulletinRace(race, [])]));
  const ranked = new Map(races.map((race) => [race, chain.rank(race, core.get(race), {
    foreign,
    v309Stage: (target, list) => v309.orchestrateRace({ horses: list, race: target, index: v309.buildIndex([]), config: v309.configFor('v309.1') }).horses
  }).ranked]));
  const { picks } = chain.picks(races, { rankOf: (race) => ranked.get(race), foreignOf: () => foreign });
  const card = { races, core, ranked, picks };
  cards.set(file, card);
  return card;
}

const program = (no, names) => [
  `${no}. Koşu 1${no}.00`, 'ŞARTLI 3, 3 Yaşlı İngilizler, 58 kg, 1400 Kum',
  ['', 'N', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Sahip', 'Antrenör', 'St', 'HP', 'Son 6 Y.', 'KGS', 's20', 'En İyi D.', 'Gny', 'AGF', 'İdm'].join('\t'),
  ...names.map((name, index) => ['', index + 1, name, '3y k e', 'BABA - ANNE', 56 + index, 'A.JOKEY', 'SAHİP', 'ANTRENÖR', index + 1, 60 - index, '123456', 20, 15, '1.25.10', '3,40', `%${40 - index * 8}(${index + 1})`, ''].join('\t'))
].join('\n');
const result = (no, names) => [
  `${no}. Koşu 1${no}.00`, 'ŞARTLI 3, 3 Yaşlı İngilizler, 58 kg, 1400 Kum',
  ['Forma', 'S', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Sahip', 'Antrenörü', 'Derece', 'Gny', 'AGF', 'St', 'Fark', 'G. Çık.', 'HP'].join('\t'),
  ...names.map((name, index) => ['', index + 1, `${name}(${index + 1})`, '3y k e', 'BABA - ANNE', 56 + index, 'A.JOKEY', 'SAHİP', 'ANTRENÖR', `1.25.${10 + index}`, '3,40', `%${40 - index * 8}(${index + 1})`, index + 1, index ? '1 Boy' : '', '', 60 - index].join('\t'))
].join('\n');
const names = (no) => ['ALFA', 'BETA', 'GAMA', 'DELTA'].map((name) => `${name} ${'ABCDEFGHI'[no - 1]}TAY`);
const dayText = (finished) => `Ankara 08.09.2026 Salı\n${Array.from({ length: 9 }, (_, index) => (index < finished ? result : program)(index + 1, names(index + 1))).join('\n')}`;
// script.js `parseRaces` ile aynı durum eşlemesi.
const parseDay = (finished) => {
  const parsed = parser.parseRacesDetailed(workoutBulletin.splitWorkout(dayText(finished)).bulletin);
  return { ...parsed, races: parsed.races.map((race) => ({ ...race, finished: race.status === 'finished' })) };
};

test('1 · kısmi yarış günü: baştaki boş hücre korunur, hiçbir koşu bloke olmaz', () => {
  for (const finished of [0, 1, 3]) {
    const parsed = parseDay(finished);
    assert.equal(parsed.races.length, 9);
    assert.deepEqual(parsed.blockingWarnings || [], []);
    assert.deepEqual(parsed.races.map((race) => race.horses.length), Array(9).fill(4));
    const horse = parsed.races[finished].horses[0];
    assert.deepEqual([horse.horseNumber, horse.weight, horse.handicapPoints, horse.agf, horse.form], [1, 56, 60, 40, '123456'], 'program satırında sütun kaymaz');
    assert.equal(parsed.races.filter((race) => race.finished).length, finished);
  }
  const firstLine = workoutBulletin.splitWorkout('\t1\tALFA\t3y\n\t2\tBETA\t3y\n').bulletin;
  assert.ok(firstLine.startsWith('\t1\t'), 'ilk satırın sekmesi de korunur');
});

test('2 · Durum A / B / C: biten altılı kapanır, 2. Altılı bütün olarak açık kalır', () => {
  const pools = (races) => [1, 4].map((start) => raceDay.poolStatus(races.filter((race) => race.no >= start && race.no < start + 6)));
  const [a1, a2] = pools(parseDay(0).races);
  assert.equal(a1.expired, false);
  assert.equal(a2.expired, false);
  const [b1, b2] = pools(parseDay(3).races);
  assert.equal(b1.expired, true);
  assert.equal(b2.expired, false);
  assert.equal(raceDay.EXPIRED_LABEL, 'Süresi Geçti / Tamamlandı');
  const [c1, c2] = pools(parseDay(9).races);
  assert.equal(c1.expired && c2.expired, true);
});

test('2 · ayrı yapıştırılan sonuçlar programdaki koşuyu bitmiş yapar', () => {
  const base = parseDay(0).races;
  const results = parser.parseRacesDetailed(`Ankara 08.09.2026 Salı\n${[1, 2, 3].map((no) => result(no, names(no))).join('\n')}`).races;
  assert.deepEqual(raceDay.applyResults(base, results), [1, 2, 3]);
  assert.deepEqual(base.filter((race) => race.finished).map((race) => race.no), [1, 2, 3]);
});

test('2 · en çok iki havuz: yalnız 1. ve 2. Altılı', () => {
  const races = Array.from({ length: 14 }, (_, index) => ({ no: index + 1 }));
  const text = [1, 4, 7, 9].map((no) => `${no}. Koşu 14:00\n6’lı Ganyan Bu koşudan başlar`).join('\n');
  const plan = optimizer.getPoolPlan(races, text);
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map((pool) => pool.ordinal), [1, 2]);
});

test('3-4 · KURAL A: 20–5.000+ TL, bütün modlar, iki birim fiyat: hiçbir at düşmez, bütçe aşılmaz', () => {
  const budgets = [20, 40, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1500, 2000, 3000, 5000, 7500, 20000];
  for (const card of CARDS) {
    const { picks } = cardOf(card);
    for (const mode of Object.keys(ladder.MODES)) for (const fullFill of [false, true]) {
      let previous = null;
      for (const budget of budgets) {
        const planned = ladder.plan(picks, budget, card.unit, { mode, fullFill, foreign: card.foreign });
        const label = `${card.file} ${mode} ${fullFill} ${budget} TL`;
        assert.equal(planned.ok, true, `${label}: ${planned.error}`);
        assert.ok(planned.plan.total <= budget + 1e-9, label);
        assert.equal(planned.plan.columns, planned.plan.counts.reduce((product, count) => product * count, 1), label);
        assert.ok(Math.abs(planned.plan.columns * card.unit - planned.plan.total) < 0.006, label);
        if (previous) assert.deepEqual(ladder.droppedHorses(previous, planned.picks), [], label);
        previous = planned.picks;
      }
    }
  }
});

test('3 · modlar gerçekten farklı çalışır: tam dolgu daha çok kolon, sürpriz modu aday ekler', () => {
  const totals = CARDS.map((card) => {
    const { picks } = cardOf(card);
    const run = (options) => ladder.plan(picks, 3000, card.unit, { foreign: card.foreign, ...options });
    return { normal: run({ mode: 'form' }).plan.total, full: run({ mode: 'form', fullFill: true }).plan.total, extras: run({ mode: 'form+surprise4' }).extras.length - run({ mode: 'standard' }).extras.length };
  });
  assert.ok(totals.reduce((sum, row) => sum + row.full - row.normal, 0) > 0);
  assert.ok(totals.some((row) => row.extras > 0));
});

test('6 + 8 · toplam robot etkisi ±4 puan; PUAN sırası ile Model % sırası aynı', () => {
  for (const card of CARDS) {
    const { races, core, ranked } = cardOf(card);
    for (const race of races) {
      const list = ranked.get(race);
      const before = new Map(core.get(race).map((horse) => [horse.number, horse.score]));
      list.forEach((horse, index) => {
        if (!card.foreign && horse.marketAnchor) assert.ok(Math.abs(horse.marketAnchor.modelScore - before.get(horse.number)) <= 4.051, `${card.file} ${race.no} #${horse.number}`);
        if (!index) return;
        assert.ok(list[index - 1].score >= horse.score, 'puan sırası');
        assert.ok(list[index - 1].modelShare >= horse.modelShare - 1e-9, `${card.file} ${race.no}: Model % sırası puanla çelişiyor`);
      });
      const total = list.reduce((sum, horse) => sum + horse.modelShare, 0);
      assert.ok(Math.abs(total - 1) < 1e-6);
    }
  }
});

test('11 · SGKR takısı at adına yapışmaz', () => {
  const text = program(1, ['ALFA ATAY SGKR', 'BETA', 'GAMA']);
  const horse = parser.parseRacesDetailed(text).races[0].horses[0];
  assert.equal(horse.name, 'ALFA ATAY');
  assert.ok(horse.tack.includes('SGKR'));
});

test('12 · aynı kartın tekrar yapıştırılması "başka kart" sayılmaz; gerçek başka kart sayılır', () => {
  const smart = require('../lib/smart-paste');
  const merge = (base, next) => smart.accumulate(base, next, parser.parseBulletinMetadata).conflict;
  assert.equal(merge(dayText(0), dayText(3)), null, 'aynı günün kısmi sonucu çakışma değildir');
  const table = (title, header, row) => `${title}\n${header.join('\t')}\n${row.join('\t')}`;
  assert.equal(merge(dayText(0), table('İdman Bilgileri\n1. Koşu', ['At No', 'At Adı', '1000m', '800m', 'İdman Jokeyi', 'İdman Tarihi', 'Pist'], [1, 'ALFA ATAY', '1.04.20', '0.50.10', 'A.JOKEY', '03.09.2026', 'Kum'])), null);
  assert.equal(merge(dayText(0), table('Detaylı At Karşılaştırma\nAnkara | 1400 | Kum', ['Tarih', 'At İsmi', 'Hipodrom', 'K. No', 'Mesafe', 'Pist', 'S', 'Derece', 'Kilo', 'Jokey', 'Gny'], ['12.07.2026', 'ALFA ATAY', 'İzmir', 3, 1400, 'Kum', 1, '1.30.10', 57, 'A.JOKEY', '4,5'])), null, 'karşılaştırmadaki eski tarih kart kimliği değildir');
  const csvCard = `1. Kosu :   14.30;ŞARTLI 3;3 Yaşlı İngilizler;1400m;Kum\nAt No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece\n${names(1).map((name, index) => `${index + 1};${name};3y k e;BABA;ANNE;5${index + 3}\t5;A.JOKEY;SAHİP;ANTRENÖR;${index + 1};%20(1);60;12345;20;15;1.25.10`).join('\n')}`;
  assert.deepEqual(smart.accumulate(dayText(0), csvCard).updatedRaces, [1], 'aynı kartın CSV kopyası (53<tab>5 kiloyla) web kopyasının yerine geçer');
  assert.equal(parser.parseRacesDetailed(smart.accumulate('', csvCard).text).races[0].horses[0].weight, 53.5);
  assert.ok(merge(dayText(0), dayText(0).replace('Ankara 08.09.2026', 'İzmir 09.09.2026').replaceAll('TAY', 'KISRAK')), 'başka günün kartı uyarı verir');
});

test('13 · uzun ara cezası tek kaynaktan, bir kez', () => {
  assert.deepEqual([30, 60, 61, 91, 120, 300].map((days) => rest.evaluate({ daysSinceLastRace: days }).points), [0, 0, -1, -2, -3, -3]);
  assert.equal(rest.evaluate({ daysSinceLastRace: 200, workoutFit: 65, workoutRecencyDays: 10 }).points, 0);
  const horse = { number: 1, daysSinceLastRace: 200, startStall: 5, form: '' };
  for (const bot of ['track-weather-bot', 'sales-apprentice-bot', 'trackside-micro-signal-bot']) {
    const { delta } = require(`../lib/autonomous-mesh/${bot}`).adjust(horse, { distance: 1600, raceType: 'Satış 2' }, { ranked: [] });
    assert.equal(delta, 0, `${bot} KGS puanı vermez`);
  }
});

test('14 · Maiden: idmanı iyi olan at, aynı koşulda idmansız eşinin önüne geçer', () => {
  const horse = (number, workoutFit) => ({ number, name: `TAY ${number}`, score: 55, agf: 10, handicapPoints: null, coverage: 40, features: { market: 50, pedigree: 50, jockeyFit: 50, workoutFit } });
  const list = [horse(1, 20), horse(2, 90), horse(3, 50)];
  const run = v309.orchestrateRace({ horses: list, race: { no: 1, raceType: 'Maiden', type: 'Maiden', distance: 1200, surface: 'Kum', formKnown: true }, index: v309.buildIndex([]), config: v309.configFor('v309.1') });
  const scoreOf = (number) => run.horses.find((item) => item.number === number).score;
  assert.ok(scoreOf(2) > scoreOf(1), `${scoreOf(2)} > ${scoreOf(1)}`);
});

test('15 + 17 · uygulama adı tam olarak "Yarış Robotu"; hikâye sayfası yok', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.name, 'Yarış Robotu');
  assert.equal(manifest.short_name, 'Yarış Robotu');
  assert.equal(manifest.display, 'standalone');
  assert.match(read('index.html'), /<title>Yarış Robotu<\/title>/);
  assert.equal(fs.existsSync(path.join(ROOT, 'kurgu')), false);
  for (const file of ['index.html', 'service-worker.js', 'vercel.json', 'script.js']) assert.doesNotMatch(read(file), /kurgu\/(?:index|app|styles)|fiction/, file);
});

test('sınıf sıralaması G1 … Satış 1 kesindir ve ekler seviyeyi değiştirmez', () => {
  const ordered = ['Grup 1', 'G2', 'Grup 3', 'A2', 'KV-9', 'KV-8', 'KV-7', 'KV-6', 'ŞARTLI 5', 'ŞARTLI 4', 'ŞARTLI 3', 'ŞARTLI 2', 'Handikap 22', 'Handikap 21', 'Handikap 17', 'Handikap 16', 'Handikap 15', 'Handikap 14', 'Handikap 13', 'Handikap 12', 'MAIDEN', 'SATIŞ 4', 'SATIŞ 3', 'SATIŞ 2', 'SATIŞ 1'];
  const levels = ordered.map((type) => hierarchy.classify(type).level);
  assert.deepEqual(levels, [...levels].sort((a, b) => b - a));
  assert.equal(new Set(levels).size, ordered.length);
  for (const suffix of ['/DHÖW', '/Dişi', '/Y1', '/Y2', '/DHÖ']) assert.equal(hierarchy.classify(`ŞARTLI 5${suffix}`).label, 'Şartlı 5', suffix);
  assert.deepEqual(['KV-21', 'KV-22', 'KV-24'].map((type) => hierarchy.classify(type).label), ['KV-6', 'KV-7', 'KV-8']);
  assert.equal(hierarchy.classify('14.00ŞARTLI 1').entry, true);
  assert.equal(require('../lib/race-type-lock').classify({ raceType: 'ŞARTLI 5/DHÖW' }).key, 'sartli');
  assert.equal(require('../lib/autonomous-mesh/common').raceKind({ raceType: 'ŞARTLI 5/DHÖW' }), 'conditional');
});

test('sınıf geçişi muhakemeye ve yoruma aynı kaynaktan yazılır, puan vermez', () => {
  const classHistory = require('../class-history');
  const contextual = require('../lib/contextual-reasoning');
  const row = (date, raceType, place) => ({ race_date: date, city: 'Ankara', race_no: 1, program: { raceType, runners: [{ no: 1, name: 'ALFA' }, { no: 2, name: 'BETA' }] }, results: { runners: [{ horseNumber: 1, name: 'ALFA', finishPosition: place }, { horseNumber: 2, name: 'BETA', finishPosition: place === 1 ? 2 : 1 }] } });
  const move = (previous, target, place) => classHistory.classMovementForHorse([row('2026-09-01', previous, place)], 'ALFA', target, '2026-09-20');
  const drop = move('KV-7', 'Şartlı 3', 2);
  assert.equal(drop.direction, 'düşüş');
  assert.equal(drop.steps, 4);
  assert.match(hierarchy.describe(drop).text, /sınıf düşüyor \(KV-7 → Şartlı 3, 4 basamak\); üst sınıfta 2\. olmuştu/);
  assert.match(hierarchy.describe(move('KV-7', 'Şartlı 3', 9)).text, /tabela yapamadı/);
  assert.match(hierarchy.describe(move('Maiden', 'KV-6', 1)).text, /sınıf çıkıyor.*kazanıp daha sert gruba/);
  assert.equal(move('Maiden', 'Şartlı 1', 1), null, 'Şartlı 1 orijin ve galopla ölçülür');
  assert.equal(classHistory.classMovementForHorse([row('2026-09-20', 'KV-7', 1)], 'ALFA', 'Şartlı 3', '2026-09-20'), null, 'aynı gün sızmaz');

  const horses = [{ number: 1, name: 'ALFA', score: 60, agf: 30, odds: 3, classMovement: drop }, { number: 2, name: 'BETA', score: 58, agf: 25, odds: 4, classMovement: move('Maiden', 'KV-6', 1) }, { number: 3, name: 'GAMA', score: 50, agf: 20, odds: 5 }];
  const analysis = (contextual.analyzeRace || contextual.analyze)({ no: 1, raceType: 'Şartlı 3', horses }, horses);
  const text = JSON.stringify(analysis);
  assert.match(text, /class_drop/);
  assert.match(text, /class_rise/);
  assert.match(text, /0,97 katı/);
  assert.deepEqual(horses.map((horse) => horse.score), [60, 58, 50], 'muhakeme puan değiştirmez');
});

test('öğrenme: bir koşu bir kez sayılır; çok at işaretleyen robot haksız isabet almaz', () => {
  const horses = [1, 2, 3, 4].map((number) => ({ number, name: `AT ${number}`, score: 70 - number, features: { market: 60 - number } }));
  const outcome = { date: '2026-09-08', city: 'Ankara', raceNo: 1, winner: 2, sourceKey: 'k1' };
  const ledger = { entries: [{ date: '2026-09-08', city: 'Ankara', raceNo: 1, raceType: 'Şartlı 3', surface: 'Kum', horses, bots: {
    handicap: { byHorse: { 1: 1, 2: 1, 3: 1 } },
    conditional: { byHorse: { 1: 2 } }
  } }] };
  const now = '2026-09-09T00:00:00.000Z';
  const first = learning.learnFromArchive({ predictions: [{ date: '2026-09-08', city: 'Ankara', no: 1, type: 'Şartlı 3', surface: 'Kum', horses }], outcomes: [outcome], ledger, now });
  const second = learning.learnFromTelemetry({ ledger, outcomes: [outcome], previousState: first.state, now });
  assert.equal(second.state.orchestrator.overall.samples, 1, 'arşiv ve karar defteri aynı koşuyu iki kez saymaz');
  const card = (id) => learning.scorecardTable(second.state).find((row) => row.botId === id);
  assert.deepEqual([card('handicap').samples, card('handicap').hitRate, card('handicap').expectedRate], [1, 1, 0.75]);
  assert.deepEqual([card('conditional').hitRate, card('conditional').expectedRate], [0, 0.25], 'kazananı işaretlemeyen robot da ölçülür');
  assert.equal(learning.scorecardTable(second.state).some((row) => row.botId === 'market-liquidity'), false, 'karar vermeyen robota vekil isabet yazılmaz');
  const again = learning.learnFromTelemetry({ ledger, outcomes: [outcome], previousState: second.state, now });
  assert.equal(again.state.orchestrator.overall.samples, 1);
});

test('arşiv karnesi gerçek isabeti şansla kıyaslar', () => {
  const outcomes = Array.from({ length: 40 }, (_, index) => ({ winner: 1, horses: [1, 2, 3, 4, 5, 6].map((number) => ({ number, score: 10 - number, features: { market: 100 - number, form: (number + index) % 6 } })) }));
  const card = learning.archiveScorecard(outcomes);
  const row = (key) => card.rows.find((entry) => entry.key === key);
  assert.equal(card.races, 40);
  assert.equal(row('market').top1Rate, 1);
  assert.equal(row('market').chanceTop3, 0.5);
  assert.ok(row('form').top3Rate < 0.6);
});

test('arşiv satırı ekrana sıklet, kulvar, jokey ve koşu türüyle gelir; eksik form ilk start sayılmaz', () => {
  const source = read('script.js');
  const start = source.indexOf('function archiveRowToOutcome(row)');
  const body = source.slice(start, source.indexOf('\n}\n', start) + 2);
  const { runInNewContext } = require('node:vm');
  const seen = [];
  const sandbox = {
    window: { RaceClassHistory: require('../class-history'), CouponOptimizer: optimizer },
    archiveOutcomeKey: () => 'k',
    normalize: (text) => String(text || '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/İ|I/g, 'I'),
    scoreRace: (race) => { seen.push(race); return race.horses; }
  };
  const project = runInNewContext(`(${body})`, sandbox);
  const runner = (horseNumber, extra = {}) => ({ horseNumber, name: `AT ${horseNumber}`, jockey: 'A.B', weight: 56.5, startStall: horseNumber, agf: 40, handicapPoints: 60, time: '1.24.00', ...extra });
  const row = (runners) => ({ race_date: '2026-09-08', race_no: 2, city: 'Ankara', program: { title: '1400 Kum', raceType: 'ŞARTLI 3/DHÖW', distance: 1400, surface: 'Kum', runners }, results: { runners: [{ horseNumber: 2, finishPosition: 1 }, { horseNumber: 1, finishPosition: 2 }] } });
  project(row([runner(1), runner(2)]));
  project(row([runner(1, { form: '123' }), runner(2)]));
  assert.equal(seen.length, 2);
  assert.equal(seen[0].formKnown, false);
  assert.equal(seen[1].formKnown, true);
  assert.match(seen[0].type, /Şartlı 3/i);
  assert.deepEqual([seen[0].horses[1].weight, seen[0].horses[1].startStall, seen[0].horses[1].jockey], [56.5, 2, 'A.B']);
  assert.doesNotMatch(JSON.stringify(seen[0]), /finish|1\.24\.00/, 'bitiş bilgisi puanlamaya taşınmaz');
});
