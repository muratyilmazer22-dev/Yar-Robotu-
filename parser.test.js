const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRaces, parseRacesDetailed, parseRaceConditions, parseBulletinMetadata, parseBulletinVenues } = require('./parser');
const { auditCouponPool } = require('./lib/bulletin-quality');
const { getPoolStarts, getPoolPlan } = require('./lib/coupon-optimizer');
const { selectionUnits } = require('./lib/ekuri');

test('extracts weather and surface-change notes from the bulletin text', () => {
  const conditions = parseRaceConditions('Hava Durumu: Parçalı Bulutlu\nPist Durumu: Islak\nPist Değişikliği: Çim yerine sentetik pistte koşulacaktır');
  assert.deepEqual(conditions, { weather: 'parcali bulutlu', trackCondition: 'islak', surfaceChange: 'cim yerine sentetik pistte kosulacaktir' });
});

test('extracts the race date and hipodrome from the bulletin header and attaches them to every race', () => {
  const bulletin = [
    'TJK Günlük Yarış Programı',
    'İstanbul 29.11.2026 Pazar',
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24',
    '2. Koşu 14:30 Handikap 1600 Çim',
    'At İsmi\tAGF',
    'AK AT (1)\t%10'
  ].join('\n');
  const metadata = parseBulletinMetadata(bulletin);
  const races = parseRaces(bulletin);

  assert.deepEqual(metadata, { date: '2026-11-29', city: 'İstanbul', country: 'Türkiye', countryCode: 'TR', venueConfig: '' });
  assert.deepEqual(races.map(({ date, city }) => ({ date, city })), [
    { date: '2026-11-29', city: 'İstanbul' },
    { date: '2026-11-29', city: 'İstanbul' }
  ]);
});

test('reads Turkish month-name dates and normalizes copied whitespace', () => {
  const bulletin = [
    'Antalya Hipodromu',
    '29 Kasım 2026 Pazar',
    '1.\u00a0Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24'
  ].join('\n');

  assert.deepEqual(parseBulletinMetadata(bulletin), { date: '2026-11-29', city: 'Antalya', country: 'Türkiye', countryCode: 'TR', venueConfig: '' });
  assert.equal(parseRaces(bulletin)[0].horses[0].name, 'KIR AT');
});

test('recognizes a known Turkish city in compact TJK bulletin headers', () => {
  const metadata = parseBulletinMetadata('TJK Günlük Yarış Programı · İzmir · 30.11.2026\n1. Koşu 14:00 Maiden 1400 Kum');
  assert.equal(metadata.city, 'İzmir');
  assert.equal(metadata.country, 'Türkiye');
  assert.equal(metadata.date, '2026-11-30');
});

test('recognizes Turkish venues provided in city and race-place header fields', () => {
  for (const venueHeader of ['Şehir: Bursa', 'Yarış Yeri: Bursa Osmangazi']) {
    const metadata = parseBulletinMetadata(`${venueHeader}\n30.11.2026\n1. Koşu 14:00 Maiden 1400 Kum`);
    assert.deepEqual(metadata, { date: '2026-11-30', city: 'Bursa', country: 'Türkiye', countryCode: 'TR', venueConfig: '' });
  }
});

test('does not accept impossible bulletin dates', () => {
  assert.deepEqual(parseBulletinMetadata('İzmir Yarış Programı\n31.02.2026\n1. Koşu 14:00'), { date: null, city: 'İzmir', country: 'Türkiye', countryCode: 'TR', venueConfig: '' });
});

test('prefers an explicitly selected Turkish racecourse over foreign navigation venues', () => {
  const bulletin = [
    'Yarış Yeri: İzmir',
    '03/12/2026 Perşembe - Yarış Programı',
    'İzmir (7. Y.G.)',
    'Antalya (7. Y.G.)',
    'Karma',
    'Chantilly Fransa (YD 2)',
    'Southwell Birleşik Krallık (YD 3)',
    '1. Koşu 03.00 Handikap 1400 Kum',
    'At No\tAt İsmi',
    '1\tKIR AT'
  ].join('\n');

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-12-03', city: 'İzmir', country: 'Türkiye', countryCode: 'TR', venueConfig: ''
  });
});

test('does not label a multi-venue domestic card as the first listed Turkish track', () => {
  const bulletin = [
    '05/12/2026 Cumartesi - Yarış Programı',
    'Adana (8. Y.G.)',
    'İstanbul (6. Y.G.)',
    'Karma',
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tAGF',
    '1\tKIR AT\t%24'
  ].join('\n');

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-12-05', city: '', country: '', countryCode: '', venueConfig: ''
  });
});

test('does not label a Turkish card with foreign navigation venues as a foreign track from a Sentetik surface', () => {
  // Reproduces the 09.12.2026 Karma card: the header lists Turkish tracks plus Turfway Park,
  // the races run on Kum/Sentetik and the prize is written with the compact "t" (TL) suffix.
  // Sentetik (Tapeta) is shared by Turkish tracks, so the surface hint must not promote Turfway.
  const bulletin = [
    '09/12/2026 Çarşamba - Yarış Programı',
    'İstanbul (7. Y.G.)',
    'Şanlıurfa (6. Y.G.)',
    'Karma',
    'Turfway Park ABD (YD 9)',
    'Mountaineer ABD (YD 10)',
    '1. Koşu 14.30 Maiden , 2 Yaşlı İngilizler, 57 kg, 1400 Kum',
    'Ikramiye:',
    '1.)545.000 t2.)218.000 t3.)109.000 t4.)54.500 t5.)27.250 t',
    '2. Koşu 15.00 ŞARTLI 4 , 2 Yaşlı İngilizler, 57 kg, 1500 Sentetik',
    'Ikramiye:',
    '1.)490.000 t2.)196.000 t3.)98.000 t4.)49.000 t',
    'At No\tAt İsmi\tAGF',
    '1\tKIR AT\t%24'
  ].join('\n');

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-12-09', city: '', country: '', countryCode: '', venueConfig: ''
  });
});

test('infers Turfway Park from a Tapeta race card with dollar prizes among TJK navigation venues', () => {
  const bulletin = [
    '05/12/2026 Cumartesi - Yarış Programı',
    'Adana (8. Y.G.)',
    'İstanbul (6. Y.G.)',
    'Karma',
    'Gulfstream Park ABD (YD 6)',
    'Turfway Park ABD (YD 9)',
    '1. Koşu 01.55 Maiden , 2 Yaşlı İngilizler, kg, 1600 Tapeta',
    'Ikramiye:',
    '1.)30.240 $2.)9.600 $3.)4.800 $',
    'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tGny\tAGF\tİdm',
    '3\tHONOR AND COURAGE (USA)\t2y a e\tHONOR CODE (USA) - HOGANS HOLIDAY (THE FACTOR (USA))\t51,5\tBRODY MARTINEZ\tSOUTHWEST RACING STA\tGENARO GARCIA\t3\t53\t00252\t36\t\t2.50\t%32(1)\t',
    '8\tPSALM ONE EIGHTEEN (USA)(Koşmaz) \t2y a e\tOLYMPIAD - CRY HALLELUJAH (STREET CRY (IRE))\t54\tALBIN JIMENEZ\tBREEZE EASY LLC AND\tCORIE ANDERSON\t8\t64\t485\t16\t\t-\t%36(8)\t'
  ].join('\n');

  const metadata = parseBulletinMetadata(bulletin);
  const [race] = parseRaces(bulletin);

  assert.deepEqual(metadata, {
    date: '2026-12-05', city: 'Turfway Park', country: 'ABD', countryCode: 'US', venueConfig: ''
  });
  assert.equal(race.city, 'Turfway Park');
  assert.equal(race.countryCode, 'US');
  assert.equal(race.title, 'Maiden');
  const honor = race.horses.find((horse) => horse.horseNumber === 3);
  assert.equal(honor.name, 'HONOR AND COURAGE (USA)');
  assert.equal(honor.jockey, 'BRODY MARTINEZ');
  assert.equal(honor.trainer, 'GENARO GARCIA');
  assert.equal(honor.weight, 51.5);
  assert.equal(honor.handicapPoints, 53);
  assert.equal(honor.daysSinceLastRace, 36);
  assert.equal(honor.agf, 32);
  assert.equal(honor.odds, 2.5);
  assert.equal(honor.sire, 'HONOR CODE (USA)');
  assert.equal(honor.dam, 'HOGANS HOLIDAY');
  assert.equal(honor.damSire, 'THE FACTOR (USA)');
  assert.equal(honor.scratched, false);
  const psalm = race.horses.find((horse) => horse.horseNumber === 8);
  assert.equal(psalm.name, 'PSALM ONE EIGHTEEN (USA)');
  assert.equal(psalm.scratched, true);
  assert.equal(psalm.agf, 36);
  assert.equal(psalm.sire, 'OLYMPIAD');
  assert.equal(psalm.dam, 'CRY HALLELUJAH');
  assert.equal(psalm.damSire, 'STREET CRY (IRE)');
});

test('infers a foreign venue from a Turkish "İkramiye:" prize block among TJK navigation venues', () => {
  const bulletin = [
    '06/12/2026 Pazar - Yarış Programı',
    'Adana (8. Y.G.)',
    'İstanbul (6. Y.G.)',
    'Karma',
    'Gulfstream Park ABD (YD 6)',
    '1. Koşu 01.55 Maiden , 2 Yaşlı İngilizler, kg, 1600 Kum',
    'İkramiye:',
    '1.)30.240 $2.)9.600 $3.)4.800 $',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet',
    '3\tHONOR AND COURAGE (USA)\t2y a e\tHONOR CODE - HOGANS\t51,5'
  ].join('\n');

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-12-06', city: 'Gulfstream Park', country: 'ABD', countryCode: 'US', venueConfig: ''
  });
});

test('reads Turkish uppercase header labels such as HİPODROM and ÜLKE', () => {
  const bulletin = [
    'HİPODROM: İZMİR',
    'ÜLKE: TÜRKİYE',
    '06.12.2026',
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi',
    '1\tKIR AT'
  ].join('\n');

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-12-06', city: 'İzmir', country: 'Türkiye', countryCode: 'TR', venueConfig: ''
  });
});

test('keeps a dam country suffix when the origin has no dam sire', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden 1600 Tapeta',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tGny\tAGF\tİdm',
    '1\tCOUNTRY DAM (USA)\t2y a e\tSIRE (USA) - DAM (GB)\t54\tJOCKEY\tOWNER\tTRAINER\t1\t50\t123\t20\t\t3.00\t%5(1)\t'
  ].join('\n'));

  assert.equal(race.horses[0].dam, 'DAM (GB)');
  assert.equal(race.horses[0].damSire, '');
});

test('merges a second AGF line into the AGF column', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden 1600 Tapeta',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tGny\tAGF\tİdm',
    '1\tBELTANDSUSPENDERS (USA)\t2y d d\tMIND CONTROL - OCEAN SIZE (MACLEAN\'S MUSIC)\t54,5\tGUILLERMO RODRIGUEZ\tTEAM ADAMS RACING LL\tRACHEL SELLS\t1\t47\t3167\t26\t\t999.99\t%4(8)\t',
    '%5(8)'
  ].join('\n'));

  assert.deepEqual(race.horses[0].agfValues, [4, 5]);
  assert.equal(race.horses[0].agf, 5);
  assert.equal(race.horses[0].agfPrevious, 4);
});

test('cleans concatenated race title words from TJK HTML text', () => {
  const [race] = parseRaces([
    '2. Koşu 02.25 MAIDEN SATIŞ KOŞUSUMaiden , 3 ve Yukarı İngilizler, kg, 1600 Tapeta',
    'At No\tAt İsmi',
    '1\tKIR AT'
  ].join('\n'));

  assert.equal(race.title, 'MAIDEN SATIŞ KOŞUSU Maiden');
  assert.equal(race.raceType, 'MAIDEN SATIŞ KOŞUSU Maiden');
});

test('applies a separate ekuri note to the listed runners', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden 1600 Tapeta',
    'At No\tAt İsmi\tAGF',
    '7\tUNLIMITED (USA)\t%7(3)',
    '10\tQUINTILLION (USA)\t%4(3)',
    '[(7)UNLIMITED (USA),(10)QUINTILLION (USA)] eküridir.'
  ].join('\n'));

  assert.equal(race.horses[0].couplingGroup, race.horses[1].couplingGroup);
  assert.ok(race.horses[0].couplingGroup);
  const units = selectionUnits(race.horses.map((horse) => ({ ...horse, number: horse.horseNumber, score: 1, modelShare: 0.5 })));
  assert.equal(units.length, 1);
  assert.equal(units[0].isCoupled, true);
});

test('keeps two bracketed ekuri pairs as separate selection units', () => {
  const [race] = parseRaces([
    '1. Koşu 14:30 Maiden 1400 Kum',
    'N\tAt İsmi\tAGF',
    '4\tBRILLIANTMAN\t%10(4)',
    '5\tGRAND COMMANDER\t%4(3)',
    '8\tSKY JACK\t%1(4)',
    '11\tQUEEN RHAPSODY\t%12(3)',
    '[(4)BRILLIANTMAN,(8)SKY JACK],[(5)GRAND COMMANDER,(11)QUEEN RHAPSODY] eküridir.'
  ].join('\n'));

  const group = (no) => race.horses.find((horse) => Number(horse.horseNumber) === no).couplingGroup;
  assert.equal(group(4), group(8));
  assert.equal(group(5), group(11));
  assert.notEqual(group(4), group(5));
  const units = selectionUnits(race.horses.map((horse) => ({ ...horse, number: horse.horseNumber, score: 1, modelShare: 0.25 })));
  assert.equal(units.length, 2, 'each bracketed pair is its own betting entry');
  assert.ok(units.every((unit) => unit.isCoupled && unit.members.length === 2));
});

test('lists Turkish and foreign venues so the correct race card can be selected', () => {
  const bulletin = [
    '05/12/2026 Cumartesi - Yarış Programı',
    'Adana (8. Y.G.)',
    'İstanbul (6. Y.G.)',
    'Karma',
    'Toowoomba Avustralya',
    'Chantilly Fransa',
    'Newcastle Birleşik Krallık',
    'Gulfstream Park ABD',
    '1. Koşu 15.00 Şartlı 1300 Kum'
  ].join('\n');

  assert.deepEqual(parseBulletinVenues(bulletin), [
    { city: 'Adana', country: 'Türkiye', countryCode: 'TR' },
    { city: 'İstanbul', country: 'Türkiye', countryCode: 'TR' },
    { city: 'Toowoomba', country: 'Avustralya', countryCode: 'AU' },
    { city: 'Chantilly', country: 'Fransa', countryCode: 'FR' },
    { city: 'Newcastle', country: 'Birleşik Krallık', countryCode: 'GB' },
    { city: 'Gulfstream Park', country: 'ABD', countryCode: 'US' }
  ]);
});

