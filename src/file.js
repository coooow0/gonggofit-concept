export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function validateResumeFile(file) {
  const name = String(file?.name || '').trim();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
  if (ext === '.hwp' || ext === '.hwpx') {
    return {
      ok: false,
      code: 'hwp',
      title: 'HWP·HWPX 파일은 아직 지원하지 않아요.',
      message: 'PDF나 DOCX 파일(5MB 이하)로 저장해 올리거나, 내용을 복사해 붙여넣어 주세요.',
    };
  }
  if (ext !== '.pdf' && ext !== '.docx') {
    return {
      ok: false,
      code: 'type',
      title: '지원하지 않는 파일 형식이에요.',
      message: 'PDF나 DOCX 파일(5MB 이하)로 올려주세요.',
    };
  }
  if (typeof file?.size === 'number' && file.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      code: 'size',
      title: '파일 용량이 5MB를 넘어요.',
      message: 'PDF나 DOCX 파일(5MB 이하)로 줄여서 올리거나 텍스트를 붙여넣어 주세요.',
    };
  }
  return { ok: true, ext };
}

export function isReadableExtractedText(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || /[\uFFFD\x00-\x08\x0B\x0C\x0E-\x1F]/.test(trimmed)) return false;
  const noSpace = Array.from(trimmed.replace(/\s+/g, ''));
  if (noSpace.length < 2) return false;
  const allowedRe = /[\p{Script=Hangul}A-Za-z0-9\x21-\x7E·•–—‘’“”「」『』《》〈〉…※○●□■△▲▽▼ㅇ①-⑳]/u;
  const alnumRe = /[\p{Script=Hangul}A-Za-z0-9]/u;
  const allowedCount = noSpace.filter(ch => allowedRe.test(ch)).length;
  const alnumCount = noSpace.filter(ch => alnumRe.test(ch)).length;
  return alnumCount >= 2 && allowedCount / noSpace.length >= 0.75 && alnumCount / noSpace.length >= 0.45;
}

async function inflateBytes(bytes, format) {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

async function extractDocxText(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocdOffset = i; break; }
  }
  if (eocdOffset === -1) return '';
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let offset = view.getUint32(eocdOffset + 16, true);
  const utf8 = new TextDecoder('utf-8');

  for (let i = 0; i < totalEntries && offset + 46 <= bytes.length; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const compression = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const entryName = utf8.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;

    if (entryName !== 'word/document.xml') continue;
    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) return '';
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const payload = bytes.subarray(dataStart, dataStart + compSize);
    const rawXmlBytes = compression === 0 ? payload : compression === 8 ? await inflateBytes(payload, 'deflate-raw') : null;
    if (!rawXmlBytes) return '';
    const xml = utf8.decode(rawXmlBytes);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p')).map(p =>
      Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent || '').join('')
    ).map(line => line.trim()).filter(Boolean);
    return paragraphs.join('\n\n');
  }
  return '';
}

function unescapePdfString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') { out += ch; continue; }
    const next = raw[++i];
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b' || next === 'f') out += '';
    else if (next && /[0-7]/.test(next)) {
      let oct = next;
      if (/[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      if (/[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (next) {
      out += next;
    }
  }
  if (out.charCodeAt(0) === 0xfe && out.charCodeAt(1) === 0xff) {
    let utf16 = '';
    for (let i = 2; i + 1 < out.length; i += 2) {
      utf16 += String.fromCharCode((out.charCodeAt(i) << 8) | out.charCodeAt(i + 1));
    }
    return utf16;
  }
  return out;
}

function parsePdfTextOperators(content) {
  const chunks = [];
  const tjMatches = content.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
  for (const match of tjMatches) chunks.push(unescapePdfString(match[1]));
  const tjArrayMatches = content.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
  for (const match of tjArrayMatches) {
    const parts = Array.from(match[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)).map(m => unescapePdfString(m[1]));
    if (parts.length) chunks.push(parts.join(''));
  }
  return chunks.join(' ').replace(/[^\S\r\n]+/g, ' ').trim();
}

// 서버는 /vendor/ 로, GitHub Pages 는 /저장소이름/vendor/ 로 같은 파일을 내려 준다
const vendorAsset = (name) => new URL(`vendor/${name}`, document.baseURI).href;

async function extractPdfTextWithPdfJs(buffer) {
  const vendorUrl = vendorAsset('pdf.mjs');
  const pdfjs = await import(/* @vite-ignore */ vendorUrl);
  pdfjs.GlobalWorkerOptions.workerSrc = vendorAsset('pdf.worker.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: vendorAsset('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: vendorAsset('standard_fonts/'),
  });
  const doc = await loadingTask.promise;
  try {
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const lines = [];
      let current = '';
      let lastY = null;
      let prevRight = null;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const x = Array.isArray(item.transform) ? item.transform[4] : null;
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (current.trim()) lines.push(current.trim());
          current = '';
          prevRight = null;
        } else if (
          current && item.str && !current.endsWith(' ') && !item.str.startsWith(' ') &&
          x !== null && prevRight !== null && x - prevRight > Math.max(2, (item.height || 10) * 0.18)
        ) {
          current += ' ';
        }
        current += item.str;
        if (x !== null && typeof item.width === 'number') prevRight = x + item.width;
        if (y !== null) lastY = y;
        if (item.hasEOL) {
          if (current.trim()) lines.push(current.trim());
          current = '';
          prevRight = null;
        }
      }
      if (current.trim()) lines.push(current.trim());
      if (lines.length) pages.push(lines.join('\n'));
    }
    return pages.join('\n\n').trim();
  } finally {
    await loadingTask.destroy?.();
  }
}

async function extractPdfText(buffer) {
  const canUseHttpPdfJs = typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
  if (canUseHttpPdfJs) {
    try {
      const text = await extractPdfTextWithPdfJs(buffer);
      if (!isReadableExtractedText(text)) {
        console.warn('PDF text rejected by readability check:', text.slice(0, 120));
        return '';
      }
      return text;
    } catch (err) {
      console.warn('PDF.js extraction failed:', err?.message || err);
      return '';
    }
  }

  const bytes = new Uint8Array(buffer);
  const latin1 = new TextDecoder('latin1').decode(bytes);
  if (/\/Encrypt\b/.test(latin1)) return '';

  const texts = [];
  const direct = parsePdfTextOperators(latin1);
  if (direct) texts.push(direct);

  const streamRe = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  for (const match of latin1.matchAll(streamRe)) {
    const startOffset = match.index + match[0].indexOf(match[1]);
    const rawSlice = bytes.subarray(startOffset, startOffset + match[1].length);
    const inflated = (await inflateBytes(rawSlice, 'deflate')) || (await inflateBytes(rawSlice, 'deflate-raw'));
    if (!inflated) continue;
    const decoded = new TextDecoder('latin1').decode(inflated);
    const extracted = parsePdfTextOperators(decoded);
    if (extracted) texts.push(extracted);
  }
  const combined = texts.join('\n').replace(/\s+/g, ' ').trim();
  return isReadableExtractedText(combined) ? combined : '';
}

export async function extractResumeText(file) {
  const validation = validateResumeFile(file);
  if (!validation.ok) return '';
  const buffer = await file.arrayBuffer();
  return validation.ext === '.docx' ? extractDocxText(buffer) : extractPdfText(buffer);
}
