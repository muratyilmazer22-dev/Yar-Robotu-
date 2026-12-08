// Read-only client for the AI Studio OpenHands bridge. The bridge exposes the TJK result
// bulletins it already stores (including the foreign meetings the domestic importer never
// follows), so the archive can read them without a Neon write path of its own.
//
// The bridge URL and token come from the environment. The token is optional because the bridge
// may be open inside the AI Studio deployment, but when OPENHANDS_BRIDGE_TOKEN is set it is sent
// as a Bearer token. No secret is ever logged.
const DEFAULT_BASE_URL = 'https://ais-dev-4qfjjf5b72hjnlcp2oh716-488332160385.europe-west1.run.app/api/bridge/openhands';
const DEFAULT_TIMEOUT_MS = 15000;

function bridgeBaseUrl(env = process.env) {
  const configured = String(env.OPENHANDS_BRIDGE_URL || '').trim();
  return (configured || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function bridgeToken(env = process.env) {
  return String(env.OPENHANDS_BRIDGE_TOKEN || '').trim();
}

// An operator can switch the bridge off (for example during an AI Studio outage) without
// changing code; the archive then keeps serving Neon rows only.
function bridgeEnabled(env = process.env) {
  return !['1', 'true', 'yes'].includes(String(env.OPENHANDS_BRIDGE_DISABLED || '').trim().toLowerCase());
}

function bridgeError(code, message, extra = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function firstDefined(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

function normalizeBulletin(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const key = String(firstDefined(raw.bulletinKey, raw.bulletin_key, raw.key, raw.id) || '').trim();
  const hipodrom = String(firstDefined(raw.hipodrom, raw.venue, raw.racecourse, raw.track) || '').trim();
  const raceDate = String(firstDefined(raw.raceDate, raw.race_date, raw.date) || '').slice(0, 10);
  const canonicalText = String(firstDefined(raw.canonicalText, raw.canonical_text, raw.sourceText, raw.source_text, raw.text, raw.body) || '');
  const rawCsv = String(firstDefined(raw.rawCsv, raw.raw_csv, raw.csv) || '');
  const sourceUrl = String(firstDefined(raw.sourceUrl, raw.source_url, raw.url) || '');
  const csvUrl = String(firstDefined(raw.csvUrl, raw.csv_url) || '');
  const isDomesticValue = firstDefined(raw.isDomestic, raw.is_domestic);
  return {
    bulletinKey: key,
    hipodrom,
    raceDate,
    canonicalText,
    rawCsv,
    sourceUrl,
    csvUrl,
    isDomestic: isDomesticValue === undefined ? null : Boolean(isDomesticValue),
    raceCount: Number(firstDefined(raw.raceCount, raw.race_count) || 0) || 0,
    runnerCount: Number(firstDefined(raw.runnerCount, raw.runner_count) || 0) || 0
  };
}

// The bridge may answer with a bare array, `{bulletins}`, `{items}`, `{data}` or `{result}`.
// Every shape is normalized to one list plus a total.
function bulletinList(body) {
  const candidates = [body, body?.data, body?.result, body?.payload];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return { list: candidate, total: candidate.length };
    if (!candidate || typeof candidate !== 'object') continue;
    for (const key of ['bulletins', 'items', 'results', 'rows']) {
      if (Array.isArray(candidate[key])) {
        const total = firstDefined(candidate.total, candidate.count, candidate.meta?.total, candidate.pagination?.total);
        return { list: candidate[key], total: total === undefined ? candidate[key].length : Number(total) || 0 };
      }
    }
  }
  return { list: [], total: 0 };
}

async function requestJson(path, { query, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch, baseUrl = bridgeBaseUrl(), token = bridgeToken() } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw bridgeError('bridge_fetch_unavailable', 'The AI Studio bridge client has no fetch implementation.');
  }
  const url = new URL(`${baseUrl}/${String(path).replace(/^\/+/, '')}`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  const timeout = Number(timeoutMs);
  const signal = Number.isFinite(timeout) && timeout > 0 ? AbortSignal.timeout(timeout) : undefined;
  try {
    response = await fetchImpl(url, { method: 'GET', headers, signal });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw bridgeError('bridge_timeout', `The AI Studio bridge did not answer ${path} within ${timeoutMs} ms.`);
    }
    throw bridgeError('bridge_unreachable', `The AI Studio bridge could not be reached for ${path}.`, { cause: error?.code || error?.name });
  }

  const text = await response.text().catch(() => '');
  let body = null;
  if (text) {
    try { body = JSON.parse(text); } catch { body = null; }
  }
  if (!response.ok) {
    throw bridgeError('bridge_http_error', `The AI Studio bridge answered ${response.status} for ${path}.`, {
      status: response.status,
      body
    });
  }
  if (body === null) {
    throw bridgeError('bridge_invalid_json', `The AI Studio bridge returned a non-JSON body for ${path}.`);
  }
  return body;
}

async function listBulletins({ isDomestic, from, to, venue, limit = 100, offset = 0, ...options } = {}) {
  const body = await requestJson('bulletins', {
    ...options,
    query: {
      isDomestic: isDomestic === undefined ? undefined : isDomestic ? 'true' : 'false',
      from,
      to,
      venue,
      limit,
      offset
    }
  });
  const { list, total } = bulletinList(body);
  return {
    bulletins: list.map(normalizeBulletin).filter(Boolean),
    total
  };
}

async function getBulletin(bulletinKey, options = {}) {
  if (!bulletinKey) throw bridgeError('bridge_bulletin_key_missing', 'A bulletin key is required.');
  const body = await requestJson(`bulletins/${encodeURIComponent(bulletinKey)}`, options);
  return normalizeBulletin(body?.bulletin || body?.data?.bulletin || body?.data || body);
}

async function getStatus(options = {}) {
  return requestJson('status', options);
}

async function getMemory(query = {}, options = {}) {
  return requestJson('memory', { ...options, query });
}

async function getHorse(query = {}, options = {}) {
  return requestJson('horse', { ...options, query });
}

async function getJockeyTrainer(query = {}, options = {}) {
  return requestJson('jockey-trainer', { ...options, query });
}

module.exports = {
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  bridgeBaseUrl,
  bridgeToken,
  bridgeEnabled,
  bridgeError,
  normalizeBulletin,
  bulletinList,
  requestJson,
  listBulletins,
  getBulletin,
  getStatus,
  getMemory,
  getHorse,
  getJockeyTrainer
};
