const test = require("node:test");
const assert = require("node:assert/strict");
const preRaceCheck = require("./pre-race-check");

function race(overrides = {}) {
  return {
    no: 1,
    distance: 1400,
    surface: "Kum",
    type: "Handikap 15",
    horses: [
      { number: 4, name: "TEST ATI", weight: 57, jockey: "A. JOKEY", tack: ["KG", "DB"], scratched: false }
    ],
    ...overrides
  };
}

test("detects weight, tack and race-condition changes", () => {
  const previous = [race()];
  const current = [race({
    distance: 1600,
    surface: "Çim",
    type: "Şartlı 4",
    horses: [{ number: 4, name: "TEST ATI", weight: 58.5, jockey: "A. JOKEY", tack: ["KG"], scratched: false }]
  })];
  const changes = preRaceCheck.comparePreRaceChanges(current, previous);
  assert.equal(changes.weightChanges.length, 1);
  assert.match(changes.weightChanges[0], /57 → 58.5 kg/);
  assert.equal(changes.tackChanges.length, 1);
  assert.match(changes.tackChanges[0], /DB\|KG → KG/);
  assert.equal(changes.raceChanges.length, 3);
  assert.ok(changes.raceChanges.some((item) => item.includes("1400 m → 1600 m")));
  assert.ok(changes.raceChanges.some((item) => item.includes("Kum → Çim")));
  assert.ok(changes.raceChanges.some((item) => item.includes("Handikap 15 → Şartlı 4")));
});

test("keeps scratch and jockey notices and adds new notices", () => {
  const previous = [race()];
  const current = [race({
    horses: [{ number: 4, name: "TEST ATI", weight: 58, jockey: "B. JOKEY", tack: ["KG"], scratched: true }]
  })];
  const changes = preRaceCheck.comparePreRaceChanges(current, previous);
  const notices = preRaceCheck.buildNotices({ ...changes, hasPrevious: true, updateAt: new Date() });
  assert.ok(notices.some((notice) => notice.includes("koşmaz")));
  assert.ok(notices.some((notice) => notice.includes("Jokey değişikliği")));
  assert.ok(notices.some((notice) => notice.includes("Sıklet değişikliği")));
  assert.ok(notices.some((notice) => notice.includes("Takı değişikliği")));
});

test("returns empty change lists when nothing changed", () => {
  const changes = preRaceCheck.comparePreRaceChanges([race()], [race()]);
  assert.deepEqual(changes.weightChanges, []);
  assert.deepEqual(changes.tackChanges, []);
  assert.deepEqual(changes.raceChanges, []);
});

test('identityOverlap refuses to compare two different cards stored under the same date', () => {
  const cardA = [{ horses: [{ name: 'DEJAME' }, { name: 'GANİİY' }, { name: 'PRINCESS HAZAL' }] }];
  const cardB = [{ horses: [{ name: 'MOVEREOP' }, { name: 'OY YARE' }, { name: 'PETRIKORA' }] }];
  const cardA2 = [{ horses: [{ name: 'DEJAME' }, { name: 'GANİİY' }, { name: 'LAGARİ' }] }];
  assert.equal(preRaceCheck.identityOverlap(cardA, cardB), 0);
  assert.equal(preRaceCheck.sameCard(cardA, cardB), false);
  assert.ok(preRaceCheck.identityOverlap(cardA, cardA2) > 0.5);
  assert.equal(preRaceCheck.sameCard(cardA, cardA2), true);
  assert.equal(preRaceCheck.sameCard([], cardA), false);
});
