import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { termIndexCodec } from './term-index-codec';

const paddingArb = fc.constantFrom('', ' ', '\t', '\n ', '　');
const padded = (value: fc.Arbitrary<string>) => fc.tuple(paddingArb, value, paddingArb)
  .map(([before, text, after]) => `${before}${text}${after}`);
const wordArb = fc.oneof(fc.constantFrom('林雪', '道渊', '境界', 'Ab', '😀'), fc.string({ minLength: 1, maxLength: 5 }))
  .filter((word) => word.trim() !== '');

// Origins a writer may spell with case, default ports, trailing slashes or
// Unicode hosts; the decoder keeps only `URL#origin`.
const originArb = fc.constantFrom(
  'https://daoyuan.mayuworld.com',
  'https://CDN.Daoyuan.Mayuworld.com:443/',
  'http://localhost:8080',
  'http://127.0.0.1:80/',
  'https://例子.测试/',
);
// The same instant written as UTC, with an offset, or as an HTTP date.
const generatedAtArb = fc.tuple(
  fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) }),
  fc.constantFrom<'iso' | 'offset' | 'http'>('iso', 'offset', 'http'),
).map(([time, format]) => {
  if (format === 'iso') return new Date(time).toISOString();
  const seconds = Math.floor(time / 1_000) * 1_000;
  if (format === 'http') return new Date(seconds).toUTCString();
  return new Date(seconds + 8 * 3_600_000).toISOString().replace(/\.\d{3}Z$/u, '+08:00');
});

const recordArb = (id: string) => fc.record({
  id: padded(fc.constant(id)),
  kind: fc.constantFrom('character', 'lore'),
  title: padded(wordArb),
  terms: fc.array(padded(wordArb), { minLength: 1, maxLength: 4 }),
  summary: padded(fc.string({ maxLength: 8 })),
  href: padded(fc.constant(`https://daoyuan.mayuworld.com/v/${encodeURIComponent(id)}`)),
  embedHref: padded(fc.constant(`https://daoyuan.mayuworld.com/embed/v/${encodeURIComponent(id)}`)),
  imageThumb: fc.option(padded(fc.constant('https://cdn.daoyuan.mayuworld.com/t.webp')), { nil: undefined }),
  imageThumbSize: fc.option(fc.record({ width: fc.integer({ min: 1, max: 4_096 }), height: fc.integer({ min: 1, max: 4_096 }) }), { nil: undefined }),
  category: fc.option(padded(wordArb), { nil: undefined }),
  priority: fc.option(fc.double({ noNaN: true, noDefaultInfinity: true }), { nil: undefined }),
}, { requiredKeys: ['id', 'kind', 'title', 'terms', 'summary', 'href', 'embedHref'] });

const recordsArb = fc.uniqueArray(wordArb, { maxLength: 5 })
  .chain((ids) => fc.tuple(...ids.map((id) => recordArb(id.trim()))));

const indexArb = fc.record({
  sourceVersion: fc.constantFrom(...REGISTERED_VERSION_KEYS),
  generatedAt: generatedAtArb,
  canonicalOrigin: originArb,
  assetOrigin: originArb,
  appOrigin: originArb,
  records: recordsArb,
});

const reread = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;

describe('term index codec', () => {
  it('decodes its own decoded output to itself, after any writer spelling', () => {
    fc.assert(
      fc.property(indexArb, (index) => {
        // Persisted bytes are JSON, which writes -0 as 0; compare as JSON values.
        const decoded = reread(termIndexCodec.decode({ schemaVersion: 3, data: index }));
        expect(reread(termIndexCodec.decode(decoded))).toEqual(decoded);
        const { data } = termIndexCodec.decode(decoded);
        expect(reread(termIndexCodec.decodeJson(JSON.stringify(termIndexCodec.encode(data))))).toEqual(decoded);
      }),
      { numRuns: 200, seed: 20261216 },
    );
  });

  it('reads the same index from the flat v1 and v2 writers as from the v3 envelope', () => {
    fc.assert(
      fc.property(indexArb, (index) => {
        const { canonicalOrigin, assetOrigin, appOrigin, ...rest } = index;
        const current = termIndexCodec.decode({ schemaVersion: 3, data: index });
        expect(termIndexCodec.decode({ schemaVersion: 2, ...index })).toEqual(current);
        expect(termIndexCodec.decode({ schemaVersion: 1, canonicalOrigin, ...rest })).toEqual(termIndexCodec.decode({
          schemaVersion: 3,
          data: { ...rest, canonicalOrigin, assetOrigin: canonicalOrigin, appOrigin: canonicalOrigin },
        }));
        void assetOrigin;
        void appOrigin;
      }),
      { numRuns: 150, seed: 20261217 },
    );
  });
});
