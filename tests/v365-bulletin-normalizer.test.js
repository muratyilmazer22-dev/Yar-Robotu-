// v365 — AKILLI AYRIŞTIRICI ROBOT (lib/bulletin-normalizer.js): çekirdek parser'dan önce çalışan katman.
// Doğru cevap, bozulmamış kartın çekirdek okumasıdır: robot bozuk kopyada ya aynı değeri bulur ya boş bırakır;
// farklı bir değer (yanlış sütun, uydurma) hiçbir bozulma türünde kabul edilmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { read, session } = require('./app-harness.js');
const robot = require('../lib/bulletin-normalizer');
const smart = require('../lib/smart-paste');
const omni = require('../lib/omni-paste-parser');
const workout = require('../lib/workout-bulletin');
const guard = require('../lib/parser-guard');
const coupon = require('../lib/coupon-optimizer');
const parser = require('../parser');

const parse = (text) => parser.parseRacesDetailed(guard.mergeAgfContinuationLines(text));
const run = (text) => robot.normalize(text, { parse });
// Uygulamadaki sıra: robot → idman ayırıcı → çekirdek.
const program = (text) => { const part = omni.analyze(text).programText; return workout.splitWorkout(part).bulletin.trim() || part; };
const app = (text) => parse(program(text));

// ------------------------------------------------ gerçek program satırlarından TJK web kopyası düzeninde kart
const WEB = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF';
function webCard(file) {
  const out = [];
  let count = 0;
  for (const line of read(file).split(/\r?\n/)) {
    const heading = line.match(/^(\d+)\. Kosu :\s+(?:[^;]*?\s)?(\d{2}\.\d{2});(.*)$/);
    if (heading) {
      const parts = heading[3].split(';').map((part) => part.trim()).filter(Boolean);
      count = 0;
      out.push(`${heading[1]}. Koşu ${heading[2]} ${parts.slice(0, 2).join(' , ')}, ${parts.find((part) => /^\d{4}m$/.test(part)).replace('m', '')} ${parts.find((part) => /^(Kum|Çim|Sentetik)$/.test(part))}`, WEB);
      continue;
    }
    const cells = line.split(';');
    if (!/^\d{1,2}$/.test(cells[0]) || cells.length < 15 || !out.length) continue;
    count += 1;
    const [no, name, age, sire, dam, weight, jockey, owner, trainer, st, agf, hp, form, kgs, s20, best] = cells.map((cell) => cell.trim());
    const digits = form.replace(/[^\d]/g, '');
    out.push([no, name, age, `${sire}- ${dam}`, weight, jockey, owner, trainer, st.replace(/ - /, ''), hp, digits, kgs, s20, (best || '').replace(':', '.'), `${2 + count},${count % 10}5`, agf].join('\t'));
  }
  return out.join('\n');
}
const CARDS = ['2026-12-02-istanbul', '2026-12-17-antalya'].map((name) => webCard(`fixtures/days/${name}.csv`));
const isRow = (line) => /^\d+\t/.test(line);
const isTable = (line) => isRow(line) || /^N\t/.test(line);
const sections = (text) => text.split(/\n(?=\d+\. Koşu)/).map((part) => part.split('\n'));

const FIELDS = ['horseNumber', 'name', 'age', 'origin', 'weight', 'jockey', 'owner', 'trainer', 'programStartNumber', 'handicapPoints', 'form', 'daysSinceLastRace', 's20', 'bestTime', 'odds', 'agf'];
const isEmpty = (value) => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
function compare(truth, read_) {
  const result = { same: 0, blank: 0, wrong: [], lost: [] };
  for (const race of truth.races) {
    const twin = read_.races.find((item) => item.no === race.no);
    for (const horse of race.horses) {
      const got = twin?.horses.find((item) => item.name === horse.name);
      if (!got) { result.lost.push(`${race.no}/${horse.name}`); continue; }
      for (const field of FIELDS) {
        if (JSON.stringify(got[field]) === JSON.stringify(horse[field])) result.same += 1;
        else if (isEmpty(got[field])) result.blank += 1;
        else result.wrong.push(`${race.no}/${horse.name} ${field}: ${JSON.stringify(horse[field])} → ${JSON.stringify(got[field])}`);
      }
    }
  }
  return result;
}

