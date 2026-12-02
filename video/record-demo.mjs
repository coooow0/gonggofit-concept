// 1분 시연 영상 녹화.
//   Chrome 의 CDP 스크린캐스트로 2560x1440 프레임을 모으고, 핵심 장면은 video/zoom-frames.py 로 확대한 뒤
//   ffmpeg 로 1920x1080 30fps mp4 로 인코딩한다. 확대는 녹화한 프레임을 잘라 키우는 후처리라 앱 화면과 클릭 좌표는 그대로다.
//   사용법: FFMPEG=<ffmpeg 경로> [PYTHON=<Pillow 가 있는 python3>] node video/record-demo.mjs   (먼저 npm run build)
//   결과: video/gonggofit-demo.mp4, video/cue-sheet.json (각 장면·확대가 영상의 몇 초에 일어나는지)
//   장면(beats)의 시각만 바꾸면 음성 길이에 맞춰 다시 녹화할 수 있다.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'video');
const framesDir = join(process.env.FRAMES_DIR || tmpdir(), 'gonggofit-frames');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const PYTHON = process.env.PYTHON || 'python3';
const VIEWPORT = { width: 1280, height: 720 };
// 확대해도 흐려지지 않게 출력(1920)보다 크게 받는다(deviceScaleFactor 2 의 원래 크기)
const SCREENCAST = { format: 'jpeg', quality: 92, maxWidth: 2560, maxHeight: 1440, everyNthFrame: 2 };
const ZOOM_EASE_SECONDS = 0.5; // 확대·축소에 걸리는 시간
const MAX_ZOOM = 1.7; // 이보다 크게 확대하면 글자가 흐려진다
const ZOOM_PAD = 20; // 확대할 요소 둘레의 여백(CSS px)
const TAIL_HOLD_SECONDS = 0.3;
const FRAME_STALL_LIMIT_MS = 4000;
const SENTENCE = '기능별 브랜치를 나누고 PR 코드 리뷰로 팀원과 협업했습니다.';
const TYPE_DELAY_MS = 55;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// 화면에 보이지 않는 마우스 커서를 그려 넣는 코드(녹화에만 쓰고 앱 소스에는 넣지 않는다)
const CURSOR_OVERLAY = `
(() => {
  const install = () => {
    if (document.getElementById('demo-cursor')) return;
    const style = document.createElement('style');
    // 화면이 멈춰 있어도 스크린캐스트 프레임이 계속 오도록 보이지 않는 1px 요소를 깜빡인다(영상 시계로 쓰기 위해)
    style.textContent = '#demo-heartbeat{position:fixed;right:0;bottom:0;width:1px;height:1px;z-index:2147483645;pointer-events:none;animation:demo-heartbeat .2s linear infinite alternate}@keyframes demo-heartbeat{from{background:rgba(0,0,0,.01)}to{background:rgba(0,0,0,.03)}}'
      + '#demo-cursor{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}'
      + '#demo-cursor svg{display:block}'
      + '.demo-ripple{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #1d46d6;opacity:.9;animation:demo-ripple .55s ease-out forwards}'
      + '@keyframes demo-ripple{to{transform:scale(3.2);opacity:0}}';
    document.head.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = 'demo-cursor';
    cursor.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L9.6 19z" fill="#fff" stroke="#0f1b2d" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cursor);
    const heartbeat = document.createElement('div');
    heartbeat.id = 'demo-heartbeat';
    document.body.appendChild(heartbeat);
    addEventListener('mousemove', (event) => { cursor.style.transform = 'translate(' + event.clientX + 'px,' + event.clientY + 'px)'; }, true);
    addEventListener('mousedown', (event) => {
      const ripple = document.createElement('div');
      ripple.className = 'demo-ripple';
      ripple.style.left = event.clientX + 'px';
      ripple.style.top = event.clientY + 'px';
      document.body.appendChild(ripple);
      setTimeout(() => ripple.remove(), 700);
    }, true);
  };
  if (document.body) install(); else addEventListener('DOMContentLoaded', install);
})();`;

await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, reducedMotion: 'no-preference' });
await context.addInitScript(CURSOR_OVERLAY);
const page = await context.newPage();
const cdp = await context.newCDPSession(page);

