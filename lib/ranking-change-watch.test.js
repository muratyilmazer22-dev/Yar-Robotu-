const test = require('node:test');
const assert = require('node:assert/strict');
const watch = require('./ranking-change-watch');

function race(no, horses) {
  return { no, horses };
}

test('snapshot keeps the top six horses and their jockey/AGF fingerprint', () => {
  const snapshot = watch.snapshotRaces([race(3, [
    { number: 2, name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK', agf: 4 },
    { number: 6, name: 'APOLLO MAXIMUS', jockey: 'A.JOCKEY', agf: 30 }
  ])]);
  assert.deepEqual(snapshot, [{
    no: 3,
    top: [
      { rank: 1, number: 2, name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK', agf: 4 },
      { rank: 2, number: 6, name: 'APOLLO MAXIMUS', jockey: 'A.JOCKEY', agf: 30 }
    ]
  }]);
});

test('a rank, jockey or AGF change produces the data-update warning', () => {
  const before = watch.snapshotRaces([race(3, [
    { number: 6, name: 'APOLLO MAXIMUS', jockey: 'A.JOCKEY', agf: 30 },
    { number: 2, name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK', agf: 4 }
  ])]);
  const after = watch.snapshotRaces([race(3, [
    { number: 2, name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK', agf: 8 },
    { number: 6, name: 'APOLLO MAXIMUS', jockey: 'B.JOCKEY', agf: 30 }
  ])]);
  const diff = watch.diffSnapshots(before, after);
  assert.equal(diff.changed, true);
  const text = watch.formatWarning(diff);
  assert.match(text, /Veri Güncellemesi Nedeniyle Sıralama Değişti/);
  assert.match(text, /3\. koşu #2 BLUE REFLECTION/);
  assert.match(text, /sıra 2 → 1/);
  assert.match(text, /AGF %4 → %8/);
});

test('an unchanged snapshot stays silent', () => {
  const before = watch.snapshotRaces([race(3, [{ number: 2, name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK', agf: 4 }])]);
  const after = watch.snapshotRaces([race(3, [{ number: 2, name: 'BLUE REFLECTION', jockey: 'B.M.MIRIK', agf: 4 }])]);
  const diff = watch.diffSnapshots(before, after);
  assert.equal(diff.changed, false);
  assert.equal(watch.formatWarning(diff), '');
});

test('sameCard refuses to diff two different cards stored under the same date', () => {
  const snapshot = (names) => [{ no: 1, top: names.map((name, index) => ({ rank: index + 1, number: index + 1, name, jockey: 'X', agf: 10 })) }];
  const a = snapshot(['DEJAME', 'GANİİY', 'PRINCESS HAZAL']);
  const b = snapshot(['OY YARE', 'ROYAL PRYTANIA', 'PETRIKORA']);
  const a2 = snapshot(['DEJAME', 'GANİİY', 'LAGARİ']);
  assert.equal(watch.snapshotOverlap(a, b), 0);
  assert.equal(watch.sameCard(a, b), false);
  assert.equal(watch.sameCard(a, a2), true);
  assert.equal(watch.sameCard([], a), false);
});
