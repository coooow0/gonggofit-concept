import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JOBS, SAMPLE_FILE_TEXTS, SAMPLE_RESUME, SAMPLE_RESUME_B } from '../src/data.js';
import { analyzeRequirements, canContinue, detectPII, parseJob } from '../src/domain.js';
import { mapResumeEvidence } from '../src/evidence.js';

const job = (id) => JOBS.find((item) => item.id === id);
const analyze = (resume, jobId) => analyzeRequirements(resume, job(jobId).requirements);
const verdictsById = (analysis) => Object.fromEntries(analysis.map((item) => [item.id, item.verdict]));
const paragraphs = (text) => text.split(/\r?\n[\t ]*\r?\n/).filter((part) => part.trim());

test('예시 이력서는 충분히 길고, 짧은 이력서는 계속 200자 미만이다', () => {
  assert.equal(canContinue(SAMPLE_RESUME), true);
  assert.equal(canContinue(SAMPLE_RESUME_B), false);
});

test('예시 이력서 어디에도 개인정보 패턴이 없어 시연 중 가리기 창이 뜨지 않는다', () => {
  for (const text of [SAMPLE_RESUME, SAMPLE_RESUME_B, SAMPLE_FILE_TEXTS.pdf.text, SAMPLE_FILE_TEXTS.docx.text]) {
    assert.equal(detectPII(text), false, text.slice(0, 40));
  }
});

test('예시 이력서는 문단이 8개 이상이라 패널이 스크롤되고, 프로젝트 문단은 계속 3번째다', () => {
  const parts = paragraphs(SAMPLE_RESUME);
  assert.ok(parts.length >= 8, `문단 ${parts.length}개`);
  assert.ok(parts[2].startsWith('[모아모아 프로젝트'));
});

test('모아랩 + 예시 이력서: 승인된 홈의 판정(충족 3 · 부분 1 · 부족 2)이 그대로다', () => {
  assert.deepEqual(verdictsById(analyze(SAMPLE_RESUME, 'moa')), { spring: '충족', api: '충족', sql: '충족', test: '부분', git: '부족', cert: '부족' });
  // DOCX 예시는 협업 기록 한 문단이 더 있어 Git 요건이 충족으로 바뀐다
  assert.equal(verdictsById(analyze(SAMPLE_FILE_TEXTS.docx.text, 'moa')).git, '충족');
});

test('Spring Boot 근거가 두 문단 이상에 흩어져 있어 문단 이동이 눈에 보인다', () => {
  const spring = analyze(SAMPLE_RESUME, 'moa').find((item) => item.id === 'spring');
  const withEvidence = mapResumeEvidence(SAMPLE_RESUME, [spring]).filter((paragraph) => paragraph.matches.length);
  assert.ok(withEvidence.length >= 2, `근거 문단 ${withEvidence.length}개`);
});

test('데이원소프트 + 예시 이력서: 충족·부분·부족·확인 필요가 모두 나온다', () => {
  const analysis = analyze(SAMPLE_RESUME, 'dayone');
  assert.equal(analysis.length, 9);
  assert.deepEqual([...new Set(analysis.map((item) => item.verdict))].sort(), ['부분', '부족', '충족', '확인 필요']);
  assert.equal(verdictsById(analysis).deploy, '확인 필요');
});

test('시연 기준 공고 구성(요건 수, 빈 공고, 접기용 공고)이 유지된다', () => {
  assert.equal(JOBS.length, 5);
  assert.equal(job('moa').requirements.length, 6);
  assert.equal(job('loop').requirements.length, 11); // 10개 초과 → ‘나머지 요건 더 보기’ 시연
  assert.equal(job('orot').requirements.length, 0); // 요건 본문 없는 공고 → 붙여넣기 안내 시연
  assert.equal(job('orot').missingQualifications, true);
  assert.ok(job('forest').requirements.length >= 5);
});

test('모든 공고의 요건 id 는 겹치지 않고 요건마다 보완 질문이 있다', () => {
  for (const item of JOBS) {
    const ids = item.requirements.map((requirement) => requirement.id);
    assert.equal(new Set(ids).size, ids.length, `${item.id} 요건 id 중복`);
    for (const requirement of item.requirements) assert.ok(requirement.question?.length > 5, `${item.id}/${requirement.id} 질문`);
  }
});

test('공고 설명은 한 줄 슬로건이 아니라 회사와 채용 상황을 알려 준다', () => {
  for (const item of JOBS) assert.ok(item.description.length >= 50, `${item.id}: ${item.description.length}자`);
});

test('붙여넣기 시연 파일(demo/)의 카드·판정 수가 예시 이력서 기준으로 고정돼 있다', async () => {
  const expected = { 충족: 2, 부분: 2, 부족: 3, '확인 필요': 2 };
  for (const name of ['posting-full.txt', 'posting-paste.txt']) {
    const text = await readFile(new URL(`../demo/${name}`, import.meta.url), 'utf8');
    const analysis = analyzeRequirements(SAMPLE_RESUME, parseJob(text));
    assert.equal(analysis.length, 9, name);
    const counts = Object.fromEntries(['충족', '부분', '부족', '확인 필요'].map((verdict) => [verdict, analysis.filter((item) => item.verdict === verdict).length]));
    assert.deepEqual(counts, expected, name);
  }
});
