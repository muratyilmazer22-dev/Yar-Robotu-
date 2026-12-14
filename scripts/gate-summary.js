#!/usr/bin/env node
// Automatic archive-growth summary: runs the three gates and writes one consolidated report.
//
// The archive only grows when a new data/archive-domestic.json.gz is committed. This script turns
// the gate numbers into a durable, reviewable summary (data/gate-summary.json for machines,
// docs/GATE-SUMMARY.md for humans) and appends a history entry only when the archive/metrics
// actually change, so the committed file does not churn on every run.
//
// Usage:
//   npm run gate:summary                 # regenerate the summary files
//   npm run gate:summary -- --check      # print + fail only on a masking leak
//   npm run gate:summary -- --check --fail-on-stale   # also fail if the committed summary is stale
//   npm run gate:summary -- --json       # machine output
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_FILE = path.join('data', 'gate-summary.json');
const DOC_FILE = path.join('docs', 'GATE-SUMMARY.md');
const HISTORY_LIMIT = 120;

function argValue(name, fallback = null) {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const defaultGates = {
  model: (options) => require('./model-gate').evaluate(Number(options.limit) || 0),
  coupon: (options) => require('./coupon-gate').evaluate({ limit: Number(options.limit) || 0 }),
  signal: (options) => require('./signal-gate').run({ limit: Number(options.limit) || 0 })
};

function collect(options = {}) {
  const gates = options.gates || defaultGates;
  return {
    model: gates.model(options),
    coupon: gates.coupon(options),
    signal: gates.signal(options)
  };
}

function compactModel(model) {
  return {
    top1: model?.model?.top1 ?? null,
    top3: model?.model?.top3 ?? null,
    marketTop1: model?.market?.top1 ?? null,
    marketTop3: model?.market?.top3 ?? null,
    pTop1: model?.paired?.top1?.p ?? null,
    pTop3: model?.paired?.top3?.p ?? null,
    beatsMarket: Boolean(model?.verdict?.beatsMarketTop1 || model?.verdict?.beatsMarketTop3)
  };
}

function compactCoupon(coupon) {
  const pick = (summary) => ({
    rate4: summary?.rate4 ?? null,
    rate5: summary?.rate5 ?? null,
    rate6: summary?.rate6 ?? null
  });
  return {
    budget: coupon?.archive?.budget ?? null,
    pools: coupon?.archive?.pools ?? null,
    all: {
      live: pick(coupon?.all?.live),
      union: pick(coupon?.all?.union),
      market: pick(coupon?.all?.market),
      break: pick(coupon?.all?.break)
    },
    test: coupon?.test ? {
      live: pick(coupon.test.live),
      union: pick(coupon.test.union),
      market: pick(coupon.test.market),
      break: pick(coupon.test.break)
    } : null,
    pairedTest: coupon?.pairedTest || null,
    candidateReady: Boolean(coupon?.verdict?.candidateReady),
    maskingVerified: Boolean(coupon?.masking?.verified)
  };
}

function compactSignals(signal) {
  return (signal?.signals || []).map((entry) => ({
    key: entry.key,
    feature: entry.feature,
    horses: entry.horses,
    ready: entry.ready,
    verdict: entry.verdict
  }));
}

function fingerprint(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

function headline(model, coupon, signals) {
  const parts = [];
  parts.push(model.beatsMarket ? 'model piyasayı geçiyor' : 'model piyasayı geçmiyor');
  const live5 = coupon.all.live.rate5;
  const test5 = coupon.test?.live?.rate5;
  parts.push(`canlı 5/6+ tüm arşiv %${live5}${Number.isFinite(test5) ? ` · test %${test5}` : ''}`);
  parts.push(coupon.candidateReady ? 'kupon adayı HAZIR' : 'kupon değişikliği gerekçesiz');
  const ready = signals.filter((entry) => entry.ready).length;
  parts.push(`sinyal kapsamı hazır ${ready}/${signals.length}`);
  return parts.join(' · ');
}

function summarize(collected, generatedAt) {
  const model = compactModel(collected.model);
  const coupon = compactCoupon(collected.coupon);
  const signals = compactSignals(collected.signal);
  const archive = {
    rows: collected.coupon?.archive?.rows ?? collected.signal?.archive?.rows ?? null,
    scoredRaces: collected.coupon?.archive?.scoredRaces ?? null,
    pools: collected.coupon?.archive?.pools ?? null,
    from: collected.coupon?.archive?.from ?? collected.signal?.archive?.from ?? null,
    to: collected.coupon?.archive?.to ?? collected.signal?.archive?.to ?? null,
    budget: collected.coupon?.archive?.budget ?? null,
    unit: collected.coupon?.archive?.unit ?? null
  };
  const body = { schema: 1, generatedAt: generatedAt || new Date().toISOString(), archive, model, coupon, signals };
  body.headline = headline(model, coupon, signals);
  body.fingerprint = fingerprint({ archive, model, coupon, signals });
  return body;
}

function readExisting(dir = '.') {
  const file = path.join(dir, DATA_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function isStale(existing, summary) {
  if (!existing || !existing.latest) return true;
  return existing.latest.fingerprint !== summary.fingerprint;
}

function historyEntry(summary) {
  return {
    generatedAt: summary.generatedAt,
    fingerprint: summary.fingerprint,
    archive: summary.archive,
    model: summary.model,
    coupon: summary.coupon,
    signals: summary.signals,
    headline: summary.headline
  };
}

function formatMarkdown(payload) {
  const { latest, history } = payload;
  const pct = (value) => (Number.isFinite(value) ? `${value}%` : '—');
  const row = (label, values) => `| ${label} | ${values.join(' | ')} |`;
  const lines = [];
  lines.push('# Kapı özeti (otomatik)');
  lines.push('');
  lines.push('Bu dosya `npm run gate:summary` tarafından üretilir. Arşiv büyüdükçe (yeni `data/archive-domestic.json.gz`) zamanlanmış iş yeniden çalışır ve yalnızca ölçümler değişince yeni bir geçmiş satırı ekler. Elle düzenlemeyin.');
  lines.push('');
  lines.push(`- Üretildi: ${latest.generatedAt}`);
  lines.push(`- Arşiv: ${latest.archive.rows} satır · ${latest.archive.scoredRaces} puanlanan koşu · ${latest.archive.pools} havuz · ${latest.archive.from} → ${latest.archive.to}`);
  lines.push(`- Parmak izi: \`${latest.fingerprint}\``);
  lines.push(`- Özet: ${latest.headline}`);
  lines.push('');
  lines.push('## Model vs piyasa');
  lines.push('');
  lines.push('| | top-1 | top-3 |');
  lines.push('| --- | --- | --- |');
  lines.push(`| Model | ${pct(latest.model.top1)} | ${pct(latest.model.top3)} |`);
  lines.push(`| Piyasa | ${pct(latest.model.marketTop1)} | ${pct(latest.model.marketTop3)} |`);
  lines.push('');
  lines.push(`Eşleşmiş McNemar: top-1 p=${latest.model.pTop1} · top-3 p=${latest.model.pTop3} · hüküm: **${latest.model.beatsMarket ? 'model piyasayı geçiyor' : 'model piyasayı geçmiyor'}**`);
  lines.push('');
  lines.push('## Kupon (canlı vs adaylar)');
  lines.push('');
  lines.push('| Politika | Tüm arşiv 4/6+ · 5/6+ · 6/6 | Test 4/6+ · 5/6+ · 6/6 |');
  lines.push('| --- | --- | --- |');
  for (const policy of ['live', 'union', 'market', 'break']) {
    const all = latest.coupon.all[policy];
    const test = latest.coupon.test ? latest.coupon.test[policy] : null;
    lines.push(`| ${policy} | ${pct(all.rate4)} · ${pct(all.rate5)} · ${pct(all.rate6)} | ${test ? `${pct(test.rate4)} · ${pct(test.rate5)} · ${pct(test.rate6)}` : '—'} |`);
  }
  if (latest.coupon.pairedTest) {
    const p = latest.coupon.pairedTest;
    lines.push('');
    lines.push(`Eşleşmiş test: union-vs-live 5/6+ p=${p.union_vs_live_5.p} · market-vs-live p=${p.market_vs_live_5.p} · break-vs-live p=${p.break_vs_live_5.p}`);
  }
  lines.push('');
  lines.push(`Kupon adayı: **${latest.coupon.candidateReady ? 'HAZIR (test yarısında anlamlı)' : 'hazır değil (in-sample fark dış örnekleme taşınmıyor)'}** · gizleme ${latest.coupon.maskingVerified ? 'doğrulandı' : 'BAŞARISIZ'}`);
  lines.push('');
  lines.push('## Sinyal kapsamı (KGS / form / En İyi D.)');
  lines.push('');
  lines.push('| Sinyal | At | Koşu | Gün | Hazır | Hüküm |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const entry of latest.signals) {
    lines.push(`| ${entry.key} → ${entry.feature} | ${entry.horses} | — | — | ${entry.ready ? 'evet' : 'hayır'} | ${entry.verdict} |`);
  }
  lines.push('');
  lines.push('## Geçmiş (yalnızca ölçüm değişince büyür)');
  lines.push('');
  lines.push('| Tarih | Satır | Havuz | Model top-3 | Piyasa top-3 | Canlı 5/6+ | Test canlı 5/6+ | Aday |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const entry of [...history].reverse()) {
    lines.push(`| ${entry.generatedAt.slice(0, 10)} | ${entry.archive.rows} | ${entry.archive.pools} | ${pct(entry.model.top3)} | ${pct(entry.model.marketTop3)} | ${pct(entry.coupon.all.live.rate5)} | ${entry.coupon.test ? pct(entry.coupon.test.live.rate5) : '—'} | ${entry.coupon.candidateReady ? 'HAZIR' : 'hayır'} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function writeFiles(summary, dir = '.') {
  const existing = readExisting(dir);
  const history = Array.isArray(existing?.history) ? [...existing.history] : [];
  const last = history.at(-1);
  if (last && last.fingerprint === summary.fingerprint) {
    return { changed: false, payload: existing };
  }
  history.push(historyEntry(summary));
  const payload = { schema: 1, latest: summary, history: history.slice(-HISTORY_LIMIT) };
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, DATA_FILE), `${JSON.stringify(payload, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, DOC_FILE), formatMarkdown(payload));
  return { changed: true, payload };
}

function run(options = {}) {
  const dir = options.dir || '.';
  const collected = collect(options);
  const summary = summarize(collected, options.now);
  const existing = readExisting(dir);
  const stale = isStale(existing, summary);
  const result = { summary, stale, changed: false };
  if (options.check) return result;
  const written = writeFiles(summary, dir);
  result.changed = written.changed;
  result.payload = written.payload;
  return result;
}

if (require.main === module) {
  try {
    const check = process.argv.includes('--check');
    const failOnStale = process.argv.includes('--fail-on-stale');
    const result = run({ check, limit: argValue('limit', 0), dir: argValue('dir', '.') });
    if (process.argv.includes('--json')) console.log(JSON.stringify(result.summary, null, 2));
    else console.log(formatMarkdown({ latest: result.summary, history: readExisting(argValue('dir', '.'))?.history || [historyEntry(result.summary)] }));
    if (!result.summary.coupon.maskingVerified) {
      console.error('HATA: kupon kapısı gizleme doğrulaması başarısız.');
      process.exit(1);
    }
    if (check && failOnStale && result.stale) {
      console.error('HATA: committed özet arşivle uyumsuz; `npm run gate:summary` çalıştırıp commit edin.');
      process.exit(2);
    }
    if (!check) console.log(result.changed ? 'Özet güncellendi (yeni ölçüm).' : 'Özet değişmedi (arşiv/metrik aynı).');
  } catch (error) {
    console.error(error?.message || String(error));
    process.exit(1);
  }
}

module.exports = { collect, summarize, fingerprint, writeFiles, readExisting, isStale, formatMarkdown, run, defaultGates };
