// Kör ölçümün kart okuyucuları: resmî TJK dosyaları (yerli ve yabancı) → { program, kazanan, ikramiye }.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseResults, programText, loadForeignCards } = require('../scripts/foreign-cards');
const { loadDomesticMeetings } = require('../scripts/domestic-meetings');

const RESULTS = [
  'Newcastle Birleşik Krallık;(0. Yarış Günü);02/09/2026',
  '1. Kosu 16.15;Handikap; 3 Yaşlı İngilizler; kg; 2040m; TAPETA;;;;Rekor Derece :',
  '1;KAZANAN (GB);4y d a;A;B;54;J;S;T;1;%3(1)  %0(0);60;;3,70;',
  'GANYAN(4) :3,70 TL, İKİLİ(3/4) :18,70 TL',
  '6. Kosu : HANDİKAP 60-80 11.45;Handikap;;;;;;;;Rekor Derece :',
  "[(2)ERUPTION (AUS),(7)ARTOIS (AUS),] eküridir.GANYAN(4) :3,70 TL, GANYAN(5) :3,70 TL, 1. 6'LI GANYAN(3/2/10/2,12/5/4,5) :70.088,25 TL, 1. 5'Lİ GANYAN(2/10/2,12/5/4,5) :1,00 TL",
  '8. Kosu 19.45;Handikap;;;;;;;;Rekor Derece :',
  "GANYAN(7) :12,80 TL, 2. 6'LI GANYAN(6/10/6/7/5/7) :Bilen çıkmamıştır, 187,128.90 TL devretmiştir., 5'Lİ GANYAN(10/6/7/5/7) :12,00 TL"
].join('\r\n');

test('resmî sonuç dosyası: kazanan ganyandan, ikramiye yalnız ödendiyse okunur', () => {
  assert.deepEqual(parseResults(RESULTS), { winners: { 1: [4], 6: [4, 5], 8: [7] }, payouts: { 6: 70088.25 } });
  assert.deepEqual(parseResults(''), { winners: {}, payouts: {} });
  assert.equal(programText('\ufeffAt No;H;Son 6 Yarış\r\n1;60;123456;9\r\n'), 'At No;H;Son 6 Yarış;KGS\n1;60;123456;9\n');
});

test('kart toplama: yarış yok, sonuç bekleniyor ve okunamadı ayrı ayrı bildirilir', async () => {
  const fetchText = async (url) => {
    if (url.includes('Bozuk')) throw new Error('HTTP 503');
    if (url.includes('Yok')) return null;
    if (url.includes('Bekleyen') && url.includes('Sonuclari')) return '';
    return url.includes('Sonuclari') ? RESULTS : 'program';
  };
  const { cards, failed, waiting } = await loadForeignCards({ from: '2026-12-28', to: '2026-12-28', venues: ['Tampa Bay Downs ABD', 'Yok', 'Bekleyen', 'Bozuk'], fetchText });
  assert.deepEqual(cards.map((card) => [card.date, card.venue, card.winners[8]]), [['2026-12-28', 'Tampa Bay Downs ABD', [7]]]);
  assert.deepEqual([failed.length, waiting], [1, ['2026-12-28 Bekleyen']]);
});

test('yerli toplantı okuma: sonuç yok ya da eksik ve okunamadı ayrı bildirilir', async () => {
  const fetchText = async (url) => {
    if (url.includes('Kocaeli')) throw new Error('HTTP 503');
    if (url.includes('Bursa')) return null;
    return url.includes('Sonuclari') ? '' : 'program';
  };
  const { data, failed, waiting } = await loadDomesticMeetings({ from: '2026-12-28', to: '2026-12-28', cities: ['Adana', 'Bursa', 'Kocaeli'], fetchText });
  assert.deepEqual(data, { rows: [], payouts: {}, apprentices: {} });
  assert.deepEqual([failed, waiting], [['2026-12-28 Kocaeli: HTTP 503'], ['2026-12-28 Adana']]);
});