// ── 스크린캐스트: 프레임마다 [파일, 시각(초)] 를 모은다. 시각이 영상의 시간 기준이다. ──
const frames = [];
let pendingWrites = Promise.resolve();
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const index = frames.length;
  const file = join(framesDir, `f${String(index).padStart(6, '0')}.jpg`);
  frames.push({ file, timestamp: metadata.timestamp });
  pendingWrites = pendingWrites.then(() => writeFile(file, Buffer.from(data, 'base64')));
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});

await page.goto(pathToFileURL(resolve(root, 'index.html')).href);
await page.locator('main[data-screen="home"]').waitFor();
await page.evaluate(() => document.fonts.ready);
await page.mouse.move(VIEWPORT.width * 0.62, VIEWPORT.height * 0.62);
await cdp.send('Page.startScreencast', SCREENCAST);
while (!frames.length) await sleep(20);
const t0 = frames[0].timestamp; // 영상 0초
const videoNow = () => frames.at(-1).timestamp - t0; // 영상 시계: 가장 최근 프레임의 시각
let lastFrameCount = frames.length;
let lastFrameAt = Date.now();
const waitUntil = async (seconds) => {
  while (videoNow() < seconds) {
    if (frames.length !== lastFrameCount) { lastFrameCount = frames.length; lastFrameAt = Date.now(); }
    assert.ok(Date.now() - lastFrameAt < FRAME_STALL_LIMIT_MS, '스크린캐스트 프레임이 끊겼음');
    await sleep(10);
  }
};

// ── 동작 도우미 ──
let cursor = { x: VIEWPORT.width * 0.62, y: VIEWPORT.height * 0.62 };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
async function glideCursor(x, y, ms = 800) {
  const from = cursor;
  const startedAt = Date.now();
  for (let elapsed = 0; elapsed < ms; elapsed = Date.now() - startedAt) {
    const k = ease(elapsed / ms);
    await page.mouse.move(from.x + (x - from.x) * k, from.y + (y - from.y) * k);
  }
  await page.mouse.move(x, y);
  cursor = { x, y };
}
async function centerOf(locator) {
  const box = await locator.boundingBox();
  assert.ok(box, 'element has a box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function pointAt(locator, ms = 800) {
  const { x, y } = await centerOf(locator);
  await glideCursor(x, y, ms);
}
const mark = (label) => cues.at(-1)?.marks.push({ label, at: Number(videoNow().toFixed(2)) });
// ── 확대: 영상 시각과 확대 영역(CSS px)만 기록하고, 실제 확대는 녹화 뒤 프레임에 입힌다 ──
const zoomEvents = []; // { at, rect: {x, y, width, height} | null(전체 화면), label }
let zoomRect = null;
function fitZoomRect(box) {
  const minWidth = VIEWPORT.width / MAX_ZOOM;
  const ratio = VIEWPORT.width / VIEWPORT.height;
  let width = Math.max(box.width + ZOOM_PAD * 2, (box.height + ZOOM_PAD * 2) * ratio, minWidth);
  width = Math.min(width, VIEWPORT.width);
  const height = width / ratio;
  const clamp = (value, max) => Math.min(Math.max(value, 0), max);
  const x = clamp(box.x + box.width / 2 - width / 2, VIEWPORT.width - width);
  const y = clamp(box.y + box.height / 2 - height / 2, VIEWPORT.height - height);
  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), width: Number(width.toFixed(1)), height: Number(height.toFixed(1)) };
}
async function zoomTo(selectors, label) {
  const boxes = await Promise.all(selectors.map(async (selector) => {
    const box = await page.locator(selector).first().boundingBox();
    assert.ok(box, `확대할 요소가 화면에 없음: ${selector}`);
    return box;
  }));
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  zoomRect = fitZoomRect({ x: left, y: top, width: right - left, height: bottom - top });
  zoomEvents.push({ at: Number(videoNow().toFixed(2)), rect: zoomRect, label });
  mark(`확대(${(VIEWPORT.width / zoomRect.width).toFixed(2)}배)`);
}
function zoomOut(label = '확대 해제') {
  zoomRect = null;
  zoomEvents.push({ at: Number(videoNow().toFixed(2)), rect: null, label });
  mark(label);
}
const insideZoom = ({ x, y }) => !zoomRect || (x >= zoomRect.x && x <= zoomRect.x + zoomRect.width && y >= zoomRect.y && y <= zoomRect.y + zoomRect.height);