test('recognizes major French racecourses and their country', () => {
  for (const [venue, city] of [
    ['Vincennes', 'Vincennes'],
    ['ParisLongchamp', 'ParisLongchamp'],
    ['Saint-Cloud', 'Saint-Cloud'],
    ['Cagnes-sur-Mer', 'Cagnes-sur-Mer'],
    ['Deauville', 'Deauville'],
    ['Pau', 'Pau']
  ]) {
    const metadata = parseBulletinMetadata(`${venue} Fransa\n05.12.2026\n1. Koşu 14:00 Maiden 1400 Çim`);
    assert.equal(metadata.city, city, venue);
    assert.equal(metadata.country, 'Fransa', venue);
    assert.equal(metadata.countryCode, 'FR', venue);
  }
});

test('reports a malformed runner row and an empty race instead of silently omitting them', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tYaş\tOrijin',
    '\tKIR AT\t3y a d\tTOROK - ANOTHER / LUXOR',
    '2. Koşu 14:30 Maiden 1400 Kum',
    'At No\tAt İsmi',
    '1\tAK AT'
  ].join('\n');

  const parsed = parseRacesDetailed(bulletin);

  assert.deepEqual(parsed.races.map((race) => race.no), [2]);
  assert.ok(parsed.warnings.some((warning) => warning.includes('1. koşu başlığı bulundu')));
  assert.ok(parsed.warnings.some((warning) => warning.includes('1. koşuda en az bir at satırı okunamadı')));
});

test('attaches bulletin conditions to every parsed race', () => {
  const [race] = parseRaces('Hava: Yağmurlu\nPist Zemini: Ağır\n1. Koşu 14:00 Maiden 1400 Kum\nAt İsmi\tHP\nKIR AT (1)\t60');
  assert.equal(race.weather, 'yagmurlu');
  assert.equal(race.trackCondition, 'agir');
});

test('leaves missing distance unknown instead of assuming 1400 meters', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden',
    'At İsmi\tAGF\tGNY',
    'KIR AT (1)\t24\t2,40'
  ].join('\n'));
  assert.equal(race.distance, null);
  assert.equal(race.horses[0].agf, 24);
});

test('parses tabular race bulletins by their column headers', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tHP\tAGF\tGNY\tForm\tOrijin',
    'KIR AT (1)\t72\t%24\t2,40\t112321\tTOROK - ANOTHER / LUXOR',
    'AK AT (2)\t55\t%10\t5,20\t223451\tMENDIP - EXAMPLE / KAIZBERT'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.equal(race.no, 1);
  assert.equal(race.distance, 1400);
  assert.equal(race.surface, 'Kum');
  assert.equal(race.horses.length, 2);
  assert.equal(race.horses[0].horseNumber, 1);
  assert.equal(race.horses[0].handicapPoints, 72);
  assert.equal(race.horses[0].agf, 24);
  assert.equal(race.horses[0].odds, 2.4);
  assert.equal(race.horses[0].form, '112321');
  assert.equal(race.horses[0].sire, 'TOROK');
  assert.equal(race.horses[0].dam, 'ANOTHER');
  assert.equal(race.horses[0].damSire, 'LUXOR');
  assert.equal(race.horses[0].rank, 0);
});

test('splits compacted race headings and ignores navigation, prize and betting text around a normal bulletin', () => {
  const bulletin = [
    'Ana Sayfa | English | Site Haritası | Bize Ulaşın',
    'TJK Günlük Bilgiler Raporlar Sorgulama İstatistikler Bahis Yap',
    'PDF Program | Özet PDF Program | CSV Program Resmi Program',
    '1. Koşu 14.302. Koşu 15.00',
    'İzmir',
    '1. Koşu 14.30 Maiden/DHÖW/Dişi, 3 Yaşlı Araplar, 1400 Kum',
    'İkramiye: 1.)545.000 TL',
    'At İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tHP\tSon 6 Y.\tGny\tAGF',
    'YİĞİT NUR KG SK\t3y k d\tSERDÜMEN- ALYÜZ / NEVZATBEY\t60\tM.M.BİLGİN\t33\t326327\t-\t',
    'DEMİRİN KILICI DB SKG SK\t3y a d\tDİLİRAN- FATOŞUM / HABERBATUR\t57\tA.KÜRÜNDÜK\t13\t809595\t-\t',
    'GANYAN İKİLİ SIRALI İKİLİ SABİT GANYAN',
    'KURUMSAL Kanunlar ve Yönetmelikler'
  ].join('\n');

  const races = parseRaces(bulletin);

  assert.deepEqual(races.map((race) => race.no), [1]);
  assert.equal(races[0].status, 'scheduled');
  assert.deepEqual(races[0].horses.map((horse) => horse.name), ['YİĞİT NUR', 'DEMİRİN KILICI']);
  assert.equal(races[0].horses[0].sire, 'SERDÜMEN');
  assert.equal(races[0].horses[0].dam, 'ALYÜZ');
  assert.equal(races[0].horses[0].damSire, 'NEVZATBEY');
  assert.deepEqual(parseRacesDetailed(bulletin).warnings, []);
});

test('splits every compacted race heading even when a time is omitted', () => {
  const bulletin = [
    '1. Koşu 14.30 Maiden 1200 Kum 2. Koşu Handikap 1400 Çim',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24',
    'AK AT (2)\t%10',
    '3. Koşu 16:00 Şartlı 1500 Sentetik',
    'At İsmi\tAGF',
    'YEL AT (1)\t%18'
  ].join('\n');

  const races = parseRaces(bulletin);

  assert.deepEqual(races.map((race) => race.no), [2, 3]);
  assert.deepEqual(races.map((race) => race.horses.length), [2, 1]);
});

test('parses KGS as days since the horse last raced and leaves missing values unknown', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tKGS\tHP',
    '1\tKIR AT\t28\t72',
    '2\tAK AT\t—\t55'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.equal(race.horses[0].daysSinceLastRace, 28);
  assert.equal(race.horses[1].daysSinceLastRace, null);
});

test('uses a compact At header as the horse name instead of the AGF column', () => {
  const bulletin = [
    '4. Koşu 13:30 Handikap 17 2100 Kum',
    'At No\tAt\tAGF\tGNY',
    '8\tKARA AT\t%5\t3,20',
    '7\tAK RÜZGAR\t%8\t4,10'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => ({ number: horse.horseNumber, name: horse.name, agf: horse.agf })), [
    { number: 8, name: 'KARA AT', agf: 5 },
    { number: 7, name: 'AK RÜZGAR', agf: 8 }
  ]);
});

test('reads the official compact N column as the horse number', () => {
  const bulletin = [
    '1. Koşu 13:30 Handikap 17 2100 Kum',
    'N\tAt İsmi\tSıra\tDerece',
    '1\tMY CHAKRA (10) KG DB SK\t1\t1.23.45',
    '2\tAK RÜZGAR (3) KG\t2\t1.24.10'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [1, 'MY CHAKRA', 1],
    [2, 'AK RÜZGAR', 2]
  ]);
});

test('keeps the N program number for foreign meetings when parentheticals cover only active runners', () => {
  const bulletin = [
    '05/12/2026 Cumartesi - Yarış Programı',
    'Toowoomba Avustralya (YD 1)',
    '3. Koşu 12.38 Handikap , 3 ve Yukarı İngilizler, 1300 Çim',
    'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tGny\tAGF\tİdm',
    '1\tCOPPER STAR (AUS)(4)\t4y d g\tNORTH PACIFIC (AUS) - KIBIRA (FR)\t57\tJ\tO\tT\t4\t55\t322325\t21\t\t5,75\t%21(2)\t',
    '2\tKNOWITALL FRANK (AUS) (Koşmaz)\t6y k g\tTOP ECHELON (AUS) - CHILLI BEACH (AUS)\t57\tJ\tO\tT\t5\t55\t328048\t27\t\t\t%0(12)\t',
    '3\tRUMBLE TOWN (AUS)(1)\t4y d g\tMICROPHONE (AUS) - RUMBLE DOLL (AUS)\t58,5\tJ\tO\tT\t14\t55\t564662\t21\t\t6,40\t%17(3)\t',
    '4\tEINSTAG (AUS)(3)\t4y d g\tENCRYPTION (AUS) - SOLO ARTIST (AUS)\t59,5\tJ\tO\tT\t10\t54\t263271\t14\t\t5,15\t%21(1)\t',
    '5\tMISTER MIGHTY (AUS)(2)\t4y d g\tINVADER (AUS) - MIGHTIER (AUS)\t59,5\tJ\tO\tT\t11\t54\t403406\t21\t\t10,95\t%6(6)\t'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.scratched]), [
    [1, 'COPPER STAR (AUS)', false],
    [2, 'KNOWITALL FRANK (AUS)', true],
    [3, 'RUMBLE TOWN (AUS)', false],
    [4, 'EINSTAG (AUS)', false],
    [5, 'MISTER MIGHTY (AUS)', false]
  ]);
  assert.equal(new Set(race.horses.map((horse) => horse.horseNumber)).size, 5);
});

test('keeps N numbers for a foreign race card copied without its venue header', () => {
  const bulletin = [
    '3. Koşu 12.38 Handikap , 3 ve Yukarı İngilizler, 1300 Çim',
    'Ikramiye:',
    '1.)8.875 $',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet',
    '1\tCOPPER STAR (AUS)(4)\t4y d g\tNORTH PACIFIC (AUS) - KIBIRA (FR)\t57',
    '2\tKNOWITALL FRANK (AUS) (Koşmaz)\t6y k g\tTOP ECHELON (AUS) - CHILLI BEACH (AUS)\t57',
    '3\tRUMBLE TOWN (AUS)(1)\t4y d g\tMICROPHONE (AUS) - RUMBLE DOLL (AUS)\t58,5'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => horse.horseNumber), [1, 2, 3]);
});

test('reads a second AGF value printed on the next line without a trailing İdm cell', () => {
  const [race] = parseRaces([
    '3. Koşu 12.38 Handikap 1300 Çim',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tGny\tAGF\tİdm',
    '1\tCOPPER STAR (AUS)(9)\t4y d g\tNORTH PACIFIC (AUS) - KIBIRA (FR)\t57\tJ\tO\tT\t4\t55\t322325\t21\t\t5,75\t%21(2)',
    '%24(1)\t'
  ].join('\n'));

  assert.deepEqual(race.horses[0].agfValues, [21, 24]);
  assert.equal(race.horses[0].agf, 24);
  assert.equal(race.horses[0].agfPrevious, 21);
});

test('ignores the compact race-navigation summary line', () => {
  const races = parseRaces([
    '1. Koşu 09.452. Koşu 11.403. Koşu 12.38Tüm Koşular',
    '1. Koşu 09.45 Maiden 1000 Çim',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet',
    '1\tPOWER WITNESS (AUS)(1)\t2y d g\tPOWER (GB) - MORTAL WITNESS (AUS)\t58'
  ].join('\n'));

  assert.deepEqual(races.map((race) => [race.no, race.horses.length]), [[1, 1]]);
});

test('keeps the program horse number separate from the starting stall', () => {
  const bulletin = [
    '1. Koşu 13:30 Handikap 17 2100 Kum',
    'At İsmi\tSt\tHP\tAGF\tGNY\tForm\tOrijin',
    '1 - STEEL STRONG\t2\t80\t%34.93\t1.95\t2111\tTOROK - EXAMPLE / LUXOR',
    '2 - RICO PASHA\t3\t79\t%10.35\t5.50\t7343\tMENDIP - EXAMPLE / KAIZBERT'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => ({ number: horse.horseNumber, no: horse.no, name: horse.name, stall: horse.programStartNumber })), [
    { number: 1, no: 1, name: 'STEEL STRONG', stall: 2 },
    { number: 2, no: 2, name: 'RICO PASHA', stall: 3 }
  ]);
});

test('reads explicit eküri group codes from the bulletin', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tEküri\tAGF',
    '1\tKIR AT\tA\t%24',
    '2\tAK AT\tA\t%10',
    '3\tYEL AT\tB\t%8'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => horse.couplingGroup), ['A', 'A', 'B']);
});

test('parses two plain-text eküri runners as one selection unit alongside other horses', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    "1 No'lu X Atı eküri",
    "2 No'lu C Atı eküri",
    '3 No\'lu B Atı',
    '4 No\'lu Z Atı'
  ].join('\n');

  const [race] = parseRaces(bulletin);
  const units = selectionUnits(race.horses.map((horse, index) => ({
    number: horse.horseNumber,
    name: horse.name,
    couplingGroup: horse.couplingGroup,
    modelShare: [0.22, 0.18, 0.34, 0.26][index],
    score: [70, 65, 80, 76][index]
  })));

  assert.deepEqual(race.horses.map((horse) => horse.horseNumber), [1, 2, 3, 4]);
  assert.equal(race.horses[0].name, 'X');
  assert.equal(race.horses[1].name, 'C');
  assert.equal(units.length, 3);
  const coupled = units.find((unit) => unit.isCoupled);
  assert.equal(coupled.members.length, 2);
  assert.deepEqual(coupled.members.map((horse) => horse.number), [1, 2]);
});

test('does not invent a common eküri group when more than two unspecified runners are marked', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden 1400 Kum',
    "1 No'lu X Atı eküri",
    "2 No'lu C Atı eküri",
    "3 No'lu B Atı eküri"
  ].join('\n'));

  assert.deepEqual(race.horses.map((horse) => horse.couplingGroup), ['', '', '']);
});

test('does not substitute starting stall for an unknown horse number', () => {
  const bulletin = [
    '1. Koşu 13:30 Handikap 17 2100 Kum',
    'At İsmi\tSt\tHP',
    'STEEL STRONG\t2\t80'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.equal(race.horses[0].horseNumber, null);
  assert.equal(race.horses[0].no, null);
  assert.equal(race.horses[0].programStartNumber, 2);
});

test('reads finishing positions from result-table headers', () => {
  const results = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tSıra\tDerece',
    'KIR AT (1)\t1\t1.23.45',
    'AK AT (2)\t2\t1.24.10'
  ].join('\n');

  const [race] = parseRaces(results);

  assert.deepEqual(race.horses.map((horse) => horse.rank), [1, 2]);
});