function random(seed) {
  let state = seed;
  return (limit) => { state = (state * 1103515245 + 12345) & 0x7fffffff; return Math.floor((state / 0x7fffffff) * limit); };
}
const pick = (list, next) => list[next(list.length)];
const tabs = (line) => [...line.matchAll(/\t/g)].map((match) => match.index).slice(2);
const cellsWhere = (cells, test_) => cells.map((cell, index) => index).filter((index) => index > 1 && index < cells.length - 1 && test_(cells[index], index, cells));

// Satır bozulmaları: her dört attan biri bozulur.
const ROW = {
  'hücre içinde satır sonu': (line, next) => {
    const cells = line.split('\t');
    const at = pick([3, 5, 6, 7].filter((index) => cells[index].includes(' ')), next);
    if (at === undefined) return line;
    cells[at] = cells[at].replace(' ', '\n ');
    return cells.join('\t');
  },
  'sekme yerine satır sonu': (line, next) => { const at = pick(tabs(line), next); return `${line.slice(0, at)}\n${line.slice(at + 1)}`; },
  'iki hücre birleşti': (line, next) => { const cells = line.split('\t'); const at = pick(cellsWhere(cells, (cell, index) => cell && cells[index + 1]), next); cells.splice(at, 2, `${cells[at]} ${cells[at + 1]}`); return cells.join('\t'); },
  'boş hücre düştü': (line, next) => { const cells = line.split('\t'); const at = pick(cellsWhere(cells, (cell) => !cell), next); if (at !== undefined) cells.splice(at, 1); return cells.join('\t'); },
  'dolu hücre düştü': (line, next) => { const cells = line.split('\t'); cells.splice(4 + next(cells.length - 6), 1); return cells.join('\t'); },
  'tanınmayan hücre ve kayma': (line, next) => { const cells = line.split('\t'); cells[8 + next(7)] = pick(['???', '12,105', '#YOK'], next); cells.splice(2 + next(3), 0, ''); return cells.join('\t'); },
  'fazladan boş hücre': (line, next) => { const cells = line.split('\t'); cells.splice(1 + next(cells.length - 2), 0, ''); return cells.join('\t'); },
  'hücreler alt alta': (line) => line.split('\t').join('\n'),
  'sekme yerine çok boşluk': (line) => line.split('\t').filter(Boolean).join('   ')
};
const halves = (part, build) => {
  const at = part.findIndex((line) => /^N\t/.test(line));
  return build(part.slice(0, at), part.slice(at).filter(isTable).map((line) => line.split('\t')));
};
const left = (rows) => rows.map((cells) => cells.slice(0, 8).join('\t'));
const right = (rows) => rows.map((cells) => [cells[0], cells[1], ...cells.slice(8)].join('\t'));
// Boş kalmasına izin verilen pay (binde): bilgi kopyadan düştüyse ya da sınır belirsizse alan boş bırakılır.
const BLANK = { 'dolu hücre düştü': 60, 'tanınmayan hücre ve kayma': 30, 'sekme yerine çok boşluk': 30 };
// Kart bozulmaları: kopyanın tamamı başka düzendedir.
const CARD = {
  'sağ ve sol yarı ayrı tablo': (text) => sections(text).map((part) => halves(part, (head, rows) => [...head, ...left(rows), '', ...right(rows)].join('\n'))).join('\n'),
  'sağ yarılar kartın sonunda': (text) => {
    const parts = sections(text);
    return [...parts.map((part) => halves(part, (head, rows) => [...head, ...left(rows)].join('\n'))), ...parts.map((part) => halves(part, (head, rows) => [head[0], ...right(rows)].join('\n')))].join('\n\n');
  },
  'koşu iki parça': (text) => sections(text).map((part) => halves(part, (head, rows) => {
    const lines = rows.map((cells) => cells.join('\t'));
    const middle = Math.ceil(lines.length / 2);
    return [...head, ...lines.slice(0, middle), '', head[0], lines[0], ...lines.slice(middle)].join('\n');
  })).join('\n'),
  'üç koşu iki kez': (text) => `${text}\n\n${sections(text).slice(1, 4).map((part) => part.join('\n')).join('\n')}`,
  'virgüllü CSV': (text) => text.split('\n').map((line) => (isTable(line) ? line.split('\t').map((cell) => (cell.includes(',') ? `"${cell}"` : cell)).join(',') : line)).join('\n'),
  'dikey çizgili tablo': (text) => text.split('\n').map((line) => (isTable(line) ? `| ${line.split('\t').join(' | ')} |` : line)).join('\n'),
  'bütün tablo alt alta': (text) => text.split('\n').map((line) => (isTable(line) ? line.split('\t').join('\n') : line)).join('\n'),
  'menü ve reklam satırları': (text) => {
    const next = random(9);
    const junk = ['Koşu Bilgisi', 'REKLAM', 'Ana Sayfa | English | Site Haritası', 'Detay', '', 'Tahminleri göster', 'Canlı İzle'];
    return text.split('\n').flatMap((line) => (next(4) === 0 ? [pick(junk, next), line] : [line])).join('\n');
  },
  'sütun başlığı kopyada yok': (text) => text.split('\n').filter((line) => !/^N\t/.test(line)).join('\n')
};

