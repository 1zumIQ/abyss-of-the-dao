import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  MARKDOWN_SEGMENT_TARGET_LENGTH,
  markdownSegmentBoundaries,
} from './markdown-segments';

// Line shapes only; boundary placement is pure text scanning, so this stays
// cheap. Whole-document parse equivalence lives in the segmented Markdown
// parsing suite under resource-references.
const lineArb = fc.constantFrom(
  '',
  '   ',
  'plain words on a line',
  '这是一行中文内容，没有任何标记。',
  'before ![x](assets/a.webp) after',
  '*动作描写* 然后继续说话',
  '[状态] 正常 [备注]',
  '*opens emphasis on one line',
  '- item',
  '2. item',
  '    indented',
  '> quote',
  '```',
  '[label] cites it',
  'trailing space ',
);
// Lines a paragraph may be split between.
const inertLineArb = fc.constantFrom(
  'plain words on a line',
  '这是一行中文内容，没有任何标记。',
  '*动作描写* 然后继续说话',
  'before ![x](assets/a.webp) after',
);

// A repeated unit: either mixed blocks or one long paragraph of inert lines,
// optionally followed once by a definition, which repetition would duplicate.
const longSourceArb = fc.tuple(
  fc.oneof(
    fc.array(lineArb, { minLength: 8, maxLength: 40 }),
    fc.array(inertLineArb, { minLength: 4, maxLength: 12 }),
  ),
  fc.array(lineArb, { minLength: 1, maxLength: 4 }),
  fc.boolean(),
).map(([unit, tail, definition]) => {
  const block = `${unit.join('\n')}\n`;
  return block.repeat(Math.ceil((MARKDOWN_SEGMENT_TARGET_LENGTH * 2.5) / block.length))
    + tail.join('\n')
    + (definition ? '\n\n[label]: assets/a.webp\n' : '');
});

const BLANK = /^[ \t]*$/u;

describe('Markdown segment boundaries', () => {
  it('places every boundary at a line start, at least a target length apart, with its line number', () => {
    fc.assert(
      fc.property(longSourceArb, (source) => {
        const boundaries = markdownSegmentBoundaries(source);
        let previous = 0;
        for (const boundary of boundaries) {
          expect(boundary.offset).toBeGreaterThan(0);
          expect(source[boundary.offset - 1]).toBe('\n');
          expect(boundary.offset - previous).toBeGreaterThanOrEqual(MARKDOWN_SEGMENT_TARGET_LENGTH);
          expect(boundary.line).toBe(source.slice(0, boundary.offset).split('\n').length - 1);

          const lines = source.slice(0, boundary.offset).split('\n');
          const lineBefore = lines[lines.length - 2]!;
          const lineAfter = source.slice(boundary.offset).split('\n', 1)[0]!;
          expect(BLANK.test(lineAfter)).toBe(false);
          // A block boundary follows a blank line; a line boundary sits inside a paragraph.
          expect(BLANK.test(lineBefore)).toBe(boundary.kind === 'block');
          previous = boundary.offset;
        }
      }),
      { numRuns: 40, seed: 20261222 },
    );
  });

  it('never splits a source of target length or less, or one with a carriage return', () => {
    fc.assert(
      fc.property(longSourceArb, fc.nat(), (source, at) => {
        expect(markdownSegmentBoundaries(source.slice(0, MARKDOWN_SEGMENT_TARGET_LENGTH))).toEqual([]);
        const index = at % source.length;
        expect(markdownSegmentBoundaries(`${source.slice(0, index)}\r${source.slice(index)}`)).toEqual([]);
      }),
      { numRuns: 30, seed: 20261223 },
    );
  });
});