test('does not use a horse number as a finish position when result rank is absent', () => {
  const results = [
    '3. Koşu 15:30 Maiden',
    'N\tAt İsmi',
    '9\tBY NALÇAKAN',
    '3\tDJUMBO'
  ].join('\n');
  const [race] = parseRaces(results);
  assert.deepEqual(race.horses.map((horse) => horse.rank), [0, 0]);
});

test('does not mistake parenthesized program numbers for finishing positions', () => {
  const program = [
    '1. Koşu 15:00 Şartlı 2 1400 Kum',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF',
    '1\tKÜÇÜK HASO (1) KG DB SK\t3y k e\tAKARÇAY - HANIMZEYNO / HABERBATUR\t56\tE.AKPINAR\t1\t38\t655008\t8\t13\t1.50.56\t3,30\t%4',
    '3\tBAŞ YARGIÇ (2) K DB GKR\t3y a e\tGÜMBÜRGÜMBÜR - ŞIPSEVDİ / HABERBATUR\t57\tH.ŞİMŞEK\t4\t27\t073453\t7\t17\t1.39.20\t1,35\t%20'
  ].join('\n');

  const [race] = parseRaces(program);

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [1, 'KÜÇÜK HASO', 0],
    [3, 'BAŞ YARGIÇ', 0]
  ]);
});

test('keeps the N program number and the parenthetical as a separate field', () => {
  const bulletin = [
    '4. Koşu 19.00 ŞARTLI 5/DHÖ 2100 Sentetik',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF',
    '1\tERSANŞAH (2) KG DB SK\t5y k a\tTAMERİNOĞLU- GIRL / MONARCH AH\t58,5\tE.AKPINAR\t1\t96\t444332\t15\t17\t2.25.31\t7,00\t%14(4) %12(4)',
    '2\tEFLAH (1) KG DB\t5y a a\tÖZGÜNHAN- SEPYA / SEZGİNBEY\t59,5\tH.KARATAŞ\t5\t94\t599721\t13\t20\t2.22.20\t1,95\t%34(1) %37(1)',
    '3\tTUMBULKARAÜZÜM KG K (Koşmaz)\t5y k a\tKARAÜZÜM- TUMBUL FUNDA / DEHA\t59,5\tA.KURŞUN\t9\t86\t363248\t14\t15\t\t-\t%0(9)'
  ].join('\n');

  const [race] = parseRaces(bulletin);
  const eflah = race.horses.find((horse) => horse.name === 'EFLAH');

  assert.equal(eflah.horseNumber, 2);
  assert.equal(eflah.bulletinRowNumber, 2);
  assert.equal(eflah.parentheticalHorseNumber, 1);
  assert.equal(eflah.programStartNumber, 5);
  assert.equal(eflah.rank, 0);
  assert.equal(race.status, 'scheduled');
  assert.equal(eflah.agf, 37);
  assert.equal(eflah.agfPrevious, 34);
  assert.deepEqual(eflah.agfValues, [34, 37]);
});

test('keeps the N program number when the parenthetical is a start or finish position', () => {
  const [race] = parseRaces([
    '4. Koşu 19.30 Handikap 1400 Sentetik',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF',
    '1\tCEBELTUNA (4)\t4y a a\tAYABAKAN- CEBELKIZ / ŞÖVALYE\t60\tY.GÖKÇE\t1\t74\t338787\t14\t13\t\t7,85\t%7(4)',
    '3\tHARESE (12)\t4y k a\tTAYKUT- RENGARENK / KIRIMHAN\t58,5\tR.KETME\t12\t71\t000411\t9\t20\t1.33.90\t3,85\t%19(2)',
    '12\tGELİLEO (1)\t4y a a\tGELİBOLU- JAZİL / İZBATUR\t51\tA.KAÇMAZ\t4\t49\t066162\t7\t18\t1.32.75\t1,60\t%39(1)'
  ].join('\n'));

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.parentheticalHorseNumber]), [
    [1, 'CEBELTUNA', 4],
    [3, 'HARESE', 12],
    [12, 'GELİLEO', 1]
  ]);
});

test('recognizes explicit completed and in-progress race labels independently', () => {
  const races = parseRaces([
    '1. Koşu 14:00 Sonuçlu',
    'N\tAt İsmi',
    '2\tEFLAH (1)',
    '1\tERSANSHAH (2)',
    '2. Koşu 14:30 Canlı',
    'N\tAt İsmi',
    '1\tAK AT (2)',
    '2\tKIR AT (1)'
  ].join('\n'));

  assert.deepEqual(races.map((race) => race.status), ['finished', 'in-progress']);
  assert.deepEqual(races[0].horses.map((horse) => [horse.horseNumber, horse.rank]), [[null, 1], [null, 2]]);
  assert.deepEqual(races[1].horses.map((horse) => [horse.horseNumber, horse.rank]), [[1, 0], [2, 0]]);
});

test('parses Turkish and English decimal separators in weight, odds, and AGF columns', () => {
  const races = parseRaces([
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tSıklet\tGny\tAGF',
    '1\tTÜRK ONDALIK\t55,5\t9,80\t%12,5',
    '2\tENGLISH DECIMAL\t56.5\t10.25\t%13.5'
  ].join('\n'));

  assert.deepEqual(races[0].horses.map((horse) => [horse.name, horse.weight, horse.odds, horse.agf]), [
    ['TÜRK ONDALIK', 55.5, 9.8, 12.5],
    ['ENGLISH DECIMAL', 56.5, 10.25, 13.5]
  ]);
});

test('reads winner rank from result tables without a time column', () => {
  const results = [
    '3. Koşu 15:30 Maiden',
    'At No\tAt İsmi\tSıra',
    '9\tPEER KING\t1',
    '3\tDJUMBO\t2'
  ].join('\n');

  const [race] = parseRaces(results);

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.rank]), [[9, 1], [3, 2]]);
});

test('supports English race headings and result column names', () => {
  const results = [
    '1. Race 10:15 Selangor',
    'Horse No\tHorse Name\tPosition',
    '2\tPACIFIC SILVER\t1',
    '3\tANIKI\t2'
  ].join('\n');

  const [race] = parseRaces(results);

  assert.equal(race.no, 1);
  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.rank]), [[2, 1], [3, 2]]);
});

test('does not treat a generic one-letter S program column as finishing positions', () => {
  const program = [
    '2. Koşu 14:00 Handikap 1400 Kum',
    'At No\tAt İsmi\tS\tAGF',
    '1\tKIR AT\t1\t%24',
    '2\tAK AT\t2\t%10'
  ].join('\n');

  const [race] = parseRaces(program);

  assert.deepEqual(race.horses.map((horse) => horse.rank), [0, 0]);
});

test('recognizes an abbreviated S result column only when the table also has a result time', () => {
  const results = [
    '2. Koşu 14:00 Handikap 1400 Kum',
    'At No\tAt İsmi\tS\tDerece',
    '1\tKIR AT\t1\t1.23.45',
    '2\tAK AT\t2\t1.24.10'
  ].join('\n');

  const [race] = parseRaces(results);

  assert.deepEqual(race.horses.map((horse) => horse.rank), [1, 2]);
});

test('ignores percentage-only cells instead of treating them as unnamed runners', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At İsmi\tAGF\tHP',
    'KIR AT (1)\t%24\t72',
    '%18\t%18\t0'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name]), [[1, 'KIR AT']]);
});

test('reads the horse number when the compact N and horse-name headers are pasted together', () => {
  const bulletin = [
    '7. Koşu 21:30 Maiden 1400 Kum',
    'N At İsmi\tYaş\tSıklet',
    '1 ATAERİ KG SK\t3y d e\t62',
    '2 BESNİ KG DB\t3y a e\t61',
    '3 KÜÇÜK ŞOVALYE KG DB SK\t3y k e\t57'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name]), [
    [1, 'ATAERİ'],
    [2, 'BESNİ'],
    [3, 'KÜÇÜK ŞOVALYE']
  ]);
});

test('normalizes punctuation and Turkish aliases in horse-number headers', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No.\tAt Adı\tAGF',
    '1\tKIR AT\t%24',
    '2\tAK AT\t%10'
  ].join('\n');

  const [race] = parseRaces(bulletin);

  assert.deepEqual(race.horses.map((horse) => horse.horseNumber), [1, 2]);
});

test('creates the first and the last-six second pool when a full bulletin has no official second-pool marker', () => {
  const bulletin = Array.from({ length: 7 }, (_, index) => [
    `${index + 1}. Koşu 14:00 Maiden 1400 Kum`,
    'N°\tAt İsmi\tAGF',
    '1\tKIR AT\t%24',
    '2\tAK AT\t%10'
  ].join('\n')).join('\n');
  const races = parseRaces(bulletin);
  const starts = getPoolStarts(races, bulletin);

  assert.deepEqual(starts, [1, 2]);
  assert.deepEqual(starts.map((start) => auditCouponPool(races.filter((race) => race.no >= start && race.no < start + 6)).ok), [true, true]);
});

test('separates completed first-pool results from a marked open second pool without treating EFLAH (1) as a result', () => {
  const bulletin = Array.from({ length: 12 }, (_, index) => {
    const raceNo = index + 1;
    if (raceNo <= 6) {
      return [
        `${raceNo}. Koşu 14:00 Sonuçlu`,
        ...(raceNo === 1 ? ["6'lı Ganyan Bu koşudan başlar"] : []),
        'At İsmi\tSıra\tDerece',
        'EFLAH (1)\t1\t1.23.45',
        'KIR AT (2)\t2\t1.24.00'
      ].join('\n');
    }
    return [
      `${raceNo}. Koşu 14:00 Şartlı 1 1400 Kum`,
      ...(raceNo === 7 ? ["6'lı Ganyan Bu koşudan başlar"] : []),
      'At İsmi\tAGF',
      'EFLAH (1)\t%25',
      'KIR AT (2)\t%12'
    ].join('\n');
  }).join('\n');
  const races = parseRaces(bulletin).map((race) => ({
    ...race,
    finished: race.status === 'finished',
    inProgress: race.status === 'in-progress'
  }));
  const starts = getPoolStarts(races, bulletin);
  const pools = starts.map((start) => races.filter((race) => race.no >= start && race.no < start + 6));
  const secondWinnerEntry = races.find((race) => race.no === 7).horses[0];

  assert.deepEqual(starts, [1, 7]);
  assert.deepEqual(pools.map((pool) => auditCouponPool(pool).code || 'open'), ['finished-race', 'open']);
  assert.equal(secondWinnerEntry.horseNumber, 1);
  assert.equal(secondWinnerEntry.rank, 0);
  assert.equal(races.find((race) => race.no === 7).finished, false);
});

test('parses explicit hash-prefixed horse numbers in the second six-leg pool', () => {
  const bulletin = Array.from({ length: 8 }, (_, index) => [
    `${index + 1}. Koşu 14:00 Maiden 1400 Kum`,
    ...(index === 0 || index === 2 ? ["6'lı Ganyan Bu koşudan başlar"] : []),
    'At İsmi\tAGF',
    `#${index + 1} AT ${index + 1}\t%24`
  ].join('\n')).join('\n');
  const races = parseRaces(bulletin);
  const starts = getPoolStarts(races, bulletin);
  const pools = starts.map((start) => races.filter((race) => race.no >= start && race.no < start + 6));

  assert.deepEqual(starts, [1, 3]);
  assert.deepEqual(races.find((race) => race.no === 8).horses.map((horse) => [horse.horseNumber, horse.name]), [[8, 'AT 8']]);
  assert.deepEqual(pools.map((pool) => auditCouponPool(pool).ok), [true, true]);
});

test('builds both overlapping six-leg pools when the final race rows are pasted as plain text', () => {
  const bulletin = Array.from({ length: 8 }, (_, index) => {
    const raceNo = index + 1;
    const heading = `${raceNo}. Koşu 14:00 Maiden 1400 Kum`;
    const marker = raceNo === 1 || raceNo === 3 ? "6'LI GANYAN Bu koşudan başlar" : '';
    if (raceNo === 8) {
      return [heading, marker, 'N At İsmi Yaş Orijin Sıklet Jokey',
        '1 CID CAMPEADOR (USA) 2y a e LIAM\'S MAP 54,5 PACO LOPEZ',
        '9 FIGHT AND PRAY (USA) 2y d e EPICENTER 54,5 DIEGO HERRERA'].filter(Boolean).join('\n');
    }
    return [heading, marker, 'At No\tAt İsmi\tYaş', `1\tBİRİNCİ AT ${raceNo}\t3y d e`, `2\tİKİNCİ AT ${raceNo}\t3y a e`].filter(Boolean).join('\n');
  }).join('\n');
  const races = parseRaces(bulletin);
  const starts = getPoolStarts(races, bulletin);
  const pools = starts.map((start) => races.filter((race) => race.no >= start && race.no < start + 6));

  assert.deepEqual(starts, [1, 3]);
  assert.deepEqual(races.find((race) => race.no === 8).horses.map((horse) => [horse.horseNumber, horse.name]), [
    [1, 'CID CAMPEADOR (USA)'],
    [9, 'FIGHT AND PRAY (USA)']
  ]);
  assert.deepEqual(pools.map((pool) => auditCouponPool(pool).ok), [true, true]);
});

test('falls back to a clear parenthesized horse number when the number cell is blank', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden 1400 Kum',
    'No.\tAt İsmi\tAGF',
    '\tKIR AT (7) KG\t%24'
  ].join('\n'));

  assert.equal(race.horses[0].horseNumber, 7);
});

