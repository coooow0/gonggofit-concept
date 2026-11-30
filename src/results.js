import { VERDICTS } from './data.js';
import { liveWord } from './snapshot-label.js';
import { escapeHTML as e, deadlineLabel } from './domain.js';
import { comparison } from './comparison.js';

export function resultView(state, ui) {
  const job = ui.currentJob(state);
  const count = verdict => state.analysis.filter(requirement => requirement.verdict === verdict).length;
  const verdictIcon = { '충족': 'check', '부분': 'minus', '부족': 'plus', '확인 필요': 'circle-dashed' };
  const stale = state.analyzedResume !== state.confirmedResume;

  if (state.analysisStatus === 'fail') {
    return `<div class="wrap page results-page">
      <div class="results-top-bar"><button class="back" data-action="jobs">${ui.icon('chevron-left')}공고 목록으로</button>${ui.steps(3)}</div>
      <div class="page-title"><h1>내 경험, 이 공고와 맞춰봤어요.</h1><p>${e(job.company)} / ${e(job.title)}</p></div>
      <div class="empty state-card">${ui.icon('alert-circle')}<h2>분석을 끝내지 못했어요.</h2><p>${e(job.company)} / ${e(job.title)} 공고를 분석하는 중 문제가 생겼어요. 입력한 이력서와 공고 선택은 그대로 남아 있어요.</p><div class="empty-actions">${ui.button('같은 조건으로 다시 시도', 'retry-analysis', 'primary')}${ui.button('다른 공고 고르기', 'jobs', 'secondary')}</div></div>
    </div>`;
  }

  if (state.analysisStatus === 'empty') {
    return `<div class="wrap page results-page">
      <div class="results-top-bar"><button class="back" data-action="jobs">${ui.icon('chevron-left')}공고 목록으로</button>${ui.steps(3)}</div>
      <div class="page-title"><h1>내 경험, 이 공고와 맞춰봤어요.</h1><p>${e(job.company)} / ${e(job.title)}</p></div>
      <div class="empty state-card">${ui.icon('file-text')}<h2>이 공고에서 자격 요건을 찾지 못했어요.</h2><p>공고 본문에 자격요건이 비어 있거나 인식되지 않았어요. 원문의 요건을 복사해 직접 붙여넣어 보세요.</p><div class="empty-actions">${ui.button('공고문 직접 붙여넣기', 'paste-job-for', 'primary', `data-id="${e(job.id)}"`)}${ui.button('다른 공고 고르기', 'jobs', 'secondary')}</div></div>
    </div>`;
  }

  const foldedNote = state.foldedRequirements?.length ? ` (+ 접힌 요건 ${state.foldedRequirements.length}개)` : '';

  const sourceCaption = job.isLive
    ? `${e(job.sourceDetail || '기획재정부 공공기관 채용정보 API (잡알리오)')} · ${liveWord(state.liveSnapshotDate)}`
    : job.id === 'custom' && job.source === '사용자 입력'
      ? '직접 붙여넣은 공고 (사용자 입력)'
      : `${e(job.source)} (시연용 가상 공고)`;

  return `<div class="wrap page results-page">
    <div class="results-top-bar"><button class="back" data-action="jobs">${ui.icon('chevron-left')}공고 목록으로</button>${ui.steps(3)}</div>
    <div class="page-title"><h1>내 경험, 이 공고와 맞춰봤어요.</h1><p>요건별로 근거를 확인하고, 아직 적지 못한 경험을 더해보세요.</p></div>
    ${stale ? `<div class="stale"><span>${ui.icon('info-circle')} 이력서가 바뀌었어요. 다시 분석해 주세요.</span>${ui.button('다시 분석', 'reanalyze', 'primary small')}</div>` : ''}
    <div class="result-overview">
      <div class="result-banner"><h2>잘 맞는 경험은 발견하고,<br>비어 있는 요건은 채워가요.</h2><p>총 ${state.analysis.length}개 요건 확인${foldedNote} · 항목을 누르면 바로 필터링돼요</p><div class="result-summary" role="group" aria-label="판정별 빠른 필터">${VERDICTS.map(verdict => `<button type="button" class="${state.resultFilter === verdict ? 'is-active' : ''}" data-action="filter-result" data-id="${verdict}" aria-pressed="${state.resultFilter === verdict}">${ui.icon(verdictIcon[verdict])}<span>${verdict}</span><strong>${count(verdict)}</strong></button>`).join('')}</div></div>
      <aside class="sidebar-card result-job-context" aria-label="분석한 공고"><div class="result-job-heading"><span class="company-logo ${job.color || 'cream'}">${e(job.initials || 'my')}</span><div><p>${e(job.company)} · ${deadlineLabel(job)}</p><h2>${e(job.title)}</h2></div></div><p class="sample-note">${sourceCaption}</p>${job.sourceUrl ? `<a class="text-button source-link" href="${e(job.sourceUrl)}" target="_blank" rel="noopener noreferrer">출처 원문 보기 ${ui.icon('external-link')}</a>` : ''}<div class="result-job-actions">${ui.button('분석 기록 저장', 'save', 'primary small')}${ui.button('다른 공고', 'jobs', 'secondary small')}</div></aside>
    </div>
    <p class="hint">${ui.icon('info-circle')} 키워드 대조 시연 결과예요. 실제 AI 분석이 아니며, 경험의 맥락은 직접 확인해 주세요.</p>
    ${comparison(state, ui)}
    <div class="comparison-assurance">${ui.icon('pencil')}<p><strong>경험의 주인은 당신이니까요.</strong> 보완 문장은 내가 읽고 확정한 뒤에만 이력서에 반영돼요.</p></div>
  </div>`;
}
