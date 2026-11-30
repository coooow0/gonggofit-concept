import { resultView } from './results.js';
import { JOBS, SAMPLE_RESUME, VERDICTS, VERDICT_CLASS, BACKEND_REQUIREMENTS } from './data.js';
import { snapshotMd } from './snapshot-label.js';
import { escapeHTML as e, deadlineLabel, resumeLength, canContinue, analyzeRequirements } from './domain.js';
export const icon = (name) => __ICONS__[name] || '';
export const button = (label, action, kind = 'primary', extra = '') => `<button class="button ${kind}" data-action="${action}" ${extra}>${label}</button>`;
const verdictIcon = { '충족': 'check', '부분': 'minus', '부족': 'plus', '확인 필요': 'circle-dashed' };
export const badge = (verdict) => `<span class="badge ${VERDICT_CLASS[verdict]}">${icon(verdictIcon[verdict])}${e(verdict)}</span>`;
const brand = `<span class="brand">${icon('brackets')}공고핏</span>`;

export const getSampleJobs = (state) => JOBS.map(job => {
  if (!state?.qa?.rocketClosed) return job;
  if (job.id === 'moa') return { ...job, status: 'finish' };
  if (job.id === 'loop') return { ...job, hiring: false };
  return job;
});

export const getJobs = (state) => (state.jobSource === 'live' && state.liveJobs?.length ? state.liveJobs : getSampleJobs(state));
export const getAllJobs = (state) => [...(state.liveJobs || []), ...getSampleJobs(state)];

export const currentJob = state => state.custom || getAllJobs(state).find(job => job.id === state.selectedJobId) || getJobs(state)[0];

export function activeQaLabels(qa = {}) {
  const labels = [];
  if (qa.noEvidenceMet) labels.push('근거 없는 충족 방어(QA-05)');
  if (qa.analysisFail) labels.push('분석 실패(QA-06)');
  if (qa.partialAnalysis) labels.push('일부 결과(SCR-ANL)');
  if (qa.certMode === 'empty') labels.push('시험 일정 없음');
  if (qa.certMode === 'fail') labels.push('시험 일정 실패(QA-07)');
  if (qa.draftFail) labels.push('초안 생성 실패(SCR-GAP)');
  if (qa.jobsFail) labels.push('공고 목록 실패(SCR-JOB)');
  if (qa.rocketClosed) labels.push('API 마감 플래그(QA-14)');
  return labels;
}

export function shell(state, content) {
  const active = state.page === 'home' ? '' : state.page === 'jobs' ? 'jobs' : state.page === 'records' ? 'records' : 'start';
  const qaLabels = activeQaLabels(state.qa);
  const qaBar = qaLabels.length ? `<div class="qa-active-bar" role="status"><div class="wrap qa-active-inner"><span>${icon('info-circle')}<strong>QA 시연 모드:</strong> ${e(qaLabels.join(' · '))}</span><div class="qa-active-actions"><button class="text-button" data-action="qa-panel">설정</button><button class="text-button" data-action="qa-reset">초기화</button></div></div></div>` : '';
  const hasLiveApi = Boolean(state.liveJobs?.length || state.liveCert);
  const footerDesc = hasLiveApi
    ? `첫 지원을 준비하는 당신의 경험이, 더 잘 전해지도록.<br>공고핏 · 공공데이터포털(잡알리오·한국산업인력공단) API ${state.liveSnapshotDate ? `매일 수집 (${snapshotMd(state.liveSnapshotDate)} 기준)` : '실시간 연동'}`
    : '첫 지원을 준비하는 당신의 경험이, 더 잘 전해지도록.<br>공고핏 인터랙티브 컨셉 · 오프라인 시연 데이터';
  return `<header class="header"><div class="wrap header-inner"><a href="#home" data-action="home" aria-label="공고핏 홈">${brand}</a>
    <nav class="nav" aria-label="주 메뉴"><button data-action="start" class="${active === 'start' ? 'active' : ''}">맞춰보기</button><button data-action="jobs" class="${active === 'jobs' ? 'active' : ''}">공고 둘러보기</button><button data-action="records" class="${active === 'records' ? 'active' : ''}">내 기록</button></nav>
    <div class="header-actions"><button class="button secondary small login-desktop" data-action="login">${state.member ? '체험 중' : '로그인'}</button>${button('공고 맞춰보기', 'start', 'primary small')}</div></div></header>
    ${qaBar}
    <main id="main" tabindex="-1" data-screen="${state.page}">${content}</main>
    <footer class="footer"><div class="wrap footer-inner">${brand}<p>${footerDesc}</p><div class="footer-links"><button data-action="qa-panel">QA 시연</button><button data-action="about">서비스 안내</button><button data-action="privacy">개인정보 안내</button></div></div></footer>
    <nav class="bottom-nav" aria-label="하단 메뉴"><button data-action="start" class="${active === 'start' ? 'active' : ''}" ${active === 'start' ? 'aria-current="page"' : ''}>${icon('checklist')}맞춰보기</button><button data-action="jobs" class="${active === 'jobs' ? 'active' : ''}" ${active === 'jobs' ? 'aria-current="page"' : ''}>${icon('layout-grid')}공고</button><button data-action="records" class="${active === 'records' ? 'active' : ''}" ${active === 'records' ? 'aria-current="page"' : ''}>${icon('bookmark')}내 기록</button></nav>`;
}

