const test = require("node:test");
const assert = require("node:assert/strict");
const movement = require("./market-movement");

const { snapshotRace, compareSnapshots, sameSnapshot, describe } = movement;

function race(no, horses) {
  return { no, horses: horses.map(([number, agf, odds]) => ({ number, name: `AT ${number}`, agf, odds })) };
}

const META = { date: "2026-12-10", city: "İstanbul", takenAt: 1000 };

test("a shorter price is money coming in", () => {
  const before = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4]]), META);
  const after = snapshotRace(race(1, [[1, 34, 1.6], [2, 18, 4.2]]), { ...META, takenAt: 2000 });
  const result = compareSnapshots(before, after);
  const first = result.rows.find((row) => row.number === 1);
  assert.equal(first.label, "öne geldi");
  assert.ok(first.score > 70, `score ${first.score}`);
  const second = result.rows.find((row) => row.number === 2);
  assert.equal(second.label, "geri çekildi");
  assert.ok(second.score < 30, `score ${second.score}`);
  assert.equal(result.changed, 2);
});

test("a drifting price is money leaving", () => {
  const before = snapshotRace(race(1, [[1, 30, 1.5], [2, 30, 1.5]]), META);
  const after = snapshotRace(race(1, [[1, 20, 2.5], [2, 40, 1.2]]), { ...META, takenAt: 2000 });
  const result = compareSnapshots(before, after);
  assert.equal(result.rows[0].number, 2);
  assert.equal(result.rows[0].label, "öne geldi");
  assert.equal(result.rows[1].label, "geri çekildi");
});

test("AGF carries the movement when odds are missing", () => {
  const before = snapshotRace(race(1, [[1, 10, null], [2, 20, null]]), META);
  const after = snapshotRace(race(1, [[1, 25, null], [2, 15, null]]), { ...META, takenAt: 2000 });
  const result = compareSnapshots(before, after);
  const first = result.rows.find((row) => row.number === 1);
  assert.equal(first.label, "öne geldi");
  assert.equal(first.beforeOdds, null);
  assert.equal(first.afterAgf, 25);
});

test("an unchanged bulletin reports no movement", () => {
  const before = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4]]), META);
  const after = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4]]), { ...META, takenAt: 2000 });
  const result = compareSnapshots(before, after);
  assert.equal(result.changed, 0);
  assert.ok(result.rows.every((row) => row.label === "sabit" && row.score === movement.NEUTRAL_SCORE));
  assert.equal(describe(result, (value) => String(value)), "");
  assert.ok(sameSnapshot(before, after));
});

test("a small move stays inside the noise band", () => {
  const before = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4]]), META);
  const after = snapshotRace(race(1, [[1, 28, 2.4], [2, 20, 3.5]]), { ...META, takenAt: 2000 });
  const result = compareSnapshots(before, after);
  assert.equal(result.changed, 0);
  assert.equal(result.rows[0].label, "sabit");
});

test("snapshots of different races or venues are never compared", () => {
  const first = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4]]), META);
  const otherRace = snapshotRace(race(2, [[1, 27, 2.5], [2, 21, 3.4]]), { ...META, takenAt: 2000 });
  const otherCity = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4]]), { ...META, city: "Bursa", takenAt: 2000 });
  assert.equal(compareSnapshots(first, otherRace), null);
  assert.equal(compareSnapshots(first, otherCity), null);
});

test("a race needs two priced runners to be a snapshot", () => {
  assert.equal(snapshotRace(race(1, [[1, 27, 2.5]]), META), null);
  assert.equal(snapshotRace(race(1, [[1, null, null], [2, null, null]]), META), null);
  assert.equal(snapshotRace({ no: 1 }, META), null);
  assert.equal(snapshotRace(null, META), null);
});

test("only runners present in both snapshots are compared", () => {
  const before = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4], [3, 12, 6.0]]), META);
  const after = snapshotRace(race(1, [[1, 30, 2.2], [2, 20, 3.6], [4, 9, 8.0]]), { ...META, takenAt: 2000 });
  const result = compareSnapshots(before, after);
  assert.deepEqual(result.rows.map((row) => row.number).sort(), [1, 2]);
});

test("the comparison is deterministic and the summary is readable", () => {
  const before = snapshotRace(race(1, [[1, 27, 2.5], [2, 21, 3.4], [3, 12, 6.0]]), META);
  const after = snapshotRace(race(1, [[1, 34, 1.6], [2, 18, 4.2], [3, 14, 5.0]]), { ...META, takenAt: 2000 });
  const first = compareSnapshots(before, after);
  const second = compareSnapshots(before, after);
  assert.deepEqual(first, second);
  const text = describe(first, (value) => String(value).replace(".", ","));
  assert.match(text, /#1 öne geldi \(oran 2,5 → 1,6\)/);
  assert.match(text, /#2 geri çekildi/);
});
