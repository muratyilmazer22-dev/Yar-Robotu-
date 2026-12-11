const test = require('node:test');
const assert = require('node:assert/strict');
const { venueMenu, domesticCandidates, pickVenueByWorkouts, normalizeHorseName } = require('./venue-detection');

// The exact navigation block a Ctrl+A copy of https://www.tjk.org program page produces on
// 11.12.2026. Bursa is always first, whichever tab is open.
const MENU = `11/12/2026 Cuma - Yarış Programı
Bursa (6. Y.G.)
İzmir (11. Y.G.)
Karma
Penn National ABD (YD 9)
Turfway Park ABD (YD 10)
Cranbourne Avustralya (YD 1)
Meydan Dubai (YD 3)
Kum: Normal Hava: 6 C, Çok Bulutlu, Nem % 93PDF Program | CSV Program`;

test('the venue menu is read as a list, and the first entry is not treated as the card', () => {
  const entries = venueMenu(MENU);
  // "Karma" is a combined card, not a racecourse, and prints no "(N. Y.G.)" marker.
  assert.deepEqual(entries.map((entry) => entry.name), [
    'Bursa', 'İzmir', 'Penn National ABD', 'Turfway Park ABD', 'Cranbourne Avustralya', 'Meydan Dubai'
  ]);
  assert.equal(entries[0].foreign, false);
  assert.equal(entries[2].foreign, true);
  assert.deepEqual(domesticCandidates(MENU), ['Bursa', 'İzmir']);
});

test('a single race card header is not a venue menu', () => {
  const card = 'Bursa;(6. Yarış Günü);11/12/2026\n1. Kosu :   14.00;Handikap 15; 4 Yaşlı Araplar; kg; 1900m; Kum';
  assert.deepEqual(venueMenu(card), []);
  assert.deepEqual(domesticCandidates(card), []);
});

test('the card content decides the venue: 50/50 Bursa hits against 0/34 İzmir hits', () => {
  const horseNames = Array.from({ length: 69 }, (_, index) => `AT ${index + 1}`);
  const bursaRows = horseNames.slice(0, 50).map((name) => ({ name }));
  const izmirRows = Array.from({ length: 34 }, (_, index) => ({ name: `İZMİR ATI ${index + 1}` }));
  const picked = pickVenueByWorkouts({
    horseNames,
    candidates: ['Bursa', 'İzmir'],
    workoutsByCity: { Bursa: bursaRows, İzmir: izmirRows }
  });
  assert.equal(picked.city, 'Bursa');
  assert.equal(picked.hits, 50);
  assert.equal(picked.runnerUp.hits, 0);
});

test('an İzmir card copied with the Bursa-first menu still resolves to İzmir', () => {
  const horseNames = Array.from({ length: 58 }, (_, index) => `İZMİR ATI ${index + 1}`);
  const bursaRows = Array.from({ length: 50 }, (_, index) => ({ name: `BURSA ATI ${index + 1}` }));
  const izmirRows = horseNames.slice(0, 32).map((name) => ({ name }));
  const picked = pickVenueByWorkouts({
    horseNames,
    candidates: domesticCandidates(MENU),
    workoutsByCity: { Bursa: bursaRows, İzmir: izmirRows }
  });
  assert.equal(picked.city, 'İzmir');
  assert.equal(picked.hits, 32);
});

test('a tie, a thin overlap or missing workout lists leave the venue unset', () => {
  const horseNames = ['AT 1', 'AT 2', 'AT 3', 'AT 4'];
  assert.equal(pickVenueByWorkouts({
    horseNames,
    candidates: ['Bursa', 'İzmir'],
    workoutsByCity: { Bursa: [{ name: 'AT 1' }, { name: 'AT 2' }], İzmir: [{ name: 'AT 1' }, { name: 'AT 2' }] }
  }), null, 'equal evidence must not pick a venue');
  assert.equal(pickVenueByWorkouts({
    horseNames,
    candidates: ['Bursa', 'İzmir'],
    workoutsByCity: { Bursa: [{ name: 'AT 1' }], İzmir: [] }
  }), null, 'one shared name is not enough');
  assert.equal(pickVenueByWorkouts({
    horseNames,
    candidates: ['Bursa', 'İzmir'],
    workoutsByCity: {}
  }), null, 'no workout list means no evidence');
  assert.equal(pickVenueByWorkouts({ horseNames, candidates: ['Bursa'], workoutsByCity: { Bursa: [] } }), null,
    'a single candidate is not a contest');
});

test('a strong but not dominant overlap is rejected (needs twice the runner-up)', () => {
  const horseNames = ['AT 1', 'AT 2', 'AT 3', 'AT 4'];
  assert.equal(pickVenueByWorkouts({
    horseNames,
    candidates: ['Bursa', 'İzmir'],
    workoutsByCity: { Bursa: [{ name: 'AT 1' }, { name: 'AT 2' }, { name: 'AT 3' }], İzmir: [{ name: 'AT 1' }, { name: 'AT 2' }] }
  }), null);
});

test('horse names ignore the TJK tack codes and duplicates', () => {
  assert.equal(normalizeHorseName('ERSELEFE KG DB SK '), 'ERSELEFE');
  assert.equal(normalizeHorseName('BORN HERO KG DB SK BB'), 'BORN HERO');
  const picked = pickVenueByWorkouts({
    horseNames: ['ERSELEFE KG DB SK', 'ÇUBUKLU KG', 'NOTİON KG DB SK'],
    candidates: ['Bursa', 'İzmir'],
    workoutsByCity: {
      Bursa: [{ name: 'ERSELEFE KG' }, { name: 'ÇUBUKLU' }, { name: 'NOTİON' }, { name: 'ERSELEFE' }],
      İzmir: []
    }
  });
  assert.equal(picked.city, 'Bursa');
  assert.equal(picked.hits, 3);
});
