const test = require('node:test');
const assert = require('node:assert/strict');
const { bulletinUpdateTime, comparePreRaceChanges, buildNotices } = require('./lib/pre-race-check');
const { parseRaces } = require('./parser');

test('detects a late scratch and a jockey change against the saved program', () => {
  const previous = [{
    no: 5,
    horses: [
      { horseNumber: 4, name: 'MY TWO SOPHIA\'S', jockey: 'A. JOCKEY' },
      { horseNumber: 8, name: 'LADY ZETA', jockey: 'B. JOCKEY' }
    ]
  }];
  const current = [{
    no: 5,
    horses: [
      { horseNumber: 4, name: 'MY TWO SOPHIA\'S', jockey: 'C. JOCKEY' },
      { horseNumber: 8, name: 'LADY ZETA', scratched: true }
    ]
  }];

  assert.deepEqual(comparePreRaceChanges(current, previous), {
    scratches: ['5. koşu #8 LADY ZETA'],
    jockeyChanges: ['5. koşu #4 MY TWO SOPHIA\'S: A. JOCKEY → C. JOCKEY'],
    weightChanges: [],
    tackChanges: [],
    raceChanges: [],
    removed: [],
    compared: 2
  });
});

test('detects a runner removed from the updated bulletin without treating a missing race as a scratch', () => {
  const previous = [{
    no: 3,
    horses: [
      { horseNumber: 1, name: 'KALAN AT' },
      { horseNumber: 2, name: 'ÇIKARILAN AT' }
    ]
  }, {
    no: 4,
    horses: [{ horseNumber: 1, name: 'BAŞKA KOŞU' }]
  }];
  const current = [{
    no: 3,
    horses: [{ horseNumber: 1, name: 'KALAN AT' }]
  }];

  const changes = comparePreRaceChanges(current, previous);
  assert.deepEqual(changes.removed, ['3. koşu #2 ÇIKARILAN AT']);
  assert.equal(changes.compared, 1);
  assert.deepEqual(changes.scratches, []);
  assert.deepEqual(changes.jockeyChanges, []);
});

test('compares a saved program parsed by RaceParser, which returns a race array', () => {
  const bulletin = [
    'TJK Günlük Yarış Programı',
    'İstanbul 05.12.2026 Cuma',
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24',
    'MAVİ AT (2)\t%10'
  ].join('\n');
  const previous = parseRaces(bulletin);
  const current = parseRaces(bulletin);

  assert.ok(Array.isArray(previous));
  const changes = comparePreRaceChanges(current, previous);
  assert.equal(changes.compared, 2);
  assert.deepEqual(changes.scratches, []);
  assert.deepEqual(changes.jockeyChanges, []);
  assert.deepEqual(changes.removed, []);
});

test('matches a runner by name when its program number changes', () => {
  const previous = [{ no: 1, horses: [{ horseNumber: 2, name: 'KIR AT', jockey: 'A. JOCKEY' }] }];
  const current = [{ no: 1, horses: [{ horseNumber: 5, name: 'KIR AT', jockey: 'B. JOCKEY' }] }];

  const changes = comparePreRaceChanges(current, previous);
  assert.equal(changes.compared, 1);
  assert.deepEqual(changes.jockeyChanges, ['1. koşu #5 KIR AT: A. JOCKEY → B. JOCKEY']);
  assert.deepEqual(changes.removed, []);
});

test('reads bulletin update time and warns when the pre-race check is stale', () => {
  const now = new Date('2026-12-04T12:00:00');
  const updateAt = bulletinUpdateTime('Son Güncelleme: 10:15', now);
  assert.equal(updateAt.getHours(), 10);
  assert.equal(updateAt.getMinutes(), 15);

  const notices = buildNotices({ updateAt, hasPrevious: true, compared: 6, now });
  assert.equal(notices.length, 1);
  assert.match(notices[0], /105 dakika önce/);
});

test('does not list every previous runner as removed when nothing matched', () => {
  const now = new Date('2026-12-05T12:00:00');
  const updateAt = new Date('2026-12-05T11:55:00');
  const notices = buildNotices({
    hasPrevious: true,
    compared: 0,
    removed: ['1. koşu #1 BAŞKA AT'],
    updateAt,
    now
  });
  assert.equal(notices.length, 1);
  assert.match(notices[0], /eşleşmesi kurulamadı/);
  assert.doesNotMatch(notices[0], /bulunmayan atlar/);
});

test('warns when no saved program or update time exists', () => {
  const notices = buildNotices({ hasPrevious: false, updateAt: null });
  assert.equal(notices.length, 2);
  assert.match(notices[0], /önceki kayıtlı bülten bulunamadı/);
  assert.match(notices[1], /son güncelleme saati yok/);
});