test('kaynak kart çekirdekte uyarısız okunur; robot sağlam metnin tek baytını değiştirmez', () => {
  for (const card of CARDS) {
    const truth = parse(card);
    assert.deepEqual(truth.warnings, []);
    assert.ok(truth.races.length >= 7);
    const result = run(card);
    assert.equal(result.text, card);
    assert.equal(result.report.changed, false);
    assert.match(robot.summary(result.report), /^\d+ satır okundu, düzeltme gerekmedi$/);
  }
});

for (const [name, damage] of Object.entries(ROW)) {
  test(`bozuk satır: ${name}: yanlış hücre yok, kayıp at yok`, () => {
    CARDS.forEach((card, index) => {
      const truth = parse(card);
      const next = random(77 + index);
      const bad = card.split('\n').map((line) => (isRow(line) && next(4) === 0 ? damage(line, next) : line)).join('\n');
      assert.notEqual(bad, card);
      const result = run(bad);
      const read_ = app(result.text);
      const score = compare(truth, read_);
      assert.deepEqual(score.wrong, []);
      assert.deepEqual(score.lost, []);
      assert.deepEqual(read_.warnings, []);
      assert.ok(score.blank * 1000 <= (BLANK[name] || 10) * score.same, `boş bırakılan ${score.blank} / ${score.same}`);
    });
  });
}

for (const [name, damage] of Object.entries(CARD)) {
  test(`bozuk kart: ${name}: bütün koşular aynı okunur`, () => {
    for (const card of CARDS) {
      const truth = parse(card);
      const result = run(damage(card));
      const read_ = app(result.text);
      const score = compare(truth, read_);
      assert.deepEqual(score.wrong, []);
      assert.deepEqual(score.lost, []);
      assert.deepEqual(read_.warnings, []);
      assert.deepEqual(read_.races.map((race) => race.no).sort((a, b) => a - b), truth.races.map((race) => race.no));
      assert.equal(score.blank, 0);
      assert.deepEqual(read_.races.map((race) => race.status), read_.races.map(() => 'scheduled'), '"Canlı İzle" düğmesi koşuyu sürüyor göstermez');
    }
  });
}

test('temiz çıktı yeniden yapıştırılınca aynı kart okunur ve ikinci düzeltme istemez', () => {
  for (const damage of [CARD['sağ ve sol yarı ayrı tablo'], CARD['bütün tablo alt alta'], CARD['menü ve reklam satırları']]) {
    const first = run(damage(CARDS[0]));
    const clean = first.clean();
    const again = run(clean);
    assert.equal(again.report.changed, false);
    assert.deepEqual(app(clean).races, app(first.text).races);
  }
});