test('parses TJK plain-text race rows and keeps program numbers separate from equipment labels', () => {
  const bulletin = [
    '2. Koşu 15.00Maiden/Dişi , 2 Yaşlı İngilizler, 57 kg, 1300 Kum',
    'N At İsmi Yaş Orijin Sıklet Jokey',
    '1 SUFERING KG DB SK 2y a d GÜNGÖR BABA- GÖLCÜK FIRTINASI / YOUNG PRINCE 59 M.AKYAVUZ',
    '2 CAN BALAM SK 2y d d HAKEEM (USA)- GLIVANA / UNACCOUNTED FOR (USA) 57 E.ÇİZİK',
    '4. GURURLAN KG SK 2y d d RHYTHM DIVINE- PRIZE FOR / UNACCOUNTED FOR (USA) 57 H.ÇİZİK',
    '10 VEKOMA LIGHT SK YP 2y d d VEKOMA (USA)- DELIGHTFUL (USA) / BERNARDINI (USA) 57 V.ABİŞ',
    '3. Koşu 15.30ŞARTLI 3/DHÖW , 4 ve Yukarı Araplar, 2000 Sentetik',
    'N At İsmi Yaş Orijin Sıklet Jokey',
    '1 İSKİT ALP KG K 5y a a SEMEND- KÜÇÜK SELİN / SIH TAHA 57,5 M.T.COŞKUN AP',
    '6 ÇELİKOVİÇ DB SK 5y d a ŞAMİLBEY- SULH / KAIZBERT (RU) 57,5 E.ÇİZİK'
  ].join('\n');

  const races = parseRaces(bulletin);

  assert.deepEqual(races.map((race) => race.no), [2, 3]);
  assert.deepEqual(races[0].horses.map((horse) => [horse.horseNumber, horse.name]), [
    [1, 'SUFERING'],
    [2, 'CAN BALAM'],
    [4, 'GURURLAN'],
    [10, 'VEKOMA LIGHT']
  ]);
  assert.deepEqual(races[1].horses.map((horse) => [horse.horseNumber, horse.name]), [
    [1, 'İSKİT ALP'],
    [6, 'ÇELİKOVİÇ']
  ]);
  assert.deepEqual(
    (({ sire, dam, damSire, weight, jockey }) => ({ sire, dam, damSire, weight, jockey }))(races[0].horses[0]),
    { sire: 'GÜNGÖR BABA', dam: 'GÖLCÜK FIRTINASI', damSire: 'YOUNG PRINCE', weight: 59, jockey: 'M.AKYAVUZ' }
  );
  assert.equal(races[0].horses[1].weight, 57);
  assert.equal(races[0].horses[1].jockey, 'E.ÇİZİK');
  assert.equal(races[1].horses[0].jockey, 'M.T.COŞKUN AP');
  assert.equal(auditCouponPool([
    ...races,
    ...[4, 5, 6, 7].map((no) => ({ no, horses: [{ horseNumber: 1, name: `AT ${no}`, scratched: false }] }))
  ]).ok, true);
});

test('extracts scoring fields from whitespace-flattened TJK runner rows', () => {
  const [race] = parseRaces([
    '1. Koşu 13.30Maiden, 2 Yaşlı İngilizler, 1400 Kum',
    'N At İsmi Yaş Orijin(Baba - Anne) Sıklet Jokey Sahip Antrenör St HP Son 6 Y. KGS s20 En İyi D. Gny AGF İdm',
    '1 DRAGON FURIOUS KG DB SK 2y d e HAKEEM (USA)- DİLANIM / ROYAL ABJAR (USA) 60 GÖK.BEKTAŞ HASAN KARAKEÇİ N.KAYA 10 35 473242 14 18 1.34.33 -',
    '2 SANGARYAN KG SK 2y d e BEDWULF- DIVINE FORCE / VICTORY GALLOP (CAN) 59 A.YILDIZ DEMİRHAN YILMAZ E.ÇİLEK 4 30 227 17 18 1.34.12 -'
  ].join('\n'));

  assert.deepEqual(race.horses.map((horse) => ({
    no: horse.horseNumber,
    name: horse.name,
    sire: horse.sire,
    dam: horse.dam,
    damSire: horse.damSire,
    weight: horse.weight,
    jockey: horse.jockey,
    stall: horse.programStartNumber,
    hp: horse.handicapPoints,
    form: horse.form,
    kgs: horse.daysSinceLastRace,
    bestTime: horse.bestTime
  })), [
    { no: 1, name: 'DRAGON FURIOUS', sire: 'HAKEEM (USA)', dam: 'DİLANIM', damSire: 'ROYAL ABJAR (USA)', weight: 60, jockey: 'GÖK.BEKTAŞ', stall: 10, hp: 35, form: '473242', kgs: 14, bestTime: '1.34.33' },
    { no: 2, name: 'SANGARYAN', sire: 'BEDWULF', dam: 'DIVINE FORCE', damSire: 'VICTORY GALLOP (CAN)', weight: 59, jockey: 'A.YILDIZ', stall: 4, hp: 30, form: '227', kgs: 17, bestTime: '1.34.12' }
  ]);
});

test('extracts form and KGS from TJK rows whose HP cell is blank', () => {
  const [race] = parseRaces([
    '3. Koşu 16.00Maiden/Satış , 2 Yaşlı İngilizler, 57 kg, 1300 Kum',
    'N At İsmi Yaş Orijin(Baba - Anne) Sıklet Jokey Sahip Antrenör St HP Son 6 Y. KGS s20 En İyi D. Gny AGF İdm',
    '1 FUAT HAN t DB SKG SK 2y d e GOOD CURRY- SEKOYA / LION HEART (USA) 55 M.ÇELİK AP CAFER KEÇECİOĞLU Y.TUNCAY 6 80 55 18 1.32.01 -'
  ].join('\n'));

  assert.equal(race.horses[0].name, 'FUAT HAN t');
  assert.equal(race.horses[0].handicapPoints, null);
  assert.equal(race.horses[0].programStartNumber, 6);
  assert.equal(race.horses[0].form, '80');
  assert.equal(race.horses[0].daysSinceLastRace, 55);
  assert.equal(race.horses[0].bestTime, '1.32.01');
  assert.equal(race.horses[0].jockey, 'M.ÇELİK AP');
});

test('extracts Emanet market and form fields when the TJK row has no best time', () => {
  const [race] = parseRaces([
    '4. Koşu 15.30Handikap 15 /H2, 2 Yaşlı İngilizler, 1300 Sentetik',
    'N At İsmi Yaş Orijin(Baba - Anne) Sıklet Jokey Sahip Antrenör St HP Son 6 Y. KGS s20 En İyi D. Gny AGF İdm',
    '6 EMANET (1) KG DB SK 2y d e KLIMT (USA)- HİLALCAN / VELOCIRAPTOR (GB) 55,5+1.50 E.ÇANKAYA İHSAN ERTEN F.KİP 2 50 1520 16 17 9,80 %5(6) %6(5)'
  ].join('\n'));

  assert.equal(race.horses[0].name, 'EMANET');
  assert.equal(race.horses[0].weight, 55.5);
  assert.equal(race.horses[0].programStartNumber, 2);
  assert.equal(race.horses[0].handicapPoints, 50);
  assert.equal(race.horses[0].form, '1520');
  assert.equal(race.horses[0].daysSinceLastRace, 16);
  assert.equal(race.horses[0].jockey, 'E.ÇANKAYA');
  assert.equal(race.horses[0].odds, 9.8);
  assert.deepEqual(race.horses[0].agfValues, [5, 6]);
  assert.equal(race.horses[0].agf, 6);
});

test('ignores tabular continuation fragments without horse numbers in TJK bulletins', () => {
  const bulletin = [
    '2. Koşu 15.00 Maiden 1300 Kum',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm',
    '1\tSUFERING KG DB SK\t2y a d\tGÜNGÖR BABA- GÖLCÜK FIRTINASI / YOUNG PRINCE\t59\tM.AKYAVUZ',
    'N\tM.ÖZYİĞİT\t10DS \t\t6\t7\t19\t\t98.65\t%1(10)\t',
    '2\tCAN BALAM SK\t2y d d\tHAKEEM (USA)- GLIVANA / UNACCOUNTED FOR (USA)\t57\tE.ÇİZİK',
    '3. Koşu 15.30 ŞARTLI 3 2000 Sentetik',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm',
    '1\tİSKİT ALP KG K\t5y a a\tSEMEND- KÜÇÜK SELİN / SIH TAHA\t57,5\tM.T.COŞKUN AP',
    'GİZEM ÇAKMAKOĞLU\tY.TUNCAY\t1\t84\t060573\t14\t10\t2.20.07\t3.35\t%19(3)',
    '2\tBÜYÜK YÜREKLİ KG\t5y a a\tKAYAYÜREKLİ- NESİBE KIZ / İBOCAN\t56,5\tM.KIYAK AP'
  ].join('\n');

  const races = parseRaces(bulletin);

  assert.deepEqual(races.map((race) => race.horses.map((horse) => [horse.horseNumber, horse.name])), [
    [[1, 'SUFERING'], [2, 'CAN BALAM']],
    [[1, 'İSKİT ALP'], [2, 'BÜYÜK YÜREKLİ']]
  ]);
  assert.equal(auditCouponPool([
    ...races,
    ...[4, 5, 6, 7].map((no) => ({ no, horses: [{ horseNumber: 1, name: `AT ${no}` }] }))
  ]).ok, true);
});

test('captures runner tack and numeric beaten margins without adding gear tags to horse names', () => {
  const [program] = parseRaces([
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tTakı',
    '1\tKIR AT KG DB\tKG DB'
  ].join('\n'));
  assert.equal(program.horses[0].name, 'KIR AT');
  assert.deepEqual(program.horses[0].tack, ['KG', 'DB']);

  const [result] = parseRaces([
    '1. Koşu 14:00 Sonuç 1400 Kum',
    'At No\tAt İsmi\tSıra\tBoy Farkı',
    '1\tKIR AT\t1\t-',
    '2\tKARA AT\t2\t1/2'
  ].join('\n'));
  assert.equal(result.horses[1].margin, '1/2');
  assert.equal(result.horses[1].marginLengths, 0.5);
});

test('reads TJK markdown result tables with an S finish column and parenthesized program numbers', () => {
  const text = [
    '04/12/2026 Cuma - Yarış Sonuçları',
    'Penn National ABD (YD 9)',
    '1. Koşu 01.45',
    '| Forma | S | At İsmi | Yaş | Orijin(Baba - Anne) | Sıklet | Jokey | Sahip | Antrenörü | Derece | Gny | AGF | St | Fark | G. Çık. | HP |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    '| [](silk.jpg) | 1 | [LIKEASTRAIGHTSHOT(8)](https://www.tjk.org/at/1) | 4y a k | UNCLE LINO - RUNS LIKE L / SUNDAY BREAK (JPN) | 56,5 | [DAVID CORA](https://www.tjk.org/jokey/1) | MELISSA HOUGHTON | T. BERNARD HOUGHTON |  | 2,35 | [%29(1)](https://www.tjk.org/agf/1) | 8 |  |  | 57 |',
    '| [](silk.jpg) | 2 | [MI AMOL(3)](https://www.tjk.org/at/3) | 3y d d | EMPEROR TIBERIUS - PICASSO MOON (ELUSIVE QUALITY) | 53 | [JATNIEL RAMOS](https://www.tjk.org/jokey/2) | TRENDING STABLE | JOSUE ARCE |  | 3,10 | [%14(4)](https://www.tjk.org/agf/3) | 3 |  |  | 46 |',
    '| [](silk.jpg) |  | [SLASH ALLEY(7)](https://www.tjk.org/at/7)(Koşmaz) | 3y k d | EMPIRE WAY - SEAN\'S CREATION (CREATIVE CAUSE) | 56 | [ELISEO RUIZ](https://www.tjk.org/jokey/7) | BRAN JAM STABLE AND | LOUIS C. LINDER, JR. | Koşmaz |  | [%1(8)](https://www.tjk.org/agf/7) | 7 |  |  | 45 |'
  ].join('\n');

  const parsed = parseRacesDetailed(text, { resultContext: true });
  const [race] = parsed.races;

  assert.equal(parsed.warnings.length, 0);
  assert.equal(race.status, 'finished');
  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.rank, horse.scratched]), [
    [8, 'LIKEASTRAIGHTSHOT', 1, false],
    [3, 'MI AMOL', 2, false],
    [7, 'SLASH ALLEY', 0, true]
  ]);
  assert.equal(race.horses[0].jockey, 'DAVID CORA');
  assert.equal(race.horses[0].odds, 2.35);
  assert.equal(race.horses[0].agf, 29);
  assert.equal(parseBulletinMetadata(text).city, 'Penn National');
});

test('result entry mode treats a parenthesized finish position as a completed race result', () => {
  const [race] = parseRaces([
    '4. Koşu 19:00 Maiden 1400 Kum',
    'At İsmi\tDerece',
    'EFLAH (1)\t1.23.45',
    'KIR AT (2)\t1.24.00'
  ].join('\n'), { resultContext: true });

  assert.equal(race.status, 'finished');
  assert.deepEqual(race.horses.map((horse) => [horse.name, horse.rank]), [['EFLAH', 1], ['KIR AT', 2]]);
});

test('keeps result names clean when a site prints tack and pedigree inside the name cell', () => {
  const text = [
    'Elazığ 14.10.2026 Çarşamba',
    '6. Koşu 20:30',
    'Sıra\tAt İsmi\tYaş\tKilo\tJokey\tDerece\tGny\tAGF',
    '1\tRODİNYA D SK (5) ODİNHAN - ÇEŞMİAHU\t5y\t58\tM.GÖL\t2.32.81\t3,10\t19',
    '2\tGAYECAN SKG SK (7) TÜMÖZ BEY - BUDAPEŞTELİ\t6y\t57\tB.OKANDE\t2.33.97\t4,90\t15',
    '3\tSAVT G K (2) DESPOT - GÖRKEMLİ\t4y\t56\tA.KURŞUN\t2.34.77\t5,50\t12'
  ].join('\n');
  const parsed = parseRacesDetailed(text, { resultContext: true });
  const [race] = parsed.races;

  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [5, 'RODİNYA', 1],
    [7, 'GAYECAN', 2],
    [2, 'SAVT', 3]
  ]);
  assert.deepEqual(race.horses.map((horse) => [horse.sire, horse.dam]), [
    ['ODİNHAN', 'ÇEŞMİAHU'],
    ['TÜMÖZ BEY', 'BUDAPEŞTELİ'],
    ['DESPOT', 'GÖRKEMLİ']
  ]);
});

test('keeps a name that contains a hyphen when the pedigree sits in its own column', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00',
    'At No\tAt İsmi\tSıra\tOrijin(Baba - Anne)\tDerece',
    '1\tKIR-AT (5)\t2\tBODRUM KALESİ - GAGAUZ / KAIZBERT (RU)\t1.23.45',
    '2\tAK AT (1)\t1\tKUTUP - ÖKSÜZ HANIM / EĞRİCE\t1.23.90'
  ].join('\n'), { resultContext: true });

  assert.deepEqual(race.horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [1, 'KIR-AT', 2],
    [2, 'AK AT', 1]
  ]);
  assert.equal(race.horses[0].sire, 'BODRUM KALESİ');
});

