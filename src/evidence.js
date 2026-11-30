function paragraphRanges(text) {
  const separator = /\r?\n[\t ]*\r?\n(?:[\t ]*\r?\n)*/g;
  const ranges = [];
  let start = 0;
  for (const match of text.matchAll(separator)) {
    ranges.push({ start, end: match.index });
    start = match.index + match[0].length;
  }
  return [...ranges, { start, end: text.length }].filter(range => text.slice(range.start, range.end).trim());
}

function evidenceOccurrences(text, requirements) {
  return requirements.flatMap(requirement => [...new Set(requirement.evidence)].filter(quote => typeof quote === 'string' && quote.trim()).flatMap(quote => {
    const matches = [];
    let start = text.indexOf(quote);
    while (start !== -1) {
      matches.push({ requirementId: requirement.id, verdict: requirement.verdict, start, end: start + quote.length, quote });
      start = text.indexOf(quote, start + 1);
    }
    return matches;
  }));
}

export function mapResumeEvidence(text, requirements) {
  const occurrences = evidenceOccurrences(text, requirements);
  return paragraphRanges(text).map((range, index) => ({
    ...range,
    id: `paragraph-${index + 1}`,
    index: index + 1,
    text: text.slice(range.start, range.end),
    matches: occurrences.filter(match => match.start < range.end && match.end > range.start).map(match => ({
      ...match, start: Math.max(range.start, match.start), end: Math.min(range.end, match.end),
      quote: text.slice(Math.max(range.start, match.start), Math.min(range.end, match.end)),
    })),
  }));
}

export function getParagraphSegments(paragraph, activeRequirementId = null) {
  const { start, end, text, matches } = paragraph;
  const boundaries = [...new Set([start, end, ...matches.flatMap(match => [match.start, match.end])])].sort((a, b) => a - b);
  return boundaries.slice(0, -1).map((from, index) => {
    const to = boundaries[index + 1];
    const covering = matches.filter(match => match.start < to && match.end > from);
    const active = covering.find(match => match.requirementId === activeRequirementId);
    const verdict = active?.verdict || covering.find(match => match.verdict === '부분')?.verdict || covering.find(match => match.verdict === '확인 필요')?.verdict || covering[0]?.verdict || null;
    return { text: text.slice(from - start, to - start), requirementIds: [...new Set(covering.map(match => match.requirementId))], verdict, active: Boolean(active) };
  });
}
