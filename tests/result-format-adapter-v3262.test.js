const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const adapter = require("../lib/result-format-adapter.js");

const root = path.join(__dirname, "..");

test("v326.2 başlıksız, çoklu boşluklu TJK satırlarında sıra ve at numarasını okur", () => {
  const result = adapter.recover([
    "1   4   AT İSMİ   58   JOKEY",
    "2   7   KARA AT   56   JOKEY2",
    "3   2   ÇİÇEK   54   JOKEY3"
  ].join("\n"));
  assert.equal(result.stats.races, 1);
  assert.deepEqual(result.races[0].horses.map((horse) => [horse.rank, horse.horseNumber, horse.name]), [
    [1, 4, "AT İSMİ"],
    [2, 7, "KARA AT"],
    [3, 2, "ÇİÇEK"]
  ]);
});

test("v326.2 nokta-tire ve pipe biçimlerini, derece/oran kaymasına rağmen okur", () => {
  const result = adapter.recover([
    "1. 5 - ŞİMŞEK",
    "2. 6 - GÜNEŞ",
    "1 | 9 | DENİZ | 1.24.56 | 3.40",
    "2 | 3 | YILDIZ | 1.25.10 | 5.20"
  ].join("\n"));
  assert.equal(result.stats.races, 2);
  assert.deepEqual(result.races[0].horses.map((horse) => [horse.rank, horse.horseNumber, horse.name]), [
    [1, 5, "ŞİMŞEK"],
    [2, 6, "GÜNEŞ"]
  ]);
  assert.deepEqual(result.races[1].horses.map((horse) => [horse.rank, horse.horseNumber, horse.name]), [
    [1, 9, "DENİZ"],
    [2, 3, "YILDIZ"]
  ]);
});

test("v326.2 1.KOŞU, 1. Ayak ve saat+mesafe başlıklarını blok olarak ayırır", () => {
  const result = adapter.recover([
    "1.KOŞU 14:30 1400m Kum",
    "1 4 AT BİR",
    "2 7 AT İKİ",
    "1. Ayak 15:00 1200m Çim",
    "1 5 AT ÜÇ",
    "2 8 AT DÖRT",
    "14:30 1000m Sentetik",
    "1 9 AT BEŞ",
    "2 3 AT ALTI"
  ].join("\n"));
  assert.equal(result.stats.races, 3);
  assert.deepEqual(result.races.map((race) => race.no), [1, 1, 3]);
  assert.deepEqual(result.races.map((race) => race.raceNoInferred), [false, false, true]);
});

test("v326.2 Türkçe karakter normalizasyonu ile bültendeki at numarasını bağlar", () => {
  const result = adapter.recover("1 4 SIMSEK\n2 6 CICEK", {
    programRaces: [{
      no: 1,
      horses: [
        { number: 4, name: "ŞİMŞEK" },
        { number: 6, name: "ÇİÇEK" }
      ]
    }]
  });
  assert.equal(result.races[0].programRaceMatched, true);
  assert.deepEqual(result.races[0].horses.map((horse) => [horse.name, horse.horseNumber, horse.programMatch]), [
    ["SIMSEK", 4, true],
    ["CICEK", 6, true]
  ]);
});

test("v326.2 sıra yazmayan veya 1. sırası olmayan satırı uydurmadan reddeder", () => {
  const noRank = adapter.recover("AT İSMİ 58 JOKEY\nKARA AT 56 JOKEY2");
  assert.equal(noRank.races.length, 0);
  assert.equal(noRank.stats.unread, 2);
  assert.match(noRank.unread[0].reason, /bitiriş sırası okunamadı/);

  const noWinner = adapter.recover("2 4 AT İSMİ\n3 7 KARA AT");
  assert.equal(noWinner.races.length, 0);
  assert.match(noWinner.unread[0].reason, /1\. sıra bulunamadı/);
});

test("v326.2 yalnız bekleyen ham sonuç kayıtlarını seçer", () => {
  const records = adapter.pendingResultRecords([
    { id: "a", kind: "result", status: "saved", matchingStatus: "awaiting_prediction_match", text: "x" },
    { id: "b", kind: "result", status: "saved", matchingStatus: "context_archive_only", text: "x" },
    { id: "c", kind: "program", status: "saved", matchingStatus: "awaiting_parse", text: "x" },
    { id: "d", kind: "result", status: "saved", matchingStatus: "awaiting_parse", text: "  " }
  ]);
  assert.deepEqual(records.map((record) => record.id), ["a"]);
});

test("v326.2 adaptör index, service worker ve script.js içinde kablolanmıştır", () => {
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const script = fs.readFileSync(path.join(root, "script.js"), "utf8");
  const sw = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");
  assert.ok(index.indexOf('/lib/result-format-adapter.js') < index.indexOf('/script.js'));
  assert.match(index, /id="retryPendingResultsBtn"/);
  assert.match(script, /function recoverResultRaces/);
  assert.match(script, /function retryPendingResults/);
  assert.match(script, /pendingResultRecords/);
  assert.match(script, /const adapter = window\.RaceResultFormatAdapter;[\s\S]{0,800}adapter\.recover/);
  assert.match(sw, /\.\/lib\/result-format-adapter\.js/);
});
