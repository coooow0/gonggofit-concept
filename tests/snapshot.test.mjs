import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchAlioJobs, fetchQnetCert, serviceKeyFromEnv } from '../scripts/alio.mjs';
import { buildSnapshot, kstDate, writeSnapshot } from '../scripts/snapshot.mjs';

const FAKE_KEY = 'FAKE_KEY_123';
const NOW = new Date('2026-12-01T21:00:00Z'); // 한국 시간 12/02 06:00

const rawItem = (index, over = {}) => ({
  recrutPblntSn: 1000 + index,
  instNm: `가상공사${index}`,
  recrutPbancTtl: `2026 신입 정보시스템 개발자 ${index}`,
  aplyQlfcCn: '- 3년 이상 Java 경험\n- Spring Boot 개발 경험',
  prefCondCn: '- 정보처리기사 자격 보유',
  recrutSeNm: '신입',
  hireTypeNmLst: '정규직',
  workRgnNmLst: '서울',
  srcUrl: `https://example.com/${index}`,
  pbancEndYmd: '20261231',
  ncsCdNmLst: '정보통신',
  recrutNope: 2,
  chrgTel: '02-123-4567', // API 원본에만 있는 담당자 연락처 — 저장하면 안 된다
  chrgEmail: 'hr@example.com',
  ...over,
});

const stubAlio = (items) => mock.method(globalThis, 'fetch', async (url) => {
  assert.ok(String(url).includes(FAKE_KEY), '키는 요청에만 쓴다');
  return { ok: true, json: async () => ({ resultCode: 200, totalCount: items.length, result: items }) };
});

afterEach(() => mock.restoreAll());

test('날짜 이름은 한국 시간 기준이다', () => {
  assert.equal(kstDate(new Date('2026-12-01T15:30:00Z')), '2026-12-02');
  assert.equal(kstDate(new Date('2026-12-01T14:59:00Z')), '2026-12-01');
});

test('화면용은 12건, 수집용은 limit 을 늘려 걸러진 공고를 모두 받는다', async () => {
  const items = Array.from({ length: 15 }, (_, i) => rawItem(i));
  stubAlio(items);
  assert.equal((await fetchAlioJobs(FAKE_KEY)).jobs.length, 12);
  assert.equal((await fetchAlioJobs(FAKE_KEY, { limit: Infinity })).jobs.length, 15);
});

test('저장 파일에는 정규화한 값만 담기고 키·담당자 연락처가 없다', async () => {
  stubAlio([rawItem(1)]);
  const jobsPayload = await fetchAlioJobs(FAKE_KEY, { limit: Infinity });
  const { files } = buildSnapshot({ jobsPayload, certPayload: null, now: NOW });
  const text = JSON.stringify(files);
  for (const secret of [FAKE_KEY, '02-123-4567', 'hr@example.com', 'chrgTel', 'chrgEmail']) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.ok(text.includes('Spring Boot'));
});

test('요건 본문에 섞인 휴대전화·이메일은 가려서 저장한다', async () => {
  stubAlio([rawItem(1, { aplyQlfcCn: '- Java 개발 경험\n- 문의 담당자 010-1234-5678 또는 hr@example.com' })]);
  const jobsPayload = await fetchAlioJobs(FAKE_KEY, { limit: Infinity });
  const { files } = buildSnapshot({ jobsPayload, certPayload: null, now: NOW });
  const text = JSON.stringify(files);
  assert.equal(text.includes('010-1234-5678'), false);
  assert.equal(text.includes('hr@example.com'), false);
  assert.ok(text.includes('[전화번호]') && text.includes('[이메일]'));
});

test('latest 는 앱이 쓰는 상위 12건, archive 는 그날의 전체 목록이다', async () => {
  stubAlio(Array.from({ length: 15 }, (_, i) => rawItem(i)));
  const jobsPayload = await fetchAlioJobs(FAKE_KEY, { limit: Infinity });
  const { date, files } = buildSnapshot({ jobsPayload, certPayload: null, now: NOW });
  assert.equal(date, '2026-12-02');
  const latest = files['latest/jobs.json'];
  assert.equal(latest.jobs.length, 12);
  assert.equal(latest.snapshot, true);
  assert.equal(latest.date, '2026-12-02');
  assert.ok(Array.isArray(latest.jobs) && latest.fetchedAt);
  assert.equal(files['archive/jobs/2026-12-02.json'].jobs.length, 15);
});

test('시험 일정을 못 받은 날은 이전 latest/cert.json 을 건드리지 않는다', async () => {
  stubAlio([rawItem(1)]);
  const jobsPayload = await fetchAlioJobs(FAKE_KEY, { limit: Infinity });
  assert.equal('latest/cert.json' in buildSnapshot({ jobsPayload, certPayload: null, now: NOW }).files, false);
  const certPayload = { live: true, name: '정보처리기사', featured: { implYy: '2026' }, items: [] };
  const withCert = buildSnapshot({ jobsPayload, certPayload, now: NOW }).files['latest/cert.json'];
  assert.equal(withCert.snapshot, true);
  assert.equal(withCert.featured.implYy, '2026');
});

test('같은 날 다시 돌리면 새 파일이 늘지 않고 덮어쓴다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gonggofit-snapshot-'));
  stubAlio([rawItem(1)]);
  const first = await fetchAlioJobs(FAKE_KEY, { limit: Infinity });
  await writeSnapshot(dir, buildSnapshot({ jobsPayload: first, certPayload: null, now: NOW }).files);
  mock.restoreAll();
  stubAlio([rawItem(2), rawItem(3)]);
  const second = await fetchAlioJobs(FAKE_KEY, { limit: Infinity });
  await writeSnapshot(dir, buildSnapshot({ jobsPayload: second, certPayload: null, now: new Date('2026-12-02T03:00:00Z') }).files);
  assert.deepEqual(await readdir(join(dir, 'archive/jobs')), ['2026-12-02.json']);
  const saved = JSON.parse(await readFile(join(dir, 'archive/jobs/2026-12-02.json'), 'utf8'));
  assert.equal(saved.jobs.length, 2);
});

test('환경변수 키는 이미 인코딩된 값이면 그대로, 아니면 인코딩한다', () => {
  assert.equal(serviceKeyFromEnv(''), '');
  assert.equal(serviceKeyFromEnv(undefined), '');
  assert.equal(serviceKeyFromEnv('abc+/='), encodeURIComponent('abc+/='));
  assert.equal(serviceKeyFromEnv('abc%2B%2F%3D'), 'abc%2B%2F%3D');
});

test('시험 일정은 키 없이는 요청하지 않는다', async () => {
  const fetchStub = mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({}) }));
  await assert.rejects(() => fetchQnetCert(''), /DATA_GO_KR_KEY/);
  assert.equal(fetchStub.mock.callCount(), 0);
});
