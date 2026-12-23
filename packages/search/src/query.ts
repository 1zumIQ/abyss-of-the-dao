import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
export function normalizeSearchQuery(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase();
}

export type SearchHighlightRange = {
  start: number;
  end: number;
};

export function searchHighlightTerms(query: string): string[] {
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return [];

  return [...new Set(normalized.split(/\s+/u).filter(Boolean))]
    .sort((left, right) => (
      right.length - left.length
      || compareUtf16CodeUnits(left, right)
    ));
}

// NFKC can compose several source scalars, expand one, or reorder combining
// marks. Both sides have the same NFKD decomposition. Canonical reordering
// preserves the occurrence order of each individual decomposed scalar.
function normalizedSourceSpans(text: string, normalized: string): SearchHighlightRange[] {
  const occurrences = new Map<string, { spans: SearchHighlightRange[]; next: number }>();
  let start = 0;
  for (const scalar of text) {
    const span = { start, end: start + scalar.length };
    for (const part of scalar.normalize('NFKD')) {
      const queue = occurrences.get(part);
      if (queue) queue.spans.push(span);
      else occurrences.set(part, { spans: [span], next: 0 });
    }
    start = span.end;
  }
  return Array.from(normalized, (scalar) => {
    let start = text.length;
    let end = 0;
    for (const part of scalar.normalize('NFKD')) {
      const queue = occurrences.get(part)!;
      const source = queue.spans[queue.next++];
      start = Math.min(start, source.start);
      end = Math.max(end, source.end);
    }
    return { start, end };
  });
}

const asciiLowercaseIsLocaleIndependent = 'I'.toLocaleLowerCase() === 'i';

function searchableSource(text: string) {
  if (/^[ -~]*$/u.test(text)) {
    return { value: asciiLowercaseIsLocaleIndependent ? text.toLowerCase() : text.toLocaleLowerCase() };
  }
  const normalized = text.normalize('NFKC');
  const value = normalized.toLocaleLowerCase();
  if (normalized === text && value.length === text.length) return { value };

  const source = normalized === text ? undefined : normalizedSourceSpans(text, normalized);
  // V8 skips locale-specific SpecialCasing on one-byte Latin-1 strings (e.g.
  // 'Í' under lt), but applies it whenever the string has a code unit > U+00FF.
  // Match the whole string's representation when measuring each run's width.
  const isTwoByte = /[^\u0000-\u00FF]/u.test(normalized);
  const lowerWidth = (segment: string) => (
    isTwoByte
      ? `\uE000${segment}`.toLocaleLowerCase().length - 1
      : segment.toLocaleLowerCase().length
  );

  const spans: SearchHighlightRange[] = [];
  let offset = 0;
  let index = 0;
  // Whole-string casing decides the searchable value (including final sigma).
  // Casing that changes width contextually only depends on combining marks
  // around the base: Lithuanian inserts a dot, Turkish/Azeri consume one.
  for (const [run] of normalized.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const scalars = Array.from(run);
    const widths = scalars.map((scalar) => lowerWidth(scalar));
    const extra = lowerWidth(run) - widths.reduce((sum, width) => sum + width, 0);
    if (extra > 0) {
      widths[0]! += extra;
    } else if (extra < 0) {
      const dotIndex = scalars.indexOf('\u0307');
      if (dotIndex !== -1 && widths[dotIndex]! + extra >= 0) {
        widths[dotIndex]! += extra;
      } else {
        let remaining = -extra;
        for (let i = scalars.length - 1; i >= 0 && remaining > 0; i--) {
          const take = Math.min(widths[i]!, remaining);
          widths[i]! -= take;
          remaining -= take;
        }
      }
    }
    for (const [i, scalar] of scalars.entries()) {
      const span = source?.[index] ?? { start: offset, end: offset + scalar.length };
      for (let unit = 0; unit < widths[i]!; unit++) spans.push(span);
      offset += scalar.length;
      index++;
    }
  }
  if (spans.length < value.length) {
    const fallback = spans.at(-1) ?? { start: 0, end: text.length };
    while (spans.length < value.length) spans.push(fallback);
  } else if (spans.length > value.length) {
    spans.length = value.length;
  }
  return { value, spans };
}

export function findSearchHighlightRanges(
  text: string,
  query: string,
): SearchHighlightRange[] {
  const terms = searchHighlightTerms(query);
  if (!text || terms.length === 0) return [];

  const { value: searchableText, spans } = searchableSource(text);
  const ranges: SearchHighlightRange[] = [];
  let cursor = 0;

  while (cursor < searchableText.length) {
    let matchStart = -1;
    let matchLength = 0;

    for (const term of terms) {
      const nextStart = searchableText.indexOf(term, cursor);
      if (
        nextStart !== -1
        && (
          matchStart === -1
          || nextStart < matchStart
          || (nextStart === matchStart && term.length > matchLength)
        )
      ) {
        matchStart = nextStart;
        matchLength = term.length;
      }
    }

    if (matchStart === -1) break;

    const end = matchStart + matchLength;
    if (spans) {
      let sourceStart = text.length;
      let sourceEnd = 0;
      for (let i = matchStart; i < end; i++) {
        sourceStart = Math.min(sourceStart, spans[i].start);
        sourceEnd = Math.max(sourceEnd, spans[i].end);
      }
      ranges.push({ start: sourceStart, end: sourceEnd });
    } else {
      ranges.push({ start: matchStart, end });
    }
    cursor = end;
  }

  if (!spans || ranges.length < 2) return ranges;
  // Expanded characters can match more than once and combining marks can
  // change order. Render each original source span at most once.
  ranges.sort((left, right) => left.start - right.start);
  const merged: SearchHighlightRange[] = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && previous.end > range.start) previous.end = Math.max(previous.end, range.end);
    else merged.push(range);
  }
  return merged;
}
