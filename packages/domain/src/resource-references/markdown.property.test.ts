import { Buffer } from 'node:buffer';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ResourceReferenceRewriteError } from './contracts';
import { transformMarkdownResourceReferences } from './markdown';

const destinationArb = fc.constantFrom(
  './assets/a.webp',
  'assets/portrait.webp',
  '<assets/with space.webp>',
  'https://e.example/x.webp',
  '#section',
  '../up.webp',
  '道源.webp',
);
const textArb = fc.constantFrom('snow', '雪', 'a b', 'x');
const labelArb = fc.constantFrom('portrait', 'Portrait', 'p 1', '图');

// Small documents only: every construct that carries a destination (inline,
// reference, shared definition, autolink, GFM literal) next to constructs
// that only look like one (code, a missing definition).
const blockArb = fc.oneof(
  fc.tuple(textArb, destinationArb).map(([text, destination]) => `[${text}](${destination})`),
  fc.tuple(textArb, destinationArb).map(([text, destination]) => `![${text}](${destination} "title")`),
  fc.tuple(textArb, labelArb).map(([text, label]) => `[${text}][${label}] ![${text}][${label}]`),
  fc.tuple(labelArb, destinationArb).map(([label, destination]) => `[${label}]: ${destination}`),
  fc.constantFrom(
    '<https://auto.example/a.webp>',
    'visit www.example.com or a@example.com',
    '`[code](not/a/link.webp)`',
    '```\n![fenced](assets/a.webp)\n```',
    '> quoted ![q](assets/q.webp)',
    '- item [l](assets/l.webp)',
    '*动作* 这是一段文字。',
    '[undefined][nowhere]',
    '# Heading',
  ),
);
const documentArb = fc.tuple(
  fc.array(blockArb, { minLength: 1, maxLength: 6 }),
  fc.array(fc.constantFrom('\n', '\n\n'), { minLength: 6, maxLength: 6 }),
).map(([blocks, separators]) => blocks.map((block, index) => (
  index === 0 ? block : `${separators[index]!}${block}`
)).join(''));

// Replacements grow, shrink or keep the destination and include characters
// the serializer must escape or wrap.
const replacementArb = fc.option(
  fc.constantFrom(
    'https://public.example/a.webp',
    'b.webp',
    `https://public.example/${'x'.repeat(64)}`,
    'with space.webp',
    'paren(1).webp',
    'https://公开.example/图.webp',
    '',
  ),
  { nil: null, freq: 3 },
);

function sizeFailure(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('Markdown resource reference size limit', () => {
  it('admits an output that fits the limit exactly and rejects it one byte below', () => {
    fc.assert(
      fc.property(
        documentArb,
        fc.func(replacementArb),
        (source, choose) => {
          const transformDestination = (destination: string, kind: 'link' | 'image') => choose(destination, kind);
          const unbounded = transformMarkdownResourceReferences({ source, transformDestination });
          const bytes = Buffer.byteLength(unbounded.source);

          expect(transformMarkdownResourceReferences({ source, transformDestination, maxBytes: bytes }))
            .toEqual(unbounded);
          const failure = sizeFailure(() => transformMarkdownResourceReferences({
            source, transformDestination, maxBytes: bytes - 1,
          }));
          expect(failure).toBeInstanceOf(ResourceReferenceRewriteError);
          expect(failure).toMatchObject({ code: 'RESOURCE_SIZE_EXCEEDED' });
        },
      ),
      { numRuns: 120, seed: 20261217 },
    );
  });

  it('returns a document verbatim whenever no destination is replaced', () => {
    fc.assert(
      fc.property(documentArb, (source) => {
        expect(transformMarkdownResourceReferences({ source, transformDestination: () => null }))
          .toEqual({ source, changed: false });
      }),
      { numRuns: 60, seed: 20261218 },
    );
  });
});
