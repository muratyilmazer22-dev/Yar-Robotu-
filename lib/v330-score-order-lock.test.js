// ============================================================================
// v330 — GÖSTERİLEN PUAN = KUPON SIRASI + GERÇEK VERİ KİLİDİ
// ----------------------------------------------------------------------------
// Üç gerçek hata sınıfını pinler:
//   1) Kartta PUAN 55.3 olan piyasa favorisi, pay (modelShare) sırası sayesinde kuponun
//      1. sırasındaydı. v330'da kupon sırası gösterilen PUAN'dır; veri eksik (yabancı) modda
//      ±4 yan sinyal tavanı model profilini kırpıp favoriyi düşürmemeli (Tampa 96 TL vakası).
//   2) TJK CSV satırında sütun kayması kilo/HP/oranı komşu alana yazıyordu; artık aralık dışı
//      değer gören satır veri üretmez (`shapeSkipped`) — sessiz bozulma yok.
//   3) Yanlış "İdman: 6/8" etiketi: eşleşmeyen koşu "0 at" değil, "idman satırı yok
//      (sorgulanmadı)" olarak yazılır.
// Veri: Tampa satırları 16.12.2026 gerçek karttan (AGF %26 / %25 / %61), CSV satırı resmî
// TJK program CSV biçiminde; uydurma sonuç yok.
// ============================================================================
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scoring = require('../scoring');
const edge = require('./race-edge-protection');
const protection = require('./coupon-protection');
const { parseTjkCsv } = require('./tjk-csv');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// 16.12.2026 Tampa Bay Downs 1. Koşu — gerçek AGF satırları (DUELA DENT %25, WICKED LEGACY
// %26, DEBT CEILING %61); diğer atlar kartın temsilî dolgusudur, sonuç iddiası yoktur.
const TAMPA_AGF = { 1: 12, 2: 10, 3: 9, 4: 8, 5: 26, 6: 6, 7: 4, 8: 25 };

function tampaRace(currency = '$') {
  return {
    no: 2,
    distance: 1400,
    surface: 'Kum',
    raceType: 'Handikap',
    title: 'Handikap',
    currency,
    countryCode: currency ? '' : 'TR',
    horses: Object.keys(TAMPA_AGF).map(Number).map((number) => ({
      number,
      name: `TAMPA ${number}`,
      agf: TAMPA_AGF[number],
      odds: 100 / TAMPA_AGF[number],
      hp: number === 5 || number === 8 ? 18 : 72,
      handicapPoints: number === 5 || number === 8 ? 18 : 72,
      form: number === 5 || number === 8 ? '6654' : '1234',
      weight: 55,
      jockey: `J${number}`,
      age: 4,
      scratched: false
    }))
  };
}

test('v330 · veri eksik modda AGF ilk-2 atı gösterilen PUAN sırasında da öndedir', () => {
  const race = tampaRace('$');
  const core = scoring.analyzeBulletinRace(race, []);
  const coreScores = {};
  core.forEach((horse) => { coreScores[horse.number] = horse.score; });

  const protectedRanked = edge.protectRanking(race, core, {});
  const capped = edge.capSideSignals(protectedRanked, coreScores, {});
  const ordered = protection.rankUnits(capped);

  // Sıra = gösterilen PUAN (azalan). Kart ile kupon çelişmez.
  for (let index = 1; index < ordered.length; index += 1) {
    assert.ok(
      Number(ordered[index - 1].score) >= Number(ordered[index].score),
      `PUAN sırası bozuk: #${ordered[index - 1].number} ${ordered[index - 1].score} < #${ordered[index].number} ${ordered[index].score}`
    );
  }
  // AGF ilk-2 (5 ve 8) hem PUAN'da hem sırada ilk 2'de: ±4 tavanı model profilini kırmıyor.
  const topTwo = ordered.slice(0, 2).map((unit) => Number(unit.number)).sort((a, b) => a - b);
  assert.deepEqual(topTwo, [5, 8], `AGF ilk-2 korunmadı, gelen ${topTwo}`);
  // Model profili kaydı raporda görünür (yan sinyal değil).
  const anchored = capped.find((unit) => Number(unit.number) === 5);
  assert.equal(anchored.edgeProtection?.modelProfile === true || anchored.edgeProtection?.agfAnchor === true, true,
    'yabancı model profili/çapa işaretlenmeli');
});

