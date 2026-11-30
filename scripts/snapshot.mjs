// 매일 수집하는 공고·시험 일정 스냅샷을 만들고 쓴다(네트워크 없음, 테스트 가능).
// 저장하는 것은 앱이 쓰는 정규화된 값뿐이다. API 원본 응답에는 담당자 연락처 등이 있을 수 있어 저장하지 않는다.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { maskPII } from '../src/domain.js';
import { DISPLAY_JOB_LIMIT } from './alio.mjs';

const KST_OFFSET_MS = 9 * 3600 * 1000;
const UNMASKED_KEYS = new Set(['sourceUrl']);

export const kstDate = (now) => new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);

// 요건 본문에 섞인 휴대전화·이메일·주소를 가린다. 링크와 숫자·불리언은 그대로 둔다.
function maskDeep(value, key = '') {
  if (typeof value === 'string') return UNMASKED_KEYS.has(key) ? value : maskPII(value);
  if (Array.isArray(value)) return value.map(item => maskDeep(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, maskDeep(item, name)]));
  }
  return value;
}

/**
 * @param {{ jobsPayload: { fetchedAt: string, totalCount: number, jobs: object[] }, certPayload: object | null, now: Date }} input
 * @returns {{ date: string, files: Record<string, object> }} 저장할 상대 경로 → 내용
 */
export function buildSnapshot({ jobsPayload, certPayload, now }) {
  const date = kstDate(now);
  const jobs = maskDeep(jobsPayload.jobs);
  const meta = { snapshot: true, date, fetchedAt: jobsPayload.fetchedAt, totalCount: jobsPayload.totalCount };
  const files = {
    'latest/jobs.json': { live: false, ...meta, jobs: jobs.slice(0, DISPLAY_JOB_LIMIT) },
    [`archive/jobs/${date}.json`]: { ...meta, source: '잡알리오 공공기관 채용정보(공공데이터포털)', jobs },
  };
  // 시험 일정을 못 받은 날은 이전 latest/cert.json 을 그대로 둔다
  if (certPayload) files['latest/cert.json'] = { ...certPayload, live: false, snapshot: true, date };
  return { date, files };
}

export async function writeSnapshot(dir, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const target = join(dir, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(content, null, relativePath.startsWith('latest/') ? 2 : 0)}\n`);
  }
}
