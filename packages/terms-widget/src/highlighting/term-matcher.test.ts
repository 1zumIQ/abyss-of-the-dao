// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from '@daoyuan/content/terms/index';

const termIndex: TermIndex = {
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪', '广寒宫圣女'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      priority: 10,
    },
    {
      id: 'lore:境界体系:1',
      kind: 'lore',
      title: '境界',
      terms: ['境界', '境界体系'],
      summary: '境界体系',
      href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/1-%E5%A2%83%E7%95%8C',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/1-%E5%A2%83%E7%95%8C',
      category: '境界体系',
      priority: 20,
    },
  ],
};

describe('createTermMatcher', () => {
  it('matches adjacent Unicode terms without word boundaries', () => {
    const matcher = createTermMatcher(termIndex);

    expect(matcher.findMatches('林雪突破境界')).toEqual([
      expect.objectContaining({
        start: 0,
        end: 2,
        text: '林雪',
        primary: expect.objectContaining({ id: 'character:林雪' }),
      }),
      expect.objectContaining({
        start: 4,
        end: 6,
        text: '境界',
        primary: expect.objectContaining({ id: 'lore:境界体系:1' }),
      }),
    ]);
  });

  it('prefers the longest overlapping term', () => {
    const matcher = createTermMatcher(termIndex);

    expect(matcher.findMatches('境界体系完整')).toEqual([
      expect.objectContaining({
        start: 0,
        end: 4,
        text: '境界体系',
        primary: expect.objectContaining({ id: 'lore:境界体系:1' }),
      }),
    ]);
  });

  it('exposes matcher capabilities derived from the term set', () => {
    const matcher = createTermMatcher(termIndex);

    expect(matcher.capabilities).toEqual({
      maxTermLength: 5,
      unstableSuffixLength: 4,
      matchingMode: 'longest-non-overlap',
    });
  });

  it('exposes zero-length capabilities for an empty term set', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [],
    });

    expect(matcher.capabilities).toEqual({
      maxTermLength: 0,
      unstableSuffixLength: 0,
      matchingMode: 'longest-non-overlap',
    });
  });

  it('stops scanning after maxMatches accepted matches', () => {
    const matcher = createTermMatcher(termIndex);
    const originalExec = RegExp.prototype.exec;
    let matcherExecCount = 0;
    const execSpy = vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function execWithCount(
      this: RegExp,
      value: string,
    ) {
      if (this.source.includes('林雪')) {
        matcherExecCount += 1;
      }
      return originalExec.call(this, value);
    });

    try {
      expect(matcher.findMatches('林雪'.repeat(1000), { maxMatches: 2 })).toHaveLength(2);
    } finally {
      execSpy.mockRestore();
    }

    expect(matcherExecCount).toBeLessThan(20);
  });

  it('normalizes duplicate records and empty terms', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[0],
          terms: ['林雪', '', ' 林雪 '],
        },
        {
          ...termIndex.records[0],
          terms: ['雪儿', ''],
        },
      ],
    });

    expect(matcher.findMatches('雪儿遇见林雪')).toEqual([
      expect.objectContaining({
        text: '雪儿',
        primary: expect.objectContaining({ id: 'character:林雪' }),
      }),
      expect.objectContaining({
        text: '林雪',
        primary: expect.objectContaining({ id: 'character:林雪' }),
      }),
    ]);
    expect(matcher.getCandidate('character:林雪')?.terms).toEqual(['林雪', '雪儿']);
  });

  it('uses lower priority when the same term belongs to multiple records', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[0],
          id: 'character:低优先级',
          title: '低优先级',
          terms: ['同名'],
          priority: 30,
        },
        {
          ...termIndex.records[1],
          id: 'lore:高优先级:1',
          title: '高优先级',
          terms: ['同名'],
          priority: 5,
        },
      ],
    });

    expect(matcher.findMatches('同名')).toEqual([
      expect.objectContaining({
        text: '同名',
        primary: expect.objectContaining({ id: 'lore:高优先级:1' }),
      }),
    ]);
  });

  it('prefers character records over lore records at equal priority', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[1],
          id: 'lore:同名:1',
          title: '同名',
          terms: ['同名'],
          priority: 10,
        },
        {
          ...termIndex.records[0],
          id: 'character:同名',
          title: '同名',
          terms: ['同名'],
          priority: 10,
        },
      ],
    });

    expect(matcher.findMatches('同名')).toEqual([
      expect.objectContaining({
        text: '同名',
        primary: expect.objectContaining({ id: 'character:同名' }),
      }),
    ]);
  });

  it('prefers the record whose title matches the term over a lower priority number', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[0],
          id: 'character:苏琉璃',
          title: '苏琉璃',
          terms: ['苏琉璃', '东极青木域'],
          priority: 10,
        },
        {
          ...termIndex.records[1],
          id: 'lore:地点:89',
          title: '东极青木域',
          terms: ['东极青木域'],
          priority: 20,
        },
      ],
    });

    expect(matcher.findMatches('东极青木域')).toEqual([
      expect.objectContaining({
        text: '东极青木域',
        primary: expect.objectContaining({ id: 'lore:地点:89' }),
      }),
    ]);

    expect(matcher.findMatches('苏琉璃')).toEqual([
      expect.objectContaining({
        text: '苏琉璃',
        primary: expect.objectContaining({ id: 'character:苏琉璃' }),
      }),
    ]);
  });

  it('exposes alternative records for the same matched term', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[0],
          id: 'character:苏琉璃',
          title: '苏琉璃',
          terms: ['苏琉璃', '东极青木域'],
          priority: 10,
        },
        {
          ...termIndex.records[1],
          id: 'lore:地点:89',
          title: '东极青木域',
          terms: ['东极青木域'],
          priority: 20,
        },
      ],
    });

    const [match] = matcher.findMatches('东极青木域');

    expect(match.primary.id).toBe('lore:地点:89');
    expect(match.candidates.map((record) => record.id)).toEqual([
      'lore:地点:89',
      'character:苏琉璃',
    ]);
    expect(match.alternatives.map((record) => record.id)).toEqual(['character:苏琉璃']);
  });

  it('falls back to priority when neither record title matches the term', () => {
    const matcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[0],
          id: 'character:紫澪',
          title: '紫澪',
          terms: ['冥煞玄蛇'],
          priority: 10,
        },
        {
          ...termIndex.records[1],
          id: 'lore:秘境:175',
          title: '蓬莱仙岛',
          terms: ['冥煞玄蛇'],
          priority: 20,
        },
      ],
    });

    expect(matcher.findMatches('冥煞玄蛇')).toEqual([
      expect.objectContaining({
        text: '冥煞玄蛇',
        primary: expect.objectContaining({ id: 'character:紫澪' }),
      }),
    ]);
  });
});
