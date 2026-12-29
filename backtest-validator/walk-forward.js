// İLERİYE DOĞRU KÖR SINAV. Yerel Beyin her haftayı YALNIZ önceki haftaların sonucundan öğrenerek çözer; ilk 30
// gün yalnız öğrenmeye ayrılır ve sınava girmez. Haftalar birbirinden bağımsızdır, 4 iş parçacığında çözülür.
const os = require('node:os');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { fit, sampleOf } = require('./train');
const brain = require('../ai-strategist/local-brain');
const { validate } = require('../ai-strategist/validate');

const LEARN_DAYS = 30;
const FOLD_DAYS = 7;
const DAY = 86_400_000;
const plus = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

// items: [{ key, date, packet, winners }] → hafta sınırları
function folds(items) {
  const days = items.map((item) => item.date).sort();
  const list = [];
  for (let from = plus(days[0], LEARN_DAYS); from <= days.at(-1); from = plus(from, FOLD_DAYS)) list.push([from, plus(from, FOLD_DAYS)]);
  return list;
}

function solveFold(items, [from, to]) {
  const learned = fit(items.filter((item) => item.date < from).map((item) => sampleOf(item.packet, item.winners, item.date)).filter(Boolean));
  const answers = {};
  for (const { key, date, packet } of items) {
    if (date < from || date >= to) continue;
    const { answer, detail } = brain.interpret(packet, { weights: learned.weights });
    const checked = validate(answer, packet);
    if (!checked.ok) throw new Error(`${key}: ${checked.errors.join(' · ')}`);
    answers[key] = { triple: answer.triple, hidden: answer.hidden?.number ?? null, win: detail.win };
  }
  return { from, to, ridge: learned.ridge, races: learned.races, trainedTo: learned.to, answers };
}

async function run(items) {
  const queue = folds(items);
  const results = [];
  await Promise.all(Array.from({ length: Math.min(4, os.availableParallelism(), queue.length) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { walkForward: items } });
    const next = () => { const fold = queue.pop(); if (fold) worker.postMessage(fold); else { worker.terminate(); resolve(); } };
    worker.on('message', (result) => { results.push(result); next(); });
    worker.on('error', reject);
    next();
  })));
  results.sort((a, b) => (a.from < b.from ? -1 : 1));
  return { from: results[0].from, folds: results.map(({ answers, ...fold }) => ({ ...fold, solved: Object.keys(answers).length })), answers: Object.assign({}, ...results.map((result) => result.answers)) };
}

module.exports = { LEARN_DAYS, FOLD_DAYS, folds, solveFold, run };

if (!isMainThread && workerData?.walkForward) parentPort.on('message', (fold) => parentPort.postMessage(solveFold(workerData.walkForward, fold)));
