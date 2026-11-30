// 붙여넣을 공고문이 앱에서 어떻게 카드로 나뉘고 판정되는지 발표 전에 미리 확인하는 도구.
// 사용법: node scripts/check-posting.mjs <공고.txt> [이력서.txt]
import { readFile } from 'node:fs/promises';
import { analyzeRequirements, parseJob, prioritizeRequirements } from '../src/domain.js';
import { SAMPLE_RESUME } from '../src/data.js';

const MAX_CARDS = 10;
const PREVIEW_LENGTH = 42;

const [postingPath, resumePath] = process.argv.slice(2);
if (!postingPath) {
  console.error('사용법: node scripts/check-posting.mjs <공고.txt> [이력서.txt]');
  process.exit(1);
}

const posting = await readFile(postingPath, 'utf8');
const resume = resumePath ? await readFile(resumePath, 'utf8') : SAMPLE_RESUME;
// 앱의 붙여넣기 경로(confirmPaste → runAnalysis)와 같은 함수·순서: 필수 우선 정렬 후 처음 10개만 화면에 표시
const prioritized = prioritizeRequirements(parseJob(posting));
const foldedCount = Math.max(0, prioritized.length - MAX_CARDS);
const analysis = analyzeRequirements(resume, prioritized.slice(0, MAX_CARDS));

const clip = (text) => (text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text);
analysis.forEach((item, index) => {
  const keywords = item.keywords.length ? item.keywords.join(', ') : '(키워드 없음)';
  console.log(`${String(index + 1).padStart(2)}. [${item.type}] ${item.verdict.padEnd(5)} ${clip(item.text)}  ← ${keywords}`);
});

const count = (verdict) => analysis.filter((item) => item.verdict === verdict).length;
const noKeyword = analysis.filter((item) => !item.keywords.length).length;
console.log(`\n화면에 먼저 보이는 카드 ${analysis.length}개 · 충족 ${count('충족')} · 부분 ${count('부분')} · 부족 ${count('부족')} · 확인 필요 ${count('확인 필요')}`);
console.log(`키워드를 못 찾은 요건 ${noKeyword}개${noKeyword ? ' → 항상 ‘확인 필요’가 됩니다' : ''}`);
if (foldedCount) console.log(`요건 ${foldedCount}개는 ‘나머지 요건 더 보기’ 안에 접힙니다`);
if (!analysis.length) console.log('요건을 하나도 찾지 못했습니다. 자격요건·우대사항 줄만 붙여 보세요.');
