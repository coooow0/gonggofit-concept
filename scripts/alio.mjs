// 공공데이터포털(잡알리오 공공기관 채용정보, 한국산업인력공단 시험일정) 조회와 정규화.
// 서버(serve.mjs)와 매일 수집 스크립트(fetch-snapshot.mjs)가 함께 쓴다. 키는 호출하는 쪽이 넘긴다.
import { parseJob, stripListMarker } from '../src/domain.js';

// 환경변수의 인증키: 이미 인코딩된 값(%포함)이면 그대로, 아니면 URL용으로 인코딩한다
export const serviceKeyFromEnv = (raw) => {
  const value = String(raw || '').trim();
  if (!value) return '';
  return value.includes('%') ? value : encodeURIComponent(value);
};

export const DISPLAY_JOB_LIMIT = 12;
const COLORS = ['lime', 'lilac', 'mint', 'coral', 'pink', 'cream'];
const LABOR_RE = /작업원|일용원|미화|경비|청소|운전|조리|시설운영|간호|물리치료|배전자동화|AMI|개방형직위|본부장|원장|구축공사|배전분야|시설공사|노후\s*상수관망/;
const IT_TITLE_RE = /정보통신|정보보안|정보화|전산|데이터|AI|인공지능|SW|소프트웨어|시스템|보안|관제|네트웍|네트워크|클라우드|웹|개발|IT|ICT|프로그래|VPP/i;

function formatYmd(ymd) {
  const s = String(ymd || '').replace(/\D/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
}

function formatDotYmd(ymd) {
  const s = String(ymd || '').replace(/\D/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}` : '';
}

function inferRole(item) {
  const text = `${item.recrutPbancTtl || ''} ${item.aplyQlfcCn || ''}`;
  if (/AI|인공지능|데이터|통계|빅데이터|머신러닝/i.test(text)) return 'AI·데이터';
  if (/보안|관제|네트웍|네트워크|클라우드|인프라|통신망/i.test(text)) return '보안·인프라';
  if (/전산|개발|SW|소프트웨어|시스템|프로그래|웹|정보화|VPP|연구과제/i.test(text)) return '전산·SW';
  return 'IT 인턴·신입';
}

function initialsFromInst(name) {
  const clean = String(name || '').replace(/^\([^)]+\)\s*/, '').replace(/[^가-힣A-Za-z0-9]/g, '');
  const trimmed = clean.length >= 4 ? clean.replace(/^(한국|대한)/, '') : clean;
  return (trimmed || clean).slice(0, 2) || '공고';
}

function normalizeSourceUrl(raw, sn) {
  const trimmed = String(raw || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  return `https://job.alio.go.kr/recruitview.do?idx=${sn}`;
}

function compactLocation(raw) {
  const parts = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return '전국';
  if (parts.length <= 2) return parts.join('·');
  return `${parts[0]}·${parts[1]} 외 ${parts.length - 2}`;
}

function splitQualificationLines(text) {
  if (!text || /^(없음|해당\s*없음|\.+|-)$/i.test(String(text).trim())) return [];
  return String(text)
    .split(/\r?\n|(?<!^)\s+(?=[ㅇ□○▪•])/)
    .map(stripListMarker)
    .filter(line => line.length >= 4 && !/^(없음|해당\s*없음|자격|일반|공통|기타|우대사항|응시자격)[:：]?$/.test(line));
}

function normalizeAlioJob(item, index) {
  const sn = item.recrutPblntSn;
  const qlfcLines = splitQualificationLines(item.aplyQlfcCn);
  const prefLines = splitQualificationLines(item.prefCondCn);
  const combinedText = [
    ...(qlfcLines.length ? ['자격요건', ...qlfcLines] : []),
    ...(prefLines.length ? ['우대사항', ...prefLines] : []),
  ].join('\n');
  const requirements = combinedText
    ? parseJob(combinedText).slice(0, 15).map((req, idx) => ({ ...req, id: `alio-${sn}-${idx}` }))
    : [];

  const tags = [
    item.recrutSeNm,
    item.hireTypeNmLst?.split(',')[0],
    ...new Set(requirements.flatMap(r => r.keywords)),
  ].filter(Boolean).slice(0, 3);

  const nope = item.recrutNope ? `모집 ${item.recrutNope}명` : '';
  const ncs = item.ncsCdNmLst ? `NCS ${item.ncsCdNmLst.split(',').slice(0, 2).join('·')}` : '';

  return {
    id: `alio-${sn}`,
    isLive: true,
    company: item.instNm || '공공기관',
    title: item.recrutPbancTtl || '채용 공고',
    role: inferRole(item),
    level: item.recrutSeNm || item.hireTypeNmLst?.split(',')[0] || '신입',
    initials: initialsFromInst(item.instNm),
    color: COLORS[index % COLORS.length],
    location: compactLocation(item.workRgnNmLst),
    source: '잡알리오',
    sourceDetail: '기획재정부 공공기관 채용정보 API (잡알리오)',
    sourceUrl: normalizeSourceUrl(item.srcUrl, sn),
    endAt: formatYmd(item.pbancEndYmd),
    tags,
    description: [ncs, item.hireTypeNmLst, nope].filter(Boolean).join(' · '),
    missingQualifications: requirements.length === 0,
    requirements,
  };
}

// 화면에는 점수가 높은 12건만 보여 주고, 매일 수집(스냅샷)은 limit 을 늘려 걸러진 공고를 모두 받는다
export async function fetchAlioJobs(key, { limit = DISPLAY_JOB_LIMIT } = {}) {
  if (!key) throw new Error('DATA_GO_KR_KEY is not configured');

  const url = `https://apis.data.go.kr/1051000/recruitment/list?serviceKey=${key}&numOfRows=50&pageNo=1&resultType=json&ncsCdLst=R600020&ongoingYn=Y`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Alio HTTP ${res.status}`);
  const data = await res.json();
  if (data.resultCode !== 200 || !Array.isArray(data.result)) {
    throw new Error(data.resultMsg || 'Unexpected Alio response');
  }

  const scored = data.result
    .filter(item => {
      const title = item.recrutPbancTtl || '';
      if (LABOR_RE.test(title)) return false;
      return item.ncsCdNmLst === '정보통신' || IT_TITLE_RE.test(title) || (/신입|인턴/.test(`${item.recrutSeNm || ''} ${item.hireTypeNmLst || ''}`) && /정보통신|전산|데이터|AI|SW/i.test(`${item.ncsCdNmLst || ''} ${item.aplyQlfcCn || ''}`));
    })
    .map(item => {
      let score = 0;
      if (IT_TITLE_RE.test(item.recrutPbancTtl || '')) score += 4;
      if (/신입|인턴/.test(`${item.recrutSeNm || ''} ${item.hireTypeNmLst || ''}`)) score += 2;
      if ((item.aplyQlfcCn || '').length > 40) score += 2;
      if ((item.prefCondCn || '').length > 10 && !/없음/.test(item.prefCondCn || '')) score += 1;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item }, idx) => normalizeAlioJob(item, idx));

  const payload = {
    live: true,
    fetchedAt: new Date().toISOString(),
    totalCount: data.totalCount || scored.length,
    jobs: scored,
  };
  return payload;
}

async function fetchCertYear(key, year) {
  const url = `https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList?serviceKey=${key}&numOfRows=20&pageNo=1&dataFormat=json&implYy=${year}&qualgbCd=T&jmCd=1320`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Q-Net HTTP ${res.status}`);
  const data = await res.json();
  if (data?.header?.resultCode !== '00') throw new Error(data?.header?.resultMsg || 'Unexpected Q-Net response');
  const items = data?.body?.items;
  return Array.isArray(items) ? items : Array.isArray(items?.item) ? items.item : [];
}

