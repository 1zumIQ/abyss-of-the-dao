import 'server-only';

import {
  APPLAUSE_SCHEMA_VERSION,
  encodeApplauseErrorResponse,
} from '@daoyuan/applause/protocol';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const applausePath = '/api/v1/characters/applause';
const readPaths = new Set([
  `${applausePath}/quota`,
  `${applausePath}/rankings`,
  `${applausePath}/rankings/weekly`,
]);

type RateLimiter = {
  limit(input: { key: string }): Promise<{ success: boolean }>;
};
type ApplauseIngressBindings = {
  APPLAUSE_WRITE_RATE_LIMITER?: RateLimiter;
  APPLAUSE_READ_RATE_LIMITER?: RateLimiter;
};

function applauseIngressError(status: 429 | 503, head: boolean): Response {
  const limited = status === 429;
  const retryAfterSeconds = limited ? 10 : 60;
  const body = encodeApplauseErrorResponse({
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    error: {
      code: limited ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE',
      message: limited ? 'Too many requests' : 'Service is temporarily unavailable',
      retryAfterSeconds,
    },
  });
  return new Response(head ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Retry-After': String(retryAfterSeconds),
    },
  });
}

export function checkApplauseIngress(
  request: Request,
  bindings: ApplauseIngressBindings,
): Promise<Response | undefined> {
  return runPromise(Effect.gen(function* () {
    const { method } = request;
    const path = new URL(request.url).pathname.replace(/\/$/u, '');
    const write = method === 'POST' && path === applausePath;
    const head = method === 'HEAD';
    if (!write && !((method === 'GET' || head) && readPaths.has(path))) return;

    const limiter = write ? bindings.APPLAUSE_WRITE_RATE_LIMITER : bindings.APPLAUSE_READ_RATE_LIMITER;
    if (!limiter) return applauseIngressError(503, head);
    // Cloudflare supplies this header at ingress. Requests without it (including
    // local requests) share a bucket instead of trusting a forwarded address.
    const key = request.headers.get('CF-Connecting-IP') || 'unattributed';
    const outcome = yield* Effect.result(portStep(() => limiter.limit({ key })));
    if (Result.isFailure(outcome)) return applauseIngressError(503, head);
    if (outcome.success.success) return;
    return applauseIngressError(429, head);
  }));
}
