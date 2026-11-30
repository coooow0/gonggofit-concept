import { SAMPLE_RESUME, SAMPLE_RESUME_B, SAMPLE_FILE_TEXTS } from './data.js';
import { snapshotMd } from './snapshot-label.js';
import {
  canContinue, resumeLength, detectPII, maskPII, prioritizeRequirements,
  sanitizeAnalysis, analyzeRequirements, createDraft, parseJob,
  escapeHTML as e, deadlineLabel,
} from './domain.js';
import { validateResumeFile, extractResumeText } from './file.js';
import { shell, home, resume, jobs, results, records, loading, icon, button, currentJob, getJobs, getAllJobs, jobGrid } from './views.js';
import { mapResumeEvidence } from './evidence.js';

const isHttp = location.protocol === 'http:' || location.protocol === 'https:';

const DEFAULT_QA = {
  noEvidenceMet: false,
  analysisFail: false,
  partialAnalysis: false,
  certMode: 'ok',
  draftFail: false,
  jobsFail: false,
  rocketClosed: false,
};

let state = {
  page: 'home', resume: '', confirmedResume: '', analyzedResume: '', analyzedJob: null,
  selectedJobId: null, custom: null, jobFilter: '전체', search: '',
  isHttp, jobSource: 'sample', liveJobs: [], liveJobsStatus: 'idle', liveJobsFetchedAt: null,
  liveCert: null, userPickedSource: false, liveSnapshotDate: null,
  analysis: [], foldedRequirements: [], partialFailedRequirements: [],
  analysisStatus: 'ok', certStatus: 'ok',
  inputMode: 'paste', fileState: null,
  fixed: [], previewOpen: 'spring', resultFilter: '전체', showAll: false,
  member: false, saved: [], activeRequirementId: null, comparisonPanel: 'requirements',
  qa: { ...DEFAULT_QA },
};

let comparisonScroll = { resume: 0, requirements: 0 };
let requestId = 0;
let fileReadId = 0;
let toastTimer;
let dialogOpener;
let gapId;
let pendingSave = false;
let pasteTargetJob = null;

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const update = patch => { state = { ...state, ...patch }; };
const render = () => { app.innerHTML = shell(state, ({ home, resume, jobs, results, records, loading }[state.page] || home)(state)); };

function renderComparison(patch = {}) {
  const scrollY = window.scrollY;
  const scrollPosition = (selector, fallback) => {
    const element = document.querySelector(selector);
    return element?.getClientRects().length ? element.scrollTop : fallback;
  };
  comparisonScroll = {
    resume: scrollPosition('#resume-document', comparisonScroll.resume),
    requirements: scrollPosition('#requirements-scroll', comparisonScroll.requirements),
  };
  update(patch);
  render();
  document.querySelector('#resume-document')?.scrollTo({ top: comparisonScroll.resume });
  document.querySelector('#requirements-scroll')?.scrollTo({ top: comparisonScroll.requirements });
  window.scrollTo({ top: scrollY, behavior: 'instant' });
}

const GLIDE_PADDING = 18; // .document-scroll·.requirements-scroll 의 scroll-padding-block 과 같은 값
const GLIDE_MIN_MS = 600;
const GLIDE_MAX_MS = 950;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeInOutCubic = progress => (progress < 0.5 ? 4 * progress ** 3 : 1 - ((-2 * progress + 2) ** 3) / 2);
const activeGlides = new WeakMap();

