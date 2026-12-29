// Yarış Muhakeme Ortağı — çağıran taraf. Söz hiçbir durumda reddedilmez: hata, boş çıktı, bozuk çıktı ve
// zaman aşımı `unavailable` döner, ana uygulama etkilenmez. Motor ayrı Worker'dadır; takılırsa kapatılır.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./validate'), require('./snapshot'), require('./text-tr'));
  else root.RaceReasoningHost = factory(root.RaceReasoningValidate, root.RaceReasoningSnapshot, root.RaceReasoningText);
})(typeof globalThis === 'undefined' ? this : globalThis, function (validate, snapshots, text) {
  const TIMEOUT_MS = 2000;
  const openWorker = () => new Worker('/src/reasoning/worker.js');

  function explain(input, { timeoutMs = TIMEOUT_MS, createWorker = openWorker } = {}) {
    return new Promise((done) => {
      let snapshot = null;
      let worker = null;
      let timer = null;
      let settled = false;
      const finish = (output) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { worker?.terminate(); } catch { /* Worker zaten kapanmış olabilir. */ }
        done(output);
      };
      const fail = (reason) => finish(validate.unavailable(reason, snapshot?.id ?? null));
      try {
        snapshot = snapshots.capture(input);
        if (!validate.snapshotOk(snapshot) || !snapshot.races.some((race) => race.horses.length)) { fail('no_snapshot'); return; }
        worker = createWorker();
        timer = setTimeout(() => fail('timeout'), timeoutMs);
        worker.onerror = () => fail('engine_error');
        worker.onmessage = (event) => {
          try {
            if (event.data === null || event.data === undefined) { fail('empty_output'); return; }
            const output = validate.sanitize(event.data, snapshot, text.render);
            if (output) finish(output); else fail('invalid_output');
          } catch { fail('invalid_output'); }
        };
        worker.postMessage(snapshot);
      } catch { fail('engine_error'); }
    });
  }

  return { TIMEOUT_MS, explain };
});
