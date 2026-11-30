import { mapResumeEvidence, getParagraphSegments } from './evidence.js';
import { escapeHTML as e } from './domain.js';
import { VERDICTS, VERDICT_CLASS } from './data.js';

function resumeParagraph(paragraph, state, ui) {
  const linkedIds = [...new Set(paragraph.matches.map(match => match.requirementId))];
  const linked = state.analysis.filter(requirement => linkedIds.includes(requirement.id));
  const selected = linkedIds.includes(state.activeRequirementId);
  const content = getParagraphSegments(paragraph, state.activeRequirementId).map(segment => segment.verdict
    ? `<mark class="resume-mark ${VERDICT_CLASS[segment.verdict]} ${segment.active ? 'active' : ''}">${e(segment.text)}</mark>`
    : e(segment.text)).join('');
  return `<article class="resume-paragraph ${selected ? 'selected' : ''}" id="${paragraph.id}" tabindex="-1" aria-label="이력서 문단 ${paragraph.index}">
    <div class="paragraph-heading"><span>문단 ${paragraph.index}</span>${linked.length ? `<span>연결된 요건 ${linked.length}개</span>` : ''}</div>
    <p class="paragraph-text">${content}</p>
    ${linked.length ? `<div class="paragraph-links" aria-label="문단 ${paragraph.index}에 연결된 요건">${linked.map(requirement => `<button class="paragraph-link ${VERDICT_CLASS[requirement.verdict]} ${requirement.id === state.activeRequirementId ? 'selected' : ''}" data-action="show-requirement" data-id="${e(requirement.id)}" aria-label="${e(requirement.text)} ${e(requirement.verdict)} 요건으로 이동">${ui.icon(requirement.verdict === '충족' ? 'check' : requirement.verdict === '부분' ? 'minus' : 'circle-dashed')}<span>${e(requirement.verdict)}</span><span class="paragraph-link-title">${e(requirement.text)}</span></button>`).join('')}</div>` : ''}
  </article>`;
}

const VERDICT_ORDER = { '부족': 0, '부분': 1, '확인 필요': 2, '충족': 3 };

export function comparison(state, ui) {
  const paragraphs = mapResumeEvidence(state.analyzedResume, state.analysis);
  const active = state.analysis.find(requirement => requirement.id === state.activeRequirementId);
  const related = paragraphs.filter(paragraph => paragraph.matches.some(match => match.requirementId === active?.id));
  const filtered = state.analysis.filter(requirement => state.resultFilter === '전체' || requirement.verdict === state.resultFilter);
  const visible = [...filtered].sort((a, b) => (VERDICT_ORDER[a.verdict] ?? 4) - (VERDICT_ORDER[b.verdict] ?? 4));
  const foldedCount = state.foldedRequirements?.length || 0;
  const totalCount = state.analysis.length + foldedCount + (state.partialFailedRequirements?.length || 0);
  const count = verdict => state.analysis.filter(requirement => requirement.verdict === verdict).length;
  const activeContext = active ? `${active.text} / ${related.length ? `문단 ${related.map(paragraph => paragraph.index).join(', ')}에서 근거를 찾았어요.` : '이력서에 연결된 근거 문단이 없어요.'}` : '요건을 선택하면 연결된 원문을 강조해요.';
  const partialBanner = state.analysisStatus === 'partial' && state.partialFailedRequirements?.length
    ? `<div class="partial-banner" role="status"><div><strong>일부 요건만 확인했어요.</strong><p>확인된 ${state.analysis.length}개 카드는 유지하고, 나머지 ${state.partialFailedRequirements.length}개 요건만 다시 확인할 수 있어요.</p></div>${ui.button('나머지 요건만 다시 확인', 'retry-partial', 'secondary small')}</div>`
    : '';

  return `<section class="comparison" id="comparison-root" aria-labelledby="comparison-title">
    <div class="results-heading"><div><h2 id="comparison-title">요건별로 살펴보기</h2><p>내 이력서와 요건을 나란히, 근거가 있는 문단까지 확인해요.</p></div><button class="text-button" data-action="view-resume">${state.analyzedResume !== state.confirmedResume ? '수정한 이력서 보기' : '내 이력서 보기'} ${ui.icon('file-text')}</button></div>
    <div class="comparison-switch" role="group" aria-label="비교 화면 선택"><button data-action="compare-panel" data-id="resume" aria-pressed="${state.comparisonPanel === 'resume'}" aria-controls="resume-panel">${ui.icon('file-text')}내 이력서</button><button data-action="compare-panel" data-id="requirements" aria-pressed="${state.comparisonPanel === 'requirements'}" aria-controls="requirements-panel">${ui.icon('checklist')}공고 요건</button></div>
    <p class="comparison-context" role="status" aria-live="polite">${ui.icon('info-circle')}<span>${e(activeContext)}</span></p>
    <div class="comparison-grid">
      <section class="comparison-panel resume-panel ${state.comparisonPanel === 'resume' ? 'is-visible' : ''}" id="resume-panel" aria-labelledby="resume-panel-title">
        <header class="comparison-panel-head"><div><h3 id="resume-panel-title" tabindex="-1">내 이력서</h3><p>${state.analyzedResume !== state.confirmedResume ? '수정 전, 이번 분석에 사용한 원문' : '이번 분석에 사용한 원문'}</p></div><span class="document-label">${ui.icon('file-text')}이력서 원문</span></header>
        <div class="document-legend"><span class="badge met">${ui.icon('check')}충족 근거</span><span class="badge partial">${ui.icon('minus')}부분 충족 근거</span><span>선택한 요건의 근거는 밑줄로 표시해요.</span></div>
        <div class="document-scroll" id="resume-document" tabindex="0" role="region" aria-label="분석 이력서 문단">${paragraphs.map(paragraph => resumeParagraph(paragraph, state, ui)).join('')}</div>
        <p class="document-footnote">문단 아래 요건을 누르면 해당 카드로 이동해요. 같은 문장이 반복되면 일치하는 곳을 모두 표시해요.</p>
      </section>
      <section class="comparison-panel requirements-panel ${state.comparisonPanel === 'requirements' ? 'is-visible' : ''}" id="requirements-panel" aria-labelledby="requirements-panel-title">
        <header class="comparison-panel-head"><div><h3 id="requirements-panel-title" tabindex="-1">공고 요건</h3><p>요건에서 원문으로, 빠르게 확인해요.</p></div><span class="requirement-total">${totalCount}개 요건</span></header>
        <div class="filters comparison-filters" role="group" aria-label="판정 필터">${['전체', ...VERDICTS].map(verdict => `<button class="filter ${state.resultFilter === verdict ? 'selected' : ''}" data-action="filter-result" data-id="${verdict}" aria-pressed="${state.resultFilter === verdict}">${verdict}${verdict !== '전체' ? ` ${count(verdict)}` : ''}</button>`).join('')}</div>
        <div class="requirements-scroll" id="requirements-scroll" tabindex="0" role="region" aria-label="요건 카드 목록">${partialBanner}<div class="requirements">${visible.map(requirement => ui.requirementCard(requirement, state, paragraphs.filter(paragraph => paragraph.matches.some(match => match.requirementId === requirement.id)))).join('') || `<div class="empty"><h2>이 판정에 해당하는 요건이 없어요.</h2>${ui.button('전체 요건 보기', 'all-results', 'secondary')}</div>`}</div>${foldedCount > 0 && state.resultFilter === '전체' ? ui.button(`나머지 요건 ${foldedCount}개 더 보기`, 'more-results', 'secondary') : ''}</div>
      </section>
    </div>
  </section>`;
}
