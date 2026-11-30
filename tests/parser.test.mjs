import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { analyzeRequirements, parseJob, stripListMarker } from '../src/domain.js';
import { BACKEND_REQUIREMENTS, SAMPLE_RESUME } from '../src/data.js';

const verdictOf = (resume, keywords) => analyzeRequirements(resume, [{ id: 'r', text: 'r', type: '필수', keywords }])[0].verdict;
const texts = (parsed) => parsed.map(item => item.text);

// ── 표기 변형(별칭) ─────────────────────────────────────────────

test('공고의 한글·붙여쓴 표기도 같은 기술 키워드로 뽑는다', () => {
  assert.deepEqual(parseJob('자격요건\n스프링 부트 기반 서비스 개발')[0].keywords, ['Spring Boot']);
  assert.deepEqual(parseJob('자격요건\n스프링부트 경험')[0].keywords, ['Spring Boot']);
  assert.deepEqual(parseJob('자격요건\nRESTful API 설계 및 개발')[0].keywords, ['REST API']);
  assert.deepEqual(parseJob('자격요건\n타입스크립트와 리액트 경험')[0].keywords, ['TypeScript', 'React']);
});

test('이력서의 한글·붙여쓴 표기도 근거로 인정한다', () => {
  assert.equal(verdictOf('스프링부트로 서버를 개발했습니다.', ['Spring Boot']), '충족');
  assert.equal(verdictOf('springboot 로 서버를 개발했습니다.', ['Spring Boot']), '충족');
  assert.equal(verdictOf('RESTful API를 설계했습니다.', ['REST API']), '충족');
  assert.equal(verdictOf('리액트로 화면을 만들었습니다.', ['React']), '충족');
});

test('별칭이 여러 번 맞아도 키워드 개수를 넘겨 충족으로 부풀리지 않는다', () => {
  const [item] = analyzeRequirements('스프링부트와 Spring Boot를 모두 썼습니다.', [
    { id: 'r', text: 'r', type: '필수', keywords: ['Spring Boot', 'Kotlin'] },
  ]);
  assert.equal(item.verdict, '부분');
});

test('다른 단어 안에 섞인 글자는 별칭으로 오인하지 않는다', () => {
  assert.equal(verdictOf('자바스크립트로 웹을 만들었습니다.', ['Java']), '부족');
  assert.equal(verdictOf('Java로 콘솔 앱을 만들었습니다.', ['JavaScript']), '부족');
  assert.equal(verdictOf('스프링클러 설비를 점검했습니다.', ['Spring']), '부족');
  assert.equal(verdictOf('깃발 들기 행사를 진행했습니다.', ['Git']), '부족');
});

// ── 부정 표현 판정 ──────────────────────────────────────────────

test('‘없이’·‘않도록’·‘잘못’ 같은 긍정 문맥은 확인 필요로 낮추지 않는다', () => {
  assert.equal(verdictOf('Spring Boot로 서버를 개발했고 장애 없이 배포했습니다.', ['Spring Boot']), '충족');
  assert.equal(verdictOf('Spring Boot 서버가 중단되지 않도록 모니터링했습니다.', ['Spring Boot']), '충족');
  assert.equal(verdictOf('Spring Boot로 잘못된 입력값을 검증했습니다.', ['Spring Boot']), '충족');
});

test('실제 부정·준비 중 표현은 계속 확인 필요로 둔다', () => {
  for (const sentence of [
    'Spring Boot 경험은 없습니다.',
    'Spring Boot를 사용해 보지 않았습니다.',
    'Spring Boot는 사용하지 못했습니다.',
    'Spring Boot를 학습 중입니다.',
    'Spring Boot를 공부할 예정입니다.',
  ]) assert.equal(verdictOf(sentence, ['Spring Boot']), '확인 필요', sentence);
});

// ── 공고 구역 나누기 ────────────────────────────────────────────

const readDemo = (name) => readFile(new URL(`../demo/${name}`, import.meta.url), 'utf8');

test('전체 공고를 붙여넣어도 자격요건·우대사항 줄만 카드가 된다', async () => {
  const parsed = parseJob(await readDemo('posting-full.txt'));
  assert.equal(parsed.length, 9);
  assert.deepEqual(parsed.map(item => item.type), ['필수', '필수', '필수', '필수', '필수', '우대', '우대', '우대', '우대']);
  for (const junk of ['회사 소개', '혜택 및 복지', '자율 출퇴근제', '대규모 트래픽', '가상랩은']) {
    assert.equal(texts(parsed).some(text => text.includes(junk)), false, junk);
  }
});