// 패널 안에서만 스르륵 미끄러져 간다(페이지 전체는 움직이지 않는다). 브라우저 기본 smooth 스크롤은
// 0.2초 안팎이라 점프처럼 보여서 직접 이징을 준다. 거리에 따라 0.6~0.95초.
// 사용자가 직접 스크롤하면 맞서지 않고 멈추고, ‘움직임 줄이기’ 설정이면 곧바로 도착한다.
function glideTo(container, target) {
  if (!container?.getClientRects().length || !target || !container.contains(target)) return;
  activeGlides.get(container)?.();
  const from = container.scrollTop;
  const maxTop = container.scrollHeight - container.clientHeight;
  const wanted = target.getBoundingClientRect().top - container.getBoundingClientRect().top + from - GLIDE_PADDING;
  const to = Math.min(Math.max(0, wanted), maxTop);
  if (prefersReducedMotion() || Math.abs(to - from) < 2) {
    container.scrollTop = to;
    return;
  }
  const duration = Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, 500 + Math.abs(to - from) * 0.5));
  const userInput = new AbortController();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    userInput.abort();
    activeGlides.delete(container);
  };
  activeGlides.set(container, stop);
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    container.addEventListener(type, stop, { passive: true, signal: userInput.signal });
  }
  const startedAt = performance.now();
  const step = now => {
    if (!container.isConnected) { stop(); return; }
    const progress = Math.min(1, (now - startedAt) / duration);
    container.scrollTop = from + (to - from) * easeInOutCubic(progress);
    if (progress < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  frame = requestAnimationFrame(step);
}

function revealEvidence(element) {
  const requirement = state.analysis.find(item => item.id === element.dataset.id);
  if (!requirement) return;
  const paragraphs = mapResumeEvidence(state.analyzedResume, [requirement]);
  const paragraph = paragraphs.find(item => item.id === element.dataset.paragraph && item.matches.length) || paragraphs.find(item => item.matches.length);
  renderComparison({ activeRequirementId: requirement.id, comparisonPanel: 'resume' });
  const card = document.getElementById(`req-${requirement.id}`);
  if (card?.getClientRects().length) card.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  const target = document.getElementById(paragraph?.id || 'resume-panel-title');
  document.getElementById('resume-panel')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  glideTo(document.getElementById('resume-document'), target);
  target?.focus({ preventScroll: true });
}

function showRequirement(element) {
  const requirement = state.analysis.find(item => item.id === element.dataset.id);
  if (!requirement) return;
  const resetFilter = state.resultFilter !== '전체' && state.resultFilter !== requirement.verdict;
  renderComparison({ activeRequirementId: requirement.id, comparisonPanel: 'requirements', ...(resetFilter ? { resultFilter: '전체' } : {}), showAll: true });
  const target = document.getElementById(`req-${requirement.id}`);
  document.getElementById('requirements-panel')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  glideTo(document.getElementById('requirements-scroll'), target);
  target?.focus({ preventScroll: true });
  if (resetFilter) notify('연결된 요건을 보여주기 위해 전체 필터로 바꿨어요.');
}

function expandRequirements() {
  if (state.foldedRequirements.length) {
    const extra = analyzeRequirements(state.analyzedResume, state.foldedRequirements);
    const nextAnalysis = [...state.analysis, ...extra];
    update({
      analysis: nextAnalysis,
      foldedRequirements: [],
      showAll: true,
      activeRequirementId: extra[0]?.id || state.activeRequirementId,
    });
    renderComparison();
    const target = document.getElementById(`req-${extra[0]?.id}`);
    target?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    target?.focus({ preventScroll: true });
    notify(`접혀 있던 요건 ${extra.length}개를 추가로 분석했어요.`);
    return;
  }
  renderComparison({ showAll: true });
}

function go(page, push = true) {
  if (state.page === 'loading' && page !== 'results') requestId++;
  if (page === 'results' && state.analyzedJob) {
    update({
      selectedJobId: state.analyzedJob.id,
      custom: state.analyzedJob.id === 'custom' ? state.analyzedJob : null,
    });
  }
  clearTimeout(toastTimer);
  document.querySelector('#toast').classList.remove('visible');
  closeDialog();
  update({ page });
  if (push) history.pushState({ page }, '', `#${page}`);
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.querySelector('#main').focus({ preventScroll: true });
}

function notify(message) {
  const toast = document.querySelector('#toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('visible');
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

function openDialog(title, body, sheet = false) {
  dialogOpener = document.activeElement;
  if (dialog.open) dialog.close();
  dialog.className = sheet ? 'sheet' : '';
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title" tabindex="-1">${title}</h2><button class="icon-button" data-action="close" aria-label="닫기">${icon('x')}</button></div><div class="dialog-body">${body}</div>`;
  dialog.showModal();
  dialog.querySelector('#dialog-title').focus();
}

function closeDialog() { if (dialog.open) dialog.close(); }

dialog.addEventListener('close', () => {
  if (dialogOpener?.isConnected) dialogOpener.focus({ preventScroll: true });
  if (pendingSave && !state.member) pendingSave = false;
});
dialog.addEventListener('click', event => {
  if (event.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeDialog();
  }
});
window.addEventListener('popstate', event => {
  const page = event.state?.page || 'home';
  const hasResult = state.analysis.length || state.analysisStatus === 'fail' || state.analysisStatus === 'empty';
  go(page === 'loading' ? 'jobs' : page === 'results' && !hasResult ? 'home' : page, false);
});

function confirmResume(masked = false) {
  const text = masked ? maskPII(state.resume) : state.resume;
  if (!canContinue(text)) { closeDialog(); notify('개인정보를 제외한 경험을 200자 이상 적어주세요.'); return; }
  update({ resume: text, confirmedResume: text });
  go('jobs');
}

function nextResume() {
  if (!canContinue(state.resume)) return;
  if (!detectPII(state.resume)) { confirmResume(); return; }
  openDialog('개인정보를 가리고 이어갈까요?', `<p>연락처나 주소로 보이는 내용을 찾았어요. 경험에 필요 없는 개인정보는 가리고 진행할 수 있어요.</p><div class="muted-box">${e(maskPII(state.resume))}</div><p class="hint">가린 뒤의 내용을 이력서에 반영해요. 이 컨셉에서는 어떤 내용도 외부로 전송하지 않습니다.</p><div class="dialog-actions">${button('돌아가서 수정', 'close', 'secondary')}${button('가리고 계속', 'mask-continue')}</div>`);
}

function showJob(id) {
  const job = getAllJobs(state).find(item => item.id === id);
  if (!job) return;
  const emptyQuals = job.missingQualifications || !job.requirements.length;
  const body = emptyQuals
    ? `<div class="muted-box"><strong>자격요건은 공고 원문에서 확인해 주세요.</strong><br>${e(job.source)} API 응답에 자격요건 본문이 비어 있어요. 원문에서 자격요건과 우대사항을 복사해 붙여넣으면 바로 분석할 수 있어요.</div>`
    : `<div class="muted-box"><strong>자격요건과 우대사항</strong><br>${job.requirements.map(r => `${e(r.type)}: ${e(r.text)}`).join('<br>')}</div>`;
  const cta = emptyQuals
    ? button('요건 붙여넣어 분석하기', 'paste-job-for', 'primary', `data-id="${e(job.id)}"`)
    : button(state.confirmedResume ? '이 공고 분석하기' : '이력서 넣고 맞춰보기', 'select-job', 'primary', `data-id="${e(job.id)}"`);
  const badgeTag = job.isLive
    ? `<span class="badge mint">잡알리오 ${state.liveSnapshotDate ? `${snapshotMd(state.liveSnapshotDate)} 수집 공고` : '실시간 공고'}</span>`
    : `<span class="badge ${job.color}">화면 체험용 가상 공고</span>`;
  const dateNote = job.isLive
    ? `마감: ${job.endAt || '상시채용'}`
    : `마감: ${job.endAt || '상시채용'} (2026.11.19 기준)`;
  const sourceLink = job.sourceUrl
    ? ` <a class="text-button" href="${e(job.sourceUrl)}" target="_blank" rel="noopener noreferrer">출처 사이트 ${icon('external-link')}</a>`
    : '';

  openDialog(
    `${e(job.company)}<br>${e(job.title)}`,
    `${badgeTag}<p>${e(job.description)}</p><p>${e(job.location)} · ${e(job.level)} · ${deadlineLabel(job)}</p>${body}<p class="hint">출처: ${e(job.sourceDetail || job.source)}<br>${dateNote}${sourceLink}</p><div class="dialog-actions">${button('다른 공고 보기', 'close', 'secondary')}${cta}</div>`,
  );
}

function applyQa05Mock(submitted, analyzed) {
  if (!state.qa.noEvidenceMet) return analyzed;
  let injected = false;
  return sanitizeAnalysis(submitted, analyzed.map(item => {
    if (!injected && item.verdict === '부족') {
      injected = true;
      return { ...item, verdict: '충족', evidence: [] };
    }
    return item;
  }));
}

async function runAnalysis() {
  if (!state.confirmedResume) { go('resume'); return; }
  if (isHttp && !state.liveCert) loadLiveCert();
  const id = ++requestId;
  const job = currentJob(state);
  const submitted = state.confirmedResume;
  go('loading');
  await new Promise(resolve => setTimeout(resolve, 650));
  if (id !== requestId) return;

  comparisonScroll = { resume: 0, requirements: 0 };
  if (state.qa.analysisFail) {
    update({
      analysis: [],
      foldedRequirements: [],
      partialFailedRequirements: [],
      analysisStatus: 'fail',
      certStatus: state.qa.certMode,
      analyzedResume: submitted,
      analyzedJob: structuredClone(job),
      fixed: [],
      resultFilter: '전체',
      showAll: false,
      activeRequirementId: null,
      comparisonPanel: 'requirements',
    });
    go('results');
    return;
  }

  const prioritized = prioritizeRequirements(job.requirements);
  if (!prioritized.length) {
    update({
      analysis: [],
      foldedRequirements: [],
      partialFailedRequirements: [],
      analysisStatus: 'empty',
      certStatus: state.qa.certMode,
      analyzedResume: submitted,
      analyzedJob: structuredClone(job),
      fixed: [],
      resultFilter: '전체',
      showAll: false,
      activeRequirementId: null,
      comparisonPanel: 'requirements',
    });
    go('results');
    return;
  }

  const initial = prioritized.slice(0, 10);
  const folded = prioritized.slice(10);
  let targetInitial = initial;
  let partialFailed = [];
  let analysisStatus = 'ok';
  if (state.qa.partialAnalysis && initial.length > 2) {
    const split = Math.max(1, initial.length - 2);
    targetInitial = initial.slice(0, split);
    partialFailed = initial.slice(split);
    analysisStatus = 'partial';
  }

  const rawAnalysis = analyzeRequirements(submitted, targetInitial);
  const analysis = applyQa05Mock(submitted, rawAnalysis);
  update({
    analysis,
    foldedRequirements: folded,
    partialFailedRequirements: partialFailed,
    analysisStatus,
    certStatus: state.qa.certMode,
    analyzedResume: submitted,
    analyzedJob: structuredClone(job),
    fixed: [],
    resultFilter: '전체',
    showAll: false,
    activeRequirementId: analysis.find(requirement => requirement.evidence.length)?.id || analysis[0]?.id || null,
    comparisonPanel: 'requirements',
  });
  go('results');
}

function retryPartial() {
  if (!state.partialFailedRequirements.length) return;
  const recovered = applyQa05Mock(state.analyzedResume, analyzeRequirements(state.analyzedResume, state.partialFailedRequirements));
  update({
    analysis: [...state.analysis, ...recovered],
    partialFailedRequirements: [],
    analysisStatus: 'ok',
    qa: { ...state.qa, partialAnalysis: false },
  });
  renderComparison();
  notify(`나머지 요건 ${recovered.length}개를 추가로 확인했어요.`);
}

function showGap(id) {
  const requirement = state.analysis.find(r => r.id === id);
  if (!requirement) return;
  gapId = id;
  openDialog('미처 적지 못한 경험이 있나요?', `<span class="badge ${requirement.type === '필수' ? 'lime' : 'lilac'}">${e(requirement.type)} 요건</span><div class="sheet-context"><p>${e(requirement.text)}</p></div><p>${e(requirement.question)}</p><label for="gap-answer">직접 해본 경험</label><textarea id="gap-answer" maxlength="3000" placeholder="어떤 상황에서, 무엇을 직접 했는지 알려주세요."></textarea><p class="hint">해본 적 없는 경험이나 성과를 추가하지 마세요.</p><div class="dialog-actions">${button('문장 정리하기', 'create-draft', 'primary', 'id="create-draft" disabled')}</div><div id="draft-area"></div>`, true);
}

function showDraft() {
  const answer = dialog.querySelector('#gap-answer').value;
  if (state.qa.draftFail) {
    dialog.querySelector('#draft-area').innerHTML = `<div class="file-error-box" role="alert"><div><strong>문장을 만들지 못했어요.</strong><p>작성한 답변은 그대로 남아 있어요. 같은 답변으로 다시 시도해 보세요.</p></div>${button('같은 답변으로 다시 만들기', 'retry-draft', 'secondary small')}</div>`;
    return;
  }
  const draft = createDraft(answer);
  if (!draft) return;
  dialog.querySelector('#draft-area').innerHTML = `<div class="draft-label">${icon('pencil')}내 답변으로 정리한 문장</div><label class="sr-only" for="draft-input">반영할 보완 문장</label><textarea id="draft-input" class="draft-text" maxlength="3000">${e(draft)}</textarea><p class="hint">이 시연은 답변에 문장 부호만 정리해요. 내용을 확인하고 직접 고칠 수 있어요. 아래 버튼을 눌러야 이력서에 추가됩니다.</p><div class="dialog-actions">${button('이 문장 사용', 'use-draft', 'primary', 'id="use-draft"')}</div>`;
  dialog.querySelector('#use-draft').scrollIntoView({ block: 'nearest', behavior: 'instant' });
  dialog.querySelector('#draft-input').focus({ preventScroll: true });
}

function useDraft() {
  const draft = dialog.querySelector('#draft-input')?.value.trim();
  if (!draft) return;
  const text = detectPII(draft) ? maskPII(draft) : draft;
  update({ confirmedResume: `${state.confirmedResume}\n\n${text}`, resume: `${state.confirmedResume}\n\n${text}`, fixed: [...new Set([...state.fixed, gapId])] });
  closeDialog();
  renderComparison();
  document.querySelector(`#req-${gapId} button`)?.focus({ preventScroll: true });
  notify('문장을 이력서에 추가했어요. 다시 분석해 주세요.');
}

function showLogin() {
  openDialog('나의 경험을 기록하는 방법.', `<p>회원은 이력서 버전과 분석 결과를 저장할 수 있어요.</p><div class="muted-box">지금은 로그인 화면 체험입니다.<br>실제 계정이나 비밀번호 없이, 이 탭 안에서 기록 기능을 살펴볼 수 있어요.</div><div class="dialog-actions">${button('다음에 할게요', 'close', 'secondary')}${button('로그인 체험', 'demo-login')}</div>`);
}

function saveRecord() {
  if (!state.member) { pendingSave = true; showLogin(); return; }
  const job = state.analyzedJob || currentJob(state);
  const record = structuredClone({
    job,
    analysis: state.analysis,
    foldedRequirements: state.foldedRequirements,
    partialFailedRequirements: state.partialFailedRequirements,
    analysisStatus: state.analysisStatus,
    certStatus: state.certStatus,
    confirmedResume: state.confirmedResume,
    analyzedResume: state.analyzedResume,
    fixed: state.fixed,
  });
  update({ saved: [...state.saved.filter(r => r.job.id !== job.id), record] });
  notify('이 탭의 내 기록에 저장했어요.');
}

function pasteJob(targetJob = null) {
  pasteTargetJob = targetJob;
  const title = targetJob ? `${e(targetJob.company)} · ${e(targetJob.title)} 요건 붙여넣기` : '관심 있는 공고를 붙여넣어 주세요.';
  const intro = targetJob
    ? `<p>원문에서 복사한 자격요건과 우대사항을 한 줄에 하나씩 붙여넣어 주세요. <strong>우대사항</strong> 줄 아래는 우대 요건으로 구분해 분석해요.</p>`
    : `<p>자격요건과 우대사항을 한 줄에 하나씩 적어주세요. 주요 기술 키워드는 내 이력서와 자동으로 대조해요.</p>`;
  openDialog(title, `${intro}<label for="job-paste">공고 요건</label><textarea id="job-paste" maxlength="8000" placeholder="자격요건\nSpring Boot 기반 백엔드 개발 경험\nREST API 설계 및 MySQL 사용 경험\n\n우대사항\nGit 브랜치·PR 협업 경험\n정보처리기사 자격 보유"></textarea><p class="hint">최대 20개 요건까지 입력할 수 있어요. 기술 키워드가 없는 문장은 ‘확인 필요’로 표시해요.</p><div class="dialog-actions">${button('이 공고로 맞춰보기', 'confirm-paste', 'primary', 'id="confirm-paste" disabled')}</div>`);
}

function confirmPaste() {
  const text = dialog.querySelector('#job-paste').value.trim();
  const requirements = parseJob(text);
  if (!requirements.length) return;
  const target = pasteTargetJob;
  pasteTargetJob = null;
  const custom = target
    ? { ...structuredClone(target), id: 'custom', missingQualifications: false, requirements }
    : { id: 'custom', company: '직접 입력한 공고', title: '내가 선택한 개발 공고', location: '직접 입력', level: '요건 확인', source: '사용자 입력', initials: 'my', color: 'cream', tags: [], requirements };
  update({ custom, selectedJobId: 'custom' });
  if (state.confirmedResume) runAnalysis();
  else { go('resume'); notify('이력서를 입력한 뒤 공고 선택 화면에서 입력한 공고를 이어갈 수 있어요.'); }
}

async function handleFileInput(file) {
  if (!file) return;
  const readId = ++fileReadId;
  const validation = validateResumeFile(file);
  if (!validation.ok) {
    update({ fileState: { status: 'error', name: file.name, title: validation.title, message: validation.message } });
    render();
    return;
  }
  update({ fileState: { status: 'reading', name: file.name } });
  render();
  const text = await extractResumeText(file);
  if (readId !== fileReadId) return;
  if (!text.trim()) {
    const offlinePdf = validation.ext === '.pdf' && !isHttp;
    update({
      fileState: {
        status: 'error',
        name: file.name,
        title: offlinePdf ? '오프라인 파일 열기에서는 이 PDF의 글자를 읽지 못했어요.' : '이 파일에서 글자를 읽지 못했어요.',
        message: offlinePdf
          ? '한글 PDF는 터미널에서 npm start로 여신 화면(http://127.0.0.1:4173)에서 정확히 추출할 수 있어요. 지금은 내용을 복사해 붙여넣거나 DOCX 파일을 올려주세요.'
          : '스캔한 이미지 PDF이거나 암호·복사 제한이 걸린 파일일 수 있어요. 내용을 복사해 붙여넣어 주세요.',
      },
    });
    render();
    return;
  }
  update({ resume: text, inputMode: 'paste', fileState: { status: 'done', name: file.name } });
  render();
  document.querySelector('#resume-input')?.focus();
  notify('파일에서 글자를 읽었어요. 내용을 확인하고 고쳐주세요.');
}

function handleDemoFile(kind) {
  if (kind === 'pdf' || kind === 'docx') {
    const sample = SAMPLE_FILE_TEXTS[kind];
    update({ resume: sample.text, inputMode: 'paste', fileState: { status: 'done', name: sample.name } });
    render();
    document.querySelector('#resume-input')?.focus();
    notify(`${sample.name}에서 글자를 읽었어요.`);
    return;
  }
  if (kind === 'hwp') {
    const res = validateResumeFile({ name: '이준호_이력서.hwp', size: 120000 });
    update({ fileState: { status: 'error', name: '이준호_이력서.hwp', title: res.title, message: res.message } });
    render();
    return;
  }
  if (kind === 'oversize') {
    const res = validateResumeFile({ name: '포트폴리오_이력서.pdf', size: 6 * 1024 * 1024 });
    update({ fileState: { status: 'error', name: '포트폴리오_이력서.pdf', title: res.title, message: res.message } });
    render();
    return;
  }
  if (kind === 'scan') {
    update({ fileState: { status: 'error', name: '스캔본_이력서.pdf', title: '이 파일에서 글자를 읽지 못했어요.', message: '스캔한 PDF나 암호가 걸린 파일일 수 있어요. 내용을 복사해 붙여넣어 주세요.' } });
    render();
  }
}

function showQaPanel() {
  const { qa } = state;
  const checkRow = (id, label, desc, checked) => `<label class="qa-option"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><span><strong>${label}</strong><small>${desc}</small></span></label>`;
  openDialog('QA 예외·경계 시연 설정', `<p>기획서 v0.2의 예외·경계 케이스를 화면에서 바로 검증할 수 있어요.</p>
    <div class="qa-form">
      ${checkRow('qa-no-evidence', 'QA-05 · 근거 없는 충족 방어', '모의 AI가 근거 없이 ‘충족’을 내려도 ‘확인 필요’로 낮춥니다.', qa.noEvidenceMet)}
      ${checkRow('qa-analysis-fail', 'QA-06 · 분석 실패 상태', '분석 시 오류 화면을 띄우고 이력서·공고 유지를 확인합니다.', qa.analysisFail)}
      ${checkRow('qa-partial', 'SCR-ANL · 일부 요건만 확인', '일부 카드만 먼저 표시하고 나머지 요건 재확인을 검증합니다.', qa.partialAnalysis)}
      ${checkRow('qa-draft-fail', 'SCR-GAP · 보완 초안 생성 실패', '답변을 유지한 채 문장 생성 실패와 재시도를 확인합니다.', qa.draftFail)}
      ${checkRow('qa-jobs-fail', 'SCR-JOB · 공고 목록 불러오기 실패', '공고 목록 오류와 다시 불러오기·직접 붙여넣기를 확인합니다.', qa.jobsFail)}
      ${checkRow('qa-rocket-closed', 'QA-14 · API 마감 플래그 (status/hiring)', '모아랩(status finish)·루프스튜디오(hiring false)를 마감으로 표시합니다.', qa.rocketClosed)}
      <div class="qa-fieldset">
        <span class="qa-fieldset-title">QA-07 · 시험 일정 상태</span>
        <div class="qa-radios">
          <label><input type="radio" name="qa-cert" value="ok" ${qa.certMode === 'ok' ? 'checked' : ''}> 정상 표시</label>
          <label><input type="radio" name="qa-cert" value="empty" ${qa.certMode === 'empty' ? 'checked' : ''}> 올해 일정 없음</label>
          <label><input type="radio" name="qa-cert" value="fail" ${qa.certMode === 'fail' ? 'checked' : ''}> 일정 조회 실패</label>
        </div>
      </div>
    </div>
    <div class="dialog-actions">${button('모두 정상으로 초기화', 'qa-reset', 'secondary')}${button('설정 적용', 'qa-apply', 'primary')}</div>`);
}

function applyQaPanel() {
  const nextQa = {
    noEvidenceMet: Boolean(dialog.querySelector('#qa-no-evidence')?.checked),
    analysisFail: Boolean(dialog.querySelector('#qa-analysis-fail')?.checked),
    partialAnalysis: Boolean(dialog.querySelector('#qa-partial')?.checked),
    draftFail: Boolean(dialog.querySelector('#qa-draft-fail')?.checked),
    jobsFail: Boolean(dialog.querySelector('#qa-jobs-fail')?.checked),
    rocketClosed: Boolean(dialog.querySelector('#qa-rocket-closed')?.checked),
    certMode: dialog.querySelector('input[name="qa-cert"]:checked')?.value || 'ok',
  };
  update({ qa: nextQa, certStatus: nextQa.certMode });
  closeDialog();
  render();
  notify('QA 시연 설정을 적용했어요.');
}

function resetQaPanel() {
  update({ qa: { ...DEFAULT_QA }, certStatus: 'ok' });
  closeDialog();
  render();
  notify('QA 시연 설정을 정상 상태로 초기화했어요.');
}

// 서버(api/…)가 있으면 실시간 값을, 없으면(GitHub Pages 등) 매일 수집해 둔 파일을 읽는다.
// 서버 대신 404 페이지가 와서 JSON 이 아니어도 실패로 보고 파일로 넘어간다.
async function fetchLiveOrSnapshot(apiPath, snapshotPath, isUsable) {
  try {
    const res = await fetch(apiPath);
    const data = await res.json();
    if (res.ok && data.live && isUsable(data)) return { data, snapshotDate: null };
  } catch {
    // 서버 없음 → 수집 파일로
  }
  const res = await fetch(snapshotPath);
  const data = await res.json();
  if (!res.ok || !data.snapshot || !isUsable(data)) throw new Error('No usable snapshot');
  return { data, snapshotDate: data.date || null };
}

async function loadLiveJobs(force = false) {
  if (!isHttp) return;
  update({ liveJobsStatus: 'loading' });
  if (state.page === 'jobs') render();
  try {
    const { data, snapshotDate } = await fetchLiveOrSnapshot(
      `api/jobs${force ? '?refresh=1' : ''}`,
      'data/latest/jobs.json',
      payload => Array.isArray(payload.jobs) && payload.jobs.length > 0,
    );
    update({
      liveJobs: data.jobs,
      liveJobsStatus: 'ok',
      liveJobsFetchedAt: data.fetchedAt,
      liveSnapshotDate: snapshotDate,
      ...(force || !state.userPickedSource ? { jobSource: 'live' } : {}),
    });
    if (state.page === 'home' || state.page === 'jobs') render();
    if (force) notify(`${snapshotDate ? '공공 IT 공고' : '실시간 공공 IT 공고'} ${data.jobs.length}건을 새로고침했어요.`);
  } catch {
    update({ liveJobsStatus: 'error' });
    if (state.page === 'jobs') render();
  }
}

async function loadLiveCert(force = false) {
  if (!isHttp) return;
  try {
    const { data, snapshotDate } = await fetchLiveOrSnapshot(
      `api/cert${force ? '?refresh=1' : ''}`,
      'data/latest/cert.json',
      payload => Boolean(payload.featured),
    );
    update({ liveCert: data, ...(snapshotDate && !state.liveSnapshotDate ? { liveSnapshotDate: snapshotDate } : {}) });
    if (state.page === 'results') renderComparison();
  } catch {
    // Fall back gracefully to built-in schedule when offline or API unavailable.
  }
}

const actions = {
  home: () => go('home'), start: () => go('resume'), resume: () => go('resume'), jobs: () => go('jobs'), records: () => go('records'), close: closeDialog,
  'job-source': el => {
    const nextSource = el.dataset.id === 'live' ? 'live' : 'sample';
    update({ jobSource: nextSource, userPickedSource: true, jobFilter: '전체', search: '' });
    if (nextSource === 'live' && state.liveJobsStatus === 'idle') loadLiveJobs();
    render();
  },
  'refresh-live-jobs': () => loadLiveJobs(true),
  'input-mode': el => { update({ inputMode: el.dataset.id }); render(); },
  'cancel-file': () => { fileReadId++; update({ fileState: null }); render(); },
  'demo-file': el => handleDemoFile(el.dataset.id),
  sample: () => { update({ resume: SAMPLE_RESUME, fileState: null }); render(); document.querySelector('#resume-input')?.focus(); notify('가상 예시 이력서 A(충분)를 넣었어요. 자유롭게 수정해 보세요.'); },
  'sample-short': () => { update({ resume: SAMPLE_RESUME_B, fileState: null }); render(); document.querySelector('#resume-input')?.focus(); notify('가상 예시 이력서 B(200자 미만)를 넣었어요.'); },
  'resume-next': nextResume, 'mask-continue': () => confirmResume(true), job: el => showJob(el.dataset.id),
  'select-job': el => { update({ selectedJobId: el.dataset.id, custom: null }); if (state.confirmedResume) runAnalysis(); else go('resume'); },
  // 다시 그리지 않고 클래스만 바꿔서 CSS 전환으로 펼침·접힘이 부드럽게 보이게 한다(포커스·스크롤 위치도 그대로)
  preview: el => {
    const next = state.previewOpen === el.dataset.id ? null : el.dataset.id;
    update({ previewOpen: next });
    for (const head of document.querySelectorAll('.demo-row-head')) {
      const open = head.dataset.id === next;
      head.setAttribute('aria-expanded', String(open));
      document.getElementById(head.getAttribute('aria-controls'))?.classList.toggle('is-open', open);
    }
  },
  demo: () => { update({ resume: SAMPLE_RESUME, confirmedResume: SAMPLE_RESUME, selectedJobId: 'moa', custom: null }); runAnalysis(); },
  'filter-job': el => { update({ jobFilter: el.dataset.id }); render(); document.querySelector(`[data-action="filter-job"][data-id="${el.dataset.id}"]`)?.focus({ preventScroll: true }); },
  'reset-filters': () => { update({ search: '', jobFilter: '전체' }); render(); },
  'retry-jobs': () => {
    update({ qa: { ...state.qa, jobsFail: false } });
    if (state.jobSource === 'live') loadLiveJobs(true);
    else { render(); notify('공고 목록을 다시 불러왔어요.'); }
  },
  'filter-result': el => {
    const fromBanner = Boolean(el.closest('.result-summary'));
    const nextFilter = fromBanner && state.resultFilter === el.dataset.id ? '전체' : el.dataset.id;
    const visible = state.analysis.filter(requirement => nextFilter === '전체' || requirement.verdict === nextFilter);
    renderComparison({ resultFilter: nextFilter, activeRequirementId: visible.some(requirement => requirement.id === state.activeRequirementId) ? state.activeRequirementId : visible[0]?.id || null });
    if (fromBanner) {
      document.querySelector('#comparison-root')?.scrollIntoView({ block: 'start', behavior: 'instant' });
      document.querySelector(`.result-summary [data-action="filter-result"][data-id="${el.dataset.id}"]`)?.focus({ preventScroll: true });
    } else {
      document.querySelector(`.comparison-filters [data-action="filter-result"][data-id="${nextFilter}"]`)?.focus({ preventScroll: true });
    }
  },
  'select-requirement': el => { renderComparison({ activeRequirementId: el.dataset.id }); document.querySelector(`#req-${el.dataset.id} .requirement-select`)?.focus({ preventScroll: true }); },
  'reveal-evidence': revealEvidence, 'show-requirement': showRequirement,
  'compare-panel': el => { renderComparison({ comparisonPanel: el.dataset.id }); document.querySelector(`[data-action="compare-panel"][data-id="${el.dataset.id}"]`)?.focus({ preventScroll: true }); },
  gap: el => showGap(el.dataset.id), 'create-draft': showDraft, 'use-draft': useDraft, reanalyze: runAnalysis,
  'retry-analysis': () => { update({ qa: { ...state.qa, analysisFail: false } }); runAnalysis(); },
  'retry-partial': retryPartial,
  'retry-cert': () => {
    update({ certStatus: 'ok', qa: { ...state.qa, certMode: 'ok' } });
    renderComparison();
    notify('시험 일정을 다시 불러왔어요.');
    if (isHttp) loadLiveCert(true);
  },
  'retry-draft': () => { update({ qa: { ...state.qa, draftFail: false } }); showDraft(); },
  'all-results': () => { renderComparison({ resultFilter: '전체', activeRequirementId: state.analysis[0]?.id || null }); document.querySelector('#requirements-panel-title')?.focus({ preventScroll: true }); },
  'more-results': expandRequirements,
  'view-resume': () => openDialog('지금의 내 이력서', `<div class="muted-box">${e(state.confirmedResume)}</div><p class="hint">${resumeLength(state.confirmedResume)}자 / 이 탭에서만 보관 중이에요.</p><div class="dialog-actions">${button('확인', 'close', 'primary')}</div>`),
  'paste-job': () => pasteJob(null),
  'paste-job-for': el => pasteJob(getAllJobs(state).find(item => item.id === el.dataset.id) || null),
  'confirm-paste': confirmPaste, 'cancel-analysis': () => go('jobs'),
  'continue-custom': runAnalysis,
  login: showLogin, save: saveRecord,
  'demo-login': () => { const save = pendingSave; pendingSave = false; update({ member: true }); closeDialog(); render(); if (save) saveRecord(); else notify('로그인 체험을 시작했어요.'); },
  logout: () => { update({ member: false, saved: [] }); render(); notify('로그인 체험을 종료했어요.'); },
  'open-record': el => {
    const record = state.saved[Number(el.dataset.id)];
    if (!state.member || !record) return;
    update({
      selectedJobId: record.job.id, analyzedJob: record.job,
      custom: record.job.id === 'custom' ? record.job : null,
      analysis: record.analysis,
      foldedRequirements: record.foldedRequirements || [],
      partialFailedRequirements: record.partialFailedRequirements || [],
      analysisStatus: record.analysisStatus || 'ok',
      certStatus: record.certStatus || 'ok',
      confirmedResume: record.confirmedResume, resume: record.confirmedResume,
      analyzedResume: record.analyzedResume, fixed: record.fixed,
      resultFilter: '전체', showAll: false,
    });
    go('results');
  },
  'qa-panel': showQaPanel, 'qa-apply': applyQaPanel, 'qa-reset': resetQaPanel,
  privacy: () => openDialog('내 이력서, 이 탭 안에서만.', `<p>이 컨셉은 이력서와 답변을 서버에 보내지 않아요. 브라우저 저장소나 쿠키에도 기록하지 않습니다.</p><div class="muted-box">새로고침하거나 탭을 닫으면 입력과 기록이 초기화돼요.<br><br>이력서에서 연락처, 이메일, 주민등록번호, 주소로 보이는 내용을 찾으면 가리기를 안내해요. 놓치는 정보가 있을 수 있으니 직접 확인해 주세요.</div>${button('확인했어요', 'close')}`),
  about: () => openDialog('경험과 공고 사이를 연결해요.', `<p>공고핏은 신입 개발자가 공고 한 건과 이력서를 대조해 근거를 확인하고, 보완할 문장을 정하는 서비스예요.</p><div class="muted-box">현재 화면은 기획서 v0.2를 바탕으로 만들었습니다.<br><br>실시간 연동(로컬 서버 실행 시) 또는 매일 아침 수집해 둔 파일(배포 사이트): 기획재정부 공공기관 채용정보 API(잡알리오), 한국산업인력공단 국가자격 시험일정 API<br>오프라인/체험 구현: 텍스트 입력, 브라우저 내 PDF·DOCX 추출/오류 안내, 개인정보 가리기, 시연용 가상 공고 5건, 키워드 대조, 사용자 답변 정리, QA 시연 모드<br><br>미연결: 실제 생성형 AI 판정, 실제 회원 인증</div>${button('확인', 'close')}`),
};

document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  event.preventDefault();
  actions[target.dataset.action]?.(target);
});

document.addEventListener('change', event => {
  if (event.target.id === 'resume-file') {
    handleFileInput(event.target.files?.[0]);
  }
});

document.addEventListener('input', event => {
  const { id, value } = event.target;
  if (id === 'resume-input') {
    update({ resume: value });
    const ready = canContinue(value);
    const countEl = document.querySelector('#resume-count');
    countEl.textContent = `${resumeLength(value).toLocaleString()} / 200자 이상`;
    countEl.classList.toggle('ready', ready);
    document.querySelector('#resume-next').disabled = !ready;
    document.querySelector('#resume-hint').textContent = ready ? '좋아요. 공고를 골라 내 경험과 맞춰볼 준비가 됐어요.' : '경험을 조금 더 적어주세요. 공백 제외 200자 이상이면 시작할 수 있어요.';
  }
  if (id === 'job-search') {
    update({ search: value });
    document.querySelector('#job-grid').innerHTML = jobGrid(state);
    const label = state.jobSource === 'live' ? (state.liveSnapshotDate ? '공공 IT 공고' : '실시간 공공 IT 공고') : '가상 개발 공고';
    document.querySelector('#job-count').textContent = `${label} ${document.querySelectorAll('#job-grid .job-card').length}건`;
  }
  if (id === 'gap-answer') { dialog.querySelector('#create-draft').disabled = !value.trim(); dialog.querySelector('#draft-area').innerHTML = ''; }
  if (id === 'draft-input') dialog.querySelector('#use-draft').disabled = !value.trim();
  if (id === 'job-paste') dialog.querySelector('#confirm-paste').disabled = !value.trim();
});

history.replaceState({ page: 'home' }, '', '#home');
render();
if (isHttp) {
  loadLiveJobs();
  loadLiveCert();
}
