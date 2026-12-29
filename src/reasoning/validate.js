// Yarış Muhakeme Ortağı — şema ve kanıt doğrulayıcı (saf; DOM, ağ, saat, rastgelelik yok).
//
// Kanıt iki biçimdedir: { path, value } snapshot'tan birebir okunur; { op, from, value } snapshot
// yollarından yeniden hesaplanır. Tutmayan iddia atılır, bilinmeyen alan reddedilir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceReasoningValidate = factory();
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  const SNAPSHOT_SCHEMA = 'race-snapshot@1';
  const OUTPUT_SCHEMA = 'reasoning-output@1';
  const CODES = Object.freeze([
    'BUDGET_OVER', 'COLUMN_MISMATCH', 'SINGLE_NOT_TOP', 'SINGLE_THIN_EVIDENCE', 'SCORE_WORKOUT_WEAK', 'TRACK_MISFIT',
    'DISTANCE_MISFIT', 'AGF_ODDS_GAP', 'AGF_SCORE_GAP', 'TOP_SCORE_LEFT_OUT', 'HISTORY_RISK', 'SCORE_WORKOUT_MISSING'
  ]);
  const SUPPORT_CODES = Object.freeze(['SINGLE_CASE', 'COUPON_SHAPE']);
  const RISK_CODES = Object.freeze([...CODES, 'NO_MEASURED_CONFLICT']);
  const QUESTION_CODES = Object.freeze(['KEEP_SINGLE', 'FIT_BUDGET', 'CHECK_COUPON_MATH']);
  const REASONS = Object.freeze(['timeout', 'engine_error', 'empty_output', 'invalid_output', 'no_snapshot']);

  // ---------------------------------------------------------------- şema
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const str = (value) => typeof value === 'string';
  const num = (value) => typeof value === 'number' && Number.isFinite(value);
  const bool = (value) => typeof value === 'boolean';
  const orNull = (check) => (value) => value === null || check(value);
  const oneOf = (...allowed) => (value) => allowed.includes(value);
  const list = (check) => (value) => Array.isArray(value) && value.every((item) => check(item));
  const shape = (fields) => (value) => isObject(value)
    && Object.keys(value).every((key) => Object.hasOwn(fields, key))
    && Object.entries(fields).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]));
  const mapOf = (check) => (value) => isObject(value) && Object.values(value).every((item) => check(item));

  const HORSE = {
    no: num, name: str, score: orNull(num), scoreRank: orNull(num), agf: orNull(num), agfRank: orNull(num),
    odds: orNull(num), oddsRank: orNull(num), hp: orNull(num), kgs: orNull(num), weightKg: orNull(num),
    last6: orNull(str), wins: orNull(num), workoutFit: orNull(num), workoutTime: orNull(str),
    trackFit: orNull(num), distanceFit: orNull(num), coverage: orNull(num), independentCoverage: orNull(num),
    rankWithoutMarket: orNull(num), nullReasons: mapOf(oneOf('absent', 'empty', 'invalid'))
  };
  const snapshotOk = shape({
    schema: oneOf(SNAPSHOT_SCHEMA), id: str, capturedAt: str,
    meta: shape({ date: str, city: str, foreign: bool, unitPrice: orNull(num), budgetTL: orNull(num) }),
    races: list(shape({ no: num, type: str, distance: orNull(num), surface: orNull(str), riskKey: str, fieldSize: num, horses: list(shape(HORSE)) })),
    coupons: list(shape({
      ordinal: num, columns: orNull(num), totalTL: orNull(num), budgetTL: orNull(num),
      legs: list(shape({ raceNo: num, units: num, selected: list(num), firstOut: orNull(num), isSingle: bool }))
    })),
    history: shape({
      singles: orNull(shape({ hits: num, total: num })),
      riskContexts: list(shape({ key: str, samples: num, losses: num }))
    })
  });

  // ---------------------------------------------------------------- kanıt
  const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
  function resolve(snapshot, path) {
    if (!str(path) || !path.startsWith('/')) return undefined;
    let node = snapshot;
    for (const part of path.slice(1).split('/')) {
      if (node === null || typeof node !== 'object' || !Object.hasOwn(node, part)) return undefined;
      node = node[part];
    }
    return node !== null && typeof node === 'object' ? undefined : node;
  }
  const OPS = Object.freeze({
    diff: (values) => (values.length === 2 ? values[0] - values[1] : NaN),
    product: (values) => values.reduce((total, value) => total * value, 1),
    // [kolon, ayaktaki seçim, (birim fiyat)] → ayağa bir seçim daha eklenirse kolon ya da tutar.
    one_more: ([columns, units, price = 1]) => (columns / units) * (units + 1) * price
  });
  function compute(snapshot, op, from) {
    if (!Object.hasOwn(OPS, op) || !Array.isArray(from) || !from.length) return null;
    const values = from.map((path) => resolve(snapshot, path));
    if (!values.every(num)) return null;
    const value = round2(OPS[op](values));
    return num(value) ? value : null;
  }
  const at = (snapshot, path) => ({ path, value: resolve(snapshot, path) });
  const derived = (snapshot, op, from) => ({ op, from, value: compute(snapshot, op, from) });
  function evidenceOk(snapshot, item) {
    if (shape({ path: str, value: (value) => value === null || num(value) || str(value) || bool(value) })(item)) {
      return resolve(snapshot, item.path) === item.value;
    }
    return shape({ op: str, from: list(str), value: num })(item) && compute(snapshot, item.op, item.from) === item.value;
  }
  const claimOk = (snapshot, claim) => claim.evidence.length > 0 && claim.evidence.every((item) => evidenceOk(snapshot, item));

  // ---------------------------------------------------------------- çıktı
  const claimShape = (codes) => shape({ code: oneOf(...codes), evidence: list(isObject) });
  const outputOk = shape({
    schema: oneOf(OUTPUT_SCHEMA), snapshotId: orNull(str), status: oneOf('ok', 'partial', 'unavailable'),
    reason: orNull(oneOf(...REASONS)),
    contradictions: list(shape({
      code: oneOf(...CODES), severity: oneOf('HIGH', 'MEDIUM', 'LOW'), raceNo: orNull(num), horseNo: orNull(num), evidence: list(isObject)
    })),
    dataHonesty: shape({
      missing: list(shape({ path: str, reason: oneOf('absent', 'empty', 'invalid') })),
      trueZero: list(shape({ path: str, value: oneOf(0) }))
    }),
    scenarios: list(shape({
      raceNo: orNull(num), support: claimShape(SUPPORT_CODES), risk: claimShape(RISK_CODES), question: claimShape(QUESTION_CODES)
    })),
    textTr: str
  });

  // Geçerli çıktıdan yalnız kanıtı tutan iddiaları bırakır. Şema bozuksa null döner.
  function sanitize(output, snapshot, render) {
    if (!outputOk(output) || output.status === 'unavailable' || output.snapshotId !== snapshot.id) return null;
    const horseKnown = (row) => {
      if (row.raceNo === null) return row.horseNo === null;
      const race = snapshot.races.find((item) => item.no === row.raceNo);
      return Boolean(race) && (row.horseNo === null || race.horses.some((horse) => horse.no === row.horseNo));
    };
    const contradictions = output.contradictions.filter((row) => horseKnown(row) && claimOk(snapshot, row));
    const scenarios = output.scenarios.filter((row) => horseKnown({ ...row, horseNo: null })
      && [row.support, row.risk, row.question].every((claim) => claimOk(snapshot, claim)));
    const missing = output.dataHonesty.missing.filter((row) => resolve(snapshot, row.path) === null);
    const trueZero = output.dataHonesty.trueZero.filter((row) => resolve(snapshot, row.path) === 0);
    const dropped = output.contradictions.length + output.scenarios.length + output.dataHonesty.missing.length + output.dataHonesty.trueZero.length
      - contradictions.length - scenarios.length - missing.length - trueZero.length;
    const clean = { ...output, status: dropped ? 'partial' : output.status, contradictions, scenarios, dataHonesty: { missing, trueZero } };
    // Metin her zaman doğrulanmış JSON'dan yeniden üretilir; dışarıdan gelen metin gösterilmez.
    return { ...clean, textTr: render(clean, snapshot) };
  }

  function unavailable(reason, snapshotId = null) {
    return {
      schema: OUTPUT_SCHEMA, snapshotId, status: 'unavailable', reason, contradictions: [],
      dataHonesty: { missing: [], trueZero: [] }, scenarios: [], textTr: ''
    };
  }

  return { SNAPSHOT_SCHEMA, OUTPUT_SCHEMA, CODES, SUPPORT_CODES, RISK_CODES, QUESTION_CODES, REASONS, snapshotOk, outputOk, resolve, compute, at, derived, evidenceOk, sanitize, unavailable };
});