test('recognizes announced completed and still-running race states without using program numbers as results', () => {
  const races = parseRaces([
    '1. Koşu 14:00 Sonuçlandı',
    'At No\tAt İsmi\tAGF',
    '1\tEFLAH\t%34',
    '2. Koşu 14:30 Devam Eden',
    'At No\tAt İsmi\tAGF',
    '1\tKIR AT\t%20'
  ].join('\n'));

  assert.deepEqual(races.map((race) => race.status), ['finished', 'in-progress']);
  assert.deepEqual(races.map((race) => race.horses[0].rank), [0, 0]);
});

test('keeps the first and second race legs separate at their numbered headings', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi\tAGF',
    '1\tBİRİNCİ AT\t%24',
    '2. Koşu 14:30 Handikap 1600 Çim',
    'At No\tAt İsmi\tAGF',
    '4\tİKİNCİ AT\t%12'
  ].join('\n');

  const races = parseRaces(bulletin);

  assert.deepEqual(races.map((race) => ({
    no: race.no,
    distance: race.distance,
    surface: race.surface,
    horses: race.horses.map((horse) => horse.name)
  })), [
    { no: 1, distance: 1400, surface: 'Kum', horses: ['BİRİNCİ AT'] },
    { no: 2, distance: 1600, surface: 'Çim', horses: ['İKİNCİ AT'] }
  ]);
});

test('parses English country, course configuration, dates, furlongs, turf, and fractional starting prices', () => {
  const bulletin = [
    'Country: Hong Kong',
    'Racecourse: Sha Tin',
    '29 November 2026',
    'Track configuration: B+2',
    '1. Race 14:00 Handicap, 7f Turf',
    'Horse No\tHorse Name\tOpening Odds\tStarting Price\tPosition',
    '2\tPACIFIC SILVER\t4/1\t5/2\t1'
  ].join('\n');
  const [race] = parseRaces(bulletin);

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-11-29', city: 'Sha Tin', country: 'Hong Kong', countryCode: 'HK', venueConfig: 'B+2'
  });
  assert.equal(race.countryCode, 'HK');
  assert.equal(race.distance, 1408);
  assert.equal(race.surface, 'Çim');
  assert.equal(race.horses[0].odds, 3.5);
  assert.equal(race.horses[0].oddsPrevious, 5);
  assert.equal(race.horses[0].rank, 1);
});

test('infers a listed foreign course and country from a combined location line', () => {
  const metadata = parseBulletinMetadata('Dortmund, Germany\nNovember 29, 2026\n1. Race 12:00 Maiden, 1200m Dirt');
  assert.deepEqual(metadata, { date: '2026-11-29', city: 'Dortmund', country: 'Almanya', countryCode: 'DE', venueConfig: '' });
});

test('converts fractional prices, decimal prices, and even-money text consistently', () => {
  const { parseOdds } = require('./parser');
  assert.equal(parseOdds('5/2'), 3.5);
  assert.equal(parseOdds('3-1'), 4);
  assert.equal(parseOdds('2,40'), 2.4);
  assert.equal(parseOdds('Evens'), 2);
  assert.equal(parseOdds('-'), null);
});

test('parses localized distance separators without confusing dates or prize amounts', () => {
  const { parseRaceDistanceSurface } = require('./parser');
  for (const detail of ['1.400 Kum', '1,400 Kum', '1 400 Kum', '29.11.2026 Maiden 1.400 Kum', '500.000 TL ödüllü 1400 Kum']) {
    assert.deepEqual(parseRaceDistanceSurface(detail), { distance: 1400, surface: 'Kum' }, detail);
  }
});

test('keeps horse numbers and finish positions from compact result tables that also print a rank column', () => {
  const detailed = parseRacesDetailed([
    '1. Koşu 14:00 Sonuçlu Maiden 1400 Kum',
    'N\tAt İsmi\tSıra\tDerece',
    '9\tKIR AT\t1\t1.23.45',
    '3\tAK AT\t2\t1.24.10'
  ].join('\n'));

  assert.deepEqual(detailed.warnings, []);
  assert.deepEqual(detailed.races[0].horses.map((horse) => ({ no: horse.no, rank: horse.rank })), [
    { no: 9, rank: 1 },
    { no: 3, rank: 2 }
  ]);
});

test('reads Turkish tabular form, best time, and start number without treating starting price as the start number', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Handikap 1.400 Kum',
    'N\tAt İsmi\tSt\tSon 6 Y.\tEn İyi D.\tStarting Price',
    '1\tKIR AT KG\t2\t112321\t1.34.33\t5/2'
  ].join('\n'));
  const [horse] = race.horses;

  assert.equal(horse.name, 'KIR AT');
  assert.deepEqual(horse.tack, ['KG']);
  assert.equal(horse.form, '112321');
  assert.equal(horse.bestTime, '1.34.33');
  assert.equal(horse.programStartNumber, 2);
  assert.equal(horse.odds, 3.5);
});

test('preserves equipment after a parenthesized runner number and removes scratched markers', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Maiden 1400 Kum',
    'N\tAt İsmi',
    '1\tEFLAH (1) KG DB',
    '2\tTUMBUL (Koşmaz)'
  ].join('\n'));

  assert.deepEqual(race.horses.map((horse) => ({ name: horse.name, tack: horse.tack, scratched: horse.scratched })), [
    { name: 'EFLAH', tack: ['KG', 'DB'], scratched: false },
    { name: 'TUMBUL', tack: [], scratched: true }
  ]);
});

test('does not warn about numeric continuation fragments in full multi-column tables', () => {
  const detailed = parseRacesDetailed([
    '1. Koşu 14:00 Maiden 1400 Kum',
    'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF',
    '1\tSUFERING KG DB SK\t2y a d\tGÜNGÖR BABA- GÖLCÜK FIRTINASI / YOUNG PRINCE\t59\tM.AKYAVUZ',
    '10\t6\t7\t19\t\t98.65\t%1(10)',
    '2. Koşu 14:30 Maiden 1400 Kum',
    'At No\tAt İsmi',
    '1\tAK AT'
  ].join('\n'));

  assert.deepEqual(detailed.warnings, []);
  assert.deepEqual(detailed.races.map((race) => race.no), [1, 2]);
});

test('recognizes race headings that only contain the race number and Koşu', () => {
  const races = parseRaces([
    '1. Koşu',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24',
    '2. Koşu',
    'At İsmi\tAGF',
    'AK AT (1)\t%10'
  ].join('\n'));

  assert.deepEqual(races.map((race) => [race.no, race.horses.map((horse) => horse.name)]), [
    [1, ['KIR AT']],
    [2, ['AK AT']]
  ]);
});

test('warns when the same race number appears more than once', () => {
  const detailed = parseRacesDetailed([
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi',
    '1\tKIR AT',
    '1. Koşu 14:30 Handikap 1600 Çim',
    'At No\tAt İsmi',
    '1\tAK AT'
  ].join('\n'));

  assert.match(detailed.warnings.join(' '), /1\. koşu numarası bültende birden fazla kez geçiyor/);
});

test('normalizes localized decimal and thousand separators across horse fields', () => {
  const [race] = parseRaces([
    '1. Koşu 14:00 Handikap 1.400 Kum',
    'At No\tAt İsmi\tSıklet\tGny\tAGF',
    '1\tKIR AT\t56,5\t2,40\t%34(1) %37(1)',
    '2\tAK AT\t57.5\t2.40\t34 % 37 %'
  ].join('\n'));

  assert.equal(race.horses[0].weight, 56.5);
  assert.equal(race.horses[0].odds, 2.4);
  assert.deepEqual(race.horses[0].agfValues, [34, 37]);
  assert.equal(race.horses[1].weight, 57.5);
  assert.equal(race.horses[1].odds, 2.4);
  assert.deepEqual(race.horses[1].agfValues, [34, 37]);
});

test('does not read a dotted thousand-separated distance as the race time', () => {
  const [race] = parseRaces([
    '1. Koşu 1.400 Kum',
    'At İsmi\tAGF',
    'KIR AT (1)\t%24'
  ].join('\n'));

  assert.equal(race.time, '');
  assert.equal(race.distance, 1400);
  assert.equal(race.surface, 'Kum');
});

test('reads header-less pipe-delimited result rows with finish order, odds and AGF', () => {
  const results = [
    '2. Koşu 15.00 ŞARTLI 3 1400m Kum',
    '1. SERCAN BEY(1) K | 58kg | A.KURŞUN | TILSIT (USA) - LAST DIANA | Derece: 1:30.19 | Gny: 2,25 | AGF: %28.42(2)',
    '4. SHAWSHANK(2) K | 58kg | SER.YILDIZ AP | BODEMEISTER (USA) - KATUŞA | Derece: 1:31.63 | Gny: 3,20 | AGF: %4.37(3)',
    '6. DREAM CHASER(Koşmaz) DB SK | 51,5 +1.00kg | MÜS.ÇELİK | BODEMEISTER (USA) - LOVE SPICE (GB) | AGF: %9.68(6)'
  ].join('\n');
  const parsed = parseRacesDetailed(results, { resultContext: true });
  const [race] = parsed.races;
  assert.deepEqual(parsed.warnings, []);
  assert.equal(race.horses.length, 3);
  assert.deepEqual(race.horses[0].name, 'SERCAN BEY');
  assert.equal(race.horses[0].rank, 1);
  assert.equal(race.horses[0].odds, 2.25);
  assert.equal(race.horses[0].agf, 28.42);
  assert.equal(race.horses[0].sire, 'TILSIT (USA)');
  assert.equal(race.horses[0].dam, 'LAST DIANA');
  assert.equal(race.horses[0].jockey, 'A.KURŞUN');
  assert.equal(race.horses[1].rank, 2);
  assert.equal(race.horses[2].scratched, true);
});

test('treats parenthetical numbers as finish positions when a Derece column holds race times', () => {
  const bulletin = Array.from({ length: 12 }, (_, index) => {
    const raceNo = index + 1;
    if (raceNo <= 6) {
      return [
        `${raceNo}. Koşu 14:00 Handikap 1400 Kum`,
        'At No\tAt İsmi\tDerece',
        `1\tKIR AT ${raceNo} (3)\t1.23.45`,
        `2\tAK AT ${raceNo} (1)\t1.24.10`,
        `3\tGÜL AT ${raceNo} (2)\t1.24.60`
      ].join('\n');
    }
    return [
      `${raceNo}. Koşu 14:00 Handikap 1400 Kum`,
      'At No\tAt İsmi\tAGF',
      `1\tKIR AT ${raceNo}\t%24`,
      `2\tAK AT ${raceNo}\t%10`
    ].join('\n');
  }).join('\n');
  const races = parseRaces(bulletin).map((race) => ({
    ...race,
    finished: race.status === 'finished',
    inProgress: race.status === 'in-progress'
  }));
  const starts = getPoolStarts(races, bulletin);
  const pools = starts.map((start) => races.filter((race) => race.no >= start && race.no < start + 6));
  const finishedRaces = races.filter((race) => race.status === 'finished');
  const openRaces = races.filter((race) => race.status === 'scheduled');

  assert.deepEqual(finishedRaces.map((race) => race.no), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(openRaces.map((race) => race.no), [7, 8, 9, 10, 11, 12]);
  assert.deepEqual(finishedRaces[0].horses.map((horse) => [horse.horseNumber, horse.rank]), [[1, 3], [2, 1], [3, 2]]);
  assert.deepEqual(starts, [1, 7]);
  assert.equal(auditCouponPool(pools[0]).code, 'finished-race');
  assert.equal(auditCouponPool(pools[1]).ok, true);
});

test('skips a markdown table separator row in a program bulletin without a false unreadable-row warning', () => {
  const bulletin = [
    'TJK Günlük Yarış Programı',
    'İstanbul 29.11.2026 Pazar',
    '1. Koşu 14:00 Handikap 1500 Kum',
    '| At No | At İsmi | Sıklet | HP | Son 6 Y. | Gny | AGF |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| 1 | KIR AT KG | 56 | 61 | 4135 | 2.10 | %13 |',
    '| 2 | GÜL AT KG | 57 | 62 | 1261 | 2.20 | %16 |'
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin);
  assert.equal(parsed.warnings.length, 0);
  assert.equal(parsed.races.length, 1);
  assert.deepEqual(parsed.races[0].horses.map((horse) => [horse.horseNumber, horse.name]), [
    [1, 'KIR AT'],
    [2, 'GÜL AT']
  ]);
});

test('reports a pipe-delimited runner row it cannot read instead of dropping it silently', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    '3. - (1) | 58kg | A.KURŞUN | | Gny: 2,25'
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin, { resultContext: true });
  assert.ok(parsed.warnings.some((warning) => warning.includes('1. koşuda en az bir at satırı okunamadı')));
});

test('a race table without its "N. Koşu" header starts the next race instead of merging into the previous one', () => {
  const T = '\t';
  const simple = (no) => [
    `${no}. Koşu 1${no}:00 Handikap 1200 Kum`,
    `At No${T}At İsmi${T}AGF${T}Oran`,
    `1${T}AT${no}A${T}%25${T}2.10`,
    `2${T}AT${no}B${T}%20${T}3.00`,
    `3${T}AT${no}C${T}%12${T}6.00`
  ].join('\n');
  const header = ['N','At İsmi','Yaş','Orijin(Baba - Anne)','Sıklet','Jokey','Sahip','Antrenör','St','HP','Son 6 Y.','KGS','s20','En İyi D.','Gny','AGF','İdm'].join(T);
  const lastRows = [
    ['1','OKANDA','3y d e','x','59','j','s','t','13','6','009','49','17','1.23.46','101.30','%0(14)'].join(T),
    ['2','SECRET LAV','5y d k','x','58','j','s','t','15','75','578007','7','12','1.15.09','21.55','%6(5)'].join(T)
  ].join('\n');
  const bulletin = [1, 2, 3, 4, 5, 6].map(simple).join('\n') + `\n${header}\n${lastRows}\nGANYAN\nİKİLİ\n`;
  const parsed = parseRacesDetailed(bulletin);
  assert.deepEqual(parsed.races.map((race) => race.no), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(parsed.races[5].horses.length, 3);
  assert.equal(parsed.races[6].horses.length, 2);
  assert.deepEqual(parsed.warnings, []);
  assert.ok(parsed.notes.some((note) => note.includes('7. koşunun başlığı bulunamadı')));
  const plan = getPoolPlan(parsed.races, bulletin);
  assert.deepEqual(plan.map((pool) => pool.start), [1, 2]);
});

test('a horse name that starts with "CANLI" no longer turns its race into in-progress', () => {
  const T = '\t';
  const bulletin = [
    'Konya 11.12.2026 Cuma',
    '1. Koşu 14:00 Handikap 1400 Kum',
    ['Sıra', 'At No', 'At İsmi', 'Jokey', 'Kilo', 'Derece', 'Gny'].join(T),
    ['1', '1', 'CANLI TEST ATI', 'S.DEMİR', '55', '1.30.00', '2,10'].join(T),
    ['2', '2', 'DENEME AT', 'A.KURŞUN', '56', '1.30.50', '3,40'].join(T),
    ['3', '3', 'ÜÇÜNCÜ AT', 'M.YILDIZ', '57', '1.31.00', '5,00'].join(T)
  ].join('\n');

  const result = parseRacesDetailed(bulletin, { resultContext: true });
  assert.equal(result.races.length, 1);
  assert.equal(result.races[0].status, 'finished');
  assert.deepEqual(result.races[0].horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [1, 'CANLI TEST ATI', 1],
    [2, 'DENEME AT', 2],
    [3, 'ÜÇÜNCÜ AT', 3]
  ]);

  const programBulletin = [
    'Konya 11.12.2026 Cuma',
    '1. Koşu 14:00 Handikap 1400 Kum',
    ['At No', 'At İsmi', 'AGF'].join(T),
    ['1', 'CANLI TEST ATI', '%25'].join(T),
    ['2', 'DENEME AT', '%20'].join(T)
  ].join('\n');
  const program = parseRacesDetailed(programBulletin);
  assert.equal(program.races[0].status, 'scheduled');
  assert.deepEqual(program.races[0].horses.map((horse) => horse.name), ['CANLI TEST ATI', 'DENEME AT']);
});