function preview(state) {
  const requirements = analyzeRequirements(SAMPLE_RESUME, BACKEND_REQUIREMENTS);
  return `<div class="hero-demo"><div class="demo-caption"><span>내 경험과 공고 사이, 빈칸을 발견해요.</span>${icon('sparkles')}</div>
    <div class="demo-window"><div class="demo-top"><div class="demo-company">모아랩 · 신입</div><div class="demo-title"><h2>백엔드 개발자</h2><span class="mini-tag">결과 미리보기</span></div><div class="demo-statuses"><span>충족 <strong>3</strong></span><span>부분 <strong>1</strong></span><span>부족 <strong>2</strong></span></div></div>
    ${[requirements[0], requirements[3], requirements[4]].map(r => {
      const open = state.previewOpen === r.id;
      const evidence = `<div class="demo-evidence"><small>${r.evidence.length ? '이력서에서 찾은 근거' : '이력서에 이 경험이 빠져 있어요'}</small>${r.evidence.length ? `“${e(r.evidence[0])}”` : '해본 경험이라면 보완 문장으로 추가해 보세요.'}</div>`;
      // 근거 칸은 항상 그려 두고 is-open 클래스로 여닫아 CSS 전환이 부드럽게 보이게 한다
      return `<div class="demo-row"><button class="demo-row-head" data-action="preview" data-id="${r.id}" aria-expanded="${open}" aria-controls="demo-evidence-${r.id}"><span>${e(r.text)}</span>${badge(r.verdict)}</button><div class="demo-collapse${open ? ' is-open' : ''}" id="demo-evidence-${r.id}"><div class="demo-collapse-inner">${evidence}</div></div></div>`;
    }).join('')}</div>
    <div class="demo-foot">${icon('info-circle')}가상 이력서로 보는 예시예요. 요건을 눌러보세요.</div></div>`;
}

export function jobCard(job, state) {
  const deadline = deadlineLabel(job);
  return `<button class="job-card ${state.selectedJobId === job.id && state.page === 'jobs' ? 'selected' : ''}" data-action="job" data-id="${job.id}"><div class="job-card-top"><span class="company-logo ${job.color}" aria-hidden="true">${job.initials}</span><span class="deadline ${['오늘 마감', 'D-1'].includes(deadline) ? 'urgent' : ''}">${deadline}</span></div><span class="company">${e(job.company)}</span><h3>${e(job.title)}</h3><span class="job-meta">${e(job.location)} · ${e(job.level)} · ${e(job.source)}</span><span class="tags">${job.tags.map(tag => `<span class="tag">${e(tag)}</span>`).join('')}</span></button>`;
}

const filters = (state, scope) => {
  const roles = scope === 'jobs' && state.jobSource === 'live'
    ? ['전체', 'AI·데이터', '전산·SW', '보안·인프라', 'IT 인턴·신입']
    : ['전체', '백엔드', '프론트엔드', '앱', '데이터'];
  return `<div class="filters" role="group" aria-label="개발 직군 필터">${roles.map(role => `<button class="filter ${state.jobFilter === role ? 'selected' : ''}" data-action="filter-job" data-id="${role}" data-scope="${scope}" aria-pressed="${state.jobFilter === role}">${role}</button>`).join('')}</div>`;
};

