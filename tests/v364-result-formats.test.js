// Sonuç sekmesi, her yapıştırma biçiminde aynı gerçeği okumalı. Kaynak: TJK'nın resmî program ve sonuç CSV'leri
// (bir yerli, bir yabancı kart). Aynı sonuç dokuz biçimde yazılır; koşu no, at no, ad ve bitiriş sırası karşılaştırılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { read: fixture, session } = require('./app-harness.js');
const adapter = require('../lib/result-format-adapter');

const CARDS = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '../fixtures/results/tjk-cards.json.gz'))));
const TACK = /\s(KG|DB|SK|SKG|K|BB|KB|GO|DS|YP|GKR|GG|T|ÖG|SGKR)$/;
const raw = (text) => text.replace(/\s*\(Koşmaz\)\s*$/, '').trim();
const bare = (text) => { let name = raw(text); while (TACK.test(name)) name = name.replace(/\s\S+$/, ''); return name; };
const fold = (text) => String(text || '').toLocaleUpperCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/gi, '');

function blocks(csv) {
  const list = [];
  let race = null;
  let table = false;
  for (const line of csv.split(/\r?\n/)) {
    const head = /^(\d+)\.\s*Kosu\s*:?\s*(.*)$/.exec(line);
    if (head) { race = { no: Number(head[1]), head: head[2].split(';'), rows: [] }; list.push(race); table = false; continue; }
    if (/^At No;/.test(line)) { table = true; continue; }
    const cells = line.split(';');
    if (!/^\d+$/.test(cells[0])) table = false;
    if (table && race) race.rows.push(cells);
  }
  return list;
}

// Gerçek: at numarası programdan (isimle), bitiriş sırası sonuç dosyasından. Sonuç dosyasındaki "At No" sıradır.
function truthOf(card) {
  const program = blocks(card.program);
  return blocks(card.result).map((race) => {
    const numbers = new Map(program.find((item) => item.no === race.no).rows.map((cells) => [raw(cells[1]), Number(cells[0])]));
    return {
      no: race.no,
      time: race.head[0].match(/\d\d\.\d\d/)?.[0] || '',
      type: race.head[1],
      group: race.head[2],
      distance: race.head.find((part) => /\d+m/.test(part))?.trim().replace('m', ''),
      surface: race.head.find((part) => /^\s*(Kum|Çim|Sentetik)/.test(part))?.trim(),
      runners: race.rows.map((cells) => ({ cells, raw: raw(cells[1]), name: bare(cells[1]), number: numbers.get(raw(cells[1])), rank: /Koşmaz|Koşmadı/i.test(cells[1] + cells[12]) ? 0 : Number(cells[0]) }))
    };
  });
}

