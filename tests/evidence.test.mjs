import test from 'node:test';
import assert from 'node:assert/strict';
import { mapResumeEvidence, getParagraphSegments } from '../src/evidence.js';

const req = (id, verdict, evidence) => ({ id, verdict, evidence });

test('paragraphs preserve original whitespace, Unicode, CRLF and exact offsets', () => {
  const text = '  첫 😀 문단.\r\n \t\r\n 둘째 문단.\n\n셋째';
  const paragraphs = mapResumeEvidence(text, []);
  assert.deepEqual(paragraphs.map(({ id, index, start, end, text: quote, matches }) =>
    ({ id, index, start, end, text: quote, matches })), [
    { id: 'paragraph-1', index: 1, start: 0, end: 10, text: '  첫 😀 문단.', matches: [] },
    { id: 'paragraph-2', index: 2, start: 16, end: 23, text: ' 둘째 문단.', matches: [] },
    { id: 'paragraph-3', index: 3, start: 25, end: 27, text: '셋째', matches: [] },
  ]);
  for (const p of paragraphs) assert.equal(text.slice(p.start, p.end), p.text);
  assert.deepEqual(mapResumeEvidence('', []), []);
  assert.deepEqual(mapResumeEvidence(' \n\n\t ', []), []);
});

test('exact repeated evidence maps every occurrence and deduplicates duplicate quotes', () => {
  const text = 'SQL 분석. SQL 분석.\n\nSQL 분석.';
  const paragraphs = mapResumeEvidence(text, [req('sql', '충족', ['SQL 분석.', 'SQL 분석.', '', '없는 경험'])]);
  const matches = paragraphs.flatMap(p => p.matches);
  assert.equal(matches.length, 3);
  assert.deepEqual(matches.map(m => m.start), [0, 8, 17]);
  for (const m of matches) {
    assert.equal(m.requirementId, 'sql');
    assert.equal(m.verdict, '충족');
    assert.equal(text.slice(m.start, m.end), m.quote);
    assert.equal(m.quote, 'SQL 분석.');
  }
});

test('nonexistent and approximate evidence never creates support', () => {
  const [p] = mapResumeEvidence('SQL로 분석했습니다.', [
    req('missing', '충족', ['SQL로 분석했다.']), req('space', '부분', ['SQL 로 분석했습니다.']),
  ]);
  assert.deepEqual(p.matches, []);
  assert.deepEqual(getParagraphSegments(p, null), [
    { text: p.text, requirementIds: [], verdict: null, active: false },
  ]);
});

test('multiple requirements retain verdicts and exact text through segment splitting', () => {
  const text = '  😀 SQL과 Python 경험.';
  const [p] = mapResumeEvidence(text, [
    req('sql', '충족', ['SQL']), req('python', '부분', ['Python']), req('unknown', '확인 필요', ['경험']),
  ]);
  const segments = getParagraphSegments(p, 'python');
  assert.equal(segments.map(s => s.text).join(''), text);
  assert.deepEqual(segments.filter(s => s.requirementIds.length), [
    { text: 'SQL', requirementIds: ['sql'], verdict: '충족', active: false },
    { text: 'Python', requirementIds: ['python'], verdict: '부분', active: true },
    { text: '경험', requirementIds: ['unknown'], verdict: '확인 필요', active: false },
  ]);
});

test('overlaps retain all requirement IDs and favor active requirement verdict', () => {
  const [p] = mapResumeEvidence('ABCDE', [
    req('met', '충족', ['ABCD']), req('partial', '부분', ['BCD']), req('unknown', '확인 필요', ['CD']),
  ]);
  const neutral = getParagraphSegments(p, null);
  const overlap = neutral.find(s => s.text === 'CD');
  assert.deepEqual(overlap.requirementIds, ['met', 'partial', 'unknown']);
  assert.equal(overlap.verdict, '부분');
  assert.equal(overlap.active, false);
  const active = getParagraphSegments(p, 'met').find(s => s.text === 'CD');
  assert.equal(active.verdict, '충족');
  assert.equal(active.active, true);
  const unknownActive = getParagraphSegments(p, 'unknown').find(s => s.text === 'CD');
  assert.equal(unknownActive.verdict, '확인 필요');
  assert.equal(unknownActive.active, true);
  for (const id of [null, 'met', 'unknown']) {
    assert.equal(getParagraphSegments(p, id).map(s => s.text).join(''), p.text);
  }
});

test('unknown verdict conservatively wins overlap when no partial exists', () => {
  const [p] = mapResumeEvidence('경험', [req('met', '충족', ['경험']), req('unknown', '확인 필요', ['경험'])]);
  assert.equal(getParagraphSegments(p, null)[0].verdict, '확인 필요');
});

test('cross-paragraph exact quotes map to and clip at each intersected paragraph', () => {
  const text = '첫 문단 끝\n\n둘째 문단 시작';
  const paragraphs = mapResumeEvidence(text, [req('cross', '부분', ['끝\n\n둘째'])]);
  assert.equal(paragraphs.length, 2);
  assert.deepEqual(paragraphs.map(p => p.matches), [
    [{ requirementId: 'cross', verdict: '부분', start: 5, end: 6, quote: '끝' }],
    [{ requirementId: 'cross', verdict: '부분', start: 8, end: 10, quote: '둘째' }],
  ]);
  for (const p of paragraphs) {
    for (const m of p.matches) {
      assert.ok(m.start >= p.start && m.end <= p.end);
      assert.equal(text.slice(m.start, m.end), m.quote);
    }
    assert.equal(getParagraphSegments(p, 'cross').map(s => s.text).join(''), p.text);
  }
});
