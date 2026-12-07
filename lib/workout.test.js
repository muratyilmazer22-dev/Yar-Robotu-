const test = require("node:test");
const assert = require("node:assert/strict");
const workout = require("./workout");

const fixture = `<table>
<tr><th>At Adı</th><th>Irk</th><th>Cins.</th><th>Yaş</th><th>1400m</th><th>1200m</th><th>1000m</th><th>800m</th><th>600m</th><th>400m</th><th>200m</th><th>Durum</th><th>İ. Tarihi</th><th>İ. Hip.</th><th>P.Dur</th><th>Pist</th><th>İ. Türü</th><th>İ. Jokeyi</th></tr>
<tr><td>HIZLI AT</td><td>İngiliz</td><td>Erkek</td><td>4</td><td></td><td></td><td>1.08.00</td><td>0.52.00</td><td></td><td>0.24.00</td><td></td><td>R</td><td>04.12.2026</td><td>İzmir</td><td></td><td>Kum</td><td>Galop</td><td>ALİ</td></tr>
<tr><td>ORTA AT</td><td>İngiliz</td><td>Erkek</td><td>4</td><td></td><td></td><td>1.12.00</td><td>0.56.00</td><td></td><td>0.26.00</td><td></td><td>R</td><td>04.12.2026</td><td>İzmir</td><td></td><td>Kum</td><td>Galop</td><td>VELİ</td></tr>
<tr><td>YAVAŞ AT</td><td>İngiliz</td><td>Erkek</td><td>4</td><td></td><td></td><td>1.18.00</td><td>1.02.00</td><td></td><td>0.29.00</td><td></td><td>R</td><td>04.12.2026</td><td>İzmir</td><td></td><td>Kum</td><td>Galop</td><td>AYŞE</td></tr>
</table>`;

test("parses workout times from the TJK idman table", () => {
  const rows = workout.parseWorkoutHtml(fixture);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].name, "HIZLI AT");
  assert.equal(rows[0].times[1000], 68);
  assert.equal(rows[0].times[800], 52);
  assert.equal(rows[0].date, "2026-12-04");
});

test("scores faster workouts higher and enriches race horses by name", () => {
  const rows = workout.parseWorkoutHtml(fixture);
  const race = {
    date: "2026-12-06",
    distance: 2000,
    horses: [
      { name: "YAVAŞ AT" },
      { name: "HIZLI AT" },
      { name: "ORTA AT" },
      { name: "VERİSİZ AT" }
    ]
  };
  assert.equal(workout.enrichRace(race, rows), 3);
  const byName = Object.fromEntries(race.horses.map((horse) => [horse.name, horse]));
  assert.ok(byName["HIZLI AT"].workoutFit > byName["ORTA AT"].workoutFit);
  assert.ok(byName["ORTA AT"].workoutFit > byName["YAVAŞ AT"].workoutFit);
  assert.equal(byName["VERİSİZ AT"].workoutFit, undefined);
  assert.equal(byName["HIZLI AT"].workoutSource, "TJK İdman");
  assert.ok(byName["HIZLI AT"].speed > 0);
});

test("ignores workouts dated after the race", () => {
  const rows = workout.parseWorkoutHtml(fixture.replace(/04\.12\.2026/g, "08.12.2026"));
  const race = { date: "2026-12-06", distance: 2000, horses: [{ name: "HIZLI AT" }] };
  assert.equal(workout.enrichRace(race, rows), 0);
});

test("training examples keep workout and speed features", () => {
  const { raceToTrainingExample } = require("./automatic-learning");
  const row = {
    raceDate: "2026-12-06",
    city: "İzmir",
    program: {
      distance: 1900,
      surface: "Kum",
      runners: [
        { horseNumber: 1, name: "HIZLI AT", handicapPoints: 50, workoutFit: 80, speed: 15 },
        { horseNumber: 2, name: "ORTA AT", handicapPoints: 40, workoutFit: 30, speed: 14 }
      ]
    },
    results: { runners: [{ horseNumber: 1, finishPosition: 1 }, { horseNumber: 2, finishPosition: 2 }] }
  };
  const example = raceToTrainingExample(row);
  assert.equal(example.winner, 1);
  assert.equal(example.horses.find((horse) => horse.number === 1).features.workoutFit, 80);
  assert.equal(example.horses.find((horse) => horse.number === 1).features.speed, 100);
  assert.equal(example.horses.find((horse) => horse.number === 2).features.workoutFit, 30);
});

test("classifies workout strength against the market rank", () => {
  assert.equal(workout.workoutSignal({ workoutFit: 80 }, 5), "İdman sürprizi");
  assert.equal(workout.workoutSignal({ workoutFit: 80 }, 2), "İdman + piyasa");
  assert.equal(workout.workoutSignal({ workoutFit: 30 }, 2), "Piyasa ama idman zayıf");
  assert.equal(workout.workoutSignal({}, 2), "İdman yok");
});
