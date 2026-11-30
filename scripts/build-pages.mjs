// GitHub Pages 에 올릴 폴더(site/)를 만든다. 먼저 `npm run build` 로 dist/index.html 을 만들어 둔다.
//   site/index.html   앱(서체·스타일·스크립트 포함 단일 HTML)
//   site/data/        매일 수집한 공고·시험 일정(latest/ 는 앱이 읽고, archive/ 는 쌓이는 기록)
//   site/vendor/      PDF 텍스트 추출용 pdf.js (서버 없이도 PDF 업로드가 되도록)
import { copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = resolve(root, 'site');
const pdfjs = resolve(root, 'node_modules/pdfjs-dist');

if (!existsSync(resolve(root, 'dist/index.html'))) {
  console.error('dist/index.html 이 없습니다. 먼저 `npm run build` 를 실행하세요.');
  process.exit(1);
}

await rm(site, { recursive: true, force: true });
await mkdir(resolve(site, 'vendor'), { recursive: true });

await copyFile(resolve(root, 'dist/index.html'), resolve(site, 'index.html'));
for (const license of ['PRETENDARD-LICENSE', 'TABLER-LICENSE']) await copyFile(resolve(root, 'dist', license), resolve(site, license));

if (existsSync(resolve(root, 'data'))) await cp(resolve(root, 'data'), resolve(site, 'data'), { recursive: true });
else console.warn('data/ 가 없어 공고 목록 없이 배포됩니다. `npm run snapshot` 을 먼저 실행하세요.');

await copyFile(resolve(pdfjs, 'build/pdf.min.mjs'), resolve(site, 'vendor/pdf.mjs'));
await copyFile(resolve(pdfjs, 'build/pdf.worker.min.mjs'), resolve(site, 'vendor/pdf.worker.mjs'));
await cp(resolve(pdfjs, 'cmaps'), resolve(site, 'vendor/cmaps'), { recursive: true });
await cp(resolve(pdfjs, 'standard_fonts'), resolve(site, 'vendor/standard_fonts'), { recursive: true });
await copyFile(resolve(pdfjs, 'LICENSE'), resolve(site, 'vendor/PDFJS-LICENSE'));

await writeFile(resolve(site, '.nojekyll'), '');
console.log('site/ 준비 완료 (index.html, data/, vendor/)');
