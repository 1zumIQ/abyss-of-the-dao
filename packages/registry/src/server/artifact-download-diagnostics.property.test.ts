import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ArtifactDownloadStepError } from './artifact-download-diagnostics';

/** The owners' read deadline codes, as the Redis, Registry object and Blob readers raise them. */
const DEADLINE_CODES = [
  'WORKSHOP_ARTIFACT_REDIS_TIMEOUT',
  'WORKSHOP_REGISTRY_OBJECT_TIMEOUT',
  'WORKSHOP_BLOB_OPERATION_TIMEOUT',
  'WORKSHOP_BLOB_BODY_TIMEOUT',
] as const;

type Link =
  | Readonly<{ kind: 'error'; name: string; code: string | undefined; codeAsGetter: boolean }>
  | Readonly<{ kind: 'zod' }>
  | Readonly<{ kind: 'hostile' }>;

const linkArb: fc.Arbitrary<Link> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('error' as const),
      name: fc.constantFrom('Error', 'TimeoutError', 'TypeError', 'AbortError'),
      code: fc.option(
        fc.constantFrom(...DEADLINE_CODES, 'ECONNRESET', 'WORKSHOP_REGISTRY_OBJECT_STATUS', 'workshop_blob_body_timeout'),
        { nil: undefined },
      ),
      codeAsGetter: fc.boolean(),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'zod' } as const) },
  { weight: 1, arbitrary: fc.constant({ kind: 'hostile' } as const) },
);

function build(link: Link, cause: unknown): object {
  switch (link.kind) {
    case 'zod': return new z.ZodError([]);
    case 'hostile': return new Proxy(new Error('hostile'), {
      getOwnPropertyDescriptor() {
        throw new Error('A hostile proxy throws on inspection');
      },
    });
    case 'error': {
      const error = Object.assign(new Error('step failed', cause === undefined ? undefined : { cause }), { name: link.name });
      if (link.code === undefined) return error;
      // An accessor is not a recorded code: classification never runs foreign getters.
      return link.codeAsGetter
        ? Object.defineProperty(error, 'code', { get: () => link.code })
        : Object.assign(error, { code: link.code });
    }
  }
}

describe('artifact download step classification', () => {
  it('classifies a step as timed out exactly when its cause chain, up to any unreadable link, carries an owned deadline', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('limiter', 'file-check', 'signing', 'counting'),
        fc.array(linkArb, { minLength: 1, maxLength: 4 }),
        (phase, links) => {
          let cause: unknown;
          for (const link of [...links].reverse()) cause = build(link, cause);
          const error = new ArtifactDownloadStepError(phase, 12, cause);

          // A Zod error ends the chain; a hostile link ends it before itself.
          const end = links.findIndex(({ kind }) => kind !== 'error');
          const readable = end === -1 ? links : links.slice(0, links[end]!.kind === 'zod' ? end + 1 : end);
          const timedOut = readable.some((link) => link.kind === 'error' && (
            (link.code !== undefined && !link.codeAsGetter && (DEADLINE_CODES as readonly string[]).includes(link.code))
            || ((phase === 'limiter' || phase === 'counting') && link.name === 'TimeoutError')
          ));
          const expected = timedOut ? 'timeout' : links[0]!.kind === 'zod' ? 'invalid-data' : 'operation-failed';
          expect(error.projection).toEqual({
            kind: 'ArtifactDownloadStepError', phase, classification: expected, durationMs: 12,
          });
        },
      ),
      { numRuns: 300, seed: 20261218 },
    );
  });
});
