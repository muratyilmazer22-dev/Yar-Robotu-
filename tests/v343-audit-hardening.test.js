// v343.0 — TAM DENETİM SERTLEŞTİRMESİ (audit hardening).
// Bu dosya, denetim sırasında ÖLÇÜLEN ve kilitlenmesi gereken değişmezleri kör test eder:
//   1) Bütçe merdiveni matematiği (kolon × birim = tutar, tutar ≤ bütçe) ve KURAL A monotonluğu
//      üç gerçek fikstürde (yerli 1,25 TL · yabancı 1,00 TL · altın kart 1,25 TL).
//   2) Parser gürültü/bozuk girdi dayanıklılığı (boş, çöp, NaN, negatif, yarım satır).
//   3) Puanlama dejenere at kümelerinde olasılık toplamı = 1 ve NaN/Infinity yok.
//   4) Denetimde kaldırılan ÖLÜ KOD'un geri gelmemesi (script.js).
//   5) Sürüm hizası + çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEDİ kanıtı.
//
// Bu test yalnız OKUR; puanlama ağırlığı, kupon matematiği ve çekirdek dosyalar DEĞİŞMEZ.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const fixture = (file) => fs.readFileSync(path.join(ROOT, 'fixtures', file), 'utf8');

const pipeline = require('../lib/pipeline');
const parser = require('../parser');
const scoring = require('../scoring');
const unitPrice = require('../lib/unit-price');

const BUDGETS = [80, 120, 160, 240, 300, 400, 600, 900, 1200];

function ladder(file, unit) {
  const text = fixture(file);
  const rows = [];
  for (const budget of BUDGETS) {
    const out = pipeline.runAnalysisPipeline(text, { budget, unit });
    assert.equal(out.ok, true, `${file} ${budget} TL planı kurulmalı`);
    assert.equal(out.stageErrors.length, 0, `${file} ${budget} TL aşama hatası olmamalı`);
    const plan = out.plan;
    // (a) kolon × birim = tutar (kayan nokta toleransı)
    assert.ok(Math.abs(plan.columns * unit - plan.total) < 1e-6, `${file} ${budget} TL: kolon×birim=tutar`);
    // (b) tutar bütçeyi aşmaz
    assert.ok(plan.total <= budget + 1e-6, `${file} ${budget} TL: bütçe aşılmamalı (${plan.total})`);
    // (c) her ayak en az 1 at
    assert.ok(plan.counts.every((count) => Number.isSafeInteger(count) && count >= 1), `${file} ${budget} TL: sayaç ≥ 1`);
    rows.push(plan.counts);
  }
  return rows;
}

test('v343 kör test: bütçe merdiveni matematiği ve KURAL A monotonluğu (yerli/yabancı/altın)', () => {
  const cases = [
    ['izmir-2026-09-12-r1-r6.txt', 1.25],
    ['tampa-bay-downs-2026-12-16-sim.txt', 1.0],
    ['istanbul-2026-11-15-r1-r6.txt', 1.25]
  ];
  for (const [file, unit] of cases) {
    const rows = ladder(file, unit);
    // KURAL A: bütçe artınca hiçbir ayak KÜÇÜLMEZ.
    for (let index = 1; index < rows.length; index += 1) {
      const previous = rows[index - 1];
      const current = rows[index];
      for (let leg = 0; leg < current.length; leg += 1) {
        assert.ok(current[leg] >= previous[leg], `${file}: ${BUDGETS[index]} TL'de ${leg + 1}. ayak küçüldü (KURAL A ihlali)`);
      }
    }
  }
});

test('v343 kör test: altın kart 600 TL planı değişmedi (432 kolon / 540 TL)', () => {
  const out = pipeline.runAnalysisPipeline(fixture('istanbul-2026-11-15-r1-r6.txt'), { budget: 600, unit: 1.25 });
  assert.equal(out.ok, true);
  assert.equal(out.plan.columns, 432, 'altın kart kolon');
  assert.equal(out.plan.total, 540, 'altın kart tutar');
  assert.deepEqual(out.plan.counts, [3, 3, 1, 4, 3, 4], 'altın kart sayaçları');
});

test('v343 kör test: yabancı kart birim fiyatı 1,00 TL ve kolon×birim=tutar', () => {
  const out = pipeline.runAnalysisPipeline(fixture('tampa-bay-downs-2026-12-16-sim.txt'), { budget: 96, unit: 1.0 });
  assert.equal(out.ok, true);
  assert.ok(Math.abs(out.plan.columns * 1.0 - out.plan.total) < 1e-6);
  assert.ok(out.plan.total <= 96 + 1e-6);
  // Yerli/yabancı birim fiyat kararı tek kaynaktan: 1,25 / 1,00.
  assert.equal(unitPrice.resolveUnitPrice({ rawText: 'Gulfstream Park\nİkramiye: 19.845 $\n1\tAT (USA)' }).price, 1.0);
  assert.equal(unitPrice.resolveUnitPrice({ rawText: 'İZMİR 12.09.2026 Cumartesi\n1. Koşu' }).price, 1.25);
});

