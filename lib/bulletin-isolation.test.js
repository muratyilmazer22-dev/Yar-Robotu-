// v310 — Bülten değişimi izolasyonu: A hipodromu analiz edildikten sonra B hipodromu
// yüklendiğinde çıktıda A'ya ait tek bir at, koşu veya hipodrom kalmaz.
const test = require('node:test');
const assert = require('node:assert/strict');

const parser = require('../parser.js');
const scoring = require('../scoring.js');
const ekuri = require('./ekuri.js');
const protection = require('./coupon-protection.js');
const activeTrack = require('./active-track.js');
const session = require('./bulletin-session.js');

function bulletinText(header, prefix) {
  const lines = [header, '18.12.2026 Persembe'];
  for (let race = 1; race <= 6; race += 1) {
    lines.push(`${race}. Koşu 1${race}.00 Handikap ${1400 + race * 100} Kum`);
    lines.push('At No\tAt İsmi\tSıklet\tHP\tSon 6 Y.\tGny\tAGF');
    for (let horse = 1; horse <= 6; horse += 1) {
      lines.push([horse, `${prefix} R${race} H${horse}`, 55 + horse, 60 + horse, `12345${horse}`, (2 + horse / 10).toFixed(2), `%${8 + horse * 3}`].join('\t'));
    }
  }
  return lines.join('\n');
}

function analyse(text, city, date, budget = 600) {
  const detailed = parser.parseRacesDetailed(text);
  assert.deepEqual(detailed.blockingWarnings || [], []);
  const legs = detailed.races.map((race) => ({
    race,
    ranked: ekuri.selectionUnits(scoring.analyzeRace(race, { disableDynamicWeights: true }))
  }));
  const picks = protection.legsToPicks(legs);
  const planned = protection.planCoupon(picks, budget, 1.25);
  assert.equal(planned.ok, true, `coupon must build for ${city}`);
  const identity = session.identity({ date, city });
  const analysis = detailed.races.map((race) => ({ no: race.no, bulletinId: identity.id }));
  const selectedNames = planned.plan.counts.flatMap((count, index) => legs[index].ranked.slice(0, count).map((unit) => unit.name));
  return { detailed, legs, planned, identity, analysis, selectedNames };
}

test('Gulfstream Park output cannot survive a Cranbourne bulletin', () => {
  const gulfstream = analyse(bulletinText('Gulfstream Park ABD', 'GULF'), 'Gulfstream Park', '2026-12-18');
  const cranbourneVenue = activeTrack.venueFromLine('Cranbourne Avustralya');
  assert.equal(cranbourneVenue.city, 'Cranbourne');
  const cranbourne = analyse(bulletinText('Cranbourne Avustralya', 'CRAN'), cranbourneVenue.city, '2026-12-18');

  // Kimlikler farklı: sekme kapısı iki bülteni karıştıramaz.
  assert.equal(gulfstream.identity.id, '18-12-2026-GULFSTREAM-PARK');
  assert.equal(cranbourne.identity.id, '18-12-2026-CRANBOURNE');
  assert.notEqual(gulfstream.identity.id, cranbourne.identity.id);

  // Her çıktı yalnız kendi bülteninin atlarını taşır.
  assert.equal(gulfstream.detailed.races.length, 6);
  assert.equal(cranbourne.detailed.races.length, 6);
  assert.ok(gulfstream.selectedNames.every((name) => /^GULF /.test(name)));
  assert.ok(cranbourne.selectedNames.every((name) => /^CRAN /.test(name)));
  assert.ok(!cranbourne.selectedNames.some((name) => /GULF/.test(name)));

  // B bülteninin tamamında A'ya ait tek bir at adı, koşu veya hipodrom yok.
  const cranbournePayload = JSON.stringify({
    races: cranbourne.detailed.races.map((race) => ({ no: race.no, city: race.city, horses: race.horses.map((horse) => horse.name) })),
    selected: cranbourne.selectedNames,
    identity: cranbourne.identity
  });
  assert.ok(!/GULF|GULFSTREAM/i.test(cranbournePayload));
  const gulfstreamPayload = JSON.stringify({
    races: gulfstream.detailed.races.map((race) => race.horses.map((horse) => horse.name)),
    selected: gulfstream.selectedNames,
    identity: gulfstream.identity
  });
  assert.ok(!/CRAN|CRANBOURNE/i.test(gulfstreamPayload));

  // A oturumu sıfırlanınca hiçbir türetilmiş veri kalmaz (kalıcı hafıza bu modülün işi değil).
  const previousSession = {
    bulletinId: gulfstream.identity.id,
    lastAnalyzedBulletin: 'Gulfstream Park ABD card',
    lastAnalysis: gulfstream.analysis,
    lastCoupons: { '1-6': { columns: gulfstream.planned.plan.columns } },
    lastParsedRaces: gulfstream.detailed.races
  };
  const cleared = session.resetSession();
  assert.equal(session.sessionHasBulletinData(previousSession), true);
  assert.equal(session.sessionHasBulletinData(cleared), false);
  assert.ok(!/GULF|GULFSTREAM|H1|H2/i.test(JSON.stringify(cleared)));

  // Sekme kapısı: A analizi B kimliğiyle eşleşmez, B analizi B kimliğiyle eşleşir.
  const stampedA = session.stampBulletinId(gulfstream.analysis, gulfstream.identity.id);
  const stampedB = session.stampBulletinId(cranbourne.analysis, cranbourne.identity.id);
  assert.equal(session.matchesActive(stampedA, cranbourne.identity.id), false);
  assert.equal(session.matchesActive(stampedB, cranbourne.identity.id), true);
});