test('v330 · yerli kartta ±4 yan sinyal tavanı aynen sürer (model profili istisnası yok)', () => {
  const race = tampaRace('');
  const core = scoring.analyzeBulletinRace(race, []);
  const coreScores = {};
  core.forEach((horse) => { coreScores[horse.number] = horse.score; });
  const protectedRanked = edge.protectRanking(race, core, {});
  const capped = edge.capSideSignals(protectedRanked, coreScores, {});
  for (const unit of capped) {
    const coreScore = coreScores[Number(unit.number)];
    if (!Number.isFinite(coreScore)) continue;
    assert.ok(Number(unit.score) - coreScore <= edge.MAX_SIDE_DELTA + 1e-9,
      `#${unit.number} yan sinyali ±${edge.MAX_SIDE_DELTA} sınırını aştı (${unit.score} vs ${coreScore})`);
  }
});

test('v330 · TJK CSV sütun kayması koşuyu reddeder, sessizce yanlış veri yazmaz', () => {
  const header = 'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece';
  const clean = [
    '1. Kosu :   14.00;Handikap 15;3 Yasli Ingilizler;1300m;Kum',
    header,
    '1;DOĞRU AT;3y d e;BABA;ANNE;58;A.JOKEY;SAHIP;ANTRENOR;4;%12(2);55;12345;10;16;1.20.00',
    '2;IKINCI AT;3y d e;BABA;ANNE;57;B.JOKEY;SAHIP;ANTRENOR;5;%8(3);50;23456;12;15;1.21.00'
  ].join('\n');
  const cleanRaces = parseTjkCsv(clean, { city: 'Adana', raceDate: '2026-12-22' });
  assert.equal(cleanRaces.length, 1, 'temiz CSV bir koşu okumalı');
  assert.equal(cleanRaces[0].program.runners.length, 2);
  assert.equal(cleanRaces.shapeSkipped, 0, 'temiz satırda kayma sayacı sıfır');

  // Kaydırılmış satır: "Kilo" hücresi düşürülmüş; kilo yerine jokey adı, HP yerine oran düşer.
  const shifted = [
    '1. Kosu :   14.00;Handikap 15;3 Yasli Ingilizler;1300m;Kum',
    header,
    '1;DOĞRU AT;3y d e;BABA;ANNE;A.JOKEY;SAHIP;ANTRENOR;4;%12(2);55;12345;10;16;1.20.00',
    '2;IKINCI AT;3y d e;BABA;ANNE;57;B.JOKEY;SAHIP;ANTRENOR;5;%8(3);50;23456;12;15;1.21.00',
    '3;UCUNCU AT;3y d e;BABA;ANNE;56;C.JOKEY;SAHIP;ANTRENOR;6;%6(4);48;34567;11;14;1.22.00'
  ].join('\n');
  const shiftedRaces = parseTjkCsv(shifted, { city: 'Adana', raceDate: '2026-12-22' });
  // v358: satır sırası bitiş sırasıdır. Kazananın satırı tek başına atlanınca IKINCI AT "kazanan"
  // yazılıyordu; artık koşunun tamamı düşer ve nedeni bildirilir.
  assert.equal(shiftedRaces.length, 0);
  assert.deepEqual(shiftedRaces.rejectedRaces, [{ raceNo: 1, unreadableRows: 1 }]);
  assert.equal(shiftedRaces.shapeSkipped, 1, 'reddedilen satır sayacı raporlanmalı');
});

test('v330 · kaynak pinleri: idman etiketi, silme yetkisi ve puan bloğu tek kaynak', () => {
  const script = read('script.js');
  assert.ok(script.includes('koşu için idman satırı yok (sorgulanmadı)'),
    'eşleşmeyen koşu "sorgulanmadı" olarak yazılmalı');
  const api = read('api/learning-sync.js');
  assert.ok(api.includes('delete_requires_token'), 'DELETE token olmadan reddedilmeli');
  const scoringSource = read('scoring.js');
  assert.ok(!/const hp = Number\(opts\.hp\);/.test(scoringSource),
    'HP/medyan için Number(null)=0 tuzağı kapatılmalı');
});
