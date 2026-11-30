import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resumeLength, canContinue, detectPII, maskPII, deadlineLabel,
  prioritizeRequirements, sanitizeAnalysis, analyzeRequirements, createDraft, parseJob,
} from '../src/domain.js';
import { validateResumeFile, isReadableExtractedText, MAX_FILE_BYTES } from '../src/file.js';

test('resume length counts Unicode code points without whitespace and gates at 200', () => {
  assert.equal(resumeLength(' 가\n나\t😀 '), 3);
  assert.equal(resumeLength(''), 0);
  assert.equal(canContinue('가'.repeat(199)), false);
  assert.equal(canContinue('가'.repeat(200)), true);
  assert.equal(canContinue(` ${'😀'.repeat(200)}\n`), true);
});

test('PII detection and masking cover multiple sensitive details', () => {
  const samples = ['010-1234-5678', 'writer@example.com', '900101-1234567', '서울특별시 강남구 테헤란로 123'];
  for (const sample of samples) assert.equal(detectPII(sample), true, sample);
  const text = samples.join(' / ');
  const masked = maskPII(text);
  for (const sample of samples) assert.equal(masked.includes(sample), false, sample);
  assert.equal(detectPII('고객 인터뷰를 진행했습니다.'), false);
  assert.equal(maskPII('고객 인터뷰를 진행했습니다.'), '고객 인터뷰를 진행했습니다.');
});

test('deadline labels respect closed states and the reference day', () => {
  assert.equal(deadlineLabel({}), '상시채용');
  assert.equal(deadlineLabel({ endAt: '2026-11-30', status: 'finish' }), '마감');
  assert.equal(deadlineLabel({ endAt: '2026-11-30', hiring: false }), '마감');
  assert.equal(deadlineLabel({ endAt: '2026-11-18' }), '마감');
  assert.equal(deadlineLabel({ endAt: '2026-11-19' }), '오늘 마감');
  assert.equal(deadlineLabel({ endAt: '2026-11-20' }), 'D-1');
});

const requirement = (id, keywords) => ({ id, text: id, type: '필수', keywords, question: `${id} 경험이 있나요?` });

test('requirement verdicts only use exact supporting resume sentences', () => {
  const resume = '고객 인터뷰를 진행했습니다. SQL로 데이터를 분석했습니다. 팀과 협업했습니다.';
  const results = analyzeRequirements(resume, [
    requirement('인터뷰', ['고객 인터뷰']),
    requirement('분석', ['SQL', '데이터']),
    requirement('부분', ['SQL', 'Python']),
    requirement('부족', ['Kubernetes']),
    requirement('불명확', []),
  ]);
  assert.equal(results.length, 5);
  const byId = Object.fromEntries(results.map(result => [result.id, result]));
  assert.equal(byId['인터뷰'].verdict, '충족');
  assert.deepEqual(byId['인터뷰'].evidence, ['고객 인터뷰를 진행했습니다.']);
  assert.equal(byId['분석'].verdict, '충족');
  assert.deepEqual(byId['분석'].evidence, ['SQL로 데이터를 분석했습니다.']);
  assert.equal(byId['부분'].verdict, '부분');
  assert.equal(byId['부족'].verdict, '부족');
  assert.deepEqual(byId['부족'].evidence, []);
  assert.equal(byId['불명확'].verdict, '확인 필요');
  assert.deepEqual(byId['불명확'].evidence, []);
  for (const result of results) {
    for (const evidence of result.evidence) assert.ok(resume.includes(evidence));
    if (result.verdict === '충족') assert.ok(result.evidence.length > 0);
  }
});

test('missing resume support cannot be marked satisfied', () => {
  const [result] = analyzeRequirements('', [requirement('분석', ['SQL'])]);
  assert.equal(result.verdict, '부족');
  assert.deepEqual(result.evidence, []);
});

test('denied experience and a certification in preparation require review', () => {
  const [denied] = analyzeRequirements('Spring Boot 경험은 없습니다.', [requirement('spring', ['Spring Boot'])]);
  assert.equal(denied.verdict, '확인 필요');
  const [preparing] = analyzeRequirements('정보처리기사 준비 중입니다.', [{ ...requirement('cert', ['정보처리기사']), cert: true }]);
  assert.equal(preparing.verdict, '확인 필요');
});

