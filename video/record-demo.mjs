// 1분 시연 영상 녹화.
//   Chrome 의 CDP 스크린캐스트로 프레임을 모으고, ffmpeg 로 1920x1080 30fps mp4 로 인코딩한다.
//   사용법: FFMPEG=<ffmpeg 경로> node video/record-demo.mjs   (먼저 npm run build)
//   결과: video/gonggofit-demo.mp4, video/cue-sheet.json (각 장면이 영상의 몇 초에 일어나는지)
//   장면(BEATS)의 시각만 바꾸면 음성 길이에 맞춰 다시 녹화할 수 있다.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'video');
const framesDir = join(process.env.FRAMES_DIR || tmpdir(), 'gonggofit-frames');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const VIEWPORT = { width: 1280, height: 720 };
const SCREENCAST = { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 };
const TAIL_HOLD_SECONDS = 1.5;
const SENTENCE = '기능별 브랜치를 나누고 PR 코드 리뷰로 팀원과 협업했습니다.';
const TYPE_DELAY_MS = 55;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// 화면에 보이지 않는 마우스 커서를 그려 넣는 코드(녹화에만 쓰고 앱 소스에는 넣지 않는다)
const CURSOR_OVERLAY = `
(() => {
  const install = () => {
    if (document.getElementById('demo-cursor')) return;
    const style = document.createElement('style');
    style.textContent = '#demo-cursor{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}'
      + '#demo-cursor svg{display:block}'
      + '.demo-ripple{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:3px solid #1d46d6;opacity:.9;animation:demo-ripple .55s ease-out forwards}'
      + '@keyframes demo-ripple{to{transform:scale(3.2);opacity:0}}';
    document.head.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = 'demo-cursor';
    cursor.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L9.6 19z" fill="#fff" stroke="#0f1b2d" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cursor);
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
const videoNow = () => Date.now() / 1000 - t0;
const waitUntil = async (seconds) => { const wait = (t0 + seconds) * 1000 - Date.now(); if (wait > 0) await sleep(wait); };

// ── 동작 도우미 ──
let cursor = { x: VIEWPORT.width * 0.62, y: VIEWPORT.height * 0.62 };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
async function glideCursor(x, y, ms = 800) {
  const from = cursor;
  const steps = Math.max(8, Math.round(ms / 16));
  for (let step = 1; step <= steps; step += 1) {
    const k = ease(step / steps);
    await page.mouse.move(from.x + (x - from.x) * k, from.y + (y - from.y) * k);
    await sleep(ms / steps);
  }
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
async function click(locator, ms = 800) {
  await pointAt(locator, ms);
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
}
const smoothScrollTo = (selector) => page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ behavior: 'smooth', block: 'start' }), selector);
const smoothScrollTop = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));

// ── 장면표: at 은 영상 시각(초). 이 시각에 맞춰 동작을 시작한다. ──
const cues = [];
const beats = [
  { id: 'S1-홈', at: 0.0, run: async () => {} },
  { id: 'S1-미리보기 줄 클릭(Git)', at: 3.0, run: () => click(page.locator('.demo-row-head[data-id="git"]'), 1100) },
  { id: 'S1-예시 결과 보기 클릭', at: 8.6, run: () => click(page.locator('[data-action="demo"]:visible').first(), 1000) },
  { id: 'S2-결과 화면 요약 강조', at: 11.6, run: () => pointAt(page.locator('.result-summary'), 900) },
  { id: 'S2-비교 영역으로 스크롤', at: 14.0, run: async () => { await smoothScrollTo('#comparison-root'); await sleep(900); } },
  { id: 'S2-문단 3의 요건 칩 클릭(오른쪽이 Spring 카드로 이동)', at: 16.2, run: () => click(page.locator('#paragraph-3 [data-action="show-requirement"][data-id="spring"]'), 900) },
  { id: 'S2-Spring 카드의 문단 6 클릭(왼쪽이 아래로 이동)', at: 19.6, run: () => click(page.locator('#req-spring [data-action="reveal-evidence"]').last(), 900) },
  { id: 'S2-Spring 카드의 문단 3 클릭(왼쪽이 위로 이동)', at: 23.4, run: () => click(page.locator('#req-spring [data-action="reveal-evidence"]').first(), 800) },
  { id: 'S3-부족 필터 클릭', at: 27.6, run: () => click(page.locator('.comparison-filters [data-action="filter-result"][data-id="부족"]'), 1000) },
  { id: 'S3-Git 카드 보완하기 클릭', at: 30.2, run: () => click(page.locator('#req-git [data-action="gap"]'), 900) },
  { id: 'S3-경험 입력(타이핑)', at: 32.4, run: async () => { await click(page.locator('#gap-answer'), 700); await page.keyboard.type(SENTENCE, { delay: TYPE_DELAY_MS }); } },
  { id: 'S3-문장 정리하기 클릭', at: 36.8, run: () => click(page.locator('#create-draft'), 800) },
  { id: 'S3-이 문장 사용 클릭', at: 39.4, run: () => click(page.locator('#use-draft'), 900) },
  { id: 'S3-다시 분석 클릭', at: 42.4, run: () => click(page.locator('[data-action="reanalyze"]:visible').first(), 900) },
  { id: 'S3-새 결과(충족 4·부분 1·부족 1) 강조', at: 45.4, run: () => pointAt(page.locator('.result-summary'), 900) },
  { id: 'S4-시연 안내 문구 강조', at: 50.6, run: async () => { await smoothScrollTop(); await sleep(700); await pointAt(page.locator('p.hint', { hasText: '키워드 대조 시연' }), 900); } },
  { id: 'END', at: 60.5, run: async () => {} },
];

for (const beat of beats) {
  await waitUntil(beat.at);
  cues.push({ id: beat.id, planned: beat.at, started: Number(videoNow().toFixed(2)) });
  await beat.run();
}

// ── 화면에서 읽은 값으로 확인: 틀리면 인코딩하지 않는다 ──
const summary = (await page.locator('.result-summary button').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()).join(' | ');
const gitBadge = (await page.locator('#req-git .badge').first().innerText()).trim();
const toast = await page.locator('#toast.visible').count();
const qaBar = await page.locator('.qa-active-bar').count();
await cdp.send('Page.stopScreencast');
await pendingWrites;
await browser.close();
assert.equal(summary, '충족 4 | 부분 1 | 부족 1 | 확인 필요 0', `최종 요약: ${summary}`);
assert.equal(gitBadge, '충족', `Git 판정: ${gitBadge}`);
assert.equal(toast + qaBar, 0, '토스트나 QA 막대가 화면에 남아 있음');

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
  '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-movflags', '+faststart', output]);
await writeFile(resolve(outDir, 'cue-sheet.json'), `${JSON.stringify({ video: 'gonggofit-demo.mp4', frames: frames.length, cues }, null, 2)}\n`);
const leftovers = (await readdir(framesDir)).length;
await rm(framesDir, { recursive: true, force: true });
console.log(`저장: ${output}\n프레임 ${frames.length}개(임시 파일 ${leftovers}개 삭제), 최종 요약 "${summary}", Git "${gitBadge}"`);
console.table(cues);