test('v343 kör test: parser bozuk/gürültülü girdide çökmez ve non-finite sayı sızdırmaz', () => {
  const cases = [
    '',
    'asdkjhasd lorem ipsum 12345 !!!',
    '1. Koşu 14.00 1200m Kum\nAt No\tAt İsmi\tYaş\tSiklet\tJokey\tHP\tSon 6\tGny\tAGF',
    '1. Koşu\n1\tAT ONE\t4\t55\tJ.DOE',
    '1. Koşu\n1\tAT NEG\t4\t-55\tJ\t-40\t9-9-9\t-3,2\t%-25',
    '1. Koşu\n1\tAT NAN\t4\tNaN\tJ\tNaN\tNaN\tNaN\tNaN'
  ];
  for (const text of cases) {
    let parsed;
    assert.doesNotThrow(() => { parsed = parser.parseRacesDetailed(text); }, 'parser çökmemeli');
    for (const race of parsed.races || []) {
      for (const horse of race.horses || []) {
        for (const field of ['weight', 'hp', 'agf', 'odds', 'number']) {
          const value = horse[field];
          if (value === null || value === undefined) continue;
          assert.ok(Number.isFinite(Number(value)), `non-finite ${field} sızdı: ${value}`);
        }
      }
    }
  }
});

test('v343 kör test: dejenere at kümelerinde olasılık toplamı 1 ve NaN/Infinity yok', () => {
  const weights = scoring.BASE_WEIGHTS;
  const sets = [
    [],
    [{ number: 1, name: 'A', features: { rating: 80, market: 60 } }],
    [{ number: 1, name: 'A', features: {} }, { number: 2, name: 'B', features: {} }],
    [{ number: 1, name: 'A', features: { rating: 50 } }, { number: 2, name: 'B', features: { rating: 50 } }],
    [{ number: 1, name: 'A', features: { rating: NaN, market: Infinity } }, { number: 2, name: 'B', features: { rating: -Infinity } }]
  ];
  for (const horses of sets) {
    const probabilities = scoring.raceWinProbabilities(horses, weights);
    assert.equal(probabilities.length, horses.length);
    for (const probability of probabilities) {
      assert.ok(Number.isFinite(probability) && probability >= 0 && probability <= 1, `geçersiz olasılık: ${probability}`);
    }
    if (horses.length) {
      const total = probabilities.reduce((sum, value) => sum + value, 0);
      assert.ok(Math.abs(total - 1) < 1e-6, `olasılık toplamı 1 olmalı (${total})`);
    }
  }
});

test('v343 denetim: kaldırılan ölü kod geri gelmez (script.js)', () => {
  const script = read('script.js');
  // Denetimde kaldırılan vestigial durum/zamanlayıcı/fonksiyon adları yeniden eklenmemeli.
  assert.doesNotMatch(script, /\bdatabaseMemoryVersion\b/, 'databaseMemoryVersion ölü değişken geri gelmemeli');
  assert.doesNotMatch(script, /\blastRaceDynamics\b/, 'lastRaceDynamics ölü değişken geri gelmemeli');
  assert.doesNotMatch(script, /\blearningUpdateTimer\b/, 'learningUpdateTimer ölü zamanlayıcı geri gelmemeli');
  assert.doesNotMatch(script, /\bactivePanelName\b/, 'activePanelName ölü fonksiyon geri gelmemeli');
});

test('v343 denetim: sürüm hizası ve çekirdek (CORE_LOCK 25 dosya) DEĞİŞMEDİ', () => {
  const worker = read('service-worker.js').match(/CACHE_NAME = "([^"]+)"/)[1];
  assert.equal(worker, 'race-analysis-shell-v343.0');
  assert.match(read('index.html'), /Sürüm v343\.0/);
  assert.match(read('script.js'), /const APP_VERSION = "v343.0";/);
  assert.match(read('AGENTS.md'), /- Cache: `race-analysis-shell-v343\.0`/);

  const lock = JSON.parse(read('CORE_LOCK.json'));
  const files = lock.files || {};
  assert.equal(Object.keys(files).length, 25, '25 çekirdek dosya');
  for (const [file, expected] of Object.entries(files)) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
    assert.equal(actual, expected, `${file} çekirdek hash birebir olmalı (v343 yalnız arayüz/temizlik)`);
  }
});
