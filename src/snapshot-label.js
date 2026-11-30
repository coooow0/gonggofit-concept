// 서버(api/…)에서 받은 값은 ‘실시간’, 매일 수집해 둔 파일에서 받은 값은 ‘M/D 수집’으로 표시한다.
// date 는 수집 파일의 'YYYY-MM-DD'(한국 시간). 서버에서 받았으면 null.
export const snapshotMd = (date) => (/^\d{4}-\d{2}-\d{2}$/.test(date || '') ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}` : '');

export const liveWord = (date) => (snapshotMd(date) ? `${snapshotMd(date)} 수집` : '실시간');
