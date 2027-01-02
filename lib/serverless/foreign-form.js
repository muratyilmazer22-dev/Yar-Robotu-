// Yabancı karttaki atların geçmişi (lib/foreign-form-store.js). Yalnız okur; yalnız istenen günden önceki sonuçlar.
// GET /api/foreign-form?date=YYYY-MM-DD&names=AD1,AD2   adlar lib/foreign-form.js `horseKey` biçiminde
const { recordsFor } = require('../foreign-form-store');

const MAX_NAMES = 400;

function createForeignFormHandler({ read = recordsFor } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const date = String(req.query?.date || '');
    const names = [...new Set(String(req.query?.names || '').split(',').filter(Boolean))];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !names.length || names.length > MAX_NAMES || names.some((name) => !/^[A-Z0-9]{1,60}$/.test(name))) {
      return res.status(400).json({ error: 'A race date (YYYY-MM-DD) and horse names are required.' });
    }
    try {
      return res.status(200).json(await read({ date, names }));
    } catch (error) {
      console.error('[foreign-form]', error?.code || error?.message);
      return res.status(503).json({ error: 'Foreign horse history is temporarily unavailable.' });
    }
  };
}

module.exports = createForeignFormHandler();
module.exports.createForeignFormHandler = createForeignFormHandler;
