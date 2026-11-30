import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAlioJobs, fetchQnetCert, serviceKeyFromEnv } from './alio.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = resolve(root, 'index.html');
const envPath = resolve(root, '.env');

if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

const getServiceKey = () => serviceKeyFromEnv(process.env.DATA_GO_KR_KEY);

const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = {
  jobs: { expiresAt: 0, payload: null },
  cert: { expiresAt: 0, payload: null },
};

async function fetchLiveJobs(force = false) {
  const now = Date.now();
  if (!force && cache.jobs.payload && cache.jobs.expiresAt > now) return cache.jobs.payload;
  const payload = await fetchAlioJobs(getServiceKey());
  cache.jobs = { expiresAt: now + CACHE_TTL_MS, payload };
  return payload;
}

async function fetchLiveCert(force = false) {
  const now = Date.now();
  if (!force && cache.cert.payload && cache.cert.expiresAt > now) return cache.cert.payload;
  const payload = await fetchQnetCert(getServiceKey());
  cache.cert = { expiresAt: now + CACHE_TTL_MS, payload };
  return payload;
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function sendStatic(response, filePath, contentType) {
  try {
    const data = await readFile(filePath);
    response.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=3600' });
    response.end(data);
  } catch {
    response.writeHead(404).end('Not found');
  }
}

const port = Number(process.env.PORT) || 4173;
createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://127.0.0.1:${port}`);
  if (url.pathname === '/favicon.ico') { response.writeHead(204).end(); return; }

  if (url.pathname === '/vendor/pdf.mjs') {
    await sendStatic(response, resolve(root, 'node_modules/pdfjs-dist/build/pdf.min.mjs'), 'text/javascript; charset=utf-8');
    return;
  }
  if (url.pathname === '/vendor/pdf.worker.mjs') {
    await sendStatic(response, resolve(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), 'text/javascript; charset=utf-8');
    return;
  }
  if (url.pathname.startsWith('/vendor/cmaps/')) {
    const name = url.pathname.slice('/vendor/cmaps/'.length);
    if (!/^[A-Za-z0-9_.-]+$/.test(name)) { response.writeHead(400).end('Invalid path'); return; }
    await sendStatic(response, resolve(root, 'node_modules/pdfjs-dist/cmaps', name), 'application/octet-stream');
    return;
  }
  if (url.pathname.startsWith('/vendor/standard_fonts/')) {
    const name = url.pathname.slice('/vendor/standard_fonts/'.length);
    if (!/^[A-Za-z0-9_.-]+$/.test(name)) { response.writeHead(400).end('Invalid path'); return; }
    await sendStatic(response, resolve(root, 'node_modules/pdfjs-dist/standard_fonts', name), 'application/octet-stream');
    return;
  }

  if (url.pathname === '/api/jobs') {
    try {
      const payload = await fetchLiveJobs(url.searchParams.get('refresh') === '1');
      sendJson(response, 200, payload);
    } catch (error) {
      sendJson(response, 502, { live: false, error: error.message });
    }
    return;
  }

  if (url.pathname === '/api/cert') {
    try {
      const payload = await fetchLiveCert(url.searchParams.get('refresh') === '1');
      sendJson(response, 200, payload);
    } catch (error) {
      sendJson(response, 502, { live: false, error: error.message });
    }
    return;
  }

  if (url.pathname !== '/' && url.pathname !== '/index.html') {
    response.writeHead(404).end('Not found');
    return;
  }

  try {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(await readFile(htmlPath));
  } catch {
    response.writeHead(503).end('Run npm run build first.');
  }
}).listen(port, '127.0.0.1', () => console.log(`공고핏: http://127.0.0.1:${port}`));
