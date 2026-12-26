#!/usr/bin/env node
'use strict';
// `npm run dev` — yerel sunucu. Vercel CLI ve internet gerektirmez: statik dosyaları sunar,
// `/api/*` isteklerini vercel.json yönlendirmeleriyle aynı `api/` işleyicilerine verir.
// Bulut anahtarı yoksa işleyiciler kendi "bağlı değil" yanıtını döner; uygulama yerelde çalışır.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DEFAULT_PORT = 8080;
const BODY_LIMIT = 4 * 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8'
};

function loadEnv(root) {
  for (const name of ['.env.development.local', '.env']) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) process.loadEnvFile(file);
  }
}

// Gizli dosyalar, bağımlılıklar ve sunucu kaynakları tarayıcıya verilmez.
function staticFile(root, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  const parts = relative.split(/[\\/]+/).filter(Boolean);
  if (parts.some((part) => part.startsWith('.') || part === 'node_modules')) return null;
  if (parts[0] === 'api') return null;
  let file = path.join(root, ...parts);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

function rewrite(rules, url) {
  const rule = rules.find((item) => item.source === url.pathname);
  if (!rule) return url;
  const target = new URL(rule.destination, url);
  for (const [key, value] of url.searchParams) {
    if (!target.searchParams.has(key)) target.searchParams.append(key, value);
  }
  return target;
}

function apiModule(root, pathname) {
  const name = pathname.replace(/^\/api\//, '').replace(/\/+$/, '');
  if (!/^[a-z0-9-]+$/i.test(name)) return null;
  const file = path.join(root, 'api', `${name}.js`);
  return fs.existsSync(file) ? require(file) : null;
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size <= BODY_LIMIT) chunks.push(chunk);
    });
    request.on('end', () => {
      if (size > BODY_LIMIT) return reject(Object.assign(new Error('too_large'), { status: 413 }));
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    request.on('error', reject);
  });
}

function decorate(response) {
  response.status = (code) => { response.statusCode = code; return response; };
  response.json = (value) => {
    if (!response.getHeader('Content-Type')) response.setHeader('Content-Type', TYPES['.json']);
    response.end(JSON.stringify(value));
    return response;
  };
  response.send = (value) => {
    if (value === undefined || value === null) response.end();
    else if (typeof value === 'string' || Buffer.isBuffer(value)) response.end(value);
    else response.json(value);
    return response;
  };
  return response;
}

async function handleApi(root, rules, request, response, url) {
  const target = rewrite(rules, url);
  // Hesap anahtarı yoksa yerelde giriş kapalıdır; bu bir hata değildir (konsola 503 düşmesin).
  if (target.searchParams.get('route') === 'firebase-config' && !process.env.apiKey) {
    return decorate(response).status(200).json({ configured: false, message: 'Yerel mod: hesap girişi yapılandırılmadı.' });
  }
  const handler = apiModule(root, target.pathname);
  decorate(response);
  if (typeof handler !== 'function') return response.status(404).json({ error: 'Unknown API route.' });
  const raw = ['GET', 'HEAD'].includes(request.method) ? '' : await readBody(request);
  request.query = Object.fromEntries(target.searchParams);
  request.url = `${target.pathname}${target.search}`;
  if (raw) {
    const type = String(request.headers['content-type'] || '');
    try {
      request.body = type.includes('application/json') ? JSON.parse(raw) : raw;
    } catch {
      return response.status(400).json({ error: 'Geçersiz JSON gövdesi.' });
    }
  }
  return handler(request, response);
}

function createServer({ root = ROOT } = {}) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const rules = config.rewrites || [];
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        await handleApi(root, rules, request, response, url);
        return;
      }
      const file = staticFile(root, url.pathname);
      if (!file) {
        response.writeHead(404, { 'Content-Type': TYPES['.txt'] });
        response.end('Bulunamadı');
        return;
      }
      response.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      fs.createReadStream(file).pipe(response);
    } catch (error) {
      console.error(`${request.method} ${request.url}:`, error.message);
      if (!response.headersSent) response.writeHead(error.status || 500, { 'Content-Type': TYPES['.json'] });
      response.end(JSON.stringify({ error: 'Yerel sunucu hatası.' }));
    }
  });
}

function main() {
  loadEnv(ROOT);
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${port} kullanımda. Başka bir port verin: PORT=3001 npm run dev`
      : error.message);
    process.exit(1);
  });
  server.listen(port, host, () => {
    console.log(`Yarış Robotu yerelde çalışıyor: http://localhost:${port}`);
    console.log('Durdurmak için Ctrl+C.');
  });
}

if (require.main === module) main();

module.exports = { createServer, staticFile, rewrite };