async function click(locator, ms = 800, label = '클릭') {
  const { x, y } = await centerOf(locator);
  const hit = await locator.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), { x, y });
  assert.ok(hit, `이 좌표(${Math.round(x)}, ${Math.round(y)})에서는 눌러야 할 요소가 보이지 않음 — 패널을 먼저 스크롤해야 함`);
  assert.ok(insideZoom({ x, y }), `확대한 영역 밖(${Math.round(x)}, ${Math.round(y)})을 누르려 함 — 먼저 확대를 풀어야 함`);
  await glideCursor(x, y, ms);
  await page.mouse.down();
  mark(label);
  await sleep(90);
  await page.mouse.up();
}
const focusedId = () => page.evaluate(() => document.activeElement.id);
async function expectFocus(id, afterMs = 1000) {
  await sleep(afterMs);
  assert.equal(await focusedId(), id, `포커스된 요소가 ${id} 이어야 함`);
}
// 마우스 휠로 패널 안을 스크롤(사람이 하는 것처럼 여러 번에 나눠서)
async function wheelOver(locator, totalPixels, ms = 700) {
  await pointAt(locator, 700);
  const steps = 8;
  for (let step = 0; step < steps; step += 1) {
    await page.mouse.wheel(0, totalPixels / steps);
    await sleep(ms / steps);
  }
  mark('휠 스크롤');
}
const smoothScrollTo = (selector) => page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ behavior: 'smooth', block: 'start' }), selector);
const smoothScrollTop = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));

const smoothScrollToCenter = (selector) => page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ behavior: 'smooth', block: 'center' }), selector);
const summaryText = async () => (await page.locator('.result-summary button').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()).join(' | ');

// ── 마지막 장면의 ‘다음 과제’ 카드(녹화에만 쓰고 앱 소스에는 넣지 않는다) ──
// 앱 서브셋 폰트에는 이 글자들이 없을 수 있어 설치된 Pretendard 로 그린다(앱의 원래 서체와 같은 글꼴).
const NEXT_STEPS = [
  ['AI 판정 연결', '지금 판정은 키워드 대조'],
  ['개발 직군 공고 연동', '지금은 공공기관 채용 공고'],
  ['사용자 테스트', '다른 지원자의 실제 사용 관찰'],
];
const showNextSteps = () => page.evaluate((items) => {
  const style = document.createElement('style');
  style.textContent = '#demo-next{position:fixed;inset:0;z-index:2147483640;display:grid;place-items:center;background:rgba(0,0,0,.5);opacity:0;transition:opacity .45s ease;font-family:Pretendard,"Apple SD Gothic Neo",sans-serif;color:#000}'
    + '#demo-next.on{opacity:1}'
    + '#demo-next .card{width:740px;background:#fff;border-radius:28px;padding:42px 48px 30px;box-shadow:0 24px 64px rgba(0,0,0,.28);transform:translateY(14px);transition:transform .6s cubic-bezier(.16,1,.3,1)}'
    + '#demo-next.on .card{transform:none}'
    + '#demo-next p{margin:0 0 6px;font-size:18px;font-weight:600;color:#5c5c5c}'
    + '#demo-next h2{margin:0 0 20px;font-size:44px;font-weight:800;letter-spacing:-.02em}'
    + '#demo-next h2 span{background:linear-gradient(transparent 55%,#dceeb1 55%)}'
    + '#demo-next ul{list-style:none;margin:0;padding:0}'
    + '#demo-next li{display:flex;justify-content:space-between;align-items:baseline;gap:24px;padding:18px 0;border-top:1px solid #e6e6e6}'
    + '#demo-next strong{font-size:29px;font-weight:700}'
    + '#demo-next small{font-size:19px;color:#484848}';
  document.head.appendChild(style);
  const overlay = document.createElement('div');
  overlay.id = 'demo-next';
  const card = document.createElement('div');
  card.className = 'card';
  const eyebrow = document.createElement('p');
  eyebrow.textContent = '결과 및 보완점';
  const title = document.createElement('h2');
  const titleMark = document.createElement('span');
  titleMark.textContent = '다음 과제';
  title.appendChild(titleMark);
  const list = document.createElement('ul');
  for (const [name, note] of items) {
    const row = document.createElement('li');
    const strong = document.createElement('strong');
    strong.textContent = name;
    const small = document.createElement('small');
    small.textContent = note;
    row.append(strong, small);
    list.appendChild(row);
  }
  card.append(eyebrow, title, list);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  const pointer = document.getElementById('demo-cursor');
  if (pointer) { pointer.style.transition = 'opacity .3s'; pointer.style.opacity = '0'; }
  requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('on')));
}, NEXT_STEPS);