test('free-text status lines still set the race status', () => {
  const bulletin = [
    '1. Koşu 14:00 Maiden 1400 Kum',
    'At No\tAt İsmi',
    '1\tKIR AT',
    'Canlı yayın'
  ].join('\n');
  assert.equal(parseRacesDetailed(bulletin).races[0].status, 'in-progress');
  assert.equal(parseRacesDetailed(bulletin.replace('Canlı yayın', 'Koşu sonuçlandı')).races[0].status, 'finished');
});

test('does not invent a venue from a header word that is not a racecourse', () => {
  const metadata = parseBulletinMetadata('Konya 11.12.2026 Cuma');
  assert.equal(metadata.date, '2026-12-11');
  assert.equal(metadata.city, '');
  assert.equal(parseBulletinMetadata('Sonuçlar 11.12.2026').city, '');
  assert.equal(parseBulletinMetadata('Ankara 11.12.2026 Cuma').city, 'Ankara');
});

test('a pasted result from a known racecourse resolves its date and venue without manual input', () => {
  const T = '\t';
  const bulletin = [
    'İzmir 11.12.2026 Cuma',
    '1. Koşu 14:00 Handikap 1400 Kum',
    ['Sıra', 'At No', 'At İsmi', 'Derece'].join(T),
    ['1', '1', 'TEST ATI', '1.30.00'].join(T),
    ['2', '2', 'DENEME AT', '1.30.50'].join(T)
  ].join('\n');
  const metadata = parseBulletinMetadata(bulletin);
  assert.equal(metadata.date, '2026-12-11');
  assert.equal(metadata.city, 'İzmir');
  const races = parseRaces(bulletin, { resultContext: true });
  assert.equal(races.length, 1);
  assert.equal(races[0].horses.length, 2);
});

test('a TJK result table copied without race headings still parses race 1', () => {
  const T = '\t';
  const header = ['Forma', 'S', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Derece', 'Gny', 'AGF', 'St', 'HP'].join(T);
  const bulletin = [
    header,
    ['', '1', 'SECRET STORM(3) KG Kapalı gözlük takılacağını ifade eder. DB Dilinin bağlanacağını ifade eder.', '3y d e', 'AGRESIVO (USA) - IM A DREAMER / WEST BY WEST (USA)', '58,5', 'M.S.ÇELİK', '2.24.15', '4,45', '%21(2)', '1', '63'].join(T),
    ['', '2', 'BERMEDEE(7) K Kulaklık takılacağını ifade eder.', '3y d e', 'AUTHORIZED (IRE) - ÇARÇIRA / ROYAL ABJAR (USA)', '55', 'MÜS.ÇELİK', '2.24.58', '5,00', '%15(3)', '5', '56'].join(T)
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin, { resultContext: true });
  assert.equal(parsed.races.length, 1);
  assert.equal(parsed.races[0].no, 1);
  assert.equal(parsed.races[0].status, 'finished');
  assert.deepEqual(parsed.races[0].horses.map((horse) => [horse.horseNumber, horse.name, horse.rank]), [
    [3, 'SECRET STORM', 1],
    [7, 'BERMEDEE', 2]
  ]);
  assert.match(parsed.notes.join(' '), /Koşu başlıkları okunamadı/);
  assert.deepEqual(parsed.warnings, []);
});

test('consecutive result tables without headings become separate races', () => {
  const T = '\t';
  const header = ['Forma', 'S', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Derece', 'Gny', 'AGF', 'St', 'HP'].join(T);
  const bulletin = [
    header,
    ['', '1', 'BİRİNCİ AT(4)', '3y d e', 'SIRE A - DAM / DAMSIRE', '56', 'JOKEY A', '1.40.12', '2,20', '%35(1)', '4', '68'].join(T),
    ['', '2', 'İKİNCİ AT(9)', '3y d e', 'SIRE B - DAM / DAMSIRE', '56', 'JOKEY B', '1.40.55', '4,10', '%22(2)', '9', '61'].join(T),
    header,
    ['', '1', 'ÜÇÜNCÜ AT(2) t 500.000,00 TL', '4y a e', 'SIRE C - DAM / DAMSIRE', '58', 'JOKEY C', '1.52.33', '3,05', '%28(1)', '2', '70'].join(T),
    ['', '2', 'DÖRDÜNCÜ AT(11) DB Dilinin bağlanacağını ifade eder.', '5y a e', 'SIRE D - DAM / DAMSIRE', '56', 'JOKEY D', '1.52.90', '4,60', '%19(2)', '11', '66'].join(T)
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin, { resultContext: true });
  assert.equal(parsed.races.length, 2);
  assert.deepEqual(parsed.races.map((race) => race.no), [1, 2]);
  assert.deepEqual(parsed.races.map((race) => race.horses.filter((horse) => horse.rank === 1).map((horse) => horse.name)), [
    ['BİRİNCİ AT'],
    ['ÜÇÜNCÜ AT']
  ]);
  assert.deepEqual(parsed.warnings, []);
});

test('a result row keeps the horse name without tack legend or prize text', () => {
  const T = '\t';
  const header = ['Forma', 'S', 'At İsmi', 'Yaş', 'Orijin(Baba - Anne)', 'Sıklet', 'Jokey', 'Derece', 'Gny', 'AGF', 'St', 'HP'].join(T);
  const bulletin = [
    '1. Koşu 14:00 Handikap 1400 Kum',
    header,
    ['', '1', 'OKANDA(1) t 1.000.000,00 TL DB Dilinin bağlanacağını ifade eder. SK Ring mahalinden starta kadar kulaklık ile geleceğini ifade eder.', '3y d e', 'MARCAVELLY (USA) - OKANDE / DIVINE LIGHT* (JPN)', '59', 'İ.KATI', '1.24.55', '56,05', '%0(14)', '13', '6'].join(T)
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin, { resultContext: true });
  assert.equal(parsed.races.length, 1);
  assert.equal(parsed.races[0].horses[0].name, 'OKANDA');
  assert.equal(parsed.races[0].horses[0].horseNumber, 1);
  assert.equal(parsed.races[0].horses[0].rank, 1);
});

test('keeps the horse-table header for races that print it only once', () => {
  const header = 'N\tAt İsmi\tYaş\tSıklet\tJokey\tHP\tSon 6 Y.\tEn İyi D.\tGny\tAGF';
  const bulletin = [
    '10/12/2026 Perşembe', 'İzmir', header,
    '1. Koşu 14.30 Maiden, 2 Yaşlı İngilizler, 1200 Kum',
    '1\tKUNTA DB SK\t2y d d\t59\tM.M.BİLGİN\t33\t55324\t1.15.65\t1.50\t%64(1)',
    '2\tLİVİA KG SK\t2y d d\t58\tR.KETME AP\t31\t245838\t1.16.74\t12.70\t%5(5)',
    '3\tROSE OF THE EAST\t2y d d\t57\tN.AVCİ\t28\t5\t1.17.00\t6.40\t%10(3)',
    '2. Koşu 15.00 ŞARTLI 5, 3 ve Yukarı İngilizler, 2000 Kum',
    '1\tTHUNDER JEST KG K\t7y d k\t56\tB.ÇETİN AP\t88\t445633\t2.11.21\t1.90\t%21(3)',
    '2\tDUCENS MULIER DB SK\t5y a k\t58\tN.AVCİ\t79\t397447\t2.10.41\t4.65\t%32(1)',
    '3\tROXELENA SKG SK\t4y d k\t53\tB.BÜLBÜL AP\t55\t342429\t2.14.64\t6.25\t%23(2)'
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin);
  assert.equal(parsed.races.length, 2);
  for (const race of parsed.races) {
    assert.equal(race.horses.length, 3);
    assert.ok(race.horses.every((horse) => horse.handicapPoints != null), `race ${race.no} HP`);
    assert.ok(race.horses.every((horse) => horse.odds != null), `race ${race.no} odds`);
    assert.ok(race.horses.every((horse) => horse.bestTime), `race ${race.no} best time`);
  }
  assert.equal(parsed.races[1].horses[0].handicapPoints, 88);
  assert.equal(parsed.races[1].horses[0].odds, 1.9);
  assert.deepEqual(parsed.notes.filter((note) => note.includes('tablo sütunları')), []);
});

test('warns instead of staying silent when the table columns cannot be mapped', () => {
  const bulletin = [
    '10/12/2026 Perşembe', 'İzmir',
    '1. Koşu 14.30 Maiden, 2 Yaşlı İngilizler, 1200 Kum',
    '1\tKUNTA DB SK\t2y d d\t59\tM.M.BİLGİN\t33\t55324\t1.15.65\t1.50\t%64(1)',
    '2\tLİVİA KG SK\t2y d d\t58\tR.KETME AP\t31\t245838\t1.16.74\t12.70\t%5(5)',
    '3\tROSE OF THE EAST\t2y d d\t57\tN.AVCİ\t28\t5\t1.17.00\t6.40\t%10(3)'
  ].join('\n');
  const parsed = parseRacesDetailed(bulletin);
  assert.equal(parsed.races[0].horses.length, 3);
  const note = parsed.notes.find((item) => item.includes('tablo sütunları'));
  assert.ok(note, 'a note must name the unreadable columns');
  assert.match(note, /HP\/oran\/derece/);
  assert.equal(parsed.warnings.length, 0, 'the note must not block the coupon');
});

test('satılık (₺) işareti metne "t" olarak düşünce at adına yapışmaz', () => {
  const bulletin = [
    'İzmir 10.12.2026 Çarşamba',
    '6. Koşu 17:20 Handikap 1600 Kum',
    'At İsmi\tAGF',
    'AKSOYLUCAN t KG DB SK GKR\t%2',
    'KUZEYHAN ₺ KG\t%11',
    'DERVİŞ HAN KG\t%20'
  ].join('\n');
  const races = parseRaces(bulletin);
  assert.deepEqual(races[0].horses.map((horse) => horse.name), ['AKSOYLUCAN', 'KUZEYHAN', 'DERVİŞ HAN']);
});

test('a table pasted with spaces instead of tabs is blocked instead of scored blind', () => {
  const rows = [
    '10/12/2026 Perşembe - Yarış Programı',
    'İzmir (10. Y.G.)',
    '1. Koşu 14.30 Maiden, 3 Yaşlı İngilizler, 57 kg, 1200 Kum',
    'S\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tHP\tSon 6 Y.',
    '1\tKUNTA\t2y d d\tORIJIN\t59\tM.M.BİLGİN\tSAHIP\tANT\t33\t1-2-3',
    '2\tLİVİA\t2y d d\tORIJIN\t58\tR.KETME\tSAHIP\tANT\t31\t2-3-4',
    '3\tALBAYRAĞIN AKKUŞU\t2y d d\tORIJIN\t57\tY.ASLAN\tSAHIP\tANT\t29\t3-4-5'
  ].join('\n');
  const tabbed = parseRacesDetailed(rows);
  assert.equal(tabbed.warnings.length, 0, 'sekme ile yapıştırılan tablo uyarı üretmemeli');
  assert.equal(tabbed.races[0].horses[0].weight, 59);
  assert.equal(tabbed.races[0].horses[0].handicapPoints, 33);

  const spaced = parseRacesDetailed(rows.replace(/\t/g, '   '));
  assert.ok(spaced.races.length > 0, 'at adları yine okunur');
  assert.ok(spaced.warnings.length >= 1, 'sayısal sütun kaybı bloklayıcı uyarı olmalı');
  assert.match(spaced.warnings[0], /hiçbir sayısal sütun/);
  assert.equal(spaced.races[0].horses[0].weight, null, 'boşluklu yapıştırmada sıklet okunamaz');
});

test('sütun ayırıcısı kaybolmuş tam tablo başlığı bloklayıcı uyarı üretir', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm';
  const row = (no, name) => [String(no), `${name} KG`, '4y k a', 'ARASLI- ILIMLI / HALİD', '59,5', 'E.AKPINAR', 'KEMAL ALTIN', 'KEM.ALTIN', String(no), '53', '605551', '7', '20', '2.16.31', '3,70', `%${30 - no}(1)`, ''].join('\t');
  const base = ['11/12/2026 Cuma', 'Bursa', '1. Koşu 14.00 1900 Kum Handikap 15'];
  const rows = [row(1, 'ERSELEFE'), row(2, 'ÇUBUKLU'), row(3, 'NOTİON')];

  const tabbed = parseRacesDetailed([...base, header, ...rows].join('\n'));
  assert.deepEqual(tabbed.warnings, []);
  assert.equal(tabbed.races[0].horses[0].handicapPoints, 53);

  // Word/PDF yapıştırması: başlık duruyor, sekmeler gitti. HP/St/KGS düşer ve kupon değişir.
  const spaced = parseRacesDetailed([...base, header, ...rows].join('\n').replace(/\t/g, '   '));
  assert.match(spaced.warnings.join(' '), /sütunlar ayrılamadı/);

  // Desteklenen düz metin TJK biçimi (bu etiketleri taşımaz) bloklanmaz.
  const plain = parseRacesDetailed([
    '2. Koşu 15.00 Maiden',
    'N At İsmi Yaş Orijin Sıklet Jokey',
    '1 SUFERING KG DB SK 2y a d GÜNGÖR BABA- GÖLCÜK FIRTINASI / YOUNG PRINCE 59 M.AKYAVUZ',
    '2 CAN BALAM SK 2y d d HAKEEM (USA)- GLIVANA / UNACCOUNTED FOR (USA) 57 E.ÇİZİK'
  ].join('\n'));
  assert.equal(plain.warnings.length, 0);
});

test('at numarası kapı numarasından alınırsa kupon bloklanır', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSt\tHP\tSon 6 Y.\tGny\tAGF';
  const rows = [
    '1\tERSELEFE (7) KG\t4y k a\tKARAÜZÜM- MENDERES / ONURKAAN\t59,5\tE.AKPINAR\t1\t53\t605551\t3,70\t%6(2)',
    '2\tÇUBUKLU (1) KG\t4y a a\tTAYKUT- HAZİRANKIZI / ATAK\t55\tO.ÖZTÜRK\t4\t38\t959362\t2,00\t%27(1)',
    '3\tNOTİON (8) KG DB\t4y k a\tKARAÜZÜM- MENDERES GÜZELİ / ONURKAAN\t52,5\tR.KETME\t3\t37\t4-71900\t12,00\t%8(3)'
  ];
  const base = ['11/12/2026 Cuma', 'Bursa', '1. Koşu 14.00 1900 Kum Handikap 15'];

  const ok = parseRacesDetailed([...base, header, ...rows].join('\n'));
  assert.deepEqual(ok.warnings, []);
  assert.deepEqual(ok.races[0].horses.map((horse) => horse.no), [1, 2, 3]);
  assert.deepEqual(ok.races[0].horses.map((horse) => horse.parentheticalHorseNumber), [7, 1, 8]);

  // Başlık N sütununu bildiriyor ama satırlar onu kaybetmiş: satır okunamaz sayılır,
  // kapı numarasıyla sessizce kupon üretilmez.
  const dropped = parseRacesDetailed([...base, header, ...rows.map((row) => row.split('\t').slice(1).join('\t'))].join('\n'));
  assert.equal(dropped.races.length, 0);
  assert.match(dropped.warnings.join(' '), /okunabilir at satırı bulunamadı/);

  // v300: başlık hiç yoksa bile satırın ilk hücresi gerçek program numarasıdır (N). Adın sonundaki
  // parantez kapı numarası olarak kalır ve kupon BLOKLANMAZ; 2 haneli Son 6 ("18") ve KGS de düşmez.
  const headerless = parseRacesDetailed([...base, ...rows].join('\n'));
  assert.deepEqual(headerless.races[0].horses.map((horse) => horse.no), [1, 2, 3]);
  assert.deepEqual(headerless.races[0].horses.map((horse) => horse.parentheticalHorseNumber), [7, 1, 8]);
  assert.deepEqual(headerless.warnings, []);
  // Bu satır 11 hücreli (St · HP · Son 6): tam TJK koşusu olmadığı için yalnız Son 6 okunur.
  assert.equal(headerless.races[0].horses[0].form, '605551');

  // N sütunu gerçekten yoksa (satır adla başlıyor) numara parantezden alınır ve kupon bloklanır.
  const withoutNumberColumn = parseRacesDetailed([...base, ...rows.map((row) => row.split('\t').slice(1).join('\t'))].join('\n'));
  assert.deepEqual(withoutNumberColumn.races[0].horses.map((horse) => horse.no), [7, 1, 8]);
  assert.match(withoutNumberColumn.warnings.join(' '), /at numarası sütunu \(N\) okunamadı/);
});

