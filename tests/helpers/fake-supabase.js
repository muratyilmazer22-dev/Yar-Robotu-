// Testler için bellek içi Supabase REST (`learning_state`). Gerçek lib/cloud-store.js bunun
// üzerinden çalışır; böylece testler sahte bir depo arayüzünü değil, giden isteği sınar.
const { createCloudStore } = require('../../lib/cloud-store');

const ENV = { SUPABASE_URL: 'https://ornek.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test' };

function fakeSupabase(initial = {}, { env = ENV } = {}) {
  const rows = new Map();
  const set = (key, value, updatedAt = '2026-01-01T00:00:00.000Z') => rows.set(key, { owner_key: key, value, updated_at: updatedAt });
  for (const [key, value] of Object.entries(initial)) set(key, value);
  const requests = [];
  let failure = null;

  const reply = (status, body) => ({
    ok: status < 300, status,
    json: async () => body,
    text: async () => (body === null ? '' : JSON.stringify(body))
  });

  async function fetchImpl(url, init = {}) {
    const method = init.method || 'GET';
    const params = new URL(url).searchParams;
    requests.push({ method, url: String(url), headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if (failure instanceof Error) throw failure;
    if (failure) return reply(failure.status, { message: failure.message || '' });
    const prefer = init.headers?.Prefer || '';
    const eq = (name) => (params.get(name)?.startsWith('eq.') ? params.get(name).slice(3) : null);
    const returned = (list) => (prefer.includes('return=representation') ? list : null);

    if (method === 'POST') {
      const saved = [];
      for (const row of JSON.parse(init.body)) {
        if (rows.has(row.owner_key) && prefer.includes('ignore-duplicates')) continue;
        rows.set(row.owner_key, structuredClone(row));
        saved.push({ owner_key: row.owner_key });
      }
      return reply(201, returned(saved));
    }
    const like = params.get('owner_key')?.match(/^like\.(.*)\*$/)?.[1];
    let found = [...rows.values()].filter((row) => (eq('owner_key') === null || row.owner_key === eq('owner_key'))
      && (like === undefined || row.owner_key.startsWith(like))
      && (eq('updated_at') === null || row.updated_at === eq('updated_at')));
    if (method === 'PATCH') {
      for (const row of found) Object.assign(row, JSON.parse(init.body));
      return reply(200, returned(found.map((row) => ({ owner_key: row.owner_key }))));
    }
    if (method === 'DELETE') {
      for (const row of found) rows.delete(row.owner_key);
      return reply(204, null);
    }
    if (params.get('order') === 'owner_key.desc') found = found.sort((a, b) => (a.owner_key < b.owner_key ? 1 : -1));
    const offset = Number(params.get('offset') || 0);
    return reply(200, structuredClone(found.slice(offset, offset + Number(params.get('limit') || 1000))));
  }

  return {
    env, rows, requests, set, fetchImpl,
    value: (key) => rows.get(key)?.value,
    fail: (value) => { failure = value; },
    store: createCloudStore({ env, fetchImpl })
  };
}

function response() {
  return {
    headers: {}, statusCode: 200, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

// Kalite denetiminden geçen iki atlı koşu.
function race(raceDate, city, raceNo, { countryCode = 'TR', country = 'Türkiye', winner = 2 } = {}) {
  const other = winner === 2 ? 1 : 2;
  return {
    raceDate, city, raceNo,
    program: { country, countryCode, distance: 1400, surface: 'Kum', runners: [{ no: 1, horseNumber: 1, name: 'ALFA' }, { no: 2, horseNumber: 2, name: 'BETA' }] },
    results: { runners: [{ no: winner, horseNumber: winner, name: winner === 2 ? 'BETA' : 'ALFA', finishPosition: 1 }, { no: other, horseNumber: other, name: other === 2 ? 'BETA' : 'ALFA', finishPosition: 2 }] },
    sourceUrls: {}
  };
}

module.exports = { ENV, fakeSupabase, response, race };