// ------------------------------------------------ kullanıcının kutusunda görülen hatalar
test('"okunabilir at satırı bulunamadı": başlıkla tablo arasına giren site menüsü koşuyu düşürmez', () => {
  const bad = CARDS[0].replace(/^(2\. Koşu .*)$/m, '$1\nAna Sayfa | English | Site Haritası\nKoşu Bilgisi\n\nTahminleri göster\n');
  const result = run(bad);
  assert.deepEqual(app(result.text).races.map((race) => race.horses.length), parse(CARDS[0]).races.map((race) => race.horses.length));
  assert.deepEqual(app(result.text).warnings, []);
});

test('"hücre sayısı tablo başlığıyla uyuşmuyor": boş hücresi düşen satır yerine oturur, kart durmaz', () => {
  const lines = CARDS[0].split('\n');
  const at = lines.findIndex((line) => isRow(line) && line.split('\t').indexOf('') === 13);
  const bad = lines.map((line, index) => (index === at ? line.split('\t').filter((_, cell) => cell !== 13).join('\t') : line)).join('\n');
  assert.match(parse(bad).warnings.join(' '), /uyuşmayan at satırı/, 'çekirdek tek başına bu kartı durdurur');
  const result = run(bad);
  assert.deepEqual(app(result.text).warnings, []);
  assert.deepEqual(app(result.text).races.map((race) => race.horses), parse(CARDS[0]).races.map((race) => race.horses));
  assert.match(robot.summary(result.report), /satır hizalandı, 1 sütun kayması onarıldı/);
  assert.match(result.report.details.join(), /^\d+\. koşu: #\d+ .+ satırı sütunlarına oturtuldu/);
});

test('sahibin adı satır sonuyla bölününce çekirdek uyarısız yanlış okur; robot satırı birleştirir', () => {
  const line = CARDS[0].split('\n').find((item) => isRow(item) && item.split('\t')[6].includes(' '));
  const owner = line.split('\t')[6];
  const bad = CARDS[0].replace(line, line.replace(owner, owner.replace(' ', '\n')));
  const truth = parse(CARDS[0]);
  assert.ok(compare(truth, parse(bad)).wrong.length > 0);
  const result = run(bad);
  assert.deepEqual(app(result.text).races.map((race) => race.horses), truth.races.map((race) => race.horses));
  assert.equal(result.report.wraps + result.report.shifts, 1);
});

test('okunamayan hücre uydurulmaz: hangi sütunun eksik olduğu belli değilse alan boş kalır', () => {
  const row = '1\tALFA YILDIZ\t4y a a\tBABA- ANNE\t58\tA.KAYA\tALİ VELİ\tV.USTA\t3\t61\t123456\t14\t17\t1.31.20\t3,50\t%60(1)';
  const other = '2\tBETA RÜZGAR\t4y a a\tBABA- ANNE\t57\tB.KAYA\tCAN DERE\tY.USTA\t4\t58\t654321\t21\t12\t1.32.10\t4,50\t%40(2)';
  // St, KGS, s20 ve HP birbirine benzeyen sayılardır; ikisi düşünce kalan sayıların yeri kanıtlanamaz.
  const cells = row.split('\t');
  const bad = ['1. Koşu 14.00 ŞARTLI 3 , 4 ve Yukarı Araplar, 1400 Kum', WEB, cells.filter((_, index) => index !== 8 && index !== 11).join('\t'), other].join('\n');
  const horse = app(run(bad).text).races[0].horses.find((item) => item.horseNumber === 1);
  const truth = parse(['1. Koşu 14.00 ŞARTLI 3 , 4 ve Yukarı Araplar, 1400 Kum', WEB, row, other].join('\n')).races[0].horses[0];
  for (const field of FIELDS) assert.ok(isEmpty(horse[field]) || JSON.stringify(horse[field]) === JSON.stringify(truth[field]), `${field}: ${horse[field]}`);
  assert.equal(horse.bestTime, truth.bestTime);
  assert.equal(horse.agf, 60);
});

test('at tablosu hiç olmayan ve yarım kalan koşu kartı kilitlemez; ikisi de söylenir', () => {
  const parts = sections(CARDS[0]);
  const missing = run(parts.map((part, index) => (index === 2 ? [part[0]] : part)).map((part) => part.join('\n')).join('\n'));
  assert.deepEqual(robot.absentRaces(missing.report), [3]);
  assert.deepEqual(app(missing.text).warnings, []);
  assert.equal(app(missing.text).races.length, parts.length - 1);
  assert.match(robot.notices(missing.report).join(), /^3\. koşunun at tablosu bültende yok\. Diğer koşular analiz edilir/);

  const half = run(parts.map((part, index) => (index === 3 ? part.slice(0, 4) : part)).map((part) => part.join('\n')).join('\n'));
  assert.deepEqual(robot.absentRaces(half.report), [4]);
  assert.match(robot.notices(half.report).join(), /4\. koşu yarım okunmuş/);
  assert.deepEqual(app(half.text).races.map((race) => race.no), parts.map((_, index) => index + 1).filter((no) => no !== 4));
});

test('numarası olmayan parça idman tablosundaki at adlarından kendi koşusuna bağlanır', () => {
  const parts = sections(CARDS[0]);
  const names = parts[4].filter(isRow).map((line) => line.split('\t').slice(0, 2));
  const gallop = [parts[4][0], 'At No\tAt Adı\t1000m\t800m\t600m\t400m\tTarihi', ...names.map(([no, name]) => `${no}\t${name}\t\t0.52.00\t\t0.26.00\t30.11.2026`)];
  const card = [parts[4].slice(1), ...parts.filter((_, index) => index !== 4), gallop].map((part) => part.join('\n')).join('\n\n');
  const result = run(card);
  assert.deepEqual(result.report.renumbered.map((item) => item.no), [5]);
  const read_ = app(result.text);
  assert.deepEqual(read_.warnings, []);
  assert.equal(read_.races.find((race) => race.no === 5).horses.length, names.length);
});

test('kutuda iki yarış günü varsa robot birleştirme yapmaz; mevcut denetim durdurur', () => {
  const mixed = `02/12/2026 Çarşamba - Yarış Programı\nİstanbul\n${CARDS[0]}\n\n17/12/2026 Perşembe - Yarış Programı\nAntalya\n${CARDS[1]}`;
  const result = run(mixed);
  assert.equal(result.text, mixed);
  assert.equal(result.report.mixed, true);
});

test('altılı başlangıcı koşunun kendi menüsünden okunur; başlıksız kalan idman menüsü yeni altılı uydurmaz', () => {
  const parts = sections(CARDS[0]);
  const menu = (no) => [...(no === 1 ? ["1. 6'LI GANYAN Bu koşudan başlar"] : []), ...(no === 3 ? ["2. 6'LI GANYAN Bu koşudan başlar"] : []), `${no}. ÇİFTE Bu koşudan başlar`, 'GANYAN', 'İKİLİ', 'PLASE'];
  const programs = parts.map((part, index) => [...part, ...menu(index + 1)]);
  const helper = (index) => [parts[index][0], 'At No\tAt Adı\t1000m\t800m\t600m\t400m\tTarihi', ...parts[index].filter(isRow).map((line) => `${line.split('\t').slice(0, 2).join('\t')}\t\t0.52.00\t\t0.26.00\t30.11.2026`), ...menu(index + 1)];
  // 2. koşunun programı yok, yalnız idman tablosu var.
  const card = [...programs.filter((_, index) => index !== 1), ...parts.map((_, index) => helper(index))].map((part) => part.join('\n')).join('\n');
  const result = run(card);
  assert.deepEqual(robot.absentRaces(result.report), [2]);
  const races = parts.map((_, index) => ({ no: index + 1, horses: [] }));
  assert.deepEqual(coupon.getPoolPlan(races, result.pools).map((pool) => pool.start), [1, 3]);
});

// ------------------------------------------------ parça parça yapıştırma
test('parçalar kutuda yan yana kalır, robot birleştirir; güncel kopya eskisinin yerine geçer', () => {
  const race = sections(CARDS[0])[0];
  const truth = parse(race.join('\n'));
  const paste = (...list) => list.reduce((box, text) => smart.accumulate(box, text, null, { fragments: true }).text, '');
  const [head, labels, ...rows] = race;
  const middle = Math.ceil(rows.length / 2);
  const inTwo = paste([head, labels, ...rows.slice(0, middle)].join('\n'), [head, labels, ...rows.slice(middle)].join('\n'));
  const bySide = paste(...halves(race, (top, cells) => [[...top, ...left(cells)].join('\n'), [...top, ...right(cells)].join('\n')]));
  for (const box of [inTwo, bySide]) {
    const read_ = app(run(box).text);
    assert.deepEqual(read_.warnings, []);
    assert.deepEqual(compare(truth, read_).wrong, []);
    assert.deepEqual(compare(truth, read_).lost, []);
  }
  // Oranı değişmiş tam kopya: eski fiyat kalmaz.
  const fresh = race.join('\n').replace(/\t(\d+),(\d+)\t%/g, '\t9,$2\t%');
  const updated = smart.accumulate(race.join('\n'), fresh, null, { fragments: true });
  assert.equal(updated.action, 'updated');
  assert.equal(updated.text, fresh);
  // Bir at çekilip satırı silinmişse eski kopyadaki satır geri gelmez.
  const scratched = [head, labels, ...rows.slice(0, 2), ...rows.slice(3)].join('\n').replace(/\t(\d+),(\d+)\t%/g, '\t9,$2\t%');
  assert.equal(smart.accumulate(race.join('\n'), scratched, null, { fragments: true }).text, scratched);
  // Aynı numaralı ama atları farklı koşu başka karttır.
  const stranger = sections(CARDS[1])[0].join('\n');
  assert.equal(smart.accumulate(race.join('\n'), stranger, null, { fragments: true }).conflict?.reason, 'race');
});

// ------------------------------------------------ gerçek uygulama
test('uygulama: bozuk kart sağlam kartla aynı kuponu verir, robot ne yaptığını yazar', async (t) => {
  const card = `İstanbul\n02/12/2026 Çarşamba - Yarış Programı\n${CARDS[0]}`;
  const line = card.split('\n').find((item) => isRow(item) && item.split('\t')[6].includes(' '));
  const owner = line.split('\t')[6];
  const bad = CARD['menü ve reklam satırları'](card.replace(line, line.replace(owner, owner.replace(' ', '\n'))));
  const outcome = [];
  for (const text of [card, bad]) {
    const page = session(new Map());
    t.after(() => page.close());
    await page.boot();
    await page.analyze(text);
    page.evaluate('updateBulletinStatusStrip()');
    outcome.push({
      ranks: page.json('lastAnalysis.map((race) => [race.no, race.horses.map((horse) => [horse.name, horse.score])])'),
      coupon: page.byId('kurguCoupons').innerHTML,
      robot: page.byId('ayristiriciDurum').innerHTML,
      panel: page.byId('ayristiriciRobot').hidden,
      clean: page.evaluate('cleanBulletinText()'),
      report: page.byId('dogrulamaRaporuAlani').innerHTML
    });
  }
  const [good, fixed] = outcome;
  assert.ok(good.ranks.length >= 6 && good.ranks.every(([, horses]) => horses.length >= 4));
  assert.deepEqual(fixed.ranks, good.ranks);
  assert.equal(fixed.coupon, good.coupon);
  assert.match(fixed.robot, /Akıllı Ayrıştırıcı Robot:<\/strong> \d+ satır hizalandı/);
  assert.match(fixed.report, /Akıllı Ayrıştırıcı Robot: \d+ satır hizalandı/);
  assert.match(good.robot, /düzeltme gerekmedi/);
  assert.equal(fixed.panel, false);
  assert.deepEqual(parse(fixed.clean).warnings, []);
  assert.deepEqual(compare(parse(card), parse(fixed.clean)).wrong, []);
});

test('uygulama: at tablosu olmayan koşu analizi durdurmaz, o koşudan geçen altılı kurulmaz', async (t) => {
  const parts = sections(CARDS[0]).map((part, index) => (index === 2 ? [part[0]] : part).join('\n'));
  const page = session(new Map());
  t.after(() => page.close());
  await page.boot();
  await page.analyze(`İstanbul\n02/12/2026 Çarşamba - Yarış Programı\n${parts.join('\n')}`);
  assert.equal(page.json('lastAnalysis.length'), parts.length - 1);
  const report = page.byId('dogrulamaRaporuAlani').innerHTML;
  assert.match(report, /3\. koşunun at tablosu bültende yok/);
  assert.doesNotMatch(report, /koşu bültende yok; bu koşudan/, 'aynı uyarı iki kez yazılmaz');
  const plan = page.json('couponContext().poolPlan');
  assert.ok(plan.length > 0);
  assert.ok(plan.every((pool) => !pool.adjustedFrom), 'altılı başka koşulara kaydırılmaz');
  const coupons = page.byId('kurguCoupons').innerHTML;
  // 6. koşunun başlığı bile yoksa onu robot değil veri sağlığı denetimi söyler; o uyarı gizlenmez.
  await page.analyze(`İstanbul\n02/12/2026 Çarşamba - Yarış Programı\n${parts.filter((_, index) => index !== 5).join('\n')}`);
  assert.match(page.byId('dogrulamaRaporuAlani').innerHTML, /6\. koşu(nun at tablosu| bültende yok)|3\. ve 6\. koşu bültende yok/);
  for (const pool of plan.filter((item) => item.start <= 3)) assert.doesNotMatch(coupons, new RegExp(`Ayak - Koşu ${pool.start} `));
});

test('robot kapalıyken ya da hata verince metin olduğu gibi çekirdeğe gider', async (t) => {
  const page = session(new Map());
  t.after(() => page.close());
  await page.boot();
  const bad = ROW['hücreler alt alta'](CARDS[0].split('\n')[2]);
  const text = CARDS[0].replace(CARDS[0].split('\n')[2], bad);
  page.byId('kutu').value = text;
  const bulletin = () => page.evaluate('(omniSplitCache = { source: null, result: null }, omniSplitFor(document.getElementById("kutu").value).bulletin)');
  const on = bulletin();
  page.evaluate('RaceFeatureFlags.setFlag("bulletinNormalizer", false)');
  const off = bulletin();
  page.evaluate('RaceFeatureFlags.setFlag("bulletinNormalizer", true); RaceBulletinNormalizer.normalize = () => { throw new Error("deneme"); }');
  assert.equal(bulletin(), off);
  assert.notEqual(on, off);
  assert.equal(off, workout.splitWorkout(omni.analyze(text).programText).bulletin.trim());
});

test('depodaki bütün gerçek kartlar: robot sağlam kartı değiştirmez, hiçbir kart eskisinden az at okumaz', () => {
  const root = path.join(__dirname, '..', 'fixtures');
  const files = [...fs.readdirSync(root).filter((name) => /\.(txt|csv)$/.test(name) && !/sonuc/.test(name)), ...fs.readdirSync(path.join(root, 'days')).map((name) => `days/${name}`)];
  assert.ok(files.length >= 20);
  for (const file of files) {
    const text = read(`fixtures/${file}`);
    const before = parse(text);
    const result = run(text);
    // Arizona alıntısında 2. koşunun tek atı vardır (AGF %4): yarım koşu olarak ayrılır.
    if (file.startsWith('zia-park')) { assert.deepEqual(robot.absentRaces(result.report), [2]); continue; }
    if (!before.warnings.length) assert.equal(result.text, text, file);
    const horses = (read_) => read_.races.reduce((sum, race) => sum + race.horses.length, 0);
    assert.ok(horses(parse(result.text)) >= horses(before), file);
  }
});

test('katman bağlıdır: betik sırası, çevrimdışı liste, bayrak ve kilitli çekirdek', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('/lib/bulletin-normalizer.js') > html.indexOf('/parser.js'));
  assert.ok(html.indexOf('/lib/bulletin-normalizer.js') < html.indexOf('/script.js'));
  assert.match(read('service-worker.js'), /"\.\/lib\/bulletin-normalizer\.js"/);
  assert.equal(require('../lib/feature-flags').DEFAULTS.bulletinNormalizer, true);
  for (const id of ['ayristiriciRobot', 'ayristiriciDurum', 'ayristiriciUyari', 'ayristiriciListe', 'temizCikti', 'temizCiktiKopyala']) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(read('parser.js') + read('scoring.js'), /BulletinNormalizer|bulletin-normalizer/);
});
