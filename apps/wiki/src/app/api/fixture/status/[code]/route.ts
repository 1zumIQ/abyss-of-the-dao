import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Exact path-segment allowlist only — rejects "403junk", "503.9", etc. */
const FIXTURE_HARD_STATUS_CODES = new Map<string, number>([
  ['403', 403],
  ['503', 503],
]);
const FIXTURE_RESPONSE_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'self'; sandbox",
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} as const;

type FixtureStatusParams = {
  code: string;
};

/**
 * Deliberately public, no-store automation endpoints for raw HTTP failures.
 * The fixed status allowlist keeps the surface deterministic, while CSP and
 * robot headers constrain it to the same-origin fixture rather than treating
 * it as a general-purpose production API.
 */
export function GET(
  _request: Request,
  { params }: { params: Promise<FixtureStatusParams> },
) {
  return runPromise(Effect.gen(function* () {
    const { code: rawCode } = yield* portStep(() => params);
    const status = FIXTURE_HARD_STATUS_CODES.get(rawCode);

    if (status === undefined) {
      return fixtureStatusResponse('Unknown fixture status code.', 404);
    }

    return fixtureStatusResponse(`Fixture hard failure ${status}.`, status);
  }));
}

function fixtureStatusResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: FIXTURE_RESPONSE_HEADERS,
  });
}
