const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./api/result-image-ocr");
const { clientIp, validateRecognizedText } = handler;

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("rate limiting uses the platform forwarded client address before the socket", () => {
  assert.equal(clientIp({ "x-forwarded-for": "203.0.113.7, 10.0.0.2" }, { remoteAddress: "10.0.0.1" }), "203.0.113.7");
  assert.equal(clientIp({ "x-real-ip": "198.51.100.4" }, { remoteAddress: "10.0.0.1" }), "198.51.100.4");
  assert.equal(clientIp({}, { remoteAddress: "::1" }), "::1");
});

test("result image OCR rejects unsupported methods", async () => {
  const res = createResponse();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "POST");
});

test("result image OCR requires JSON", async () => {
  const res = createResponse();
  await handler({ method: "POST", headers: { "content-type": "text/plain" }, body: {} }, res);
  assert.equal(res.statusCode, 415);
});

test("result image OCR rejects invalid data URLs before calling a model", async () => {
  const res = createResponse();
  await handler({ method: "POST", headers: { "content-type": "application/json" }, body: { image: "data:image/gif;base64,R0lGODlh" } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /JPG, PNG veya WebP/);
});

test("result image OCR rejects unsupported extraction modes", async () => {
  const res = createResponse();
  await handler({ method: "POST", headers: { "content-type": "application/json" }, body: { image: "", mode: "unknown" } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /okuma türü geçersiz/);
});

test("result image OCR accepts the general memory extraction mode", async () => {
  const res = createResponse();
  await handler({ method: "POST", headers: { "content-type": "application/json" }, body: { image: "invalid", mode: "memory" } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Yalnızca 3 MB/);
});

test("result image OCR verifies image signatures", async () => {
  const res = createResponse();
  await handler({ method: "POST", headers: { "content-type": "application/json" }, body: { image: `data:image/jpeg;base64,${Buffer.from("not an image").toString("base64")}` } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Görsel biçimi doğrulanamadı/);
});
test("result OCR rejects text without a verifiable finish order", () => {
  assert.equal(validateRecognizedText("[NO_RACE_RESULTS]", "result"), null);
  assert.equal(validateRecognizedText("1. Koşu 14:00\nAt No | At İsmi | Sıra\n3 | KIR AT | 1\n5 | KARA AT | 2", "result"), null);
  assert.equal(validateRecognizedText("KIR AT kazandı", "result"), "no-result-order");
});

test("result OCR accepts the compact page rows the result tab can read", () => {
  const { validateRecognizedText } = require("./api/result-image-ocr");
  assert.equal(validateRecognizedText("1. Koşu\nS At İsmi Derece Gny\n1 ALFA(4) 1.24.71 4,25\n2 BETA(1) 1.25.10 3,10", "result"), null);
  assert.equal(validateRecognizedText("1. Koşu\nALFA\nBETA", "result"), "no-result-order");
});

test("notes OCR reports an explicit empty result instead of returning a placeholder", () => {
  assert.equal(validateRecognizedText("[NO_EXPERT_NOTES]", "notes"), "no-notes");
  assert.equal(validateRecognizedText("1. Koşu: banko 4", "notes"), null);
});
