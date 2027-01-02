// v351.0 — Tek bulut deposu (Supabase), resmî yarış arşivi ve TJK CSV içe aktarımı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCloudStore } = require('../lib/cloud-store');
const { loadArchive, saveRaces, clearArchiveCache } = require('../lib/archive-store');
const { buildMeeting, fillDamSires, importArchive, csvUrl } = require('../import-tjk-history');
const { buildSnapshot } = require('../scripts/export-archive-file');
const { computeAndStoreWalkForward, readStoredWalkForward } = require('../lib/walk-forward-store');
const { fakeSupabase, race } = require('./helpers/fake-supabase');

const ROOT = path.join(__dirname, '..');

test('gizli anahtar yalnız apikey başlığıyla gider; JWT anahtar ayrıca Bearer olur; anahtarsız depo yoktur', async () => {
  const modern = fakeSupabase();
  await modern.store.ping();
  assert.equal(modern.requests[0].headers.apikey, 'sb_secret_test');
  assert.equal(modern.requests[0].headers.Authorization, undefined);
  const legacy = fakeSupabase({}, { env: { SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOi' } });
  await legacy.store.ping();
  assert.equal(legacy.requests[0].headers.Authorization, 'Bearer eyJhbGciOi');
  assert.match(legacy.requests[0].url, /^https:\/\/x\.supabase\.co\/rest\/v1\/learning_state\?/);
  assert.equal(createCloudStore({ env: {} }), null);
});

test('önek listesi sayfalıdır, yeniden eskiye gelir ve eski günleri okumaz', async () => {
  const cloud = fakeSupabase({ 'u:ali:x': 1 });
  for (let day = 1; day <= 28; day += 1) for (const city of ['A', 'B', 'C', 'D', 'E']) cloud.set(`archive:2026-10-${String(day).padStart(2, '0')}:${city}`, { day });
  const all = await cloud.store.list('archive:');
  assert.equal(all.length, 140);
  assert.equal(all[0].key, 'archive:2026-10-28:E');
  cloud.requests.length = 0;
  const recent = await cloud.store.list('archive:', { since: 'archive:2026-10-27' });
  assert.equal(recent.length, 10);
  assert.equal(cloud.requests.length, 1);
});

test('hatalar sessiz kalmaz: kod ve durum taşır', async () => {
  const cloud = fakeSupabase();
  for (const [failure, code] of [[{ status: 404 }, 'cloud_table_missing'], [{ status: 401 }, 'cloud_auth_failed'], [{ status: 500 }, 'supabase_500'], [new Error('ağ'), 'cloud_unavailable']]) {
    cloud.fail(failure);
    await assert.rejects(cloud.store.get('x'), (error) => error.code === code);
  }
});

test('arşiv = yerleşik dosya + Supabase; aynı koşuda Supabase kaydı geçerlidir', async () => {
  const cloud = fakeSupabase();
  const file = () => ({ rows: [race('2026-12-01', 'Adana', 1, { winner: 1 }), race('2026-12-05', 'Adana', 1, { winner: 1 })], meta: { complete: true, lastDate: '2026-12-05' } });
  await saveRaces([race('2026-12-05', 'Adana', 1), race('2026-12-06', 'İzmir', 2)], { store: cloud.store });
  await saveRaces([race('2026-12-06', 'İzmir', 1)], { store: cloud.store });
  assert.equal(cloud.value('archive:2026-12-06:İzmir').races.length, 2, 'aynı toplantının önceki koşusu korunur');

  const archive = await loadArchive({ store: cloud.store, file, maxAgeMs: 0 });
  assert.deepEqual(archive.rows.map((row) => `${row.race_date} ${row.city} ${row.race_no}`), ['2026-12-06 İzmir 1', '2026-12-06 İzmir 2', '2026-12-05 Adana 1', '2026-12-01 Adana 1']);
  assert.equal(archive.rows[2].results.runners[0].horseNumber, 2);
  assert.equal(archive.source, 'file+supabase');
  assert.equal(archive.cloud.ok, true);
});

test('Supabase kapanırsa dosya çalışır, hata yazılır ve hatalı okuma önbelleğe alınmaz', async () => {
  clearArchiveCache();
  const cloud = fakeSupabase({ 'archive:2026-12-06:Adana': { races: [race('2026-12-06', 'Adana', 1)] } });
  const file = () => ({ rows: [race('2026-12-05', 'Adana', 1)], meta: { complete: true, lastDate: '2026-12-05' } });
  cloud.fail(new Error('ağ'));
  const down = await loadArchive({ store: cloud.store, file });
  assert.equal(down.source, 'file');
  assert.equal(down.cloud.error, 'cloud_unavailable');
  cloud.fail(null);
  assert.equal((await loadArchive({ store: cloud.store, file })).rows.length, 2, 'bir sonraki istek yeniden dener');
  clearArchiveCache();
});

// ------------------------------------------------------------------ içe aktarma
const RESULT = `1. Kosu :   14.00;Maiden /DHÖW; 2 Yaşlı İngilizler; 1400m; Kum;;;;Rekor Derece :1.24.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Derece;Ganyan;Fark;Geç Çıkış
1;HEYBETLİ;2y;A;B;57;J1;S;T;3;%40(1);50;1.26.10;2,10;;
2;NAZLI;2y;A;B;57;J2;S;T;1;%30(2);48;1.26.50;3,10;2 Boy;
3;KARTAL;2y;A;B;57;J3;S;T;2;%30(3);40;1.27.00;4,10;1 Boy;
2. Kosu :  ETHEM MENDERES KOŞUSU 14.30;Şartlı 3; 3 Yaşlı İngilizler; 1600m; Kum;;;;Rekor Derece :1.34.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Derece;Ganyan;Fark;Geç Çıkış
1;POYRAZ;3y;A;B;57;J1;S;T;2;%60(1);60;1.36.10;1,60;;
2;MELTEM;3y;A;B;57;J2;S;T;1;%40(2);55;1.36.50;2,60;2 Boy;`;
const PROGRAM = `1. Kosu :   14.00;Maiden /DHÖW; 2 Yaşlı İngilizler; 1400m; Kum;;;;Rekor Derece :1.24.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;En İyi D.
1;KARTAL;2y d;A;B;57;J3;S;T;2;%30(3);40;456;21;15;1.27.30
2;NAZLI;2y d;A;B;57;J2;S;T;1;%30(2);48;234;14;16;1.26.90
3;HEYBETLİ (IRE);2y d;A;B;57;J1;S;T;3;%40(1);50;211;14;18;1.26.20
2. Kosu :  ETHEM MENDERES KOŞUSU 14.30;Şartlı 3; 3 Yaşlı İngilizler; 1600m; Kum;;;;Rekor Derece :1.34.07
At No;At İsmi;Yaş;Orijin(Baba);Orijin(Anne);Kilo;Jokey Adı;Sahip Adı;Antrenör Adı;St;AGF;H;Son 6 Yarış;KGS;s20;En İyi D.
1;MELTEM;3y d;A;B;57;J2;S;T;1;%40(2);55;312;21;15;1.36.30
2;POYRAZ;3y d;A;B;57;J1;S;T;2;%60(1);60;111;14;18;1.36.00`;
const meeting = (extra = {}) => ({ resultCsv: RESULT, programCsv: PROGRAM, date: '2026-12-06', city: 'Adana', warnings: [], ...extra });

test('sonuç dosyasındaki sıra numarası at numarası sayılmaz; gerçek numara programdan gelir', () => {
  const races = buildMeeting(meeting());
  assert.deepEqual(races.map((item) => item.raceNo), [1, 2], 'adı olan koşu önceki koşuya karışmaz');
  const winner = races[0].results.runners.find((runner) => runner.finishPosition === 1);
  assert.equal(winner.horseNumber, 3, 'ülke eki (IRE) eşleşmeyi bozmaz');
  const card = races[0].program.runners.find((runner) => runner.horseNumber === 3);
  assert.deepEqual([card.form, card.daysSinceLastRace, card.s20], ['211', 14, 18]);
  assert.equal(races[1].results.runners.find((runner) => runner.finishPosition === 1).horseNumber, 2);
});

test('zehirlenme kalkanı: numarası doğrulanamayan koşu arşive yazılmaz ve nedeni bildirilir', () => {
  const noProgram = meeting({ programCsv: null });
  assert.deepEqual(buildMeeting(noProgram), []);
  assert.match(noProgram.warnings[0], /doğrulanamadığı için yazılmadı/);
  const renamed = meeting({ programCsv: PROGRAM.replace('NAZLI', 'BAŞKA AT') });
  assert.deepEqual(buildMeeting(renamed).map((item) => item.raceNo), [2]);
  assert.match(renamed.warnings.join(' '), /1\. koşu: NAZLI programda bulunamadı/);
});

test('kısrak babası arşivden anne adıyla tamamlanır; çelişkili adda boş kalır, var olan değişmez', () => {
  const rowOf = (...runners) => ({ program: { runners } });
  const archive = [rowOf({ dam: 'BERTINORO', damSire: 'BERTOLINI (USA)' }, { dam: 'RENGİN', damSire: 'A' }), rowOf({ dam: 'RENGİN', damSire: 'B' }, { dam: 'YENİ', damSire: '' })];
  const [filled] = fillDamSires([rowOf({ dam: 'BERTINORO' }, { dam: 'RENGİN' }, { dam: 'YENİ' }, { dam: 'BERTINORO', damSire: 'KENDİ' })], archive);
  assert.deepEqual(filled.program.runners.map((runner) => runner.damSire), ['BERTOLINI (USA)', '', '', 'KENDİ']);
});

test('pist durumu bilinmeyen eski koşu pist uyumundan silinmez; farklı durum sayılmaz', () => {
  const context = require('../lib/race-context');
  const starts = (trackCondition) => context.createIndex([1, 2].map((raceNo) => {
    const row = race(`2026-11-0${raceNo}`, 'Adana', raceNo);
    row.program.trackCondition = trackCondition;
    return { ...row, race_date: row.raceDate, race_no: raceNo, sourceUrls: { tjk: 'https://www.tjk.org/x' } };
  }));
  const fit = (condition) => context.scoreForHorse(starts(condition), 'BETA', { surface: 'Kum', trackCondition: 'Normal', date: '2026-12-01' })?.trackFit ?? null;
  assert.ok(Number.isFinite(fit('')));
  assert.equal(fit(''), fit('Normal'));
  assert.equal(fit('Ağır'), null);
});

test('günlük içe aktarma yalnız yeni veya daha zengin kaydı yazar; prova hiçbir şey yazmaz', async () => {
  const cloud = fakeSupabase();
  const asked = [];
  const fetchText = async (url) => {
    asked.push(url);
    if (url === csvUrl('GunlukYarisSonuclari', '2026-12-06', 'Adana')) return RESULT;
    return url === csvUrl('GunlukYarisProgrami', '2026-12-06', 'Adana') ? PROGRAM : null;
  };
  const options = { startDate: '2026-12-06', endDate: '2026-12-06', store: cloud.store, fetchText, fetchBytes: async () => null, cities: ['Adana', 'İzmir'] };
  // Günler yerleşik dosyada da olabileceği için yazılan sayı yerine kayıt içeriği denetlenir.
  assert.equal((await importArchive({ ...options, dryRun: true })).writtenRaces, 0);
  assert.equal(cloud.rows.size, 0);
  const first = await importArchive(options);
  assert.equal(first.fetchedCompleteRaces, 2);
  assert.equal(asked.some((url) => url.includes('GunlukYarisProgrami') && url.includes('zmir')), false, 'yarış olmayan pistin programı istenmez');
  assert.equal((await importArchive(options)).writtenRaces, 0, 'aynı gün ikinci kez yazılmaz');
  assert.match(csvUrl('GunlukYarisProgrami', '2026-12-06', 'Şanlıurfa'), /2026\/2026-12-06\/CSV\/GunlukYarisProgrami\/06\.12\.2026-%C5%9Eanl%C4%B1urfa-/);
  clearArchiveCache();
});

test('dışa aktarma yalnız doğrulanmış yerli koşuyu dosyaya koyar', () => {
  const broken = race('2026-12-02', 'Adana', 2);
  broken.results.runners = [];
  const foreign = race('2026-12-02', 'Ascot (GB)', 1, { countryCode: 'GB', country: 'Birleşik Krallık' });
  const snapshot = buildSnapshot([race('2026-12-01', 'Adana', 1), broken, foreign].map((row) => ({ ...row, race_date: row.raceDate, race_no: row.raceNo })));
  assert.equal(snapshot.meta.rows, 1);
  assert.equal(snapshot.meta.complete, true);
  assert.equal(snapshot.rows[0].raceDate, undefined);
});

test('geri test raporu ortak kayıtta saklanır ve oradan okunur', async () => {
  const cloud = fakeSupabase();
  assert.equal(await readStoredWalkForward({ store: cloud.store }), null);
  const rows = [race('2026-12-01', 'Adana', 1)].map((row) => ({ ...row, race_date: row.raceDate, race_no: row.raceNo }));
  const saved = await computeAndStoreWalkForward({ store: cloud.store, archive: async () => ({ rows }) });
  assert.equal((await readStoredWalkForward({ store: cloud.store })).fingerprint, saved.fingerprint);
});

test('eski bulut sağlayıcısından üretim yüzeyinde iz kalmaz; gizli anahtar istemciye girmez', () => {
  const files = ['index.html', 'script.js', 'firebase-memory-loader.js', 'import-tjk-history.js', '.env.example', 'README.md', 'KURULUM_VE_KURTARMA.md', 'package.json', 'vercel.json'];
  for (const dir of ['api', 'lib', 'lib/serverless', 'scripts', '.github/workflows', 'docs']) {
    for (const name of fs.readdirSync(path.join(ROOT, dir))) if (/\.(js|yml|md)$/.test(name) && !/\.test\.js$|^SURUM-GECMISI/.test(name)) files.push(`${dir}/${name}`);
  }
  for (const file of files) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(source, /\bneon\b|DATABASE_URL|POSTGRES_URL|drizzle/i, file);
    assert.doesNotMatch(source, /sb_secret_[A-Za-z0-9]{6,}|eyJ[A-Za-z0-9_-]{20,}\./, `${file} gizli anahtar içeremez`);
  }
});
