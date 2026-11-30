// GitHub Pages 처럼 ‘서버(api/…) 없이 하위 경로(/저장소이름/)’에서 앱이 뜨는지 확인한다.
// 먼저 `npm run build && node scripts/build-pages.mjs` 로 site/ 를 만들어 둔다. (npm run test:pages)
// 이미 올라간 주소를 확인하려면: PAGES_URL=https://계정.github.io/저장소/ npm run test:pages
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SUBPATH = 'gonggofit-concept';
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

// 정적 파일만 내려 주는 서버: /api/* 는 없으므로 404 (GitHub Pages 와 같은 상황)
async function serveSiteUnderSubpath() {
  const tmp = await mkdtemp(join(tmpdir(), 'gonggofit-pages-'));
  await cp(resolve(root, 'site'), join(tmp, SUBPATH), { recursive: true });
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
    const file = join(tmp, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(tmp)) { response.writeHead(403).end(); return; }
    let body;
    try {
      body = await readFile(file);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>404</h1>');
      return;
    }
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    response.end(body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    base: `http://127.0.0.1:${server.address().port}/${SUBPATH}/`,
    close: async () => { server.close(); await rm(tmp, { recursive: true, force: true }); },
  };
}

const remote = process.env.PAGES_URL;
const site = remote ? { base: remote.endsWith('/') ? remote : `${remote}/`, close: async () => {} } : await serveSiteUnderSubpath();
const { base } = site;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  page.on('response', (res) => requests.push({ url: res.url(), status: res.status() }));
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(base);
  await page.locator('.live-pill').waitFor({ timeout: 10000 });
  const pill = await page.locator('.live-pill').innerText();
  assert.ok(/수집/.test(pill) && !/실시간/.test(pill), `수집 표기여야 함: ${pill}`);
  assert.equal((await page.locator('body').innerText()).includes('실시간'), false, '홈에 ‘실시간’ 문구가 남음');

  await page.locator('[data-action="jobs"]:visible').first().click();
  await page.locator('main[data-screen="jobs"]').waitFor();
  assert.equal((await page.locator('body').innerText()).includes('실시간'), false, '목록에 ‘실시간’ 문구가 남음');
  assert.equal(await page.locator('.live-refresh').count(), 0, '수집 모드에는 새로고침 버튼이 없어야 함');
  assert.ok((await page.locator('#job-grid .job-card').count()) > 0, '수집된 공고 카드가 보여야 함');

  await page.locator('[data-action="home"]:visible').first().click();
  await page.locator('[data-action="demo"]:visible').first().click();
  await page.locator('main[data-screen="results"]').waitFor();
  await page.locator('.cert-live-tag').first().waitFor({ timeout: 10000 });

  const pdfPage = await context.newPage();
  await pdfPage.setContent('<!doctype html><html lang="ko"><body style="font-family:sans-serif"><h1>이준호 | 백엔드 개발자</h1><p>Spring Boot와 Java로 대학생 중고 거래 서비스를 개발했습니다.</p></body></html>');
  const pdfBuffer = await pdfPage.pdf({ format: 'A4' });
  await pdfPage.close();
  await page.goto(base);
  await page.locator('[data-action="start"]:visible').first().click();
  await page.locator('[data-action="input-mode"][data-id="file"]').click();
  await page.locator('#resume-file').setInputFiles({ name: '이력서.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await page.locator('.file-done-banner').waitFor({ timeout: 15000 });
  const extracted = await page.locator('#resume-input').inputValue();
  assert.ok(extracted.includes('이준호') && extracted.includes('Spring Boot'), `PDF 추출 실패: ${extracted}`);

  const vendor = requests.filter((r) => r.url.includes('/vendor/'));
  assert.ok(vendor.length > 0 && vendor.every((r) => r.url.startsWith(`${base}vendor/`) && r.status === 200), 'vendor 요청은 모두 하위 경로에서 200 이어야 함');
  const basePath = new URL(base).pathname;
  const escaped = requests.filter((r) => new URL(r.url).origin === new URL(base).origin && /^\/(vendor|api|data)\//.test(new URL(r.url).pathname) && basePath !== '/');
  assert.equal(escaped.length, 0, `루트 절대경로 요청 발견: ${escaped.map((r) => r.url).join(', ')}`);
  assert.deepEqual(errors, [], `페이지 오류: ${errors.join(' | ')}`);
  console.log(`PASS ${remote ? '배포된 주소' : '서버 없는 하위 경로 배포'}: 수집 표기, 공고 목록, 시험 일정, PDF 추출`);
} finally {
  await browser.close();
  await site.close();
}
