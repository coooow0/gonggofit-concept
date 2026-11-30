// 매일 한 번 실행: 공공데이터포털에서 공고·시험 일정을 받아 data/ 에 저장한다.
//   로컬        : npm run snapshot        (.env 의 DATA_GO_KR_KEY 사용)
//   GitHub 액션 : 저장소 Secret DATA_GO_KR_KEY 를 환경변수로 넘긴다(.github/workflows/pages.yml)
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAlioJobs, fetchQnetCert, serviceKeyFromEnv } from './alio.mjs';
import { buildSnapshot, writeSnapshot } from './snapshot.mjs';

const dataDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const key = serviceKeyFromEnv(process.env.DATA_GO_KR_KEY);
if (!key) {
  console.error('DATA_GO_KR_KEY 가 없습니다. 로컬은 `npm run snapshot`(.env 필요), 액션은 저장소 Secret 을 확인하세요.');
  process.exit(1);
}

const [jobs, cert] = await Promise.allSettled([fetchAlioJobs(key, { limit: Infinity }), fetchQnetCert(key)]);

// 공고를 못 받았거나 0건이면 어제 파일을 덮어쓰지 않고 실패로 끝낸다
if (jobs.status === 'rejected') {
  console.error(`공고 수집 실패: ${jobs.reason?.message}`);
  process.exit(1);
}
if (!jobs.value.jobs.length) {
  console.error('공고가 0건이라 저장하지 않았습니다.');
  process.exit(1);
}
if (cert.status === 'rejected') console.warn(`시험 일정 수집 실패(이전 값을 유지합니다): ${cert.reason?.message}`);

const { date, files } = buildSnapshot({
  jobsPayload: jobs.value,
  certPayload: cert.status === 'fulfilled' ? cert.value : null,
  now: new Date(),
});
await writeSnapshot(dataDir, files);
console.log(`${date} 저장: 공고 ${jobs.value.jobs.length}건(화면용 ${files['latest/jobs.json'].jobs.length}건)${'latest/cert.json' in files ? ', 시험 일정 포함' : ''}`);
