const test = require('node:test');
const assert = require('node:assert/strict');
const { bulletinUpdateTime, comparePreRaceChanges, buildNotices } = require('./lib/pre-race-check');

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
    compared: 2
  });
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

test('warns when no saved program or update time exists', () => {
  const notices = buildNotices({ hasPrevious: false, updateAt: null });
  assert.equal(notices.length, 2);
  assert.match(notices[0], /önceki kayıtlı bülten bulunamadı/);
  assert.match(notices[1], /son güncelleme saati yok/);
});