test('the coupon planner keeps the model order inside the active bulletin', () => {
  const card = analyse(bulletinText('Gulfstream Park ABD', 'GULF'), 'Gulfstream Park', '2026-12-18');
  // Kuponun ilk N atı her zaman modelin ilk N atıdır; önceki bültenin sırası taşınmaz.
  card.planned.plan.counts.forEach((count, index) => {
    const ranked = card.legs[index].ranked;
    assert.equal(ranked.length >= count, true);
    assert.ok(ranked.slice(0, count).every((unit) => /^GULF /.test(unit.name)));
  });
  assert.equal(card.planned.verification.ok, true);
  assert.ok(card.planned.plan.columns * 1.25 <= 600);
});

// AGF/Ganyan henüz açıklanmamış kart: TJK yer tutucusu (Gny 999.99, AGF %0) piyasa verisi sayılmaz.
function bulletinTextNoMarket(header, prefix) {
  return bulletinText(header, prefix)
    .split('\n')
    .map((line) => line.split('\t').length === 7
      ? line.split('\t').map((cell, index) => (index === 5 ? '999.99' : index === 6 ? '%0' : cell)).join('\t')
      : line)
    .join('\n');
}

test('Yerli → Yabancı AGF\'li → Yabancı AGF\'siz → Yerli zinciri eski bülteni sızdırmaz', () => {
  const domestic = analyse(bulletinText('Bursa', 'BRS'), 'Bursa', '2026-12-18');
  const foreignMarket = analyse(bulletinText('Cranbourne Avustralya', 'CRAN'), 'Cranbourne', '2026-12-18');
  const foreignNoMarket = analyse(bulletinTextNoMarket('Cranbourne Avustralya', 'CRAN0'), 'Cranbourne', '2026-12-18', 900);
  const domesticAgain = analyse(bulletinText('Bursa', 'BRS2'), 'Bursa', '2026-12-18');

  assert.equal(domestic.identity.id, '18-12-2026-BURSA');
  assert.equal(foreignMarket.identity.id, '18-12-2026-CRANBOURNE');
  assert.equal(foreignNoMarket.identity.id, '18-12-2026-CRANBOURNE');
  assert.equal(domesticAgain.identity.id, '18-12-2026-BURSA');

  const names = (stage) => stage.detailed.races.flatMap((race) => race.horses.map((horse) => horse.name));
  assert.ok(names(domestic).every((name) => /^BRS /.test(name)));
  assert.ok(names(foreignMarket).every((name) => /^CRAN /.test(name)));
  assert.ok(names(foreignNoMarket).every((name) => /^CRAN0 /.test(name)));
  assert.ok(names(domesticAgain).every((name) => /^BRS2 /.test(name)));

  // Hiçbir aşamada önceki hipodrom yeni koşuya yazılmaz; pist etiketi kendi kartından gelir.
  for (const race of foreignMarket.detailed.races) assert.ok(!/Bursa/i.test(String(race.city || '')));
  for (const race of foreignNoMarket.detailed.races) assert.ok(!/Bursa/i.test(String(race.city || '')));
  for (const race of domesticAgain.detailed.races) assert.ok(!/Cranbourne/i.test(String(race.city || '')));

  // Piyasa durumu tek kaynaktan: AGF'li kart yayında, AGF'siz kart "bekleniyor" ve yine kupon var.
  assert.equal(session.marketStatus(foreignMarket.detailed.races).pending, false);
  const pending = session.marketStatus(foreignNoMarket.detailed.races);
  assert.equal(pending.pending, true);
  assert.equal(pending.label, 'AGF/Ganyan Bekleniyor (Veri Eksik Modu)');
  assert.equal(foreignNoMarket.planned.ok, true);
  assert.equal(foreignNoMarket.planned.verification.ok, true);
  assert.ok(foreignNoMarket.planned.plan.columns > 0);

  // Sekme kapısı: yabancı AGF'siz analiz yerli kimliğe, yerli analiz yabancı kimliğe geçmez.
  assert.equal(session.matchesActive(foreignNoMarket.analysis, domesticAgain.identity.id), false);
  assert.equal(session.matchesActive(domesticAgain.analysis, foreignNoMarket.identity.id), false);
  assert.equal(session.matchesActive(domesticAgain.analysis, domesticAgain.identity.id), true);
});

test('aynı bülten 5 kez üst üste %100 birebir aynı çıktıyı verir', () => {
  const signature = (stage) => JSON.stringify({
    identity: stage.identity.id,
    counts: stage.planned.plan.counts,
    columns: stage.planned.plan.columns,
    total: stage.planned.plan.total,
    selected: stage.selectedNames,
    scores: stage.legs.map((leg) => leg.ranked.map((unit) => [unit.name, unit.score, unit.modelShare]))
  });
  const runs = Array.from({ length: 5 }, () => analyse(bulletinTextNoMarket('Cranbourne Avustralya', 'CRAN0'), 'Cranbourne', '2026-12-18', 900));
  const first = signature(runs[0]);
  for (const run of runs.slice(1)) assert.equal(signature(run), first);
});
