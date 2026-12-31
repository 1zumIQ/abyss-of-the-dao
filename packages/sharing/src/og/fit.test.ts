import { describe, expect, it } from 'vitest';
import { breakableRuns, clampEms, emWidth, verticalName } from './fit';

const SIZES = { large: 128, small: 88 };

describe('social image text fitting', () => {
  it.each([
    ['小D', null],
    ['林若悠', { columns: ['林若悠'], fontSize: 128 }],
    ['卡斯蒂利亚·哈布', { columns: ['卡斯蒂利亚', '哈布'], fontSize: 88 }],
    ['东方不败公子羽', { columns: ['东方不败', '公子羽'], fontSize: 88 }],
    ['一二三四五六七八九十一二三四', null],
  ])('sets %s upright only where it reads and fits', (name, expected) => {
    expect(verticalName(name, SIZES)).toEqual(expected);
  });

  it('keeps words and closing punctuation together at a line break', () => {
    expect(breakableRuns('看 Snow MOD，好。')).toEqual(expect.arrayContaining([expect.stringMatching(/MOD，$/u)]));
    expect(breakableRuns('看 Snow MOD，好。').join('')).toBe('看 Snow MOD，好。');
    expect(breakableRuns('好。').at(0)).toBe('好。');
  });

  it('cuts text to the width it is given without splitting a character', () => {
    expect(clampEms('短句', 4)).toBe('短句');
    const cut = clampEms('😀'.repeat(10), 5);
    expect(cut).toBe(`${'😀'.repeat(4)}…`);
    expect(emWidth(cut)).toBeLessThanOrEqual(5);
  });
});