// ── 장면표: at 은 영상 시각(초). 이 시각에 맞춰 동작을 시작한다. ──
// 1부(0~PART2_START): 기능 시연 — 홈 → 예시 결과(요약 확대) → 보완하기(입력 창 확대) → 다시 분석 → 근거 문단 이동
// 2부(PART2_START~끝, 약 25초): 결과 및 보완점 — 충족 3→4(요약 확대), 같은 이력서로 다른 공고, ‘학습 중’은 확인 필요(근거 확대), 다음 과제 카드
// 확대 중에 누르는 곳은 확대 영역 안이어야 한다(click 이 확인한다). 확대를 풀 때는 다음 동작보다 ZOOM_EASE_SECONDS 먼저 푼다.
const PART2_START = 34.6;
const VIDEO_LIMIT_SECONDS = 60.0;
const cues = [];
const beats = [
  { id: '1부-홈', at: 0.0, run: async () => {} },
  { id: '1부-미리보기 줄 클릭(Git)', at: 2.2, run: () => click(page.locator('.demo-row-head[data-id="git"]'), 900) },
  { id: '1부-예시 결과 보기 클릭', at: 5.0, run: () => click(page.locator('[data-action="demo"]:visible').first(), 1000) },
  { id: '1부-결과 요약 확대(충족 3)', at: 6.3, run: async () => {
    await zoomTo(['.result-banner'], '결과 요약');
    assert.equal(await summaryText(), '충족 3 | 부분 1 | 부족 2 | 확인 필요 0', '모아랩 첫 결과 요약');
  } },
  { id: '1부-결과 요약 가리킴', at: 7.2, run: () => pointAt(page.locator('.result-summary'), 800) },
  { id: '1부-확대 해제', at: 9.2, run: () => zoomOut() },
  { id: '1부-비교 영역으로 스크롤', at: 9.7, run: async () => { await smoothScrollTo('#resume-panel'); await sleep(900); } },
  { id: '1부-Git 카드 보완하기 클릭', at: 10.8, run: () => click(page.locator('#req-git [data-action="gap"]'), 900) },
  { id: '1부-보완 창 확대(요건·입력 칸)', at: 12.2, run: () => zoomTo(['dialog .sheet-context', '#gap-answer', '#create-draft'], '보완 입력') },
  { id: '1부-경험 입력(타이핑)', at: 12.8, run: async () => { await click(page.locator('#gap-answer'), 600, '입력창 클릭'); await page.keyboard.type(SENTENCE, { delay: TYPE_DELAY_MS }); mark('타이핑 끝'); } },
  { id: '1부-문장 정리하기 클릭', at: 15.8, run: () => click(page.locator('#create-draft'), 800) },
  { id: '1부-보완 창 확대(정리한 문장)', at: 16.8, run: () => zoomTo(['#draft-area', '#use-draft'], '정리한 문장') },
  { id: '1부-이 문장 사용 클릭', at: 17.6, run: () => click(page.locator('#use-draft'), 800) },
  { id: '1부-확대 해제', at: 18.7, run: () => zoomOut() },
  { id: '1부-다시 분석 클릭', at: 20.4, run: () => click(page.locator('[data-action="reanalyze"]:visible').first(), 900) },
  { id: '1부-새 결과 요약 가리킴', at: 23.0, run: () => pointAt(page.locator('.result-summary'), 800) },
  { id: '1부-비교 영역으로 스크롤', at: 25.6, run: async () => { await smoothScrollTo('#resume-panel'); await sleep(900); } },
  { id: '1부-이력서 패널을 내려 문단 3의 요건 칩을 보이게', at: 27.0, run: () => wheelOver(page.locator('#resume-document'), 300) },
  { id: '1부-문단 3의 요건 칩 클릭(오른쪽이 Spring 카드로 이동)', at: 28.8, run: async () => { await click(page.locator('#paragraph-3 [data-action="show-requirement"][data-id="spring"]'), 800, '칩 클릭'); await expectFocus('req-spring', 1000); } },
  { id: '1부-Spring 카드의 문단 6 클릭(왼쪽이 아래로 이동)', at: 31.2, run: async () => { await click(page.locator('#req-spring [data-action="reveal-evidence"]').last(), 800, '문단 6 클릭'); await expectFocus('paragraph-6', 1000); } },
  { id: '2부-맨 위로 스크롤', at: 33.4, run: async () => { await smoothScrollTop(); await sleep(700); } },
  { id: '2부-결과 요약 확대(충족 3→4)', at: PART2_START, run: async () => {
    await zoomTo(['.result-banner'], '새 결과 요약');
    assert.equal(await summaryText(), '충족 4 | 부분 1 | 부족 1 | 확인 필요 0', '모아랩 결과 요약');
    assert.equal((await page.locator('#req-git .badge').first().innerText()).trim(), '충족', 'Git 판정');
    await pointAt(page.locator('.result-summary'), 900);
  } },
  { id: '2부-확대 해제', at: 38.8, run: () => zoomOut() },
  { id: '2부-다른 공고 클릭', at: 39.6, run: () => click(page.locator('.result-job-context [data-action="jobs"]'), 1000, '다른 공고 클릭') },
  { id: '2부-데이원소프트 카드가 보이게 스크롤', at: 41.0, run: async () => { await smoothScrollToCenter('[data-action=\"job\"][data-id=\"dayone\"]'); await sleep(900); } },
  { id: '2부-데이원소프트 카드 클릭', at: 42.2, run: () => click(page.locator('[data-action="job"][data-id="dayone"]'), 800) },
  { id: '2부-이 공고 분석하기 클릭', at: 43.8, run: () => click(page.locator('dialog [data-action="select-job"]'), 800) },
  { id: '2부-확인 필요 칩 클릭', at: 45.4, run: () => click(page.locator('.result-summary [data-action="filter-result"][data-id="확인 필요"]'), 1000, '확인 필요 칩 클릭') },
  { id: '2부-비교 영역으로 스크롤', at: 46.6, run: async () => { await smoothScrollTo('#resume-panel'); await sleep(900); } },
  { id: '2부-확인 필요 카드 확대(학습 중 근거)', at: 47.8, run: async () => { await zoomTo(['#req-deploy'], '확인 필요 근거');
    // 근거 마지막 줄(“AWS 배포는 아직 학습 중입니다”)의 끝 옆을 가리킨다(커서가 글자를 덮지 않게)
    const evidence = await page.locator('#req-deploy .evidence').boundingBox();
    await glideCursor(evidence.x + evidence.width * 0.5, evidence.y + evidence.height - 20, 900);
  } },
  { id: '2부-확대 해제', at: 51.0, run: () => zoomOut() },
  { id: '2부-다음 과제 카드', at: 51.6, run: async () => { await showNextSteps(); mark('카드 표시'); } },
  { id: 'END', at: 59.0, run: async () => {} },
];