const T = '\t';
const HEAD = ['Forma', 'S', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Sahip', 'Antrenörü', 'Derece', 'Gny', 'AGF', 'St', 'Fark', 'G. Çık.', 'HP'].join(T);
const finishers = (race) => race.runners.filter((horse) => horse.rank);
const time = (horse) => horse.cells[12].replace(':', '.');
const page = (race) => [`${race.no}. Koşu ${race.time}`, `${race.type}, ${race.group}, ${race.distance} ${race.surface}`, HEAD, ...race.runners.map((horse) => {
  const { cells, rank, name, number } = horse;
  const tack = horse.raw.slice(name.length).trim();
  return ['', rank || '', `${name}(${number})${rank ? '' : '(Koşmaz)'}${tack ? ` ${tack}` : ''}`, cells[2], `${cells[3]} - ${cells[4]}`, cells[5], cells[6], cells[7], cells[8], rank ? time(horse) : 'Koşmaz', cells[13], cells[10].split('  ')[0], cells[9], cells[14] || '', '', cells[11]].join(T);
})].join('\n');
const ocr = (race) => [`${race.no}. Koşu`, ...finishers(race).map((horse) => `${horse.rank}  ${horse.number}  ${horse.name}  ${time(horse)}`)].join('\n');
const ocrTable = (race) => [`${race.no}. Koşu`, '| Sıra | No | At İsmi | Derece |', '| --- | --- | --- | --- |', ...finishers(race).map((horse) => `| ${horse.rank} | ${horse.number} | ${horse.name} | ${time(horse)} |`)].join('\n');
const ocrPage = (race) => [`${race.no}. Koşu`, 'S At İsmi Derece Gny', ...finishers(race).map((horse) => `${horse.rank} ${horse.name}(${horse.number}) ${time(horse)} ${horse.cells[13]}`)].join('\n');

function formsOf(card) {
  const races = truthOf(card);
  const top = `${card.venue}\n${card.date.split('-').reverse().join('/')} - Yarış Sonuçları\n`;
  return {
    'bütün sayfa': [top + races.map(page).join('\n'), races],
    'başlıksız sayfa': [races.map(page).join('\n'), races],
    'tek koşu': [top + page(races[2]), [races[2]]],
    'başlıksız tek koşu': [page(races[2]), [races[2]]],
    'kısmi (ilk 3 koşu)': [top + races.slice(0, 3).map(page).join('\n'), races.slice(0, 3)],
    'fotoğraf satırları': [races.map(ocr).join('\n\n'), races],
    'fotoğraf tablosu': [races.map(ocrTable).join('\n\n'), races],
    'fotoğraf sayfası': [races.map(ocrPage).join('\n\n'), races],
    'fotoğraf tek koşu': [ocr(races[1]), [races[1]]]
  };
}

for (const card of CARDS) {
  test(`${card.venue} ${card.date}: dokuz biçimde de koşu, numara, ad ve sıra eksiksiz okunur; analizle eşleşir`, async (t) => {
    const storage = new Map();
    const first = session(storage);
    await first.boot();
    await first.analyze(card.program);
    await first.evaluate('persistStateLocally()');
    first.close();
    const reader = session(new Map(storage));
    t.after(reader.close);
    await reader.boot();
    const forms = formsOf(card);
    for (const [form, [text, races]] of Object.entries(forms)) {
      const read = reader.json(`(() => { const parsed = parseRaces(${JSON.stringify(text)}, { resultContext: true }); return recoverResultRaces(Array.isArray(parsed) ? parsed : parsed.races, ${JSON.stringify(text)}).races; })()`);
      for (const race of races) {
        const found = read.find((item) => Number(item.no) === race.no);
        assert.ok(found, `${form}: ${race.no}. koşu okunamadı`);
        for (const horse of finishers(race)) {
          const row = found.horses.find((item) => Number(item.horseNumber ?? item.number) === horse.number);
          assert.ok(row, `${form}: ${race.no}. koşu #${horse.number} ${horse.name} yok`);
          assert.deepEqual([fold(row.name), Number(row.rank || row.place)], [fold(horse.name), horse.rank], `${form}: ${race.no}. koşu #${horse.number}`);
        }
      }
    }
    // Başlıksız fotoğraf metni: tarih ve hipodrom kayıtlı analizden bulunur, her koşu doğru kazananla bağlanır.
    await reader.learn(forms['fotoğraf tablosu'][0]);
    const outcomes = reader.json('state.outcomes.map((item) => ({ date: item.date, no: Number(item.raceNo), winner: Number(item.winner) }))');
    const races = truthOf(card);
    assert.equal(outcomes.length, races.length);
    for (const race of races) {
      const outcome = outcomes.find((item) => item.no === race.no);
      assert.equal(outcome.date, card.date);
      assert.ok(finishers(race).filter((horse) => horse.rank === 1).some((horse) => horse.number === outcome.winner), `${race.no}. koşu`);
    }
    // Sayfadaki antrenör adı da hafızaya geçer: oran defteri bu addan öğrenir.
    const full = session(new Map(storage));
    t.after(full.close);
    await full.boot();
    await full.learn(forms['bütün sayfa'][0]);
    const archive = full.json('state.raceArchive.map((row) => window.RaceMemoryFifo.unpackRow(row))');
    for (const race of races) {
      const row = archive.find((item) => Number(item.race_no) === race.no && item.race_date === card.date);
      const firsts = (runners, rankOf, numberOf) => runners.filter((horse) => rankOf(horse) === 1).map(numberOf).sort((a, b) => a - b);
      assert.deepEqual(firsts(row.results.runners, (horse) => horse.finishPosition, (horse) => horse.horseNumber), firsts(race.runners, (horse) => horse.rank, (horse) => horse.number), `${race.no}. koşu kazananları`);
      assert.ok(row.program.runners.filter((horse) => horse.trainer).length >= finishers(race).length - 1, `${race.no}. koşu antrenörleri`);
    }
  });
}

test('resmî CSV yapıştırılınca başa baş koşunun iki kazananı da hafızaya yazılır', async (t) => {
  const [card] = CARDS;
  // Kazananlar ganyan satırından; satır yoksa (koşuya bahis yok) 1. sıradaki at.
  const winners = truthOf(card).map(({ no, runners }) => {
    const paid = [...card.result.slice(card.result.indexOf(`\n${no}. Kosu`)).split(/\n\d+\. Kosu/)[1].matchAll(/(?:^|, )GANYAN\((\d+)\)/gm)].map((match) => Number(match[1]));
    return paid.length ? paid : runners.filter((horse) => horse.rank === 1).map((horse) => horse.number);
  });
  assert.deepEqual(winners[1], [1, 2]);
  const app = session(new Map());
  t.after(app.close);
  await app.boot();
  await app.analyze(card.program);
  await app.learn(card.result);
  const archive = app.json('state.raceArchive.map((row) => window.RaceMemoryFifo.unpackRow(row))').filter((row) => row.race_date === card.date);
  assert.equal(archive.length, winners.length);
  for (const row of archive) {
    assert.deepEqual(row.results.runners.filter((horse) => horse.finishPosition === 1).map((horse) => horse.horseNumber).sort((a, b) => a - b), winners[row.race_no - 1].slice().sort((a, b) => a - b), `${row.race_no}. koşu`);
  }
});

const read = (text) => adapter.recover(text).races[0]?.horses.map((horse) => [horse.rank, horse.horseNumber, horse.name]);

test('"1 AT ADI(4) derece" satırında sıra ile numara dereceden ayrılır; ayrılamazsa uydurulmaz', () => {
  assert.deepEqual(read('1. Koşu\n1 ALFA(4) 1.24.71 4,25\n2 BETA(1) 1.25.10 3,10\n3 GAMA(7) Derecesiz'), [[1, 4, 'ALFA'], [2, 1, 'BETA'], [3, 7, 'GAMA']]);
  assert.equal(read('1. Koşu\n1 ALFA(2) 4y k k BABA - ANNE 57 JOKEY 1.24.71\n2 BETA(5) 3y d a BABA - ANNE 56 JOKEY 1.25.10'), undefined, 'program satırındaki en iyi derece iki atta rastlantı olabilir');
  assert.deepEqual(read('1. Koşu\n4 ALFA(1) 1.24.71 4,25\n1 BETA(2) 1.25.10 3,10'), [[1, 4, 'ALFA'], [2, 1, 'BETA']], 'baştaki sayı at numarasıysa');
  assert.equal(read('1. Koşu\n1 ALFA(2) - 4,25\n2 BETA(1) - 3,10'), undefined, 'derece ve başlık yoksa okunmamış sayılır');
});

test('sayıyla başlayan at adı "sıra + numara" sanılmaz', () => {
  const horses = read('1. Koşu\nSıra At No At Adı\n1  3  12 MANY MORE  1.24.71\n2  5  BETA  1.25.10') || [];
  assert.deepEqual(horses.map((horse) => horse.slice(0, 2)), [[1, 3], [2, 5]]);
  assert.ok(!(read('1. Koşu\n12 MANY MORE\n2 BETA') || []).some((horse) => horse[0] === 1 && horse[1] === 2));
});

// Koşulmamış koşuya sonuç uydurulmaz: program satırındaki "%64(1)" AGF sırası, "(4)" kapı, "1.45.78" en iyi derecedir.
test('koşulmamış program Sonuç kutusuna yapıştırılırsa hiçbir kazanan yazılmaz', async () => {
  for (const file of ['bursa-2026-12-14-excerpt.txt', 'cranbourne-2026-12-18-real.txt', 'turfway-park-2026-12-18-tjk-copy.txt', 'penn-national-2026-12-18-tjk-copy.txt', 'tjk-all-select-v302.txt', 'izmir-2026-12-27-tjk-program.csv', 'antalya-2026-12-18-r5.txt']) {
    const text = fixture(`fixtures/${file}`);
    assert.deepEqual(adapter.recover(text).races, [], `${file}: kurtarıcı sonuç üretmez`);
    const app = session(new Map());
    await app.boot();
    await app.analyze(text);
    await app.learn(text);
    assert.deepEqual(app.snapshot().outcomes, [], file);
    assert.deepEqual(app.json('state.raceArchive.filter((row) => row.r.some((runner) => Number(runner[2]) === 1)).map((row) => row.n)'), [], `${file}: at veritabanı`);
    app.close();
  }
});

test('yarış günü sürerken yapıştırılan sayfada yalnız biten koşunun sonucu yazılır', async () => {
  const text = fixture('fixtures/valparaiso-2026-12-23-real.txt');
  const app = session(new Map());
  await app.boot();
  await app.analyze(text);
  await app.learn(text);
  const winners = app.json('state.raceArchive.filter((row) => row.r.some((runner) => Number(runner[2]) === 1)).map((row) => [row.n, row.r.find((runner) => Number(runner[2]) === 1)[1]])');
  assert.deepEqual(winners, [[1, 'STAR RATE (CHI)']]);
  app.close();
});
