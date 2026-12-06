const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./api/result-image-ocr");
const { clientIp } = handler;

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
