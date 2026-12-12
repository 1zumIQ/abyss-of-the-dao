import { describe, expect, it } from 'vitest';
import {
  createResolvedTermMatcher,
  resolveTermCandidates,
  type TermResolutionCandidate,
} from '@daoyuan/content/terms/domain';

function candidate(overrides: Partial<TermResolutionCandidate> & Pick<TermResolutionCandidate, 'id' | 'kind' | 'title' | 'terms'>): TermResolutionCandidate {
  return {
    href: `/${overrides.id}`,
    ...overrides,
  };
}

describe('term resolution', () => {
  it('prefers exact title matches before priority and kind fallback', () => {
    const result = resolveTermCandidates('东极青木域', [
      candidate({
        id: 'character:苏琉璃',
        kind: 'character',
        title: '苏琉璃',
        terms: ['苏琉璃', '东极青木域'],
        priority: 10,
      }),
      candidate({
        id: 'lore:地点:89',
        kind: 'lore',
        title: '东极青木域',
        terms: ['东极青木域'],
        priority: 20,
      }),
    ]);

    expect(result?.primary.id).toBe('lore:地点:89');
    expect(result?.alternatives.map((item) => item.id)).toEqual(['character:苏琉璃']);
  });

  it('uses priority, kind, and stable id ordering when title matches do not decide', () => {
    expect(resolveTermCandidates('同名', [
      candidate({ id: 'lore:低', kind: 'lore', title: '低', terms: ['同名'], priority: 30 }),
      candidate({ id: 'character:高', kind: 'character', title: '高', terms: ['同名'], priority: 5 }),
    ])?.primary.id).toBe('character:高');

    expect(resolveTermCandidates('同名', [
      candidate({ id: 'lore:同名', kind: 'lore', title: '别名', terms: ['同名'], priority: 10 }),
      candidate({ id: 'character:同名', kind: 'character', title: '别名', terms: ['同名'], priority: 10 }),
    ])?.primary.id).toBe('character:同名');

    expect(resolveTermCandidates('同名', [
      candidate({ id: 'character:z', kind: 'character', title: '别名', terms: ['同名'], priority: 10 }),
      candidate({ id: 'character:a', kind: 'character', title: '别名', terms: ['同名'], priority: 10 }),
    ])?.primary.id).toBe('character:a');
  });

  it('uses default priorities when adapters provide no explicit priority', () => {
    const result = resolveTermCandidates('同名', [
      candidate({ id: 'lore:同名', kind: 'lore', title: '别名', terms: ['同名'] }),
      candidate({ id: 'character:同名', kind: 'character', title: '别名', terms: ['同名'] }),
    ]);

    expect(result?.primary.id).toBe('character:同名');
  });

  it('matches longest non-overlapping spans and limits alternatives to the accepted term', () => {
    const matcher = createResolvedTermMatcher([
      candidate({ id: 'lore:境界体系', kind: 'lore', title: '境界体系', terms: ['境界体系'] }),
      candidate({ id: 'lore:境界', kind: 'lore', title: '境界', terms: ['境界'] }),
      candidate({ id: 'character:境界体系', kind: 'character', title: '别名人物', terms: ['境界体系'] }),
    ]);

    const matches = matcher.findMatches('境界体系完整，境界分明。');

    expect(matches).toHaveLength(2);
    expect(matches[0]).toMatchObject({
      start: 0,
      end: 4,
      text: '境界体系',
      primary: expect.objectContaining({ id: 'lore:境界体系' }),
    });
    expect(matches[0].alternatives.map((item) => item.id)).toEqual(['character:境界体系']);
    expect(matches[1]).toMatchObject({
      start: 7,
      end: 9,
      text: '境界',
      primary: expect.objectContaining({ id: 'lore:境界' }),
    });
    expect(matches[1].alternatives).toEqual([]);
  });

  it('normalizes duplicate candidate records and empty terms', () => {
    const matcher = createResolvedTermMatcher([
      candidate({ id: 'character:林雪', kind: 'character', title: '林雪', terms: ['林雪', '', ' 林雪 '] }),
      candidate({ id: 'character:林雪', kind: 'character', title: '林雪', terms: ['雪儿'] }),
    ]);

    expect(matcher.findMatches('雪儿遇见林雪').map((match) => match.text)).toEqual(['雪儿', '林雪']);
    expect(matcher.getCandidate('character:林雪')?.terms).toEqual(['林雪', '雪儿']);
  });
});