test('전체 공고와 자격요건·우대사항만 붙인 공고의 결과가 같다', async () => {
  const full = parseJob(await readDemo('posting-full.txt'));
  const trimmed = parseJob(await readDemo('posting-paste.txt'));
  assert.deepEqual(texts(full), texts(trimmed));
});

test('요건 머리말이 없는 글은 예전처럼 모든 줄을 요건으로 본다', () => {
  const parsed = parseJob(Array.from({ length: 12 }, (_, i) => `기술 ${i + 1} 활용 경험`).join('\n'));
  assert.equal(parsed.length, 12);
  assert.ok(parsed.every(item => item.type === '필수'));
});

test('요건 구역이 비어 모든 줄이 걸러지면 예전 방식으로 되돌려 빈 결과를 막는다', () => {
  const parsed = parseJob('자격요건\n\n주요업무\n- Java 서버 개발 경험');
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].keywords, ['Java']);
});

test('우대사항 머리말 뒤 줄은 우대, 다음 구역을 만나면 다시 건너뛴다', () => {
  const parsed = parseJob('자격요건\n- Java 개발 경험\n우대사항\n- Docker 경험\n채용절차\n서류 전형 > 면접');
  assert.deepEqual(parsed.map(item => `${item.type}:${item.text}`), ['필수:Java 개발 경험', '우대:Docker 경험']);
});

test('앱 안내문대로 필수 줄을 먼저 붙이고 ‘우대사항’ 머리말만 뒤에 붙여도 필수 줄이 사라지지 않는다', () => {
  const parsed = parseJob('- Spring Boot 경험\n- REST API 설계\n우대사항\n- Docker 경험');
  assert.deepEqual(parsed.map(item => `${item.type}:${item.text}`), ['필수:Spring Boot 경험', '필수:REST API 설계', '우대:Docker 경험']);
});

test('첫 머리말이 자격요건이면 그 위의 소개 줄은 계속 건너뛴다', () => {
  const parsed = parseJob('가상랩 백엔드 개발자 모집\n자격요건\n- Java 경험\n우대사항\n- Docker 경험');
  assert.deepEqual(parsed.map(item => `${item.type}:${item.text}`), ['필수:Java 경험', '우대:Docker 경험']);
});

// ── 줄 앞 목록 기호 ─────────────────────────────────────────────

test('목록 기호만 지우고 ‘3년 이상’ 같은 본문 숫자는 남긴다', () => {
  const cases = [
    ['- 3년 이상 Java 개발 경험', '3년 이상 Java 개발 경험'],
    ['• 2026년 2월 졸업 예정자', '2026년 2월 졸업 예정자'],
    ['1. Git 협업 경험', 'Git 협업 경험'],
    ['2) REST API 설계', 'REST API 설계'],
    ['10.Docker 경험', 'Docker 경험'],
    ['  * - 5명 규모 팀 프로젝트', '5명 규모 팀 프로젝트'],
    ['ㅇ 3년 이상 경력', '3년 이상 경력'],
    ['□ 1) 컴퓨터공학 전공', '컴퓨터공학 전공'],
    ['3.5년 이상 경력', '3.5년 이상 경력'],
    ['Java 3년', 'Java 3년'],
  ];
  for (const [input, expected] of cases) assert.equal(stripListMarker(input), expected, input);
});

test('공고문을 나눠도 줄 앞 숫자가 지워지지 않는다', () => {
  const parsed = parseJob('자격요건\n- 3년 이상 Java 개발 경험\n2026년 2월 졸업 예정자\n1. Git 협업 경험\n우대사항\n• 5명 규모 팀 프로젝트');
  assert.deepEqual(texts(parsed), ['3년 이상 Java 개발 경험', '2026년 2월 졸업 예정자', 'Git 협업 경험', '5명 규모 팀 프로젝트']);
});

// ── 승인된 홈 미리보기 보호 ─────────────────────────────────────

test('홈 미리보기(모아랩 + 예시 이력서 A)의 판정이 바뀌지 않는다', () => {
  const verdicts = Object.fromEntries(analyzeRequirements(SAMPLE_RESUME, BACKEND_REQUIREMENTS).map(item => [item.id, item.verdict]));
  assert.deepEqual(verdicts, { spring: '충족', api: '충족', sql: '충족', test: '부분', git: '부족', cert: '부족' });
});
