import 'server-only';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const SHARE_IMAGE_PATH = '/api/og';
/** How the framework marks a Server Action call; the Wiki's only action creates a share. */
const SERVER_ACTION_HEADERS = ['x-rsc-action', 'next-action'] as const;

type RateLimiter = {
  limit(input: { key: string }): Promise<{ success: boolean }>;
};
type ShareIngressBindings = {
  SHARE_IMAGE_RATE_LIMITER?: RateLimiter;
  SHARE_CREATE_RATE_LIMITER?: RateLimiter;
};

function shareIngressError(status: 429 | 503, retryAfterSeconds: number, head: boolean): Response {
  return new Response(head ? null : status === 429 ? 'Too many requests' : 'Service is temporarily unavailable', {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      'Retry-After': String(retryAfterSeconds),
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
      && new URL(request.url).pathname.replace(/\/$/u, '') === SHARE_IMAGE_PATH;
    const create = method === 'POST' && SERVER_ACTION_HEADERS.some((name) => request.headers.has(name));
    if (!image && !create) return;

    const limiter = image ? bindings.SHARE_IMAGE_RATE_LIMITER : bindings.SHARE_CREATE_RATE_LIMITER;
    // The window of each policy, so a client retries when its bucket has reset.
    const retryAfterSeconds = image ? 10 : 60;
    if (!limiter) return shareIngressError(503, 60, head);
    // Cloudflare supplies this header at ingress. Requests without it (including
    // local requests) share a bucket instead of trusting a forwarded address.
    const key = request.headers.get('CF-Connecting-IP') || 'unattributed';
    const outcome = yield* Effect.result(portStep(() => limiter.limit({ key })));
    if (Result.isFailure(outcome)) return shareIngressError(503, 60, head);
    if (outcome.success.success) return;
    return shareIngressError(429, retryAfterSeconds, head);
  }));
}