export async function fetchQnetCert(key) {
  if (!key) throw new Error('DATA_GO_KR_KEY is not configured');

  const kstYear = Number(new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 4));
  const [currItems, nextItems] = await Promise.all([
    fetchCertYear(key, kstYear),
    fetchCertYear(key, kstYear + 1).catch(() => []),
  ]);

  const bySession = new Map();
  for (const row of [...currItems, ...nextItems]) {
    const id = `${row.implYy}-${row.implSeq}`;
    const prev = bySession.get(id);
    if (!prev || String(row.docRegStartDt || '') < String(prev.docRegStartDt || '')) {
      bySession.set(id, row);
    }
  }

  const normalized = [...bySession.values()]
    .sort((a, b) => String(a.docExamStartDt || '').localeCompare(String(b.docExamStartDt || '')))
    .map(row => ({
      implYy: row.implYy,
      implSeq: row.implSeq,
      description: row.description || `${row.implYy}년도 제${row.implSeq}회`,
      docRegStart: formatDotYmd(row.docRegStartDt),
      docRegEnd: formatDotYmd(row.docRegEndDt),
      docExamStart: formatDotYmd(row.docExamStartDt),
      docExamEnd: formatDotYmd(row.docExamEndDt),
      pracRegStart: formatDotYmd(row.pracRegStartDt),
      pracRegEnd: formatDotYmd(row.pracRegEndDt),
      pracExamStart: formatDotYmd(row.pracExamStartDt),
      pracPass: formatDotYmd(row.pracPassDt),
      rawEnd: String(row.pracPassDt || row.pracExamEndDt || row.docExamEndDt || ''),
    }));

  const todayCompact = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const featured = normalized.find(item => item.rawEnd >= todayCompact) || normalized.at(-1) || null;

  const payload = {
    live: true,
    name: '정보처리기사',
    jmCd: '1320',
    nextYearPublished: nextItems.length > 0,
    featured,
    items: normalized,
  };
  return payload;
}
