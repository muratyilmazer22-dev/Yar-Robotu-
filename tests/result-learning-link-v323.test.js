// v323.0 — SONUÇ/ÖĞRENME BAĞLANTI ONARIMI kör testleri.
// Gerçek program satırları fixtures/izmir-2026-09-12-r1-r6.txt dosyasından gelir; sonuç
// tablosu bu atların numara/isimleriyle üretilmiş SİMÜLASYONDUR (bitiriş sırası temsilî,
// uydurma sonuç iddiası yok). Senaryo A/B/C + blind-trainer + kablolama doğrulanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const parser = require('../parser');
const personalArchive = require('../lib/personal-race-archive');
const identity = require('../lib/result-identity-guard');
const couponResults = require('../lib/coupon-results');
const couponArchive = require('../lib/coupon-archive');
const learning = require('../lib/learning-evaluation');
const blind = require('../lib/autonomous-mesh/blind-trainer-bot');
const mesh = require('../lib/autonomous-mesh/orchestrator');

const PROGRAM_TEXT = read('fixtures/izmir-2026-09-12-r1-r6.txt');
const PROGRAM_RACES = parser.parseRaces(PROGRAM_TEXT);
const METADATA = parser.parseBulletinMetadata(PROGRAM_TEXT);
const BULLETIN = {
  id: 'program-izmir-2026-09-12',
  kind: 'program',
  status: 'saved',
  text: PROGRAM_TEXT,
  date: METADATA.date,
  city: METADATA.city,
  analysisStatus: 'complete',
  savedAt: '2026-09-12T09:00:00.000Z'
};
const parseSavedRaces = (text) => parser.parseRaces(text);

function horseNumber(horse) {
  return Number(horse?.horseNumber ?? horse?.number ?? horse?.no);
}

// Tarih/hipodrom satırı OLMAYAN ham sonuç metni: yalnız koşu başlığı + at no + isim + sıra.
function resultTextWithoutVenue({ shift = 0 } = {}) {
  const lines = [];
  for (const race of PROGRAM_RACES) {
    lines.push(`${race.no}. Koşu`);
    lines.push('At No\tAt İsmi\tSıra\tDerece');
    const horses = race.horses.filter((horse) => !horse.scratched && horseNumber(horse));
    const winner = horses.find((horse) => horseNumber(horse) === 2) || horses[0];
    const order = [winner, ...horses.filter((horse) => horse !== winner)];
    order.forEach((horse, index) => lines.push(`${horseNumber(horse) + shift}\t${horse.name}\t${index + 1}\t1.2${index}.00`));
  }
  return lines.join('\n');
}

function couponFromProgram() {
  const legs = PROGRAM_RACES.map((race) => {
      const horses = race.horses.filter((horse) => !horse.scratched && horseNumber(horse));
      const winner = horses.find((horse) => horseNumber(horse) === 2) || horses[0];
      const other = horses.find((horse) => horse !== winner);
      return {
        raceNo: Number(race.no),
        horses: [winner, other].filter(Boolean).map((horse) => ({ number: horseNumber(horse), name: horse.name }))
      };
    });
  return {
    id: 'coupon-izmir-1',
    date: METADATA.date,
    city: METADATA.city,
    poolType: 'first',
    cost: 300,
    total: 300,
    columns: 192,
    legs,
    picks: legs.map((leg) => ({ no: leg.raceNo, count: leg.horses.length, ranked: leg.horses }))
  };
}

test('v323.0 Senaryo A: bülten ve kurgu otomatik arşivlenir, upsert mükerrer kayıt açmaz', () => {
  const coupon = couponFromProgram();
  const first = couponArchive.record({
    coupon,
    kapsam: 'yerli',
    date: METADATA.date,
    time: '14:00',
    venue: METADATA.city,
    range: '1-6',
    budget: 300,
    unit: 1.25,
    ordinal: 1,
    createdAt: '2026-09-12T10:00:00.000Z'
  });
  let list = couponArchive.upsert([], first);
  assert.equal(list.length, 1);
  assert.equal(list[0].tarih, METADATA.date);
  assert.equal(list[0].hipodrom, METADATA.city);
  assert.equal(list[0].kolon_sayisi, coupon.columns ?? null);
  assert.equal(list[0].secilen_atlar.length, 6);
  assert.equal(list[0].legs.length, 6, 'arşiv kaydı ayak numara+ismini taşımalı');

  const updated = couponArchive.record({
    coupon: { ...coupon, total: 375, columns: 300 },
    kapsam: 'yerli',
    date: METADATA.date,
    time: '14:00',
    venue: METADATA.city,
    range: '1-6',
    budget: 300,
    unit: 1.25,
    ordinal: 1,
    createdAt: '2026-09-12T11:00:00.000Z'
  });
  list = couponArchive.upsert(list, updated);
  assert.equal(list.length, 1, 'aynı kurgu_id mükerrer kayıt açmamalı');
  assert.equal(list[0].toplam, 375);

  // Program bülteni kişisel arşivde sonuç olmadan da "program" olarak durur; kayıt kimliği tektir.
  assert.equal(BULLETIN.kind, 'program');
  assert.equal(BULLETIN.status, 'saved');
});

