import { createHash } from 'node:crypto';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { wikiGenerationOperationId } from './generation-operation-id';
import { wikiBulkOperationId } from './server/wiki-queue';

/** RFC 9562 version 8 with the RFC variant. */
const UUID_V8 = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const uuidArb = fc.uuid();

describe('wikiGenerationOperationId', () => {
  it('derives a version 8 UUID whose other bits are the SHA-256 of the run and entry', () => {
    fc.assert(
      fc.property(uuidArb, uuidArb, (runId, entryId) => {
        const id = wikiGenerationOperationId(runId, entryId);
        expect(id).toMatch(UUID_V8);
        const digest = createHash('sha256').update(`wiki-generation:${runId}:${entryId}`).digest('hex').slice(0, 32);
        const bits = id.replaceAll('-', '');
        // Every nibble but the version and the variant's top bits comes from the digest.
        expect(bits.slice(0, 12) + bits.slice(13, 16) + bits.slice(17)).toBe(digest.slice(0, 12) + digest.slice(13, 16) + digest.slice(17));
        expect(Number.parseInt(bits[16]!, 16) & 0x3).toBe(Number.parseInt(digest[16]!, 16) & 0x3);
      }),
      { numRuns: 200, seed: 20261216 },
    );
  });

  it('keeps the IDs of stored revisions', () => {
    // Persisted: a retry looks the committed revision up by this ID.
    expect(wikiGenerationOperationId('run-1', 'entry-1')).toBe('234edb23-5408-82d5-9feb-fb325b31fc7f');
    expect(wikiBulkOperationId('operation-1', 'entry-1')).toBe('19060809-43f0-8369-866a-385c5136b4c4');
  });

  it('gives distinct run and entry pairs distinct IDs', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.tuple(uuidArb, uuidArb), { minLength: 2, maxLength: 40, selector: ([run, entry]) => `${run}/${entry}` }), (pairs) => {
        const ids = pairs.map(([runId, entryId]) => wikiGenerationOperationId(runId, entryId));
        expect(new Set(ids).size).toBe(pairs.length);
      }),
      { numRuns: 100, seed: 20261217 },
    );
  });
});
