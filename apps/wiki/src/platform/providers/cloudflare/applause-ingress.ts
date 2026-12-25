import 'server-only';

import { APPLAUSE_API_PATHS, encodeApplauseErrorResponse } from '@daoyuan/applause/protocol';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { boundaryPathname } from './boundary-path';
import type { IngressRateLimiter } from '@daoyuan/http/ingress-rate-limit';
import { admitIngress } from './ingress-rate-limit';

const { write: writePath, ...reads } = APPLAUSE_API_PATHS;
const readPaths: ReadonlySet<string> = new Set(Object.values(reads));

type ApplauseIngressBindings = {
  APPLAUSE_WRITE_RATE_LIMITER?: IngressRateLimiter;
  APPLAUSE_READ_RATE_LIMITER?: IngressRateLimiter;
};

function applauseIngressError(status: 429 | 503, head: boolean): Response {
  const limited = status === 429;
  const retryAfterSeconds = limited ? 10 : 60;
  const body = encodeApplauseErrorResponse(limited ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE', retryAfterSeconds);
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
    const path = boundaryPathname(request)?.replace(/\/$/u, '') ?? '';
    const write = method === 'POST' && path === writePath;
    const head = method === 'HEAD';
    if (!write && !((method === 'GET' || head) && readPaths.has(path))) return;

    const limiter = write ? bindings.APPLAUSE_WRITE_RATE_LIMITER : bindings.APPLAUSE_READ_RATE_LIMITER;
    const admission = yield* admitIngress(request, write ? 'applause_write' : 'applause_read', limiter);
    if (admission.kind === 'admitted') return;
    // Like every Applause 503, the answer names no record: it may stand for several.
    return applauseIngressError(admission.kind === 'limited' ? 429 : 503, head);
  }));
}
