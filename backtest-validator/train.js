// YEREL BEYNİN KATSAYILARI: koşullu logit (kazanan = sahadaki en güçlü at), sırt cezalı Newton.
// Ön kabul "piyasa haklıdır" (AGF katsayısı 1, gerisi 0); veri yeterince konuşmadıkça katsayı oradan ayrılmaz.
// Ceza gücü yalnız eğitim günlerinin son çeyreğinde seçilir. Saf Node modülü; canlı puana dokunmaz.
const brain = require('../ai-strategist/local-brain');

const GRID = Object.freeze([10, 30, 100, 300, 1000]);
// 4-6 avcısının üç etkisi genel cezaya bağlı değildir: genel ceza (300-1000) az görülen bir işareti sıfıra
// ezerdi. Bu değer ilk avcı ölçümünden önce seçildi, sonuca bakıp değiştirilmez.
const HUNTER_RIDGE = 30;
const { KEYS, PRIOR, HUNTER } = brain;
const prior = Float64Array.from(KEYS, (key) => PRIOR[key] || 0);

// samples: [{ date, x: Float64Array[], win: [index] }]
function sampleOf(packet, winners, date) {
  const tempo = brain.expectedTempo(packet);
  const win = packet.horses.flatMap((horse, index) => (winners.includes(horse.number) ? [index] : []));
  return win.length ? { date, win, x: brain.featuresOf(packet).map((row, index) => Float64Array.from(KEYS, (key) => (key in row ? row[key] : tempo[index][key]))) } : null;
}

function chances(sample, w) {
  const u = sample.x.map((x) => { let sum = 0; for (let k = 0; k < w.length; k += 1) sum += x[k] * w[k]; return sum; });
  const top = Math.max(...u);
  const e = u.map((value) => Math.exp(value - top));
  const total = e.reduce((a, b) => a + b, 0);
  return e.map((value) => value / total);
}
const logLoss = (samples, w) => -samples.reduce((sum, sample) => { const p = chances(sample, w); return sum + sample.win.reduce((s, index) => s + Math.log(Math.max(1e-9, p[index])), 0) / sample.win.length; }, 0) / samples.length;

function solve(matrix, vector) {
  const n = vector.length;
  const L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i += 1) for (let j = 0; j <= i; j += 1) { let sum = matrix[i][j]; for (let k = 0; k < j; k += 1) sum -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(sum) : sum / L[j][j]; }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) { let sum = vector[i]; for (let k = 0; k < i; k += 1) sum -= L[i][k] * y[k]; y[i] = sum / L[i][i]; }
  for (let i = n - 1; i >= 0; i -= 1) { let sum = y[i]; for (let k = i + 1; k < n; k += 1) sum -= L[k][i] * y[k]; y[i] = sum / L[i][i]; }
  return y;
}

function newton(samples, general) {
  const n = KEYS.length;
  const ridge = KEYS.map((key) => (HUNTER.includes(key) ? Math.min(HUNTER_RIDGE, general) : general));
  const w = Float64Array.from(prior);
  for (let step = 0; step < 12; step += 1) {
    const gradient = Float64Array.from(w, (value, k) => -ridge[k] * (value - prior[k]));
    const hessian = Array.from({ length: n }, (_, k) => { const row = new Float64Array(n); row[k] = ridge[k]; return row; });
    for (const sample of samples) {
      const p = chances(sample, w);
      const mean = new Float64Array(n);
      sample.x.forEach((x, i) => { for (let k = 0; k < n; k += 1) mean[k] += p[i] * x[k]; });
      for (const index of sample.win) for (let k = 0; k < n; k += 1) gradient[k] += (sample.x[index][k] - mean[k]) / sample.win.length;
      sample.x.forEach((x, i) => { for (let a = 0; a < n; a += 1) { const da = p[i] * (x[a] - mean[a]); if (da) for (let b = 0; b <= a; b += 1) hessian[a][b] += da * (x[b] - mean[b]); } });
    }
    const move = solve(hessian, gradient);
    let size = 0;
    for (let k = 0; k < n; k += 1) { w[k] += move[k]; size = Math.max(size, Math.abs(move[k])); }
    if (size < 1e-6) break;
  }
  return w;
}

function fit(samples) {
  const days = [...new Set(samples.map((sample) => sample.date))].sort();
  const cut = days[Math.floor(days.length * 0.75)];
  const [early, late] = [samples.filter((sample) => sample.date < cut), samples.filter((sample) => sample.date >= cut)];
  const ridge = GRID.map((value) => ({ value, loss: logLoss(late, newton(early, value)) })).sort((a, b) => a.loss - b.loss)[0].value;
  const w = newton(samples, ridge);
  return { ridge, races: samples.length, from: days[0], to: days.at(-1), weights: Object.fromEntries(KEYS.map((key, k) => [key, Math.round(w[k] * 1e4) / 1e4])) };
}

module.exports = { fit, sampleOf, logLoss, vectorOf: (weights) => Float64Array.from(KEYS, (key) => weights[key] || 0) };
