import 'server-only';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { SHARE_OG_IMAGE_PATH } from '@daoyuan/sharing/domain';

import { boundaryPathname } from './boundary-path';
import { admitIngress, type IngressRateLimiter } from './ingress-rate-limit';

/** How the framework marks a Server Action call; the Wiki's only action creates a share. */
const SERVER_ACTION_HEADERS = ['x-rsc-action', 'next-action'] as const;

type ShareIngressBindings = {
  SHARE_IMAGE_RATE_LIMITER?: IngressRateLimiter;
  SHARE_CREATE_RATE_LIMITER?: IngressRateLimiter;
};

function shareIngressError(
  status: 429 | 503,
  retryAfterSeconds: number,
  head: boolean,
  failureId?: string,
): Response {
  return new Response(head ? null : status === 429 ? 'Too many requests' : 'Service is temporarily unavailable', {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Retry-After': String(retryAfterSeconds),
      ...(failureId === undefined ? {} : { [FAILURE_ID_HEADER]: failureId }),
    },
  });
}

/**
 * Meters the two anonymous share entry points before the framework: the image
 * render and the action that stores a share. Nothing else is matched.
 */
export function checkShareIngress(
  request: Request,
  bindings: ShareIngressBindings,
): Promise<Response | undefined> {
  return runPromise(Effect.gen(function* () {
    const { method } = request;
    const head = method === 'HEAD';
    const image = (method === 'GET' || head)
      && boundaryPathname(request)?.replace(/\/$/u, '') === SHARE_OG_IMAGE_PATH;
    const create = method === 'POST' && SERVER_ACTION_HEADERS.some((name) => request.headers.has(name));
    if (!image && !create) return;

    const limiter = image ? bindings.SHARE_IMAGE_RATE_LIMITER : bindings.SHARE_CREATE_RATE_LIMITER;
    // The window of each policy, so a client retries when its bucket has reset.
    const retryAfterSeconds = image ? 10 : 60;
    const admission = yield* admitIngress(request, image ? 'share_image' : 'share_create', limiter);
    if (admission.kind === 'admitted') return;
    return admission.kind === 'limited'
      ? shareIngressError(429, retryAfterSeconds, head)
      : shareIngressError(503, 60, head, admission.failureId);
  }));
}