const filterList = (list, state, useSearch = true) => list.filter(job => (state.jobFilter === '전체' || job.role === state.jobFilter) && (!useSearch || `${job.title} ${job.company} ${job.tags.join(' ')}`.toLowerCase().includes(state.search.toLowerCase())));
const filteredJobs = (state, useSearch = true) => filterList(getJobs(state), state, useSearch);

export function home(state) {
  const liveBadge = state.liveJobs?.length
    ? `<button class="live-pill" data-action="jobs"><span class="live-dot" aria-hidden="true"></span>잡알리오 ${state.liveSnapshotDate ? `${snapshotMd(state.liveSnapshotDate)} 수집 공고` : '실시간 공고'} ${state.liveJobs.length}건 연동됨 ${icon('chevron-right')}</button>`
    : '';
  return `<div class="wrap"><section class="hero"><div class="hero-copy"><p class="eyebrow">신입 개발자의 첫 지원을 위한, 공고핏</p><h1>내 경험을,<br>공고에 <span>딱 맞게.</span></h1><p class="hero-description">공고가 찾는 경험, 내 이력서에도 있을까요?<br>요건마다 근거를 찾고, 빠진 경험을 채워보세요.</p><div class="hero-actions">${button('공고 맞춰보기', 'start')}<button class="text-button" data-action="demo">예시 결과 보기 ${icon('chevron-right')}</button></div></div>${preview(state)}</section>
    <div class="benefit-strip"><span>${icon('lock')}로그인 없이 바로 시작</span><span>${icon('file-text')}내 문장에서 찾는 근거</span><span>${icon('pencil')}내가 확인하고 확정하는 초안</span></div>
    <section class="home-section home-jobs"><div class="section-heading"><div>${liveBadge}<h2>첫 커리어의 시작점을 찾아봐요.</h2><p>관심 있는 공고 한 건부터, 내 경험과 맞춰보세요.</p></div><button class="text-button" data-action="jobs">공고 전체 보기 ${icon('chevron-right')}</button></div>${filters(state, 'home')}<div class="job-grid" id="job-grid">${filterList(getSampleJobs(state), state, false).slice(0, 3).map(job => jobCard(job, state)).join('')}</div><p class="sample-note">화면 체험용 가상 공고입니다. 마감 표시는 2026.11.19 기준입니다.</p></section>
    <section class="story"><div><h2>점수보다 중요한 건,<br>경험을 설명하는 근거.</h2><p>이력서에 이미 있는 경험을 발견하고,<br>미처 적지 못한 이야기를 꺼내보세요.</p></div><div class="story-list"><article><span class="story-icon">${icon('search')}</span><div><h3>어떤 문장이 요건에 맞는지</h3><p>요건과 이력서의 근거 문장을 나란히 확인해요.</p></div></article><article><span class="story-icon">${icon('pencil')}</span><div><h3>무엇을 더 적으면 좋을지</h3><p>질문에 답하며 내가 직접 해본 경험을 정리해요.</p></div></article><article><span class="story-icon">${icon('circle-check')}</span><div><h3>반영할 문장은 내가 선택</h3><p>초안을 읽고 고친 뒤, 사용을 눌러야 반영돼요.</p></div></article></div></section></div>`;
}

const steps = (current) => `<div class="stepper" aria-label="진행 단계"><span class="${current === 1 ? 'current' : ''}">이력서 입력</span>${icon('chevron-right')}<span class="${current === 2 ? 'current' : ''}">공고 선택</span>${icon('chevron-right')}<span class="${current === 3 ? 'current' : ''}">요건 맞춰보기</span></div>`;