test('technical keywords use boundaries, allowing Korean suffixes and punctuation', () => {
  const req = [requirement('pr', ['PR'])];
  assert.equal(analyzeRequirements('Spring Boot로 개발했습니다.', req)[0].verdict, '부족');
  for (const text of ['PR을 작성했습니다.', 'pr 리뷰를 진행했습니다.', '(PR) 리뷰를 도입했습니다.']) {
    assert.equal(analyzeRequirements(text, req)[0].verdict, '충족');
  }
});

test('drafts preserve user answers without inventing experience or metrics', () => {
  assert.equal(createDraft('  고객 의견을 정리했습니다  '), '고객 의견을 정리했습니다.');
  assert.equal(createDraft('SQL 경험은 없습니다.'), 'SQL 경험은 없습니다.');
  assert.equal(createDraft('매출 12% 개선에 참여했습니다.'), '매출 12% 개선에 참여했습니다.');
  assert.equal(createDraft(' \n\t '), '');
});

test('prioritizeRequirements puts 필수 before 우대 stably and caps at 20', () => {
  const input = [
    { id: 'u1', type: '우대' },
    { id: 'p1', type: '필수' },
    ...Array.from({ length: 20 }, (_, i) => ({ id: `x-${i}`, type: '필수' })),
  ];
  const prioritized = prioritizeRequirements(input);
  assert.equal(prioritized.length, 20);
  assert.equal(prioritized[0].id, 'p1');
  assert.equal(prioritized.at(-1).id, 'x-18');
});

test('sanitizeAnalysis strips ungrounded quotes and downgrades evidence-less 충족 (QA-05)', () => {
  const resume = 'Spring Boot로 백엔드를 개발했습니다.';
  const [downgraded, valid] = sanitizeAnalysis(resume, [
    { id: 'fake', verdict: '충족', evidence: ['이력서에 없는 가짜 문장'] },
    { id: 'real', verdict: '충족', evidence: ['Spring Boot로 백엔드를 개발했습니다.'] },
  ]);
  assert.equal(downgraded.verdict, '확인 필요');
  assert.equal(downgraded.downgraded, true);
  assert.deepEqual(downgraded.evidence, []);
  assert.equal(valid.verdict, '충족');
  assert.equal(valid.downgraded, undefined);
});

test('parseJob extracts sections, tech keywords and keeps generic lines unknown', () => {
  const parsed = parseJob('자격요건\n- Spring Boot 및 REST API 개발 경험\n우대사항\n- Git 협업 및 정보처리기사 우대\n- 기술 1 활용 경험');
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].type, '필수');
  assert.deepEqual(parsed[0].keywords, ['Spring Boot', 'REST API']);
  assert.equal(parsed[1].type, '우대');
  assert.equal(parsed[1].cert, true);
  assert.ok(parsed[1].keywords.includes('Git') && parsed[1].keywords.includes('정보처리기사'));
  assert.deepEqual(parsed[2].keywords, []);
});

test('validateResumeFile enforces PDF/DOCX types and 5MB size limit (POL-FILE)', () => {
  assert.equal(validateResumeFile({ name: 'resume.pdf', size: 1024 }).ok, true);
  assert.equal(validateResumeFile({ name: 'resume.DOCX', size: MAX_FILE_BYTES }).ok, true);
  assert.equal(validateResumeFile({ name: 'resume.hwp', size: 1024 }).code, 'hwp');
  assert.equal(validateResumeFile({ name: 'resume.hwpx', size: 1024 }).code, 'hwp');
  assert.equal(validateResumeFile({ name: 'resume.txt', size: 1024 }).code, 'type');
  assert.equal(validateResumeFile({ name: 'huge.pdf', size: MAX_FILE_BYTES + 1 }).code, 'size');
});

test('isReadableExtractedText accepts Korean/English resumes and rejects mojibake', () => {
  assert.equal(isReadableExtractedText('이준호 | 백엔드 개발자\nSpring Boot와 Java로 API를 설계했습니다.'), true);
  assert.equal(isReadableExtractedText('Ã¤Â·Â±Ã¥Â¦Â¨ Ã©Â\u0080Â\u0081 ÃªÂ±Â°'), false);
  assert.equal(isReadableExtractedText('\uFFFD\uFFFD\uFFFD가나다'), false);
  assert.equal(isReadableExtractedText('!@#$%^&*()_+-=[]{};:\'",.<>/?'), false);
  assert.equal(isReadableExtractedText(''), false);
});