for (const beat of beats) {
  await waitUntil(beat.at);
  cues.push({ id: beat.id, planned: beat.at, started: Number(videoNow().toFixed(2)), marks: [] });
  try { await beat.run(); } catch (error) { console.error(`실패한 장면: ${beat.id} (영상 ${videoNow().toFixed(1)}초)`); throw error; }
}

// ── 화면에서 읽은 값으로 확인: 틀리면 인코딩하지 않는다 ──
const summary = await summaryText();
const deployBadge = (await page.locator('#req-deploy .badge').first().innerText()).trim();
const deployEvidence = await page.locator('#req-deploy .evidence').innerText();
const deployVisible = await page.locator('#req-deploy').evaluate((card) => {
  const panel = document.querySelector('#requirements-scroll').getBoundingClientRect();
  const box = card.getBoundingClientRect();
  return box.top >= panel.top - 1 && box.bottom <= panel.bottom + 1;
});
const toast = await page.locator('#toast.visible').count();
const qaBar = await page.locator('.qa-active-bar').count();
const recordedSeconds = videoNow();
await cdp.send('Page.stopScreencast');
await pendingWrites;
await browser.close();
// 1부에서 이력서에 보완 문장(브랜치·PR)을 넣었으므로 Git 요건이 부족이 아니라 부분이 된다
assert.equal(summary, '충족 6 | 부분 2 | 부족 0 | 확인 필요 1', `데이원소프트 결과 요약: ${summary}`);
assert.equal(deployBadge, '확인 필요', `배포 요건 판정: ${deployBadge}`);
assert.ok(deployEvidence.includes('학습 중'), `근거 문장에 ‘학습 중’이 보여야 함: ${deployEvidence}`);
assert.equal(deployVisible, true, '확인 필요 카드가 요건 패널 안에 보여야 함');
assert.equal(toast + qaBar, 0, '토스트나 QA 막대가 화면에 남아 있음');
assert.ok(zoomEvents.length && zoomEvents.at(-1).rect === null, '마지막 확대를 풀지 않았음');