function fileUploadArea(state) {
  const fs = state.fileState;
  return `<div class="file-panel">
    <div class="file-dropzone">
      <div class="file-dropzone-icon">${icon('file-upload')}</div>
      <h2>PDF 또는 DOCX 이력서를 올려주세요</h2>
      <p>5MB 이하 파일 1개를 받아요. 파일은 서버로 보내지 않고 이 브라우저 안에서 글자만 뽑아 보여드려요.</p>
      <input type="file" id="resume-file" class="sr-only" accept=".pdf,.docx,.hwp,.hwpx">
      <label for="resume-file" class="button secondary">${icon('file-upload')}파일 고르기</label>
      <p class="hint">HWP·HWPX 파일은 PDF로 저장해 올려주세요.</p>
    </div>
    ${fs?.status === 'reading' ? `<div class="file-status-box" role="status"><div><strong>이력서에서 글자를 읽고 있어요</strong><p>${e(fs.name)}</p></div>${button('취소', 'cancel-file', 'secondary small')}</div>` : ''}
    ${fs?.status === 'error' ? `<div class="file-error-box" role="alert"><div><strong>${e(fs.title)}</strong><p>${e(fs.message)}</p></div><button class="text-button" data-action="input-mode" data-id="paste">텍스트 붙여넣기로 이동 ${icon('chevron-right')}</button></div>` : ''}
    <div class="qa-file-demos">
      <span class="hint">파일 상태 빠른 체험 (QA-10):</span>
      <div class="qa-file-pills">
        <button type="button" class="filter" data-action="demo-file" data-id="pdf">텍스트 PDF</button>
        <button type="button" class="filter" data-action="demo-file" data-id="docx">DOCX</button>
        <button type="button" class="filter" data-action="demo-file" data-id="hwp">HWP 오류</button>
        <button type="button" class="filter" data-action="demo-file" data-id="scan">스캔 PDF(0자)</button>
        <button type="button" class="filter" data-action="demo-file" data-id="oversize">5MB 초과</button>
      </div>
    </div>
  </div>`;
}

export function resume(state) {
  const ready = canContinue(state.resume);
  const isFile = state.inputMode === 'file';
  return `<div class="wrap page"><button class="back" data-action="home">${icon('chevron-left')}홈으로</button>${steps(1)}<div class="page-title"><h1>당신의 경험부터 알려주세요.</h1><p>완벽하게 다듬지 않아도 괜찮아요. 지금의 이력서로 시작해 보세요.</p></div><div class="form-layout"><section class="input-card">
    <div class="input-tabs" role="tablist" aria-label="이력서 입력 방식">
      <button role="tab" class="${!isFile ? 'selected' : ''}" data-action="input-mode" data-id="paste" aria-selected="${!isFile}">텍스트 붙여넣기</button>
      <button role="tab" class="${isFile ? 'selected' : ''}" data-action="input-mode" data-id="file" aria-selected="${isFile}">파일 업로드</button>
    </div>
    ${isFile ? fileUploadArea(state) : `
      ${state.fileState?.status === 'done' ? `<div class="file-done-banner" role="status">${icon('circle-check')}<span><strong>${e(state.fileState.name)}</strong>에서 글자를 읽었어요. 내용을 확인하고 고쳐주세요.</span></div>` : ''}
      <div class="input-label"><label for="resume-input">이력서 내용</label><div class="sample-buttons"><button class="text-button" data-action="sample">예시 A (충분) ${icon('plus')}</button><button class="text-button" data-action="sample-short">예시 B (짧음)</button></div></div>
      <textarea id="resume-input" maxlength="30000" placeholder="프로젝트, 사용한 기술, 직접 맡은 역할을 적어주세요.\n\n이미 작성한 이력서가 있다면 그대로 붙여넣어도 좋아요." aria-describedby="resume-hint resume-count">${e(state.resume)}</textarea>
      <div class="counter-row"><p id="resume-hint" class="hint">${ready ? '좋아요. 공고를 골라 내 경험과 맞춰볼 준비가 됐어요.' : '경험을 조금 더 적어주세요. 공백 제외 200자 이상이면 시작할 수 있어요.'}</p><span id="resume-count" class="counter${ready ? ' ready' : ''}">${resumeLength(state.resume).toLocaleString()} / 200자 이상</span></div>
    `}
    <div class="input-actions"><button class="text-button" data-action="privacy">${icon('shield-check')}개인정보는 어떻게 되나요?</button>${button('공고 선택하기', 'resume-next', 'primary', `id="resume-next" ${ready ? '' : 'disabled'}`)}</div></section><aside><div class="guide lime"><div class="guide-icon">${icon('file-text')}</div><h2>잘 쓴 문장보다,<br>직접 해본 경험이 좋아요.</h2><p>공고핏은 이력서에 있는 내용에서 근거를 찾아요. 이런 내용을 적으면 더 잘 맞춰볼 수 있어요.</p><ul><li>어떤 프로젝트를 만들었나요?</li><li>어떤 기술을 사용했나요?</li><li>직접 맡은 역할은 무엇이었나요?</li></ul></div><p class="privacy-note">${icon('shield-check')}입력 내용은 이 탭의 메모리에만 머물러요. 새로고침하거나 탭을 닫으면 사라집니다.</p></aside></div></div>`;
}

