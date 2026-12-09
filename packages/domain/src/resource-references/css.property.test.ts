import { Buffer } from 'node:buffer';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ResourceReferenceRewriteError } from './contracts';
import { transformCssResourceReferences } from './css';

const destinationArb = fc.constantFrom('./snow.webp', 'assets/a.webp', 'https://e.example/x.webp', '道源.webp');
const urlArb = fc.tuple(destinationArb, fc.constantFrom('url(%)', 'url("%")', "URL('%')", 'src("%")'))
  .map(([destination, shape]) => shape.replace('%', destination));

// Each rule shape carries destinations where the transformer reads them:
// declarations, image sets, at-rule parameters and custom properties, plus
// @import, whose parameters stay untouched, and a comment that only mentions url().
const ruleArb = fc.oneof(
  urlArb.map((url) => `.hero { background: ${url} center / cover; }`),
  fc.tuple(urlArb, urlArb).map(([first, second]) => `.a{mask-image:${first};border-image-source:${second}}`),
  fc.tuple(destinationArb, destinationArb).map(([first, second]) => (
    `.set { background-image: image-set("${first}" 1x, "${second}" 2x); }`
  )),
  urlArb.map((url) => `@namespace svg ${url};`),
  urlArb.map((url) => `@supports (background-image: ${url}) { .s { color: white; } }`),
  urlArb.map((url) => `:root { --hero: ${url}; }`),
  urlArb.map((url) => `@import ${url};`),
  fc.constant('/* url(./not-a-reference.webp) */ .plain { color: #123; }'),
);
const sourceArb = fc.array(ruleArb, { minLength: 1, maxLength: 5 }).map((rules) => rules.join('\n'));

const replacementArb = fc.option(
  fc.constantFrom(
    'https://public.example/a.webp',
    'b.webp',
    `https://public.example/${'x'.repeat(64)}`,
    'https://公开.example/图.webp',
  ),
  { nil: null, freq: 3 },
);

function failureOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('CSS resource reference size limit', () => {
  it('admits an output that fits the limit exactly and rejects it one byte below', () => {
    fc.assert(
      fc.property(sourceArb, fc.func(replacementArb), (source, choose) => {
        const transformDestination = (destination: string) => choose(destination);
        const unbounded = transformCssResourceReferences({ source, transformDestination });
        const bytes = Buffer.byteLength(unbounded.source);

        expect(transformCssResourceReferences({ source, transformDestination, maxBytes: bytes }))
          .toEqual(unbounded);
        const failure = failureOf(() => transformCssResourceReferences({
          source, transformDestination, maxBytes: bytes - 1,
        }));
        expect(failure).toBeInstanceOf(ResourceReferenceRewriteError);
        expect(failure).toMatchObject({ code: 'RESOURCE_SIZE_EXCEEDED' });
      }),
      { numRuns: 150, seed: 20261219 },
    );
  });

  it('returns a stylesheet verbatim whenever no destination is replaced', () => {
    fc.assert(
      fc.property(sourceArb, (source) => {
        expect(transformCssResourceReferences({ source, transformDestination: () => null }))
          .toEqual({ source, changed: false });
      }),
      { numRuns: 80, seed: 20261220 },
    );
  });
});
