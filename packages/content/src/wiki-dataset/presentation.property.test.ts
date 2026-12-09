import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  distinctWikiEntryKeywords,
  wikiEntryBodyWithoutTitleHeadings,
  wikiEntryImageLabels,
} from '@daoyuan/content/wiki-dataset/presentation';

const TITLES = ['Moon Gate', '林雪', 'C#', 'Issue #1', 'a+b (x)'] as const;

/** A line known, by construction, to be a heading that repeats the title. */
const titleHeadingArb = (title: string) => fc.record({
  indent: fc.constantFrom('', ' ', '   '),
  level: fc.integer({ min: 1, max: 6 }),
  gap: fc.constantFrom(' ', '\t', '  '),
  spelling: fc.constantFrom(title, title.toLocaleLowerCase(), title.toUpperCase(), ` ${title} `),
  closing: fc.constantFrom('', ' #', ' ###', ' ## '),
}).map(({ indent, level, gap, spelling, closing }) => `${indent}${'#'.repeat(level)}${gap}${spelling}${closing}`);

type Block = { lines: string[]; title: boolean };
const blockArb = (title: string): fc.Arbitrary<Block> => fc.oneof(
  titleHeadingArb(title).map((line) => ({ lines: [line], title: true })),
  fc.constantFrom(`## ${title} history`, `#${title}`, '    # indented code', `${title}`, `> # ${title}`, 'Text.', '#######', '')
    .map((line) => ({ lines: [line], title: false })),
  fc.constantFrom('', '  ', '\t').map((line) => ({ lines: [line], title: false })),
  // A closed fence whose content, even a title heading, is code.
  fc.tuple(fc.constantFrom('```', '~~~', '````'), fc.array(fc.oneof(titleHeadingArb(title), fc.constantFrom('', 'code', '```js'))))
    .filter(([fence, inner]) => inner.every((line) => !line.trimStart().startsWith(fence.slice(0, 3))))
    .map(([fence, inner]) => ({ lines: [`${fence}md`, ...inner, fence], title: false })),
);

describe('Workshop entry body without its title headings', () => {
  it('drops exactly the title headings outside code, with the blank lines that follow them', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TITLES).chain((title) => fc.tuple(fc.constant(title), fc.array(blockArb(title), { maxLength: 8 }))),
        ([title, blocks]) => {
          const body = blocks.flatMap(({ lines }) => lines).join('\n');
          const kept: string[] = [];
          let afterDropped = false;
          for (const block of blocks) {
            if (block.title) { afterDropped = true; continue; }
            for (const line of block.lines) {
              if (afterDropped && line.trim() === '') continue;
              afterDropped = false;
              kept.push(line);
            }
          }
          const expected = kept.join('\n').replace(/^\n+/u, '');

          const result = wikiEntryBodyWithoutTitleHeadings(body, title);
          expect(result).toBe(expected);
          expect(wikiEntryBodyWithoutTitleHeadings(result, title)).toBe(result);
        },
      ),
      { numRuns: 300, seed: 20261232 },
    );
  });
});

describe('distinct Workshop entry keywords', () => {
  const nameArb = fc.oneof(fc.constantFrom('Gate', 'gate', ' Gate ', 'GATE', 'Moon Gate', '林'), fc.string({ maxLength: 4 }));
  const entryArb = fc.record({ title: nameArb, aliases: fc.array(nameArb, { maxLength: 3 }), keywords: fc.array(nameArb, { maxLength: 5 }) });

  it('keeps keywords in order, never one a name already says, and settles after one pass', () => {
    fc.assert(
      fc.property(entryArb, nameArb, (entry, alias) => {
        const kept = distinctWikiEntryKeywords(entry);
        expect(entry.keywords.filter((keyword) => kept.includes(keyword))).toEqual(kept);
        expect(distinctWikiEntryKeywords({ ...entry, keywords: kept })).toEqual(kept);
        expect(distinctWikiEntryKeywords({ ...entry, aliases: [...entry.aliases, ...kept] })).toEqual([]);
        // Another alias can only take keywords away.
        const narrowed = distinctWikiEntryKeywords({ ...entry, aliases: [...entry.aliases, alias] });
        expect(narrowed.every((keyword) => kept.includes(keyword))).toBe(true);
      }),
      { numRuns: 200, seed: 20261233 },
    );
  });
});

describe('Workshop entry image labels', () => {
  const themesArb = fc.array(
    fc.record({ theme: fc.oneof(fc.constantFrom('a', 'a 1', 'a 2', '1', '2', 'night', ''), fc.string({ maxLength: 3 })) }),
    { maxLength: 6 },
  );

  it('gives one label per image and an unrepeated theme its own name', () => {
    fc.assert(
      fc.property(themesArb, (images) => {
        const labels = wikiEntryImageLabels(images);
        expect(labels).toHaveLength(images.length);
        images.forEach(({ theme }, index) => {
          const repeated = images.filter((image) => image.theme === theme).length > 1;
          if (!repeated && images.length > 0) expect(labels[index]).toBe(theme);
        });
      }),
      { numRuns: 200, seed: 20261234 },
    );
  });

  // Counterexample: themes ['a', 'a', 'a 1'] label as ['a 1', 'a 2', 'a 1'],
  // because an authored theme can equal a generated "theme ordinal" label.
  // The function has no production caller yet; reported rather than fixed.
  it.fails('labels distinct images distinctly', () => {
    fc.assert(
      fc.property(themesArb, (images) => {
        const labels = wikiEntryImageLabels(images);
        expect(new Set(labels).size).toBe(labels.length);
      }),
      { numRuns: 200, seed: 20261235 },
    );
  });
});