export function jobs(state) {
  const isLive = state.jobSource === 'live';
  const list = getJobs(state);
  const count = state.qa?.jobsFail || (isLive && state.liveJobsStatus !== 'ok') ? 0 : filteredJobs(state).length;
  const showSourceTabs = state.isHttp || state.liveJobs?.length > 0;
  const sourceTabs = showSourceTabs
    ? `<div class="job-source-row">
        <div class="job-source-tabs" role="group" aria-label="공고 출처 선택">
          <button type="button" class="filter ${isLive ? 'selected' : ''}" data-action="job-source" data-id="live" aria-pressed="${isLive}">${state.liveSnapshotDate ? '공공 IT 공고' : '실시간 공공 IT 공고'}${state.liveJobs?.length ? ` (${state.liveJobs.length})` : ''}</button>
          <button type="button" class="filter ${!isLive ? 'selected' : ''}" data-action="job-source" data-id="sample" aria-pressed="${!isLive}">시연용 가상 공고 (${JOBS.length})</button>
        </div>
        ${isLive && !state.liveSnapshotDate ? `<button type="button" class="text-button live-refresh" data-action="refresh-live-jobs">${icon('refresh')}최신 공고 새로고침</button>` : ''}
      </div>`
    : '';
  const sourceNote = isLive
    ? (state.liveSnapshotDate
      ? `기획재정부 공공기관 채용정보 조회서비스(잡알리오) · 정보통신(NCS) 진행 중 공고를 매일 아침 수집해 둔 목록입니다 (${snapshotMd(state.liveSnapshotDate)} 수집).`
      : '기획재정부 공공기관 채용정보 조회서비스(잡알리오) API 실시간 연동 · 정보통신(NCS) 진행 중 공고를 불러옵니다.')
    : '직무별 요건 대조 체험을 위한 예시 공고입니다. 원티드 등 민간 공고는 오른쪽 상단 ‘공고문 직접 붙여넣기’로 바로 분석할 수 있어요.<br>마감일은 2026.11.19 기준이며, 마감된 공고도 분석을 체험할 수 있습니다.';
  return `<div class="wrap page">${state.confirmedResume ? steps(2) : ''}<div class="page-title"><h1>어떤 공고와 맞춰볼까요?</h1><p>하나의 공고를 골라, 내 경험이 닿는 곳을 확인해 보세요.</p></div>${state.confirmedResume ? `<div class="resume-chip">${icon('file-text')}<strong>내 이력서가 준비됐어요</strong><span>${resumeLength(state.confirmedResume).toLocaleString()}자</span><button class="text-button" data-action="resume">이력서 수정</button></div>` : ''}${state.custom && state.confirmedResume ? `<div class="resume-chip">${icon('file-text')}<strong>직접 입력한 공고</strong><span>${state.custom.requirements.length}개 요건</span>${button('이어서 분석하기', 'continue-custom', 'secondary small')}</div>` : ''}${sourceTabs}<div class="jobs-toolbar">${filters(state, 'jobs')}<label class="search">${icon('search')}<span class="sr-only">공고 검색</span><input id="job-search" placeholder="회사, 직무, 기술 검색" value="${e(state.search)}"></label></div><div class="section-heading"><p id="job-count">${isLive ? (state.liveSnapshotDate ? '공공 IT 공고' : '실시간 공공 IT 공고') : '시연용 가상 공고'} ${count}건</p><button class="text-button" data-action="paste-job">공고문 직접 붙여넣기 ${icon('plus')}</button></div><div class="jobs-list"><div class="job-grid" id="job-grid">${jobGrid(state)}</div></div><p class="sample-note">${sourceNote}</p></div>`;
}