test('v323.0 Senaryo B: tarih/hipodrom olmayan ham sonuç at no+isim ile doğru bültene bağlanır', () => {
  const resultRaces = parser.parseRaces(resultTextWithoutVenue(), { resultContext: true });
  assert.equal(resultRaces.length, 6);
  assert.equal(resultRaces[0].horses.filter((horse) => Number(horse.place ?? horse.rank) === 1).length, 1);

  // 1) Saf linkContext: tek koşuda 3+ at no+isim eşleşmesi bülteni bağlar.
  const link = identity.linkContext({
    parsedRaces: resultRaces,
    programs: [{ bulletin: BULLETIN, races: PROGRAM_RACES }],
    minMatches: 3
  });
  assert.ok(link, 'linkContext doğru bülteni bulmalı');
  assert.equal(link.date, METADATA.date);
  assert.equal(link.city, METADATA.city);
  assert.equal(link.matchedRaces, 6);
  assert.ok(link.matchedHorses >= 18);
  assert.equal(link.matchedRacesDetail.length, 6);

  // Kısmi sonuç (tam saha değil, yalnız ilk koşuda 3 at) da at no+isim ile bağlanır.
  const partial = resultRaces.slice(0, 1).map((race) => ({ no: race.no, horses: race.horses.slice(0, 3) }));
  const partialLink = identity.linkContext({ parsedRaces: partial, programs: [{ bulletin: BULLETIN, races: PROGRAM_RACES }], minMatches: 3 });
  assert.ok(partialLink);
  assert.equal(partialLink.matchedRaces, 1);
  const partialVerify = identity.verify({ parsedRaces: partial, programRaces: partialLink.matchedRacesDetail, minMatches: 3 });
  assert.equal(partialVerify.ok, true);

  // İki bülten aynı at no+isim kanıtını taşıyorsa (farklı tarih/hipodrom) bağlanmaz: uydurma yok.
  const twin = { ...BULLETIN, id: 'program-twin', date: '2026-10-01', city: 'Adana' };
  const ambiguous = identity.linkContext({
    parsedRaces: resultRaces,
    programs: [{ bulletin: BULLETIN, races: PROGRAM_RACES }, { bulletin: twin, races: PROGRAM_RACES }],
    minMatches: 3
  });
  assert.equal(ambiguous, null);

  // 2) Bulunan tarih/hipodrom ile tam eşleştirme ve sonuç kimliği doğrulaması.
  const context = personalArchive.findProgramContext(resultRaces, [BULLETIN], parseSavedRaces, {
    date: link.date,
    city: link.city,
    resultBulletin: { savedAt: '2026-09-12T20:00:00.000Z' },
    minHorseMatches: 0
  });
  assert.ok(context, 'findProgramContext eşleşmeli');
  assert.equal(context.matchedRaceCount, 6);
  const programRacesForIdentity = context.rows.map((row) => ({
    no: row.race_no,
    horses: (row.program?.runners || []).map((runner) => ({ number: runner.horseNumber ?? runner.no, name: runner.name }))
  }));
  const guard = identity.verify({ parsedRaces: resultRaces, programRaces: programRacesForIdentity, minMatches: 3 });
  assert.equal(guard.ok, true);
  assert.equal(guard.suspicious, false);
  assert.equal(guard.matchedRaces, 6);

  // 3) Kupon ayakları gerçek sonuçla isim üzerinden işlenir (numara kayması olsa bile).
  const coupon = couponFromProgram();
  const shifted = resultRaces.map((race) => ({
    no: race.no,
    horses: race.horses.map((horse) => ({ ...horse, number: horseNumber(horse) + 1 }))
  }));
  const mismatch = couponResults.detectCouponNumberingMismatch(coupon, shifted, {
    namesMatch: (left, right) => personalArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
  });
  assert.ok(mismatch.mismatches.length > 0, 'numara kayması tespit edilmeli');
  const synced = couponResults.synchronizeCouponResultsByName(coupon, shifted, {
    namesMatch: (left, right) => personalArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
  });
  assert.equal(synced.matched, 6, 'kazanan her ayakta isimle kupona bağlanmalı');
  assert.equal(coupon.legResults.length, 6);
  const evaluation = couponResults.evaluateCouponLegs(coupon.legs, coupon.legResults);
  assert.equal(evaluation.completed, 6);
  assert.equal(evaluation.hits, 6, 'kazananlar kuponun kendi numaralarına bağlandığı için 6/6');

  // Arşiv kaydı da aynı isim eşleşmesiyle değerlendirilir (Kurgu kuponu `picks` taşır).
  const archived = couponArchive.record({ coupon, kapsam: 'yerli', date: METADATA.date, venue: METADATA.city, range: '1-6', budget: 300, unit: 1.25, ordinal: 1, createdAt: '2026-09-12T10:00:00.000Z' });
  const archiveScratch = { legs: archived.legs, legResults: [] };
  const archiveSync = couponResults.synchronizeCouponResultsByName(archiveScratch, shifted, {
    namesMatch: (left, right) => personalArchive.namesCompatible(left, right, { minLength: 2, numberVerified: true })
  });
  assert.equal(archiveSync.matched, 6);
  const archiveEval = couponResults.evaluateCouponLegs(archiveScratch.legs, archiveScratch.legResults);
  assert.equal(archiveEval.hits, 6);
});