// ── 확대: 프레임 시각에 맞춰 확대 영역을 잘라 키운다(같은 파일에 덮어씀, 시각은 그대로) ──
const zoomSpec = join(framesDir, 'zoom.json');
await writeFile(zoomSpec, JSON.stringify({
  viewport: VIEWPORT, ease: ZOOM_EASE_SECONDS, events: zoomEvents,
  frames: frames.map((frame) => ({ file: frame.file, t: Number((frame.timestamp - t0).toFixed(4)) })),
}));
const zoomed = spawnSync(PYTHON, [resolve(outDir, 'zoom-frames.py'), zoomSpec], { encoding: 'utf8' });
assert.equal(zoomed.status, 0, `확대 후처리 실패(PYTHON=${PYTHON}, Pillow 필요):\n${zoomed.stderr}`);
console.log(zoomed.stdout.trim());

// ── 인코딩: 프레임 간 시각 차이로 길이를 주고(가변 프레임), 30fps 로 맞춘다 ──
const list = frames.map((frame, index) => {
  const next = frames[index + 1];
  const duration = next ? next.timestamp - frame.timestamp : TAIL_HOLD_SECONDS;
  return `file '${frame.file}'\nduration ${Math.max(duration, 0.001).toFixed(4)}`;
});
list.push(`file '${frames.at(-1).file}'`); // concat 은 마지막 duration 을 무시하므로 한 번 더 적는다
const listFile = join(framesDir, 'list.txt');
await writeFile(listFile, `${list.join('\n')}\n`);
const output = resolve(outDir, 'gonggofit-demo.mp4');
execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
  '-vf', 'fps=30,scale=1920:1080:flags=lanczos:in_range=full:out_range=limited,format=yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-movflags', '+faststart', output]);

// 영상 길이가 60초를 넘으면 실패한다(과제 조건)
const probe = spawnSync(FFMPEG, ['-hide_banner', '-i', output], { encoding: 'utf8' }).stderr.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
const videoSeconds = Number(probe[1]) * 3600 + Number(probe[2]) * 60 + Number.parseFloat(probe[3]);
assert.ok(videoSeconds <= VIDEO_LIMIT_SECONDS, `영상이 ${videoSeconds.toFixed(2)}초로 ${VIDEO_LIMIT_SECONDS}초를 넘었습니다`);

await writeFile(resolve(outDir, 'cue-sheet.json'), `${JSON.stringify({ video: 'gonggofit-demo.mp4', videoSeconds: Number(videoSeconds.toFixed(2)), recordedSeconds: Number(recordedSeconds.toFixed(2)), part2StartsAt: PART2_START, frames: frames.length, zoomEaseSeconds: ZOOM_EASE_SECONDS, zooms: zoomEvents, cues }, null, 2)}\n`);
const leftovers = (await readdir(framesDir)).length;
await rm(framesDir, { recursive: true, force: true });
console.log(`저장: ${output}\n길이 ${videoSeconds.toFixed(2)}초, 프레임 ${frames.length}개(임시 파일 ${leftovers}개 삭제), 2부(결과·보완점) ${PART2_START}초부터 ${(videoSeconds - PART2_START).toFixed(1)}초\n최종 요약 "${summary}", 배포 요건 "${deployBadge}"`);
console.table(cues.map(({ id, planned, started, marks }) => ({ id, planned, started, marks: marks.map((m) => `${m.label} ${m.at}s`).join(', ') })));
