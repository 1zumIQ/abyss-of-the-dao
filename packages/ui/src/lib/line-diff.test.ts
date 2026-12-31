import { describe, expect, it } from 'vitest';

import { diffTextBlocks, diffTextLines, lineDiffRows, markedParts, revertLineBlock } from './line-diff';

describe('diffTextLines', () => {
  it('groups changed lines into blocks numbered in the new text', () => {
    const { lines, blocks } = diffTextLines('a\nb\nc\nd', 'a\nB\nc\nd\ne');
    expect(lines.map((line) => [line.kind, line.number, line.first])).toEqual([
      ['same', 1, false],
      ['del', null, true],
      ['ins', 2, false],
      ['same', 3, false],
      ['same', 4, false],
      ['ins', 5, true],
    ]);
    expect(blocks).toEqual([
      { index: 0, at: 1, removed: ['b'], added: ['B'] },
      { index: 1, at: 4, removed: [], added: ['e'] },
    ]);
  });

  it('puts one block back without touching the others', () => {
    const after = 'a\nB\nc\nd\ne';
    const { blocks } = diffTextLines('a\nb\nc\nd', after);
    expect(revertLineBlock(after, blocks[0]!)).toBe('a\nb\nc\nd\ne');
    expect(revertLineBlock(after, blocks[1]!)).toBe('a\nB\nc\nd');
  });

  it('reverts a pure removal at its place', () => {
    const after = 'a\nd';
    const { blocks } = diffTextLines('a\nb\nc\nd', after);
    expect(blocks).toEqual([{ index: 0, at: 1, removed: ['b', 'c'], added: [] }]);
    expect(revertLineBlock(after, blocks[0]!)).toBe('a\nb\nc\nd');
  });
});

describe('diffTextBlocks', () => {
  it.each([
    ['a\nb\nc\nd', 'a\nB\nc\nd\ne'],
    ['a\nb\nc\nd', 'a\nd'],
    ['a', 'x\ny\na'],
    ['a\nb', ''],
    ['', 'a'],
    ['same\ntext', 'same\ntext'],
  ])('finds the blocks the drawn lines of %j to %j are built from', (before, after) => {
    const { lines, blocks } = diffTextLines(before, after);
    expect(diffTextBlocks(before, after)).toEqual(blocks);
    const side = (kind: 'del' | 'ins') => lines.filter((line) => line.kind === 'same' || line.kind === kind)
      .map(({ parts }) => parts.map(({ text }) => text).join('')).join('\n');
    expect([side('del'), side('ins')]).toEqual([before, after]);
  });
});

describe('markedParts', () => {
  it('marks the changed characters and folds one-character gaps into the change', () => {
    expect(markedParts('金丹、元婴四境。', '金丹三境。', 'ins')).toEqual([
      { text: '金丹', marked: false },
      { text: '、元婴四', marked: true },
      { text: '境。', marked: false },
    ]);
    expect(markedParts('金丹三境。', '金丹、元婴四境。', 'del')).toEqual([
      { text: '金丹', marked: false },
      { text: '三', marked: true },
      { text: '境。', marked: false },
    ]);
  });
});

describe('lineDiffRows', () => {
  it('collapses unchanged runs beyond the context into gaps', () => {
    const { lines } = diffTextLines('1\n2\n3\n4\n5\n6', '1\n2\n3\n4\n5\nsix');
    expect(lineDiffRows(lines).map((row) => (row.kind === 'gap' ? `gap ${row.count}` : row.kind === 'line' ? row.line.kind : row.kind)))
      .toEqual(['gap 4', 'same', 'del', 'ins']);
    expect(lineDiffRows(lines, Infinity)).toHaveLength(7);
  });
});