test('v323.0 Senaryo C: aynı sonuç ikinci kez öğrenme kaydı açmaz', () => {
  const resultRaces = parser.parseRaces(resultTextWithoutVenue(), { resultContext: true });
  const outcomes = resultRaces.map((race) => {
    const winner = race.horses.find((horse) => Number(horse.place ?? horse.rank) === 1);
    return {
      city: METADATA.city,
      raceNo: Number(race.no),
      winner: horseNumber(winner),
      winnerName: winner.name,
      sourceKey: `${METADATA.date}:${METADATA.city}:${race.no}`,
      horses: race.horses.map((horse) => ({ number: horseNumber(horse), name: horse.name, score: 50 })),
      at: `${METADATA.date}T12:00:00.000Z`
    };
  });
  const first = learning.mergeOutcomes([], outcomes);
  assert.equal(first.added, outcomes.length);
  const second = learning.mergeOutcomes(first.outcomes, outcomes);
  assert.equal(second.added, 0, 'aynı sonuç ikinci kez eklenmemeli');
  assert.equal(second.corrected, 0);
  assert.equal(second.outcomes.length, outcomes.length);

  const coupon = couponFromProgram();
  const entry = couponArchive.record({ coupon, kapsam: 'yerli', date: METADATA.date, venue: METADATA.city, range: '1-6', budget: 300, unit: 1.25, ordinal: 1, createdAt: '2026-09-12T10:00:00.000Z' });
  let list = couponArchive.upsert([], entry);
  list = couponArchive.upsert(list, entry);
  assert.equal(list.length, 1);
});

test('v323.0 blind-trainer tarayıcıda kronolojik kör test üretir ve health() aktif raporlar', () => {
  const outcomes = Array.from({ length: 10 }, (_, index) => ({
    city: 'İzmir',
    raceNo: index + 1,
    winner: 1,
    at: `2026-09-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`,
    horses: [
      { number: 1, name: 'A', score: 60 - index, marketScore: 40 },
      { number: 2, name: 'B', score: 50 - index, marketScore: 30 }
    ]
  }));
  const report = blind.evaluateOutcomes({ outcomes });
  assert.equal(report.ok, true);
  assert.equal(report.mode, 'browser-blind');
  assert.equal(report.races, 10);
  assert.equal(report.trainRaces, 7);
  assert.equal(report.testRaces, 3);
  assert.equal(report.top1, 3);
  assert.equal(report.top1Rate, 100);
  assert.match(report.label, /Kör test/);

  const insufficient = blind.evaluateOutcomes({ outcomes: outcomes.slice(0, 2) });
  assert.equal(insufficient.ok, false);

  const health = mesh.health();
  const wiring = health.wiring.find((entry) => entry.id === 'blind-trainer');
  assert.equal(wiring.wired, true);
  assert.equal(wiring.mode, 'blind-calibration');
  assert.equal(health.unwired.includes('blind-trainer'), false);
  const trained = mesh.blindTrain({ outcomes });
  assert.equal(trained.ok, true);
});

test('v323.0 kablolama: linkContext, isimle kupon senkronu ve blind-trainer sonuç akışına bağlı', () => {
  const script = read('script.js');
  for (const marker of [
    'RaceResultIdentityGuard?.linkContext',
    'synchronizeCouponResultsByName',
    'RaceAutonomousMesh?.blindTrain',
    'lastBlindTrainerReport',
    'couponArchiveDomestic',
    'couponArchiveForeign'
  ]) {
    assert.ok(script.includes(marker), marker);
  }
  assert.match(script, /const APP_VERSION = "v325\.1\.1"/);
  const html = read('index.html');
  assert.match(html, /Sürüm v325\.1\.1/);
  const sw = read('service-worker.js');
  assert.match(sw, /race-analysis-shell-v325\.1\.1/);
  for (const file of ['result-identity-guard', 'coupon-archive', 'result-verification', 'coupon-results']) {
    assert.ok(sw.includes(`./lib/${file}.js`), file);
  }
});