test('reads s20 and owner by header, and keeps s20 null when the column is missing', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF';
  const row = '1\tERSELEFE t\t4y k a\tKARAÜZÜM - MENDERES GÜZELİ / ONURKAAN\t59,5\tE.AKPINAR AP\tKEMAL ALTIN\tKEM.ALTIN\t1\t53\t4-71900\t149\t18\t2.16.31\t2,50\t%27(1)';
  const [race] = parseRaces(['11/12/2026 Cuma', 'Bursa', '1. Koşu 14.00 1900 Kum Handikap 15', header, row].join('\n'));
  const horse = race.horses[0];
  assert.equal(horse.s20, 18);
  assert.equal(horse.owner, 'KEMAL ALTIN');
  assert.equal(horse.weight, 59.5);
  assert.equal(horse.bestTime, '2.16.31');
  assert.equal(horse.agf, 27);

  const withoutS20Header = header.replace('\ts20', '');
  const withoutS20Row = row.split('\t').filter((_, index) => index !== 12).join('\t');
  const [shifted] = parseRaces(['11/12/2026 Cuma', 'Bursa', '1. Koşu 14.00 1900 Kum Handikap 15', withoutS20Header, withoutS20Row].join('\n'));
  const shiftedHorse = shifted.horses[0];
  assert.equal(shiftedHorse.s20, null, 's20 sütunu yoksa değer uydurulmaz');
  assert.equal(shiftedHorse.handicapPoints, 53, 'HP kaymamalı');
  assert.equal(shiftedHorse.agf, 27, 'AGF s20 sütununa kaymamalı');
  assert.equal(shiftedHorse.bestTime, '2.16.31');
});

// TJK adds the gate number to the name cell a few hours before the race ("ROGER KING" ->
// "ROGER KING (1)") and prints the apprentice allowance glued to the weight ("54,5+2.00").
// Both shapes must yield the same horse; otherwise the row shifts and the model scores a
// different animal (2026-12-11 Bursa report).
test('a gate number in the name cell and a glued weight allowance do not shift the row', () => {
  const header = 'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece';
  const row = (name, weight) => `7;${name};2y d  e;FEARLESS KING (GB);DEMİRCİ GÜZELİ;${weight};O.YILDIZ;MAHMUT ÖZKAN;H.DEMİRBAŞ;1;%10.58(5);41;Ç6K6K1;11;20;1:30.29`;
  const parse = (name, weight) => {
    const detailed = parseRacesDetailed(['2. Kosu :   14.30;Handikap 15 /H2; 2 Yaşlı İngilizler; kg; 1400m; Kum', header, row(name, weight)].join('\n'));
    return { horse: detailed.races[0].horses[0], warnings: detailed.warnings };
  };
  const plain = parse('ROGER KING KG DB', '54,5 +2.00').horse;
  const variants = [
    parse('ROGER KING (1) KG DB', '54,5 +2.00'),
    parse('ROGER KING (1) KG DB', '54,5+2.00'),
    parse('ROGER KING (1) KG DB', '54.5+2.00')
  ];
  assert.equal(plain.name, 'ROGER KING');
  assert.equal(plain.parentheticalHorseNumber, null);
  for (const { horse, warnings } of variants) {
    assert.equal(warnings.length, 0);
    assert.equal(horse.name, 'ROGER KING', 'forma numarası isimden temizlenmeli');
    assert.equal(horse.no, 7);
    assert.equal(horse.parentheticalHorseNumber, 1, 'forma numarası ayrı alanda durmalı');
    assert.equal(horse.weight, 54.5, 'sıklet fazlası sıklete karışmamalı');
    assert.equal(horse.handicapPoints, 41, 'HP kaymamalı');
    assert.equal(horse.agf, 10.58, 'AGF kaymamalı');
    assert.equal(horse.form, 'Ç6K6K1', 'son 6 kaymamalı');
    assert.equal(horse.s20, 20, 's20 kaymamalı');
    assert.equal(horse.daysSinceLastRace, 11, 'KGS kaymamalı');
    assert.equal(horse.programStartNumber, 1, 'start sütunu kaymamalı');
    assert.deepEqual(horse.tack, ['KG', 'DB']);
  }
});
// The TJK program page wraps the odds/AGF cells onto a second line for long rows
// ("11,80\t%6(8)") and prints the gate tack inside the St cell ("11DS"). Both must be read.
test('reads a wrapped Gny/AGF line and the tack code printed in the St cell', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm';
  const rows = [
    '1\tDRAGON VICTORY (5) SK \t2y d e\tKLIMT (USA)- NO DELUSION (USA) / STREET CRY (IRE)\t57,5\tA.CEYLAN AP \tHASAN KARAKEÇİ\tN.KAYA\t11DS \t51\t114585\t59\t16\t1.30.45',
    '11,80\t%6(8)\t',
    '11\tOLD GUARD (2) DB SK \t2y d e\tBATTLEGROUND (USA)- THE CATCHY / HALICARNASSUS (IRE)\t53+2.00 \tA.YILDIZ\tMURAT DİNİZ\tA.MANTAŞ\t2\t38\t441\t84\t20\t\t4,45\t%10(6)\t'
  ];
  const detailed = parseRacesDetailed(['2. Koşu 14.30Handikap 15 /H2 , 2 Yaşlı İngilizler, 1400 Kum', header, ...rows].join('\n'));
  const [race] = detailed.races;
  assert.equal(race.horses.length, 2);
  const [first, second] = race.horses;
  assert.equal(first.name, 'DRAGON VICTORY');
  assert.equal(first.programStartNumber, 11);
  assert.deepEqual(first.tack, ['SK', 'DS'], 'St hücresindeki DS takıya eklenmeli');
  assert.equal(first.odds, 11.8, 'satıra sarılan Gny okunmalı');
  assert.equal(first.agf, 6);
  assert.equal(first.weight, 57.5);
  assert.equal(first.weightExtra, null);
  assert.equal(second.name, 'OLD GUARD');
  assert.equal(second.odds, 4.45, 'aynı satırdaki Gny okunmalı');
  assert.equal(second.agf, 10);
  assert.equal(second.bestTime, '', 'boş En İyi D. boş kalmalı');
  assert.equal(second.weightExtra, 2, 'fazla kilo ayrı alanda tutulmalı');
});

// A row whose first cell is the weight ("57\t…") used to be read as a wrapped continuation of
// the row above and merged into it, which silently dropped the horse (13% of the archive).
test('reads a horse row that starts with the weight instead of merging it into the row above', () => {
  const header = 'Sıklet\tN\tAt İsmi\tJokey\tAGF\tGny';
  const rows = [
    '57\t1\tBİRİNCİ AT\tA.YILMAZ\t%30(1)\t2,10',
    '56,5\t2\tİKİNCİ AT\tB.YILMAZ\t%20(2)\t3,40',
    '58\t3\tÜÇÜNCÜ AT\tC.YILMAZ\t%10(3)\t6,00'
  ];
  const detailed = parseRacesDetailed(['3. Koşu 15.00Handikap 15, 1400 Kum', header, ...rows].join('\n'));
  const [race] = detailed.races;
  assert.equal(race.horses.length, 3, 'sıkletle başlayan satır birleştirilmemeli');
  assert.deepEqual(race.horses.map((horse) => horse.name), ['BİRİNCİ AT', 'İKİNCİ AT', 'ÜÇÜNCÜ AT']);
  assert.deepEqual(race.horses.map((horse) => horse.agf), [30, 20, 10], 'AGF kaymamalı');
  assert.deepEqual(race.horses.map((horse) => horse.odds), [2.1, 3.4, 6], 'oran kaymamalı');
  assert.equal(detailed.warnings.length, 0);
});

// If a merge does happen and the joined line is wider than the table header, a horse is
// missing: the coupon must be blocked instead of built on an incomplete field.
test('blocks the coupon when a joined line is wider than the table header', () => {
  const header = 'N\tAt İsmi\tSıklet\tJokey\tAGF\tGny';
  const rows = [
    '1\tBİRİNCİ AT\t57\tA.YILMAZ\t%30(1)\t2,10',
    '11,80\t%6(8)',
    '2\tİKİNCİ AT\t56,5\tB.YILMAZ\t%20(2)\t3,40'
  ];
  const detailed = parseRacesDetailed(['3. Koşu 15.00Handikap 15, 1400 Kum', header, ...rows].join('\n'));
  assert.ok(detailed.warnings.some((message) => /birleştirilmiş/.test(message)), 'birleşme uyarısı çıkmalı');
});

test('keeps the jockey overweight and drops the "At Sahibi" trainer placeholder', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF';
  const rows = [
    '7\tROGER KING (1) KG DB \t2y d e\tFEARLESS KING (GB)- DEMİRCİ GÜZELİ / VELOCIRAPTOR (GB)\t54,5+2.00 \tO.YILDIZ\tMAHMUT ÖZKAN\tH.DEMİRBAŞ\t1\t41\t661\t11\t20\t1.30.29\t6,10\t%11(5)',
    '4\tDREAM SHIP SK \t2y d d\tMENDIP (USA)- DEKMAN\t57\tMAH.TURAN\tÖZKAN SAVRAN\tAt Sahibi\t9\t24\tK4Ç8Ç5K5K6\t32\t15\t\t1,72\t%1.72(8)'
  ];
  const detailed = parseRacesDetailed(['2. Koşu 14.30Handikap 15 /H2 , 2 Yaşlı İngilizler, 1400 Kum', header, ...rows].join('\n'));
  const [race] = detailed.races;
  const king = race.horses.find((horse) => horse.name === 'ROGER KING');
  const dream = race.horses.find((horse) => horse.name === 'DREAM SHIP');
  assert.equal(king.weight, 54.5);
  assert.equal(king.weightExtra, 2);
  assert.equal(king.odds, 6.1);
  assert.equal(king.agf, 11);
  assert.equal(king.trainer, 'H.DEMİRBAŞ');
  assert.equal(dream.trainer, '', 'At Sahibi placeholder antrenör sayılmamalı');
  assert.equal(dream.weightExtra, null);
});
test('drops the "(Satılık)" sale suffix and keeps the tack codes written before it', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF';
  const row = '10\tBEYOND THE SEA t  DB SKG SK (Satılık) \t6y d k\tVICTORY GALLOP (CAN)- DERYA SULTAN / LION HEART (USA)\t52\tİ.S.SÖĞÜT\tMAHSUM EROL\tS.UYSAL\t7\t43\t664598\t5\t13\t1.29.42\t53,65\t%1(10)';
  const detailed = parseRacesDetailed(['3. Koşu 19.30Maiden/Satış , 2 Yaşlı İngilizler, 57 kg, 1400 Kum', header, row].join('\n'));
  const horse = detailed.races[0].horses[0];
  assert.equal(horse.name, 'BEYOND THE SEA');
  assert.deepEqual(horse.tack, ['DB', 'SKG', 'SK']);
  assert.equal(horse.odds, 53.65);
  assert.equal(horse.agf, 1);

  const named = parseRacesDetailed(['1. Koşu 14.00 1400 Kum', header,
    '1\tSATILIK AT KG DB\t2y d e\tA - B\t54\tJ\tS\tT\t1\t40\t123\t10\t15\t1.30.00\t3,50\t%10(1)'].join('\n'));
  assert.equal(named.races[0].horses[0].name, 'SATILIK AT', 'parantezsiz SATILIK adın parçasıdır');
});






