import test from 'node:test';
import assert from 'node:assert/strict';
import { liveWord, snapshotMd } from '../src/snapshot-label.js';

test('수집일은 M/D 로, 서버에서 받은 값은 실시간으로 표시한다', () => {
  assert.equal(snapshotMd('2026-12-01'), '12/1');
  assert.equal(snapshotMd('2026-01-09'), '1/9');
  assert.equal(liveWord('2026-12-01'), '12/1 수집');
  assert.equal(liveWord(null), '실시간');
  assert.equal(liveWord(undefined), '실시간');
});

test('형식이 맞지 않는 날짜는 실시간으로 취급해 이상한 문구를 만들지 않는다', () => {
  for (const bad of ['', 'abc', '2026-12', '20261201', '2026-1-1']) assert.equal(liveWord(bad), '실시간', bad);
});
