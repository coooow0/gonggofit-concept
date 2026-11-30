import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { SAMPLE_RESUME } from '../src/data.js';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'artifacts');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = [];
const action = (page, name) => page.locator(`[data-action="${name}"]:visible`).first();
const screen = (page, name) => page.locator(`main[data-screen="${name}"]`).waitFor();
const shot = (page, name) => page.screenshot({ path: resolve(out, `${name}.png`), fullPage: !name.endsWith('gap') });
const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:4173';
async function check(name, fn, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(baseUrl);
    await page.evaluate(() => document.fonts.ready);
    await fn(page, context);
    assert.deepEqual(errors, [], 'No browser runtime errors');
    report.push({ name, status: 'PASS' });
    console.log(`PASS ${name}`);
  } catch (error) {
    await shot(page, `failure-${report.length}`);
    report.push({ name, status: 'FAIL', error: error.message });
    console.error(`FAIL ${name}: ${error.message}`);
  } finally { await context.close(); }
}
async function demo(page) { await action(page, 'demo').click(); await screen(page, 'results'); }
// 스크롤 컨테이너의 [시각, scrollTop] 을 매 프레임 기록한다. trigger 를 실행하고 이동이 끝날 때까지(최대 1.5초) 모은 값을 돌려준다.
async function sampleScrollTop(page, selector, trigger) {
  await page.evaluate(sel => {
    window.__scrollSamples = [];
    window.__scrollSamplingDone = false;
    const start = performance.now();
    const tick = () => {
      window.__scrollSamples.push([performance.now(), document.querySelector(sel)?.scrollTop ?? 0]);
      if (performance.now() - start < 1500) requestAnimationFrame(tick);
      else window.__scrollSamplingDone = true;
    };
    requestAnimationFrame(tick);
  }, selector);
  await trigger();
  await page.waitForFunction(() => window.__scrollSamplingDone);
  return page.evaluate(() => window.__scrollSamples);
}
async function overflow(page) { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow'); }
async function ensureSampleJobs(page) {
  const sampleTab = page.locator('[data-action="job-source"][data-id="sample"]');
  if (await sampleTab.isVisible() && (await sampleTab.getAttribute('aria-pressed')) !== 'true') {
    await sampleTab.click();
  }
}

await check('Desktop home and interactive preview', async page => {
  await shot(page, 'desktop-home');
  await page.locator('[data-action="preview"][data-id="git"]').click();
  assert.ok(await page.locator('.demo-collapse.is-open .demo-evidence').innerText().then(s => s.includes('빠져 있어요')));
  assert.equal(await page.locator('.demo-collapse.is-open').count(), 1);
  await overflow(page);
});
// 요소들의 높이를 매 프레임 기록한다: [[시각, 높이], …] 를 selector 순서대로 돌려준다
async function sampleHeights(page, selectors, trigger) {
  await page.evaluate(sels => {
    window.__heightSamples = sels.map(() => []);
    window.__heightSamplingDone = false;
    const start = performance.now();
    const tick = () => {
      const now = performance.now();
      sels.forEach((sel, index) => window.__heightSamples[index].push([now, document.querySelector(sel).getBoundingClientRect().height]));
      if (now - start < 1200) requestAnimationFrame(tick);
      else window.__heightSamplingDone = true;
    };
    requestAnimationFrame(tick);
  }, selectors);
  await trigger();
  await page.waitForFunction(() => window.__heightSamplingDone);
  return page.evaluate(() => window.__heightSamples);
}
await check('Home preview rows expand and collapse smoothly and honor reduced motion', async page => {
  const spring = '#demo-evidence-spring';
  const git = '#demo-evidence-git';
  const distinct = samples => new Set(samples.map(([, height]) => Math.round(height))).size;
  const finalHeight = samples => samples.at(-1)[1];
  const moveMs = samples => {
    const moves = samples.filter(([, height], index) => index > 0 && Math.abs(height - samples[index - 1][1]) > 0.5);
    return moves.length ? moves.at(-1)[0] - moves[0][0] : 0;
  };
  assert.equal(await page.locator(`${spring}.is-open`).count(), 1, 'first row starts open');
  assert.equal(await page.locator('.demo-row-head[data-id="spring"]').getAttribute('aria-expanded'), 'true');

  // 움직임 줄이기(테스트 기본값): 중간 단계 없이 바로 바뀐다
  const jumped = await sampleHeights(page, [spring, git], () => page.locator('.demo-row-head[data-id="git"]').click());
  assert.ok(distinct(jumped[0]) <= 2 && distinct(jumped[1]) <= 2, 'reduced motion switches rows without in-between heights');
  assert.ok(finalHeight(jumped[0]) < 1 && finalHeight(jumped[1]) > 20, 'git open, spring closed');

  // 움직임 줄이기 해제: 열리는 칸과 닫히는 칸이 함께 부드럽게 움직인다
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const glided = await sampleHeights(page, [spring, git], () => page.locator('.demo-row-head[data-id="spring"]').click());
  assert.ok(distinct(glided[0]) >= 6, `opening row should grow gradually, saw ${distinct(glided[0])} heights`);
  assert.ok(distinct(glided[1]) >= 6, `closing row should shrink gradually, saw ${distinct(glided[1])} heights`);
  assert.ok(moveMs(glided[0]) >= 200 && moveMs(glided[0]) <= 900, `row motion should take 0.2-0.9s, took ${Math.round(moveMs(glided[0]))}ms`);
  assert.ok(finalHeight(glided[0]) > 20 && finalHeight(glided[1]) < 1, 'spring open again, git closed');

  // 접근성: 닫힌 칸은 보이지 않고 포커스도 받지 않으며, aria-expanded 가 맞는다
  assert.equal(await page.locator('.demo-row-head[data-id="git"]').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator(git).evaluate(element => getComputedStyle(element).visibility), 'hidden');
  assert.equal(await page.locator('.demo-row-head[data-id="git"]').getAttribute('aria-controls'), 'demo-evidence-git');
  await page.locator('.demo-row-head[data-id="spring"]').click(); // 모두 닫기
  assert.equal(await page.locator('.demo-collapse.is-open').count(), 0);
});
await check('Live data.go.kr API loads real Alio IT jobs and Q-Net cert schedule', async page => {
  await page.locator('.live-pill').waitFor({ timeout: 10000 });
  await action(page, 'jobs').click();
  await screen(page, 'jobs');
  await page.locator('[data-action="job"][data-id^="alio-"]').first().waitFor({ timeout: 10000 });
  assert.ok((await page.locator('[data-action="job"][data-id^="alio-"]').count()) >= 1);
  await shot(page, 'desktop-live-jobs');
  await page.locator('[data-action="job"][data-id^="alio-"]').first().click();
  assert.ok((await page.locator('dialog').innerText()).includes('잡알리오 실시간 공고'));
  await action(page, 'select-job').click();
  await action(page, 'sample').click();
  await action(page, 'resume-next').click();
  await page.locator('[data-action="job"][data-id^="alio-"]').first().click();
  await action(page, 'select-job').click();
  await screen(page, 'results');
  assert.ok((await page.locator('.requirement-card').count()) >= 1);
  await action(page, 'home').click();
  await demo(page);
  await page.locator('.cert-live-tag').waitFor({ timeout: 10000 });
  assert.ok((await page.locator('.certificate').innerText()).includes('한국산업인력공단 API'));
});
await check('QA-10 file upload tab states and Sample B short resume gate', async page => {
  await action(page, 'start').click();
  await action(page, 'sample-short').click();
  assert.equal(await page.locator('#resume-next').isDisabled(), true);
  await page.locator('[data-action="input-mode"][data-id="file"]').click();
  await page.locator('[data-action="demo-file"][data-id="hwp"]').click();
  assert.ok((await page.locator('.file-error-box').innerText()).includes('PDF나 DOCX'));
  await page.locator('[data-action="demo-file"][data-id="scan"]').click();
  assert.ok((await page.locator('.file-error-box').innerText()).includes('글자를 읽지 못했어요'));
  await page.locator('[data-action="demo-file"][data-id="oversize"]').click();
  assert.ok((await page.locator('.file-error-box').innerText()).includes('5MB'));
  await page.locator('[data-action="demo-file"][data-id="docx"]').click();
  assert.equal(await page.locator('.file-done-banner').isVisible(), true);
  assert.equal(await page.locator('#resume-next').isEnabled(), true);
  await overflow(page);
});
await check('Real Korean PDF upload extracts unbroken Hangul and English via pdf.js', async (page, context) => {
  const pdfPage = await context.newPage();
  await pdfPage.setContent(`<!doctype html><html lang="ko"><body style="font-family:sans-serif">
    <h1>이준호 | 백엔드 개발자</h1>
    <p>Spring Boot와 Java로 대학생 중고 거래 서비스를 개발했습니다.</p>
    <p>REST API를 설계하고 MySQL로 데이터를 관리했습니다.</p>
  </body></html>`);
  const pdfBuffer = await pdfPage.pdf({ format: 'A4' });
  await pdfPage.close();

  await action(page, 'start').click();
  await page.locator('[data-action="input-mode"][data-id="file"]').click();
  await page.locator('#resume-file').setInputFiles({
    name: '이준호_실제_이력서.pdf',
    mimeType: 'application/pdf',
    buffer: pdfBuffer,
  });
  await page.locator('.file-done-banner').waitFor({ timeout: 10000 });
  const extracted = await page.locator('#resume-input').inputValue();
  assert.ok(extracted.includes('이준호'), `Expected Hangul name, got: ${extracted}`);
  assert.ok(extracted.includes('백엔드'), `Expected Hangul role, got: ${extracted}`);
  assert.ok(extracted.includes('Spring Boot'), `Expected English stack, got: ${extracted}`);
  assert.ok(extracted.includes('대학생 중고 거래'), `Expected Hangul sentence, got: ${extracted}`);
  assert.equal(extracted.includes('\uFFFD'), false);
});
await check('QA-13 11-requirement job prioritizes 필수 first and lazily expands 11th', async page => {
  await action(page, 'start').click();
  await action(page, 'sample').click();
  await action(page, 'resume-next').click();
  await ensureSampleJobs(page);
  await page.locator('[data-action="job"][data-id="loop"]').click();
  await action(page, 'select-job').click();
  await screen(page, 'results');
  assert.equal(await page.locator('.requirement-card').count(), 10);
  assert.equal(await page.locator('#req-prefer-early').count(), 1);
  assert.equal(await page.locator('#req-design-sys').count(), 0);
  await action(page, 'more-results').click();
  assert.equal(await page.locator('.requirement-card').count(), 11);
  assert.equal(await page.locator('#req-design-sys').count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'req-design-sys');
});
await check('QA-15 empty Seoul job guides paste and pasted tech job matches keywords', async page => {
  await action(page, 'start').click();
  await action(page, 'sample').click();
  await action(page, 'resume-next').click();
  await ensureSampleJobs(page);
  await page.locator('[data-action="job"][data-id="orot"]').click();
  assert.ok((await page.locator('dialog').innerText()).includes('자격요건은 공고 원문에서 확인해 주세요'));
  await action(page, 'paste-job-for').click();
  await page.locator('#job-paste').fill('자격요건\nSpring Boot 기반 백엔드 개발 경험\n우대사항\n정보처리기사 자격 보유');
  await action(page, 'confirm-paste').click();
  await screen(page, 'results');
  assert.equal(await page.locator('.sidebar-card h2').innerText(), '데이터 엔지니어');
  assert.equal(await page.locator('.requirement-card .badge.met').count(), 1);
  assert.equal(await page.locator('.requirement-card .badge.gap').count(), 1);
  assert.equal(await page.locator('.certificate').count(), 1);
});
await check('QA simulation mode covers QA-05, QA-06, QA-07, QA-14 and draft failure', async page => {
  await action(page, 'qa-panel').click();
  await page.locator('#qa-no-evidence').check();
  await page.locator('#qa-analysis-fail').check();
  await page.locator('#qa-draft-fail').check();
  await page.locator('#qa-rocket-closed').check();
  await page.locator('input[name="qa-cert"][value="fail"]').check();
  await action(page, 'qa-apply').click();
  assert.equal(await page.locator('.qa-active-bar').isVisible(), true);
  assert.ok((await page.locator('[data-action="job"][data-id="moa"] .deadline').innerText()).includes('마감'));
  await demo(page);
  assert.ok((await page.locator('.state-card').innerText()).includes('분석을 끝내지 못했어요'));
  await action(page, 'retry-analysis').click();
  await screen(page, 'results');
  assert.equal(await page.locator('.result-summary [data-id="충족"] strong').innerText(), '3');
  assert.equal(await page.locator('.result-summary [data-id="확인 필요"] strong').innerText(), '1');
  assert.ok((await page.locator('.certificate.cert-fail').innerText()).includes('시험 일정을 불러오지 못했어요'));
  await action(page, 'retry-cert').click();
  assert.ok((await page.locator('.certificate').innerText()).includes('정보처리기사'));
  await page.locator('#req-test [data-action="gap"]').click();
  await page.locator('#gap-answer').fill('JUnit5로 단위 테스트를 작성했습니다.');
  await action(page, 'create-draft').click();
  assert.ok((await page.locator('#draft-area').innerText()).includes('문장을 만들지 못했어요'));
  await action(page, 'retry-draft').click();
  assert.equal(await page.locator('#use-draft').isVisible(), true);
  await action(page, 'close').click();
  await action(page, 'qa-reset').click();
  assert.equal(await page.locator('.qa-active-bar').count(), 0);
});
await check('Tablet home filter keeps single matching job visible', async page => {
  await page.locator('[data-action="filter-job"][data-id="프론트엔드"]').click();
  assert.equal(await page.locator('.home-jobs .job-card:visible').count(), 1);
  await overflow(page);
}, { width: 900, height: 900 });
await check('199/200 character boundary and PII masking', async page => {
  await action(page, 'start').click();
  await page.locator('#resume-input').fill('가'.repeat(199));
  assert.equal(await page.locator('#resume-next').isDisabled(), true);
  await page.locator('#resume-input').fill('가'.repeat(200));
  assert.equal(await page.locator('#resume-next').isEnabled(), true);
  await action(page, 'sample').click();
  assert.ok((await page.locator('#resume-hint').innerText()).includes('준비'));
  assert.equal(await page.locator('#resume-count').evaluate(el => el.classList.contains('ready')), true);
  await shot(page, 'desktop-resume');
  const text = await page.locator('#resume-input').inputValue();
  await page.locator('#resume-input').fill(`${text}\n010-1234-5678\nwriter@example.com`);
  await action(page, 'resume-next').click();
  assert.equal((await page.locator('dialog').innerText()).includes('010-1234-5678'), false);
  await action(page, 'mask-continue').click();
  await screen(page, 'jobs');
  await ensureSampleJobs(page);
  await shot(page, 'desktop-jobs');
  await page.locator('[data-action="job"][data-id="moa"]').click();
  await action(page, 'select-job').click();
  await screen(page, 'results');
  assert.equal(await page.locator('.requirement-card').count(), 6);
  await action(page, 'view-resume').click();
  assert.equal((await page.locator('dialog').innerText()).includes('010-1234-5678'), false);
});
await check('Draft close, explicit confirmation, stale result and reanalysis', async page => {
  await demo(page);
  await shot(page, 'desktop-results');
  const answer = '기능별 브랜치를 만들고 PR 리뷰로 팀원과 협업했습니다.';
  await page.locator('#req-git [data-action="gap"]').click();
  await page.locator('#gap-answer').fill(answer);
  await action(page, 'create-draft').click();
  await shot(page, 'desktop-gap');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').isVisible(), false);
  assert.equal(await page.locator('#req-git [data-action="gap"]').evaluate(el => el === document.activeElement), true);
  await action(page, 'view-resume').click();
  assert.equal((await page.locator('dialog').innerText()).includes(answer), false);
  await action(page, 'close').click();
  await page.locator('#req-git [data-action="gap"]').click();
  await page.locator('#gap-answer').fill(answer);
  await action(page, 'create-draft').click();
  await action(page, 'use-draft').click();
  assert.equal(await page.locator('.stale').isVisible(), true);
  assert.equal((await page.locator('.paragraph-text').allTextContents()).join('\n\n').includes(answer), false, 'Comparison remains bound to analyzed resume');
  assert.ok((await page.locator('#req-git').innerText()).includes('보완함'));
  assert.ok((await page.locator('#req-git .badge').innerText()).includes('부족'));
  await action(page, 'reanalyze').click();
  await screen(page, 'results');
  assert.ok((await page.locator('#req-git .badge').innerText()).includes('충족'));
  assert.equal(await page.locator('.stale').count(), 0);
  assert.equal((await page.locator('.paragraph-text').allTextContents()).join('\n\n').includes(answer), true);
});
await check('Pasted job survives resume flow and expands remaining requirements', async page => {
  await action(page, 'jobs').click();
  await action(page, 'paste-job').click();
  await page.locator('#job-paste').fill(Array.from({ length: 12 }, (_, i) => `기술 ${i + 1} 활용 경험`).join('\n'));
  await action(page, 'confirm-paste').click();
  await screen(page, 'resume');
  await action(page, 'sample').click();
  await action(page, 'resume-next').click();
  await action(page, 'continue-custom').click();
  await screen(page, 'results');
  assert.equal(await page.locator('.requirement-card').count(), 10);
  await action(page, 'more-results').click();
  assert.equal(await page.locator('.requirement-card').count(), 12);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'req-custom-10');
  assert.equal(await page.locator('.requirement-card .badge.unknown').count(), 12);
});
await check('Search empty state and reset', async page => {
  await action(page, 'jobs').click();
  await ensureSampleJobs(page);
  await page.locator('#job-search').fill('존재하지않는회사');
  assert.equal(await action(page, 'reset-filters').isVisible(), true);
  await action(page, 'reset-filters').click();
  assert.equal(await page.locator('.job-card').count(), 5);
});
await check('Canceled analysis preserves correct prior job on browser Back', async page => {
  await demo(page);
  await action(page, 'jobs').click();
  await ensureSampleJobs(page);
  await page.locator('[data-action="job"][data-id="loop"]').click();
  await action(page, 'select-job').click();
  await screen(page, 'loading');
  await action(page, 'cancel-analysis').click();
  for (let i = 0; i < 3; i++) await page.goBack();
  await screen(page, 'results');
  assert.equal(await page.locator('.sidebar-card h2').innerText(), '백엔드 개발자');
  assert.equal(await page.locator('.requirement-card').count(), 6);
});
await check('Record demo login, save and refresh clearing', async page => {
  await demo(page);
  await action(page, 'save').click();
  await action(page, 'demo-login').click();
  await action(page, 'records').click();
  assert.equal(await page.locator('.saved-card').count(), 1);
  await action(page, 'open-record').click();
  await screen(page, 'results');
  await page.reload();
  await screen(page, 'home');
  await action(page, 'start').click();
  assert.equal(await page.locator('#resume-input').inputValue(), '');
  await action(page, 'records').click();
  assert.equal(await page.locator('.saved-card').count(), 0);
});
await check('Mobile full flow and screenshots', async page => {
  await shot(page, 'mobile-home');
  await overflow(page);
  assert.equal(await page.locator('.bottom-nav').isVisible(), true);
  await action(page, 'start').click();
  await action(page, 'sample').click();
  await shot(page, 'mobile-resume');
  await overflow(page);
  await action(page, 'resume-next').click();
  await ensureSampleJobs(page);
  await shot(page, 'mobile-jobs');
  await overflow(page);
  await page.locator('[data-action="job"][data-id="moa"]').click();
  await action(page, 'select-job').click();
  await screen(page, 'results');
  await shot(page, 'mobile-results');
  await overflow(page);
  await page.locator('#req-git [data-action="gap"]').click();
  await page.locator('#gap-answer').fill('브랜치와 PR로 팀 프로젝트를 진행했습니다.');
  await action(page, 'create-draft').click();
  await shot(page, 'mobile-gap');
  await overflow(page);
  await action(page, 'use-draft').click();
  assert.equal(await page.locator('.stale').isVisible(), true);
}, { width: 390, height: 844 });
await check('320px layouts, all primary screens', async page => {
  await overflow(page);
  await action(page, 'start').click(); await overflow(page);
  await action(page, 'sample').click();
  await action(page, 'resume-next').click(); await overflow(page);
  await ensureSampleJobs(page);
  await page.locator('[data-action="job"][data-id="moa"]').click(); await overflow(page);
  await action(page, 'select-job').click();
  await screen(page, 'results'); await overflow(page);
}, { width: 320, height: 740 });
await check('Standalone HTML works from disk offline', async (page, context) => {
  await context.setOffline(true);
  await page.goto(pathToFileURL(resolve(root, 'index.html')).href);
  await screen(page, 'home');
  await demo(page);
  assert.equal(await page.locator('.requirement-card').count(), 6);
});
// 서브셋 웹폰트(Gonggofit UI)에 없는 글자는 에러 없이 시스템 폰트로 바뀌어 한 화면에 서체가 섞인다.
// 오프라인 파일의 모든 시연 화면에서 시스템 폰트로 그려진 글자가 없는지 CDP 로 확인한다.
// 새 한글 문구를 넣었는데 실패하면: python scripts/subset-font.py (README ‘서체와 아이콘’ 참고)
await check('No text falls back from the subset web font on any sample screen', async (page, context) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const leaks = [];
  const scan = async (label, scope = 'body') => {
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(sel => {
      document.querySelectorAll(`${sel}, ${sel} *`).forEach(element => {
        if ([...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())) element.setAttribute('data-font-scan', '');
      });
    }, scope);
    const { root: doc } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: doc.nodeId, selector: '[data-font-scan]' });
    for (const nodeId of nodeIds) {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      for (const font of fonts.filter(item => !item.isCustomFont)) {
        const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId });
        leaks.push(`[${label}] ${font.familyName} ${font.glyphCount}자: ${outerHTML.replace(/<[^>]+>/g, '').trim().slice(0, 40)}`);
      }
    }
  };
  await page.goto(pathToFileURL(resolve(root, 'index.html')).href);
  await screen(page, 'home');
  await scan('홈');
  await demo(page);
  await scan('결과·모아랩');
  await page.goto(pathToFileURL(resolve(root, 'index.html')).href);
  await action(page, 'start').click();
  await action(page, 'sample').click();
  await scan('이력서 입력');
  await action(page, 'resume-next').click();
  await screen(page, 'jobs');
  await scan('공고 목록');
  for (const id of ['moa', 'loop', 'forest', 'orot', 'dayone']) {
    await page.locator(`[data-action="job"][data-id="${id}"]`).click();
    await page.locator('dialog[open]').waitFor();
    await scan(`공고 상세·${id}`, 'dialog[open]');
    if (id === 'orot') { await page.locator('dialog[open] [data-action="close"]').first().click(); continue; }
    await page.locator('dialog[open] [data-action="select-job"]').click();
    await screen(page, 'results');
    await scan(`결과·${id}`, 'main');
    await action(page, 'jobs').click();
    await screen(page, 'jobs');
  }
  assert.deepEqual(leaks.slice(0, 8), [], `시스템 폰트로 그려진 곳 ${leaks.length}군데 (서브셋 폰트에 없는 글자)`);
});
await check('Desktop paragraph linkage, verdict highlights, filters and focus', async page => {
  await demo(page);
  const left = await page.locator('#resume-panel').boundingBox();
  const right = await page.locator('#requirements-panel').boundingBox();
  assert.ok(left.x + left.width <= right.x, 'Resume and requirements appear side by side');
  assert.equal((await page.locator('.paragraph-text').allTextContents()).join('\n\n'), SAMPLE_RESUME);
  // Spring Boot 근거 문장은 예시 이력서의 문단 3·문단 6 두 곳에 있다
  assert.equal(await page.locator('.resume-mark.active.met').count(), 2);
  await page.locator('#req-test [data-action="reveal-evidence"]').click();
  assert.equal(await page.locator('.resume-mark.active.partial').count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'paragraph-3');
  await page.locator('.comparison-filters [data-action="filter-result"][data-id="부분"]').click();
  // Spring Boot 근거 문단이 두 곳이라 요건 칩도 두 개 — 첫 번째(문단 3)를 누른다
  await page.locator('[data-action="show-requirement"][data-id="spring"]').first().click();
  assert.equal(await page.locator('[data-action="filter-result"][data-id="전체"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'req-spring');
  await page.locator('.result-summary [data-action="filter-result"][data-id="부족"]').click();
  assert.equal(await page.locator('.requirement-card').count(), 2);
  assert.equal(await page.locator('.result-summary [data-action="filter-result"][data-id="부족"]').getAttribute('aria-pressed'), 'true');
  await page.locator('.result-summary [data-action="filter-result"][data-id="부족"]').click();
  assert.equal(await page.locator('.requirement-card').count(), 6);
  await page.locator('#req-git .requirement-select').click();
  assert.equal(await page.locator('.resume-mark.active').count(), 0);
  assert.ok((await page.locator('.comparison-context').innerText()).includes('근거 문단이 없어요'));
  await page.locator('#req-test [data-action="reveal-evidence"]').click();
  await page.locator('#comparison-root').scrollIntoViewIfNeeded();
  await page.locator('#toast.visible').waitFor({ state: 'hidden' });
  await shot(page, 'desktop-comparison');
  await page.locator('#comparison-root').screenshot({ path: resolve(out, 'desktop-comparison-detail.png') });
});
await check('Paragraph link glides the resume panel smoothly and honors reduced motion', async page => {
  await demo(page);
  const toBottom = selector => page.locator(selector).evaluate(element => { element.scrollTop = element.scrollHeight; });
  const distinct = samples => new Set(samples.map(([, top]) => top)).size;
  // 첫 이동 프레임부터 마지막 이동 프레임까지의 시간(ms)
  const glideMs = samples => {
    const moves = samples.filter(([, top], index) => index > 0 && top !== samples[index - 1][1]);
    return moves.length ? moves.at(-1)[0] - moves[0][0] : 0;
  };
  const paragraphInView = () => page.evaluate(() => {
    const panel = document.querySelector('#resume-document').getBoundingClientRect();
    const paragraph = document.querySelector('#paragraph-3').getBoundingClientRect();
    return paragraph.top >= panel.top - 1 && paragraph.bottom <= panel.bottom + 1;
  });

  // 움직임 줄이기(테스트 기본값): 중간 단계 없이 한 번에 도착
  await toBottom('#resume-document');
  const jumped = await sampleScrollTop(page, '#resume-document', () => page.locator('#req-test [data-action="reveal-evidence"]').click());
  assert.ok(distinct(jumped) <= 2 && glideMs(jumped) < 60, `reduced motion should jump, saw ${distinct(jumped)} positions over ${glideMs(jumped)}ms`);
  assert.equal(await paragraphInView(), true, 'paragraph visible after reduced-motion jump');

  // 움직임 줄이기 해제: 요건 → 이력서 문단으로 미끄러지듯 이동
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await toBottom('#resume-document');
  const glided = await sampleScrollTop(page, '#resume-document', () => page.locator('#req-test [data-action="reveal-evidence"]').click());
  assert.ok(distinct(glided) >= 8, `expected a gradual glide, saw ${distinct(glided)} distinct positions`);
  assert.ok(glideMs(glided) >= 450 && glideMs(glided) <= 1300, `glide should take roughly 0.5-1s, took ${Math.round(glideMs(glided))}ms`);
  assert.equal(await paragraphInView(), true, 'paragraph visible after glide');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'paragraph-3');

  // 반대 방향(문단 → 요건 카드)도 같은 방식
  await toBottom('#requirements-scroll');
  const back = await sampleScrollTop(page, '#requirements-scroll', () => page.locator('[data-action="show-requirement"][data-id="spring"]').first().click());
  assert.ok(distinct(back) >= 8 && glideMs(back) >= 450, `expected the requirement list to glide too, saw ${distinct(back)} positions over ${Math.round(glideMs(back))}ms`);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'req-spring');
});
await check('Multiple paragraph matches and untrusted resume text', async page => {
  const text = `${SAMPLE_RESUME}\n\nSpring Boot로 웹 서비스를 운영했습니다.\n\n<img src=x onerror="window.injected=true">`;
  await action(page, 'start').click();
  await page.locator('#resume-input').fill(text);
  await action(page, 'resume-next').click();
  await ensureSampleJobs(page);
  await page.locator('[data-action="job"][data-id="moa"]').click();
  await action(page, 'select-job').click();
  await screen(page, 'results');
  // 예시 이력서의 Spring Boot 근거 두 곳 + 덧붙인 문단 하나 = 연결 링크 3개, 마지막 링크는 덧붙인 문단으로
  const appendedParagraph = SAMPLE_RESUME.split(/\r?\n[\t ]*\r?\n/).length + 1;
  const links = page.locator('#req-spring [data-action="reveal-evidence"]');
  assert.equal(await links.count(), 3);
  await links.last().click();
  assert.equal(await page.evaluate(() => document.activeElement.id), `paragraph-${appendedParagraph}`);
  assert.equal(await page.locator('.resume-mark.active.met').count(), 3);
  assert.equal(await page.locator('#resume-document img').count(), 0);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  assert.equal((await page.locator('.paragraph-text').allTextContents()).join('\n\n'), text);
});
await check('Mobile reciprocal links and independent panel scroll positions', async page => {
  await demo(page);
  assert.equal(await page.locator('#resume-panel').isVisible(), false);
  await page.locator('#req-test [data-action="reveal-evidence"]').click();
  assert.equal(await page.locator('#resume-panel').isVisible(), true);
  assert.equal(await page.locator('#requirements-panel').isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'paragraph-3');
  await page.locator('#comparison-root').screenshot({ path: resolve(out, 'mobile-resume-comparison.png') });
  await page.locator('#resume-document').evaluate(element => { element.scrollTop = element.scrollHeight; });
  const scroll = await page.locator('#resume-document').evaluate(element => element.scrollTop);
  await page.locator('[data-action="compare-panel"][data-id="requirements"]').click();
  await page.locator('[data-action="compare-panel"][data-id="resume"]').click();
  assert.equal(await page.locator('#resume-document').evaluate(element => element.scrollTop), scroll);
  await page.locator('[data-action="show-requirement"][data-id="test"]').click();
  assert.equal(await page.locator('#requirements-panel').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'req-test');
  await shot(page, 'mobile-requirements-comparison');
  await overflow(page);
}, { width: 390, height: 844 });
await check('Comparison responsiveness at 320, 768, 1024 and 1440 pixels', async page => {
  await demo(page);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await overflow(page);
    if (width < 768) {
      await page.locator('[data-action="compare-panel"][data-id="resume"]').click();
      await overflow(page);
    } else {
      assert.equal(await page.locator('#resume-panel').isVisible(), true);
      assert.equal(await page.locator('#requirements-panel').isVisible(), true);
      const boxes = await Promise.all(['#resume-panel', '#requirements-panel'].map(selector => page.locator(selector).boundingBox()));
      assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x);
    }
  }
});
await browser.close();
await writeFile(resolve(out, 'browser-report.json'), JSON.stringify(report, null, 2));
console.log(`${report.filter(r => r.status === 'PASS').length}/${report.length} browser scenarios passed`);
if (report.some(r => r.status === 'FAIL')) process.exitCode = 1;