describe('term matcher exclusions and lookups', () => {
  const matcher = createResolvedTermMatcher([
    candidate({ id: 'lore:境界体系', kind: 'lore', title: '境界体系', terms: ['境界体系'] }),
    candidate({ id: 'lore:境界', kind: 'lore', title: '境界', terms: ['境界'] }),
    candidate({ id: 'character:林雪', kind: 'character', title: '林雪', terms: ['林雪', '雪儿'] }),
  ]);

  it('matches the shorter term inside an excluded one', () => {
    const matches = matcher.findMatches('境界体系与林雪', { excludeTerms: new Set(['境界体系']) });

    expect(matches.map(({ start, end, text }) => ({ start, end, text }))).toEqual([
      { start: 0, end: 2, text: '境界' },
      { start: 5, end: 7, text: '林雪' },
    ]);
  });

  it('matches what a matcher built without the excluded terms matches', () => {
    const text = '雪儿说境界体系里林雪的境界最高，雪儿也懂境界体系。';
    const excluded = new Set(['境界体系', '雪儿']);
    const withoutExcluded = createResolvedTermMatcher([
      candidate({ id: 'lore:境界', kind: 'lore', title: '境界', terms: ['境界'] }),
      candidate({ id: 'character:林雪', kind: 'character', title: '林雪', terms: ['林雪'] }),
    ]);

    const spans = (items: ReturnType<typeof matcher.findMatches>) => items.map(({ start, end, text: term, primary }) => [start, end, term, primary.id]);
    expect(spans(matcher.findMatches(text, { excludeTerms: excluded }))).toEqual(spans(withoutExcluded.findMatches(text)));
  });

  it('resolves a term as matches resolve it', () => {
    const [match] = matcher.findMatches('雪儿');

    expect(matcher.resolveTerm(' 雪儿 ')).toMatchObject({
      term: '雪儿',
      primary: match.primary,
      candidates: match.candidates,
    });
    expect(matcher.resolveTerm('无此词')).toBeUndefined();
    expect(matcher.resolveTerm('  ')).toBeUndefined();
  });
});

describe('term matcher against a longest-alternation oracle', () => {
  // The matcher's former regex: at each position the longest term starting
  // there, then the longest (earliest on ties) of overlapping candidates.
  function oracleMatches(text: string, terms: readonly string[], maxMatches = Number.POSITIVE_INFINITY) {
    const sorted = [...new Set(terms)].sort((a, b) => b.length - a.length);
    const accepted: Array<[number, number]> = [];
    let best: [number, number] | undefined;
    for (let position = 0; position < text.length; position += 1) {
      if (best && position >= best[1]) {
        accepted.push(best);
        best = undefined;
        if (accepted.length >= maxMatches) return accepted;
      }
      const term = sorted.find((item) => text.startsWith(item, position));
      if (!term) continue;
      if (!best || term.length > best[1] - best[0]) best = [position, position + term.length];
    }
    if (best && accepted.length < maxMatches) accepted.push(best);
    return accepted;
  }

  it.each([
    { seed: 1, maxMatches: undefined },
    { seed: 2, maxMatches: undefined },
    { seed: 3, maxMatches: 3 },
    { seed: 4, maxMatches: 1 },
  ])('matches the oracle on random text (seed $seed)', ({ seed, maxMatches }) => {
    let state = seed;
    const next = (bound: number) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % bound;
    };
    const alphabet = ['甲', '乙', '丙', 'a', 'b', '\u{1F600}'];
    const word = (length: number) => Array.from({ length }, () => alphabet[next(alphabet.length)]).join('');
    const terms = Array.from({ length: 12 }, () => word(1 + next(4)));
    const text = word(400);
    const matcher = createResolvedTermMatcher(terms.map((term, index) => candidate({
      id: `lore:${index}`,
      kind: 'lore',
      title: term,
      terms: [term],
    })));

    expect(matcher.findMatches(text, { maxMatches }).map(({ start, end }) => [start, end]))
      .toEqual(oracleMatches(text, terms, maxMatches));
  });
});