const NEW_FORMAT_HEADER = 'At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;EnİyiDerece';
const NEW_FORMAT_ROWS = [
  '1;ERSELEFE KG DB SK;4y k  a;ARASLI;ILIMLI;59\t5;E.AKPINAR AP;KEMAL ALTIN;KEM.ALTIN;1;;53;K6K0K5K5K5K1;7;20;2:16.31',
  '2;ÇUBUKLU KG;4y a  a;TAYKUT;HAZİRANKIZI;55;O.ÖZTÜRK;BARIŞ KARAGÖZ;T.ÇEKİCİ;4;;38;Ç9Ç5Ç9K3K6K2;11;14;2:16.49',
  "7'Lİ PLASE;7'Lİ GANYAN;1. 3'LÜ GANYAN;1. ÇİFTE Bu koşudan başlar;GANYAN;İKİLİ;SIRALI İKİLİ;ÜÇLÜ BAHİS;PLASE;SABİT GANYAN;SABİT İKİLİ;SABİT SIRALI İKİLİ;SABİT İLK 2;SABİT İLK 3;SABİT İLK 4"
];

test('reads the new semicolon TJK program CSV (Kilo/H/EnİyiDerece) and ignores prize and betting rows', () => {
  const bulletin = [
    'Bursa;(6. Yarış Günü);11/12/2026',
    '1. Kosu :   14.00;Handikap 15/DHÖ /H2; 4 Yaşlı Araplar; kg; 1900m; Kum;;;;Rekor Derece :2.11.51',
    'İkramiye;;;;;Yetiştirici Primi;;;;',
    '1.)490.000 TL;2.)196.000 TL;3.)98.000 TL;4.)49.000 TL;5.)24.500 TL;1.)88.200 TL;2.)35.280 TL;3.)17.640 TL;4.)8.820 TL;5.)4.410 TL;',
    NEW_FORMAT_HEADER,
    ...NEW_FORMAT_ROWS
  ].join('\n');
  const detailed = parseRacesDetailed(bulletin);

  assert.equal(detailed.races.length, 1);
  assert.deepEqual(detailed.warnings, []);
  const race = detailed.races[0];
  assert.equal(race.no, 1);
  assert.equal(race.time, '14.00');
  assert.equal(race.title, 'Handikap 15/DHÖ /H2');
  assert.equal(race.distance, 1900);
  assert.equal(race.surface, 'Kum');
  assert.equal(race.horses.length, 2, 'ikramiye ve bahis menüsü at satırı sayılmamalı');

  const [first, second] = race.horses;
  assert.deepEqual(
    {
      no: first.no, name: first.name, weight: first.weight, hp: first.handicapPoints,
      agf: first.agf, form: first.form, kgs: first.daysSinceLastRace, s20: first.s20,
      bestTime: first.bestTime, start: first.programStartNumber, jockey: first.jockey,
      trainer: first.trainer, owner: first.owner, sire: first.sire, dam: first.dam, tack: first.tack
    },
    {
      no: 1, name: 'ERSELEFE', weight: 59.5, hp: 53,
      agf: null, form: 'K6K0K5K5K5K1', kgs: 7, s20: 20,
      bestTime: '2:16.31', start: 1, jockey: 'E.AKPINAR AP',
      trainer: 'KEM.ALTIN', owner: 'KEMAL ALTIN', sire: 'ARASLI', dam: 'ILIMLI', tack: ['KG', 'DB', 'SK']
    }
  );
  assert.equal(second.weight, 55);
  assert.equal(second.handicapPoints, 38);
  assert.equal(second.daysSinceLastRace, 11);

  assert.deepEqual(parseBulletinMetadata(bulletin), {
    date: '2026-12-11', city: 'Bursa', country: 'Türkiye', countryCode: 'TR', venueConfig: ''
  });
});

test('the tab and semicolon forms of the same card produce identical horses', () => {
  const toTabs = (line) => line.replace(/;/g, '\t');
  const tabBulletin = [
    'Bursa 11.12.2026 Cuma',
    '1. Koşu 14.00 Handikap 15 1900m Kum',
    toTabs(NEW_FORMAT_HEADER),
    '1\tERSELEFE KG DB SK\t4y k a\tARASLI\tILIMLI\t59,5\tE.AKPINAR AP\tKEMAL ALTIN\tKEM.ALTIN\t1\t\t53\tK6K0K5K5K5K1\t7\t20\t2:16.31',
    '2\tÇUBUKLU KG\t4y a a\tTAYKUT\tHAZİRANKIZI\t55\tO.ÖZTÜRK\tBARIŞ KARAGÖZ\tT.ÇEKİCİ\t4\t\t38\tÇ9Ç5Ç9K3K6K2\t11\t14\t2:16.49'
  ].join('\n');
  const semicolonBulletin = [
    'Bursa;(6. Yarış Günü);11/12/2026',
    '1. Kosu :   14.00;Handikap 15/DHÖ /H2; 4 Yaşlı Araplar; kg; 1900m; Kum',
    NEW_FORMAT_HEADER,
    ...NEW_FORMAT_ROWS.slice(0, 2)
  ].join('\n');
  const project = (race) => race.horses.map((horse) => ({
    no: horse.no, name: horse.name, weight: horse.weight, hp: horse.handicapPoints, agf: horse.agf,
    form: horse.form, kgs: horse.daysSinceLastRace, s20: horse.s20, bestTime: horse.bestTime,
    start: horse.programStartNumber, jockey: horse.jockey, trainer: horse.trainer,
    owner: horse.owner, sire: horse.sire, dam: horse.dam, tack: horse.tack
  }));

  const [tabRace] = parseRaces(tabBulletin);
  const [semicolonRace] = parseRaces(semicolonBulletin);

  assert.deepEqual(project(semicolonRace), project(tabRace));
  assert.equal(semicolonRace.horses[0].weight, 59.5, 'yarım kilo 59,5 / 59\\t5 olarak okunmalı');
  assert.equal(semicolonRace.distance, 1900);
  assert.equal(semicolonRace.surface, 'Kum');
});

test('the new format does not invent a 1–6 pool when the only official marker starts at race 2', () => {
  const menu = "7'Lİ PLASE;7'Lİ GANYAN;1. 3'LÜ GANYAN;1. ÇİFTE Bu koşudan başlar;GANYAN;İKİLİ;SIRALI İKİLİ;ÜÇLÜ BAHİS;PLASE;SABİT GANYAN;SABİT İKİLİ;SABİT SIRALI İKİLİ;SABİT İLK 2;SABİT İLK 3;SABİT İLK 4";
  const bulletin = [
    'Bursa;(6. Yarış Günü);11/12/2026',
    '1. Kosu :   14.00;Handikap 15; 4 Yaşlı Araplar; kg; 1900m; Kum',
    NEW_FORMAT_HEADER,
    ...NEW_FORMAT_ROWS.slice(0, 2),
    menu,
    '2. Kosu :   14.30;Handikap 15; 2 Yaşlı İngilizler; kg; 1400m; Kum',
    NEW_FORMAT_HEADER,
    ...NEW_FORMAT_ROWS.slice(0, 2),
    "6'LI GANYAN Bu koşudan başlar;2. ÇİFTE Bu koşudan başlar;GANYAN;İKİLİ;SIRALI İKİLİ;SABİT GANYAN;SABİT İKİLİ;SABİT SIRALI İKİLİ;SABİT İLK 2;SABİT İLK 3;SABİT İLK 4;SABİT İLK 5"
  ].join('\n');
  const races = parseRaces(bulletin);
  assert.deepEqual(races.map((race) => race.no), [1, 2]);
  assert.deepEqual(getPoolPlan(races, bulletin), [{ start: 2, ordinal: 1 }]);
});

test('a copied TJK program page keeps the venue unset and reads the condition line', () => {
  const page = [
    '11/12/2026 Cuma - Yarış Programı',
    'Bursa (6. Y.G.)',
    'İzmir (11. Y.G.)',
    'Karma',
    'Gulfstream Park ABD (YD 5)',
    'Kum: Normal Hava: 6 C, Çok Bulutlu, Nem % 93PDF Program | CSV Program | AGF Tablosu',
    '1. Koşu 14.00Handikap 15/DHÖ /H2 , 4 Yaşlı Araplar, 1900 Kum , E.İ.D. : 2.11.51',
    'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF',
    '1\tERSELEFE KG DB SK\t4y k a\tARASLI- ILIMLI / HALİD\t59,5\tE.AKPINAR AP\tKEMAL ALTIN\tKEM.ALTIN\t1\t53\t605551\t7\t20\t2.16.31\t\t%26(1)'
  ].join('\n');
  // The menu lists Bursa first whichever tab is open, so it must never become the venue.
  assert.equal(parseBulletinMetadata(page).city, '');
  const conditions = parseRaceConditions(page);
  assert.equal(conditions.trackCondition, 'normal');
  assert.equal(conditions.weather, 'cok bulutlu');
});

test('reads the bulletin İdm column as workoutTime and keeps En İyi D. apart from Ganyan', () => {
  const text = `1. Koşu 14.30 Handikap 15 1400m Kum
N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm
1\tDRAGON VICTORY (5) SK\t2y d e\tKLIMT (USA)- NO DELUSION (USA)\t57,5\tA.CEYLAN AP\tHASAN KARAKEÇİ\tN.KAYA\t11DS\t51\t114585\t59\t16\t1.30.45\t11,80\t%6(8)\t1.02.15
2\tROGER KING (1) KG DB\t2y d e\tFEARLESS KING (GB)- DEMİRCİ GÜZELİ\t54,5+2.00\tO.YILDIZ\tMAHMUT ÖZKAN\tH.DEMİRBAŞ\t1\t41\t661\t11\t20\t1.30.29\t6,10\t%11(5)\t-`;
  const parsed = parseRacesDetailed(text);
  assert.equal(parsed.warnings.length, 0);
  const [first, second] = parsed.races[0].horses;
  assert.equal(first.workoutTime, '1.02.15');
  assert.equal(first.bestTime, '1.30.45');
  assert.equal(first.odds, 11.8);
  assert.equal(first.s20, 16);
  assert.equal(first.programStartNumber, 11);
  assert.deepEqual(first.tack, ['SK', 'DS']);
  assert.equal(first.daysSinceLastRace, 59);
  assert.equal(second.workoutTime, '');
  assert.equal(second.weightExtra, 2);
  assert.equal(second.bestTime, '1.30.29');
});

// TJK also wraps inside a cell: a long owner/trainer cell breaks the row before the rest of the
// columns. The fragment must be joined back to the row, not read as an unreadable second row
// (the 13.12.2026 İzmir card blocked every coupon because of this).
test('joins a row that wraps inside a cell instead of blocking the bulletin', () => {
  const header = 'N\tAt İsmi\tYaş\tOrijin(Baba - Anne)\tSıklet\tJokey\tSahip\tAntrenör\tSt\tHP\tSon 6 Y.\tKGS\ts20\tEn İyi D.\tGny\tAGF\tİdm';
  const rows = [
    '1\tGÜRSELHAN DB SKG SK \t6y k g\tTAMERİNOĞLU- MERCANHANIM / BAMKA.3\t62\tB.BÜLBÜL\tDEMET ÇİFTÇİ\tA.ATAŞ\t7\t52\t063535\t10\t17\t2.16.13',
    '7.10\t%13(4)',
    '%12(4)\t',
    '9\tKIVIRCIK MEMET KG DB SK \t6y k a\tTAMERİNOĞLU- KALPKIRAN / UÇANBEY\t55\tM.GÖL ',
    'BAKIR FELHAN\tB.ÖZGÜR\t4\t38\t327576\t16\t14\t2.16.04',
    '9.90\t%10(6)',
    '%9(6)\t',
    '10\tAYBUGA KG \t4y a k\tSERDÜMEN- SABIKAKIZI / CAŞ\t52\tY.Ş.GÜMÜŞ\tAYSEL BAYDAN\tİ.H.BAYDAN\t1\t31\t484987\t9\t12\t2.18.71',
    '27.80\t%2(10)',
    '%1(10)\t'
  ];
  const detailed = parseRacesDetailed(['5. Koşu 16.30Handikap 14/DHÖ , 4 ve Yukarı Araplar, 1900 Kum', header, ...rows].join('\n'));
  const [race] = detailed.races;
  assert.equal(race.horses.length, 3);
  assert.deepEqual(detailed.warnings, []);
  const horse = race.horses.find((item) => item.name === 'KIVIRCIK MEMET');
  assert.equal(horse.jockey, 'M.GÖL');
  assert.equal(horse.owner, 'BAKIR FELHAN');
  assert.equal(horse.trainer, 'B.ÖZGÜR');
  assert.equal(horse.programStartNumber, 4);
  assert.equal(horse.handicapPoints, 38);
  assert.equal(horse.form, '327576');
  assert.equal(horse.daysSinceLastRace, 16);
  assert.equal(horse.s20, 14);
  assert.equal(horse.bestTime, '2.16.04');
  assert.equal(horse.odds, 9.9);
  assert.equal(horse.agf, 9);
  assert.deepEqual(horse.agfValues, [10, 9]);
});

// An orphaned value line (odds/AGF only) carries no horse; it used to be read as a runner with
// the AGF rank as its "name" and blocked the analysis.
test('does not read an orphaned value fragment as a horse row', () => {
  const header = 'N\tAt İsmi\tSıklet\tJokey\tAGF\tGny';
  const rows = [
    '1\tBİRİNCİ AT\t57\tA.YILMAZ\t%30(1)\t2,10',
    '2\tİKİNCİ AT\t56,5\tB.YILMAZ\t%20(2)\t3,40',
    '12\t%6(8)'
  ];
  const detailed = parseRacesDetailed(['3. Koşu 15.00Handikap 15, 1400 Kum', header, ...rows].join('\n'));
  const [race] = detailed.races;
  assert.equal(race.horses.length, 2);
  assert.deepEqual(detailed.warnings, []);
  assert.ok(race.horses.every((horse) => !/%/.test(horse.name)), 'AGF parçası at adı olmamalı');
});