export function jobGrid(state) {
  if (state.qa?.jobsFail) {
    return `<div class="empty">${icon('alert-circle')}<h2>공고 목록을 불러오지 못했어요.</h2><p>잠시 뒤 다시 불러오거나, 관심 있는 공고문을 직접 붙여넣어 분석해 보세요.</p><div class="empty-actions">${button('다시 불러오기', 'retry-jobs', 'primary')}${button('공고문 직접 붙여넣기', 'paste-job', 'secondary')}</div></div>`;
  }
  if (state.jobSource === 'live' && state.liveJobsStatus === 'loading') {
    return `<div class="empty">${icon('refresh')}<h2>개발 공고를 불러오고 있어요.</h2><p>공공기관 채용정보 API에서 정보통신 분야 공고를 가져오고 있습니다.</p></div>`;
  }
  if (state.jobSource === 'live' && state.liveJobsStatus === 'error') {
    return `<div class="empty">${icon('alert-circle')}<h2>공고 목록을 불러오지 못했어요.</h2><p>API 연결 상태를 확인하거나, 시연용 가상 공고·직접 붙여넣기를 이용해 보세요.</p><div class="empty-actions">${button('다시 불러오기', 'refresh-live-jobs', 'primary')}${button('시연용 가상 공고 보기', 'job-source', 'secondary', 'data-id="sample"')}${button('공고문 직접 붙여넣기', 'paste-job', 'secondary')}</div></div>`;
  }
  const items = filteredJobs(state);
  return items.length ? items.map(job => jobCard(job, state)).join('') : `<div class="empty">${icon('search')}<h2>조건에 맞는 공고가 없어요.</h2><p>다른 기술로 검색하거나 공고문을 직접 붙여넣어 보세요.</p>${button('조건 초기화', 'reset-filters', 'secondary')}</div>`;
}

export function requirementCard(r, state, paragraphs = []) {
  const selected = state.activeRequirementId === r.id;
  const linked = paragraphs.length ? `<div class="requirement-locations"><span>${icon('file-text')}이력서 근거</span>${paragraphs.map(paragraph => `<button class="text-button" data-action="reveal-evidence" data-id="${e(r.id)}" data-paragraph="${paragraph.id}">문단 ${paragraph.index} ${icon('chevron-right')}</button>`).join('')}</div>` : '';
  const emptyEvidenceMsg = r.downgraded
    ? '모의 응답에 근거 문장이 없어 ‘확인 필요’로 바꿨어요. (근거 없는 충족 방지)'
    : r.verdict === '확인 필요'
      ? '자동 판정하기 어려운 요건이에요. 내 경험과 대조해 직접 확인해 주세요.'
      : '관련 경험을 해본 적이 있다면, 이력서에 더해보세요.';
  let certHtml = '';
  if (r.cert) {
    if (state.certStatus === 'fail') {
      certHtml = `<div class="certificate cert-fail">${icon('alert-circle')} <strong>시험 일정을 불러오지 못했어요.</strong><br><span>분석 결과는 그대로 유지돼요. 잠시 뒤 일정만 다시 확인해 주세요.</span><div class="cert-actions">${button('일정만 다시 불러오기', 'retry-cert', 'secondary small')}</div></div>`;
    } else if (state.certStatus === 'empty') {
      certHtml = `<div class="certificate cert-empty">${icon('calendar-event')} <strong>올해 남은 시험 일정이 없어요.</strong><br><span>내년 시험 일정을 Q-Net에서 확인해 주세요.</span> <a href="https://www.q-net.or.kr" target="_blank" rel="noopener noreferrer" aria-label="Q-Net 사이트 새 창">${icon('external-link')}</a></div>`;
    } else if (state.liveCert?.featured) {
      const f = state.liveCert.featured;
      const pendingNote = !state.liveCert.nextYearPublished ? ' · 차기년도 일정은 공단 발표 후 자동 반영돼요.' : '';
      certHtml = `<div class="certificate">${icon('calendar-event')} <strong>정보처리기사 · ${e(f.description)}</strong> <span class="cert-live-tag">한국산업인력공단 API</span><br>필기 접수 ${e(f.docRegStart)} - ${e(f.docRegEnd)} / 시험 ${e(f.docExamStart)}<br>실기 접수 ${e(f.pracRegStart)} - ${e(f.pracRegEnd)} / 발표 ${e(f.pracPass)}<br><span>실시간 조회 일정${pendingNote}</span> <a href="https://www.q-net.or.kr" target="_blank" rel="noopener noreferrer" aria-label="Q-Net 사이트 새 창">${icon('external-link')}</a></div>`;
    } else {
      certHtml = `<div class="certificate">${icon('calendar-event')} <strong>정보처리기사 다음 일정</strong><br>접수 2027.01.12 - 01.15 / 필기 2027.02.06<br><span>화면 체험용 가상 일정이며, 실제 일정은 Q-Net에서 확인해 주세요.</span> <a href="https://www.q-net.or.kr" target="_blank" rel="noopener noreferrer" aria-label="Q-Net 사이트 새 창">${icon('external-link')}</a></div>`;
    }
  }
  return `<article class="requirement-card ${selected ? 'is-selected' : ''}" id="req-${r.id}" tabindex="-1" aria-label="${e(r.text)}"><div class="requirement-top"><div><span class="requirement-type">${e(r.type)} 요건 ${state.fixed.includes(r.id) ? '/ 보완함' : ''}</span><h3><button class="requirement-select" data-action="select-requirement" data-id="${e(r.id)}" aria-pressed="${selected}">${e(r.text)}</button></h3></div>${badge(r.verdict)}</div>${linked}<div class="evidence"><div class="evidence-label">${icon('file-text')}${r.evidence.length ? '내 이력서에서 찾은 근거' : '이력서에 적힌 근거 없음'}</div>${r.evidence.length ? r.evidence.map(quote => `<blockquote>“${e(quote)}”</blockquote>`).join('') : `<p>${emptyEvidenceMsg}</p>`}</div>${r.verdict !== '충족' ? `<div class="requirement-bottom"><p>${state.fixed.includes(r.id) ? '이력서에 문장을 추가했어요. 다시 분석해 주세요.' : r.verdict === '부분' ? '사용한 기술이나 역할을 조금 더 구체적으로 적어보세요.' : '직접 해본 경험만, 내 문장으로.'}</p>${button(state.fixed.includes(r.id) ? '다시 보완' : '보완하기', 'gap', 'secondary small', `data-id="${r.id}"`)}</div>` : ''}${certHtml}</article>`;
}

