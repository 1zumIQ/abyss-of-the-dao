import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { encodeDpopTokenExchangeError } from '@daoyuan/auth/contracts';
import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  openingDirectoryErrorCodeSchema,
  openingDirectoryHttpErrorCodec,
  type OpeningDirectoryErrorCode,
} from '@daoyuan/domain/opening/bridge';
import { FAILURE_ID_HEADER, LEGACY_WORKSHOP_FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';

import { fetchOpeningDirectory, OpeningDirectoryBridgeError } from './opening-directory-bridge';

type ErrorBody =
  | Readonly<{ kind: 'directory-error'; code: OpeningDirectoryErrorCode }>
  | Readonly<{ kind: 'consumer-exchange'; error: Parameters<typeof encodeDpopTokenExchangeError>[0]['error'] }>
  | Readonly<{ kind: 'text'; text: string }>
  | Readonly<{ kind: 'bytes'; bytes: Uint8Array }>
  | Readonly<{ kind: 'none' }>;

const bodyArb: fc.Arbitrary<ErrorBody> = fc.oneof(
  fc.record({ kind: fc.constant('directory-error' as const), code: fc.constantFrom(...openingDirectoryErrorCodeSchema.options) }),
  fc.record({
    kind: fc.constant('consumer-exchange' as const),
    error: fc.constantFrom(
      'invalid-request', 'invalid-dpop-proof', 'reauth-required', 'consumer-not-authorized', 'rate-limited',
      'service-unavailable',
    ),
  }),
  fc.record({
    kind: fc.constant('text' as const),
    text: fc.oneof(
      fc.string({ maxLength: 80 }),
      fc.constantFrom('<html><body>403 Forbidden</body></html>', '{"error":"forbidden"}', '{"code":"forbidden"}', ''),
    ),
  }),
  fc.record({ kind: fc.constant('bytes' as const), bytes: fc.uint8Array({ maxLength: 40 }) }),
  fc.constant({ kind: 'none' } as const),
);

const statusArb = fc.oneof(
  fc.constantFrom(400, 401, 403, 404, 409, 429, 500, 502, 503),
  fc.integer({ min: 400, max: 599 }),
);

function bodyOf(body: ErrorBody): BodyInit | null {
  switch (body.kind) {
    case 'directory-error': return JSON.stringify(openingDirectoryHttpErrorCodec.encode({ code: body.code }));
    case 'consumer-exchange': return JSON.stringify(encodeDpopTokenExchangeError({ error: body.error }));
    case 'text': return body.text;
    case 'bytes': return body.bytes.slice();
    case 'none': return null;
  }
}

describe('opening directory read failures', () => {
  it('asks for another account only for a structured denial, never for a bare 403', async () => {
    await fc.assert(
      fc.asyncProperty(statusArb, bodyArb, async (status, body) => {
        const fetcher = (async () => new Response(bodyOf(body), { status })) as typeof fetch;
        const failure = await fetchOpeningDirectory(new AbortController().signal, fetcher).then(
          () => null,
          (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(OpeningDirectoryBridgeError);
        const { code, evidence } = failure as OpeningDirectoryBridgeError;
        expect(evidence).toMatchObject({ reason: 'http-status', httpStatus: status });

        const statusCode: OpeningDirectoryErrorCode = status === 401 ? 'unauthenticated'
          : status === 409 ? 'incompatible' : 'unavailable';
        const expected = body.kind === 'directory-error'
          ? body.code
          : body.kind === 'consumer-exchange' && body.error === 'consumer-not-authorized' && status === 403
            ? 'forbidden'
            : statusCode;
        expect(code).toBe(expected);
      }),
      { numRuns: 300, seed: 20261215 },
    );
  });
});

const retryAfterArb = fc.option(fc.oneof(
  fc.nat({ max: 200_000 }).map(String),
  fc.constantFrom('', '0', '86400', '86401', '99999', '100000', '-1', '1.5', ' 5', 'Wed, 21 Oct 2026 07:28:00 GMT'),
), { nil: undefined });
const failureIdArb = fc.option(fc.oneof(
  fc.uuid(),
  fc.constantFrom('00000000-0000-4000-8000-000000000000', 'not-a-uuid', '', '01890D57-02D8-7CC1-98A1-123456789A01'),
), { nil: undefined });

describe('opening directory failure evidence', () => {
  it('forwards only evidence the parent page keeps whole, whatever headers the failed response carries', async () => {
    await fc.assert(
      fc.asyncProperty(
        statusArb, retryAfterArb, failureIdArb, fc.boolean(),
        async (status, retryAfter, failureId, legacyHeader) => {
          const headers = new Headers();
          if (retryAfter !== undefined) headers.set('retry-after', retryAfter);
          if (failureId !== undefined) headers.set(legacyHeader ? LEGACY_WORKSHOP_FAILURE_ID_HEADER : FAILURE_ID_HEADER, failureId);
          const fetcher = (async () => new Response(null, { status, headers })) as typeof fetch;
          const failure = await fetchOpeningDirectory(new AbortController().signal, fetcher).then(() => null, (error: unknown) => error);
          expect(failure).toBeInstanceOf(OpeningDirectoryBridgeError);
          const { code, evidence } = failure as OpeningDirectoryBridgeError;

          const correlation = { nonce: '01890d57-02d8-4cc1-98a1-123456789a01', requestId: '01890d57-02d8-4cc1-98a1-123456789a02' };
          const parsed = openingDirectoryBridgeMessageSchemaV1.parse(JSON.parse(JSON.stringify(
            encodeOpeningDirectoryBridgeMessage({ type: 'error', ...correlation, code, ...evidence }),
          )));
          // The parent's reader drops an unrecognized value silently; every fact the bridge sends must survive it.
          expect(parsed.data).toEqual({ type: 'error', ...correlation, code, ...evidence });
          if (evidence.retryAfterSeconds !== undefined) expect(Number(retryAfter)).toBeGreaterThanOrEqual(evidence.retryAfterSeconds);
          if (evidence.failureId !== undefined) expect(evidence.failureId).toBe(failureId);
        },
      ),
      { numRuns: 300, seed: 20261225 },
    );
  });
});
