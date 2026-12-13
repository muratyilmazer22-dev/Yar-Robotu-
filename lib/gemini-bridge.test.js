// Bridge verification for Google AI Studio (Gemini). The production app reaches a generative
// model only through the OCR adapter (api/result-image-ocr.js, model "google/gemini-3-flash" via
// the Vercel AI Gateway). This test proves the same path answers a ping once a key is configured;
// without a key it skips so CI stays green.
//
// Key precedence: GOOGLE_API_KEY / GEMINI_API_KEY (direct Gemini API) then AI_GATEWAY_API_KEY
// (Vercel AI Gateway). Never log the key.
const test = require('node:test');
const assert = require('node:assert/strict');

const GEMINI_KEY = String(process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || '').trim();
const GATEWAY_KEY = String(process.env.AI_GATEWAY_API_KEY || '').trim();
const hasKey = Boolean(GEMINI_KEY || GATEWAY_KEY);

test('Google AI Studio bridge answers a ping when a key is configured', {
  skip: hasKey ? false : 'GOOGLE_API_KEY / GEMINI_API_KEY / AI_GATEWAY_API_KEY tanimli degil',
  timeout: 25000
}, async () => {
  if (GEMINI_KEY) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Sadece OK yaz.' }] }],
          generationConfig: { maxOutputTokens: 64, thinkingConfig: { thinkingBudget: 0 } }
        })
      }
    );
    assert.equal(response.status, 200, `Gemini HTTP ${response.status}`);
    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    assert.ok(typeof text === 'string' && text.trim().length > 0, 'Gemini metin dondurmedi');
    return;
  }
  const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${GATEWAY_KEY}` },
    body: JSON.stringify({ model: 'google/gemini-3-flash', messages: [{ role: 'user', content: 'ping' }], max_tokens: 8 })
  });
  assert.equal(response.status, 200, `AI Gateway HTTP ${response.status}`);
  const payload = await response.json();
  assert.ok(payload?.choices?.[0]?.message?.content, 'AI Gateway metin dondurmedi');
});