export const results = state => resultView(state, { icon, button, badge, currentJob, requirementCard, steps });

export function records(state) {
  return `<div class="wrap page"><div class="saved-header page-title"><div><h1>내가 쌓아가는 기록.</h1><p>공고마다 발견한 경험을 다시 살펴보세요.</p></div>${state.member ? button('체험 종료', 'logout', 'secondary small') : ''}</div>${state.member && state.saved.length ? state.saved.map((record, index) => `<article class="saved-card"><div><h2>${e(record.job.company)} / ${e(record.job.title)}</h2><p>시연 기록 ${index + 1} · 요건 ${record.analysis.length}개</p></div>${button('결과 다시 보기', 'open-record', 'secondary small', `data-id="${index}"`)}</article>`).join('') : `<div class="empty">${icon('bookmark')}<h2>${state.member ? '아직 저장한 기록이 없어요.' : '나의 경험을, 기록으로 남겨요.'}</h2><p>${state.member ? '공고를 맞춰본 뒤 분석 기록 저장을 눌러보세요.' : '기록 화면은 회원 기능의 컨셉이에요. 로그인 체험으로 둘러보세요.'}</p>${button(state.member ? '공고 맞춰보기' : '로그인 체험하기', state.member ? 'start' : 'login', 'primary')}</div>`}<p class="sample-note">로그인은 화면 체험이며 실제 계정을 만들지 않습니다. 저장한 시연 기록도 새로고침하면 사라집니다.</p></div>`;
}

export const loading = state => `<div class="wrap page"><div class="loading" role="status"><div class="loading-bars" aria-hidden="true"><i></i><i></i><i></i></div><h1>공고 요건을<br>이력서와 맞춰보고 있어요.</h1><p>${e(currentJob(state).company)} / ${e(currentJob(state).title)}</p><p class="hint">입력한 텍스트를 이 브라우저 안에서 대조하고 있어요.</p>${button('분석 취소', 'cancel-analysis', 'secondary small')}</div></div>`;
