import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { readRegistryResponseBytesWithinLimit } from './bounded-response';

async function flushMicrotasks() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  return Uint8Array.from(chunks.flatMap((chunk) => [...chunk]));
}

/** A declared length: the true one, another canonical decimal, or a value that is not one. */
const headerArb = (actual: number) => fc.oneof(
  fc.constant(null),
  fc.constant(String(actual)),
  fc.nat(96).map(String),
  fc.constantFrom('', 'abc', '-1', '1.5', ' 4', '04', '1e2', '9007199254740993'),
);

describe('bounded Registry response reads', () => {
  it('returns exactly the streamed bytes within the limit, and otherwise rejects and releases the body', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.option(fc.array(fc.uint8Array({ maxLength: 24 }), { maxLength: 6 }), { nil: null }),
        fc.integer({ min: 1, max: 64 }),
        fc.nat(),
        async (chunks, maximumBytes, headerSeed) => {
          const total = chunks === null ? 0 : chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
          const header = fc.sample(headerArb(total), { numRuns: 1, seed: headerSeed })[0]!;
          let cancelled = false;
          let next = 0;
          const body = chunks === null ? null : new ReadableStream<Uint8Array>({
            pull(controller) {
              if (next < chunks.length) controller.enqueue(chunks[next++]!.slice());
              else controller.close();
            },
            cancel() {
              cancelled = true;
            },
          });
          const response = new Response(body, header === null ? {} : { headers: { 'content-length': header } });

          // Headers trim surrounding whitespace, as a browser's do.
          const declared = response.headers.get('content-length');
          const outcome = await readRegistryResponseBytesWithinLimit(response, maximumBytes).then(
            (bytes) => ({ bytes }),
            (error: unknown) => ({ error }),
          );
          await flushMicrotasks();

          const canonicalHeader = declared === null || /^(?:0|[1-9][0-9]{0,14})$/u.test(declared);
          const withinDeclared = declared === null || !canonicalHeader || Number(declared) <= maximumBytes;
          const complete = declared === null || !canonicalHeader || total >= Number(declared);
          const accepted = canonicalHeader && withinDeclared && complete && total <= maximumBytes;
          if (accepted) {
            expect(outcome).toEqual({ bytes: chunks === null ? new Uint8Array() : concat(chunks) });
            return;
          }
          expect('error' in outcome).toBe(true);
          if (body !== null) {
            const drained = next === chunks!.length && !cancelled;
            // A body that was not read to its end is cancelled, never left pending.
            expect(cancelled || drained).toBe(true);
          }
        },
      ),
      { numRuns: 300, seed: 20261216 },
    );
  });
});
