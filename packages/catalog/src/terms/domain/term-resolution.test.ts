import { describe, expect, it } from 'vitest';
import {
  createResolvedTermMatcher,
  resolveTermCandidates,
  type TermResolutionCandidate,
} from '@daoyuan/catalog/terms/domain';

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
