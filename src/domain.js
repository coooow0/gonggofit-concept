export const resumeLength = (text) => Array.from(text.replace(/\s/g, '')).length;
export const canContinue = (text) => resumeLength(text) >= 200;
const piiPatterns = () => [
  [/\b\d{6}\s*-\s*[1-4]\d{6}\b/g, '[주민등록번호]'],
  [/(?<!\d)01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}(?!\d)/g, '[전화번호]'],
  [/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[이메일]'],
  [/(?:서울(?:특별시)?|부산(?:광역시)?|인천(?:광역시)?|대구(?:광역시)?|대전(?:광역시)?|광주(?:광역시)?|울산(?:광역시)?|세종(?:특별자치시)?|경기(?:도)?|강원(?:특별자치도)?|충청[남북]도|전라[남북]도|전북특별자치도|경상[남북]도|제주(?:특별자치도)?)\s+[^\n,]{2,60}(?:로|길|동)\s*\d+[^\n,]*/g, '[주소]'],
];
export const detectPII = (text) => piiPatterns().some(([pattern]) => pattern.test(text));
export const maskPII = (text) => piiPatterns().reduce((value, [pattern, label]) => value.replace(pattern, label), text);
export function deadlineLabel(job) {
  if (job.status === 'finish' || job.hiring === false) return '마감';
  if (!job.endAt) return '상시채용';
  const refDay = job.isLive
    ? new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10)
    : '2026-11-19';
  const days = Math.round((Date.parse(`${job.endAt}T00:00:00Z`) - Date.parse(`${refDay}T00:00:00Z`)) / 86400000);
  return days < 0 ? '마감' : days === 0 ? '오늘 마감' : `D-${days}`;
}

export function prioritizeRequirements(requirements) {
  const typeOrder = { '필수': 0, '우대': 1 };
  return [...requirements]
    .sort((a, b) => (typeOrder[a.type] ?? 2) - (typeOrder[b.type] ?? 2))
    .slice(0, 20);
}

export function sanitizeAnalysis(resume, results) {
  return results.map(item => {
    const evidence = [...new Set(Array.isArray(item.evidence) ? item.evidence : [])]
      .filter(quote => typeof quote === 'string' && quote.trim() && resume.includes(quote));
    const downgraded = item.verdict === '충족' && !evidence.length;
    const verdict = downgraded ? '확인 필요' : item.verdict;
    return { ...item, verdict, evidence, ...(downgraded ? { downgraded: true } : {}) };
  });
}

