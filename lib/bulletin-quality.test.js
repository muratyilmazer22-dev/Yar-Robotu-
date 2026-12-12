const test = require('node:test');
const assert = require('node:assert/strict');
const { auditCouponPool, auditRaces, blockingWarnings, isBlockingWarning } = require('./bulletin-quality');

function sixRaces() {
  return Array.from({ length: 6 }, (_, index) => ({
    no: index + 1,
    distance: 1400,
    horses: [{ horseNumber: 1, name: 'KIR AT' }, { horseNumber: 2, name: 'AK AT' }]
  }));
}

test('accepts a complete six-leg pool with unique race and runner numbers', () => {
  assert.deepEqual(auditCouponPool(sixRaces()), { ok: true });
});

test('blocks incomplete or duplicate race numbers before coupon generation', () => {
  const races = sixRaces();
  races[5].no = races[4].no;
  assert.equal(auditCouponPool(races).ok, false);
  assert.match(auditCouponPool(races).error, /tekrarlı/);
  assert.equal(auditCouponPool(races.slice(0, 5)).ok, false);
});

test('blocks six-leg coupons when a runner name or a readable runner is missing', () => {
  const unnamed = sixRaces();
  unnamed[2].horses[0].name = '';
  assert.match(auditCouponPool(unnamed).error, /adı okunamayan at/);

  const emptyRace = sixRaces();
  emptyRace[4].horses = [];
  assert.match(auditCouponPool(emptyRace).error, /at bulunamadı/);
});

test('blocks six-leg coupons when any race has already finished', () => {
  const races = sixRaces();
  races[0].finished = true;

  assert.deepEqual(auditCouponPool(races), {
    ok: false,
    code: 'finished-race',
    finishedNos: [1],
    inProgressNos: [],
    error: 'Altılı kupon oluşturulmadı; açık olmayan ayaklar: 1. koşu tamamlandı.'
  });
});

test('blocks coupons that contain a live race while keeping completed and live legs distinct', () => {
  const races = sixRaces();
  races[0].finished = true;
  races[1].inProgress = true;

  const audit = auditCouponPool(races);

  assert.equal(audit.code, 'finished-race');
  assert.deepEqual(audit.finishedNos, [1]);
  assert.deepEqual(audit.inProgressNos, [2]);
  assert.match(audit.error, /1\. koşu tamamlandı, 2\. koşu devam ediyor/);
});

test('blocks the second six-leg coupon when its final race is already in progress', () => {
  const races = sixRaces().map((race, index) => ({ ...race, no: index + 3 }));
  races[5].inProgress = true;

  const audit = auditCouponPool(races);

  assert.equal(audit.ok, false);
  assert.equal(audit.code, 'race-in-progress');
  assert.deepEqual(audit.inProgressNos, [8]);
  assert.match(audit.error, /8\. koşu devam ediyor/);
});

test('blocks missing and duplicate active runner numbers, but ignores scratched runners', () => {
  const missing = sixRaces();
  missing[2].horses[0].horseNumber = null;
  assert.match(auditCouponPool(missing).error, /numarası okunamayan at/);

  const duplicate = sixRaces();
  duplicate[3].horses[1].horseNumber = 1;
  assert.match(auditCouponPool(duplicate).error, /yinelenen at numarası/);

  const scratched = sixRaces();
  scratched[3].horses[1] = { horseNumber: 1, scratched: true };
  assert.deepEqual(auditCouponPool(scratched), { ok: true });
});

test('reports unknown distance without inventing a default and flags materially split market signals', () => {
  const races = sixRaces();
  races[0].distance = null;
  races[1].horses[0].agf = 40;
  races[1].horses[0].odds = 6;
  races[1].horses[1].agf = 15;
  races[1].horses[1].odds = 1.5;

  const warnings = auditRaces(races);

  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /Mesafe bilgisi okunamadı/);
  assert.match(warnings[1], /AGF lideri.*ganyan favorisi.*farklı/);
});
const raceWith = (numbers) => [{ no: 1, distance: 1200, horses: numbers.map((n) => ({ horseNumber: n, name: `AT${n}`, weight: 57, agf: 10 })) }];

test('a numbering gap warns that a row may have merged or disappeared', () => {
  const warnings = auditRaces(raceWith([1, 2, 4, 5]));
  assert.ok(warnings.some((w) => /at numarası boşluğu var \(#3 yok\)/.test(w)), 'boşluk uyarısı verilmeli');
});

test('a duplicated horse number names the number and blocks the coupon leg', () => {
  const warnings = auditRaces(raceWith([1, 2, 3, 3, 4]));
  assert.ok(warnings.some((w) => /tekrarlanan at numarası saptandı \(#3\)/.test(w)));
});

test('a contiguous field with a scratched horse listed still passes without numbering warnings', () => {
  const warnings = auditRaces(raceWith([1, 2, 3, 4, 5, 6, 7, 8]));
  assert.equal(warnings.filter((w) => /at numarası/.test(w)).length, 0);
});

test('a numbering gap warns but does not block a real non-contiguous TJK card', () => {
  const warnings = auditRaces(raceWith([1, 2, 4, 5]));
  assert.ok(warnings.some((w) => /at numarası boşluğu/.test(w)));
  assert.deepEqual(blockingWarnings(raceWith([1, 2, 4, 5])), []);
  assert.equal(isBlockingWarning('1. koşuda at numarası boşluğu var (#3 yok); bir satır birleşmiş olabilir.'), false);
});

test('a scratched horse explains a gap without blocking the bulletin', () => {
  const race = raceWith([1, 2, 4, 5]);
  race[0].horses[0].scratched = true;
  assert.equal(auditRaces(race).filter((w) => /at numarası boşluğu/.test(w)).length, 0);
  assert.deepEqual(blockingWarnings(race), []);
});

test('duplicate horse numbers are blocking, while distance notes are not', () => {
  assert.equal(isBlockingWarning('1. koşuda tekrarlanan at numarası saptandı (#3); bir at satırı kopyalanmış olabilir.'), true);
  assert.equal(isBlockingWarning('Mesafe bilgisi okunamadı: 1. koşu.'), false);
  assert.equal(blockingWarnings(raceWith([1, 2, 3, 3, 4])).length, 1);
});
