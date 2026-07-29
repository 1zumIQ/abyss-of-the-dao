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
      || (left < right ? -1 : left > right ? 1 : 0)
    ));
}

export function findSearchHighlightRanges(
  text: string,
  query: string,
): SearchHighlightRange[] {
  const terms = searchHighlightTerms(query);
  if (!text || terms.length === 0) return [];

  const searchableText = text.toLocaleLowerCase();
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
    ranges.push({ start: matchStart, end });
    cursor = end;
  }

  return ranges;
}