// 표기가 달라도 같은 기술로 보는 별칭. 낱말 경계는 영문·숫자만 막으므로 한글 별칭은 다른 낱말 안에
// 섞이지 않는 긴 표기만 둔다. ‘자바’(자바스크립트), ‘스프링’(스프링클러), ‘깃’(깃발)은 일부러 넣지 않았다.
// 별칭 속 공백은 붙여 쓴 표기도 허용한다(‘스프링 부트’ → ‘스프링부트’).
const KEYWORD_ALIASES = {
  'Spring Boot': ['스프링 부트'],
  Spring: ['스프링 프레임워크', '스프링 부트'],
  'REST API': ['RESTful API', 'RESTful'],
  'React Native': ['리액트 네이티브'],
  React: ['리액트'],
  'Node.js': ['NodeJS'],
  'Next.js': ['NextJS'],
  TypeScript: ['타입스크립트'],
  JavaScript: ['자바스크립트'],
  GitHub: ['깃허브'],
  PostgreSQL: ['Postgres'],
  Kubernetes: ['K8s'],
  'CI/CD': ['CICD'],
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const aliasSource = (alias) => `(?<![a-z0-9_])${escapeRegExp(alias).replace(/ +/g, '[ \\t]*')}(?![a-z0-9_])`;
const keywordRegex = (word, flags = 'i') => new RegExp(
  [word, ...(KEYWORD_ALIASES[word] ?? [])].sort((a, b) => b.length - a.length).map(aliasSource).join('|'),
  flags,
);

// 부정·준비 중 표현. ‘장애 없이’, ‘중단되지 않도록’, ‘잘못된 값’ 같은 긍정 문맥은 제외한다.
const UNCERTAIN_PATTERN = /없(?!이)|않(?!도록|게)|(?<!잘)못|미경험|미취득|미보유|미완료|준비\s*중|학습\s*중|예정|배우는\s*중/;

export function analyzeRequirements(resume, requirements) {
  const sentences = resume.split(/\n+|(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  const raw = requirements.map(requirement => {
    const matched = requirement.keywords.map(word => keywordRegex(word)).filter(pattern => pattern.test(resume));
    const evidence = sentences.filter(sentence => matched.some(pattern => pattern.test(sentence)));
    const uncertain = evidence.some(sentence => UNCERTAIN_PATTERN.test(sentence));
    const verdict = !requirement.keywords.length || uncertain ? '확인 필요' : !evidence.length ? '부족' : matched.length === requirement.keywords.length ? '충족' : '부분';
    return { ...requirement, verdict, evidence };
  });
  return sanitizeAnalysis(resume, raw);
}

export function createDraft(answer) {
  const text = answer.trim();
  return text ? /[.!?。]$/.test(text) ? text : `${text}.` : '';
}

const KNOWN_KEYWORDS = [
  'Spring Boot', 'REST API', 'React Native', 'Node.js', 'Next.js', 'Vue.js', 'TypeScript', 'JavaScript',
  'GitHub Actions', 'CI/CD', 'C++', 'C#', '정보처리기사', '정보보안', '데이터 파이프라인', '관계형 데이터베이스', '예외 처리',
  'Java', 'Spring', 'Kotlin', 'Python', 'Django', 'FastAPI', 'Flask', 'MySQL', 'PostgreSQL', 'MariaDB',
  'Oracle', 'MongoDB', 'Redis', 'SQLD', 'SQL', 'JPA', 'Hibernate', 'QueryDSL', 'JUnit', 'Mockito',
  'React', 'Vue', 'Angular', 'Svelte', 'HTML', 'CSS', 'SCSS', 'Tailwind', 'Flutter', 'Dart',
  'Swift', 'SwiftUI', 'Android', 'iOS', 'Docker', 'Kubernetes', 'AWS', 'GCP', 'Azure', 'Linux',
  'Nginx', 'Kafka', 'GraphQL', 'GitHub', 'Git', 'PR', '브랜치', '테스트', '반응형', '파이프라인', '배포', '트러블슈팅', '오류',
  '인공지능', 'AI', '빅데이터', '클라우드', '네트워크', '컴퓨터공학', '전산',
];

function extractKeywordsFromLine(line) {
  let remaining = line;
  const found = [];
  for (const word of KNOWN_KEYWORDS) {
    const pattern = keywordRegex(word, 'gi');
    if (pattern.test(remaining)) {
      found.push(word);
      remaining = remaining.replace(pattern, ' ');
    }
  }
  return found;
}

const MAX_PARSED_REQUIREMENTS = 20;
const HEADER_PREFIX = String.raw`^[\[\(\s\-•*]*`;
const HEADER_SUFFIX = String.raw`[\]\)\s:：]*$`;
const REQUIREMENT_HEADER = new RegExp(`${HEADER_PREFIX}(자격\\s*요건|필수\\s*요건|필수\\s*사항|필수|우대\\s*사항|우대\\s*조건|우대)${HEADER_SUFFIX}`, 'i');
// 요건이 아닌 구역: 이 머리말을 만나면 다음 요건 머리말까지 줄을 건너뛴다
const IGNORED_HEADER = new RegExp(`${HEADER_PREFIX}(회사\\s*소개|기업\\s*소개|팀\\s*소개|서비스\\s*소개|주요\\s*업무|담당\\s*업무|하는\\s*일|혜택(?:\\s*(?:및|&)\\s*복지)?|복지(?:\\s*(?:및|&)\\s*혜택)?|복리\\s*후생|근무\\s*(?:조건|환경|형태)|채용\\s*(?:절차|프로세스)|전형\\s*(?:절차|과정)|지원\\s*방법|제출\\s*서류|유의\\s*사항)${HEADER_SUFFIX}`, 'i');
// 머리말이 없는 글을 위한 예전 방식에서만 쓰는 머리말(‘주요업무’ 줄 자체만 버린다)
const LEGACY_HEADER = new RegExp(`${HEADER_PREFIX}(자격\\s*요건|필수\\s*요건|필수\\s*사항|필수|우대\\s*사항|우대\\s*조건|우대|주요\\s*업무)${HEADER_SUFFIX}`, 'i');
const PREFER_TAG = /(?:^\[?\s*우대\s*\]?|\(\s*우대\s*\)|우대\s*사항|우대\s*조건)/i;

// 줄 앞의 목록 기호(‘- ’, ‘• ’, ‘ㅇ ’, ‘1.’, ‘2)’)만 지운다. ‘3년 이상’·‘2026년’ 같은 본문 숫자는 남긴다.
// 번호 뒤에 숫자가 바로 오면(‘3.5년’) 번호가 아니라 소수로 본다.
const LIST_MARKER = /^(?:\s*(?:[-•*ㅇ□○▪]|\d{1,2}[.)](?!\d)))*\s*/;
export const stripListMarker = (line) => line.replace(LIST_MARKER, '').trim();
const cleanLine = stripListMarker;

function buildRequirement(clean, sectionType, index) {
  return {
    id: `custom-${index}`,
    text: clean,
    type: PREFER_TAG.test(clean) ? '우대' : sectionType,
    keywords: extractKeywordsFromLine(clean),
    question: `‘${clean}’과 관련해 직접 해본 경험을 적어주세요.`,
    ...(/정보처리기사/.test(clean) ? { cert: true } : {}),
  };
}

// 자격요건·우대사항 머리말이 있는 공고문: 그 구역의 줄만 요건으로 본다
function parseBySections(lines) {
  const parsed = [];
  const firstHeader = lines.map(line => line.match(REQUIREMENT_HEADER)).find(Boolean);
  // 첫 머리말이 ‘우대사항’뿐이면 그 위 줄은 필수 요건이다(안내문대로 필수 줄만 먼저 붙인 경우).
  // 첫 머리말이 ‘자격요건’이면 그 위 줄은 제목·소개이므로 건너뛴다.
  let sectionType = /우대/.test(firstHeader[1]) ? '필수' : null;
  for (const clean of lines) {
    const header = clean.match(REQUIREMENT_HEADER);
    if (header) {
      sectionType = /우대/.test(header[1]) ? '우대' : '필수';
      continue;
    }
    if (IGNORED_HEADER.test(clean)) {
      sectionType = null;
      continue;
    }
    if (!sectionType) continue;
    parsed.push(buildRequirement(clean, sectionType, parsed.length));
    if (parsed.length >= MAX_PARSED_REQUIREMENTS) break;
  }
  return parsed;
}

// 요건 머리말이 없는 글: 모든 줄을 요건으로 본다(예전 동작 유지)
function parseFlat(lines) {
  let currentType = '필수';
  const parsed = [];
  for (const clean of lines) {
    const header = clean.match(LEGACY_HEADER);
    if (header) {
      currentType = /우대/.test(header[1]) ? '우대' : '필수';
      continue;
    }
    parsed.push(buildRequirement(clean, currentType, parsed.length));
    if (parsed.length >= MAX_PARSED_REQUIREMENTS) break;
  }
  return parsed;
}

export function parseJob(text) {
  const lines = text.split(/\n+/).map(cleanLine).filter(Boolean);
  if (lines.some(line => REQUIREMENT_HEADER.test(line))) {
    const sectioned = parseBySections(lines);
    if (sectioned.length) return sectioned;
  }
  return parseFlat(lines);
}

export const escapeHTML = (value = '') => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
