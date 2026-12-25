import 'server-only';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { refusedIngressResponse, type IngressRateLimiter } from '@daoyuan/http/ingress-rate-limit';
import { SHARE_OG_IMAGE_PATH } from '@daoyuan/sharing/domain';

import { boundaryPathname } from './boundary-path';
import { admitIngress } from './ingress-rate-limit';

/** How the framework marks a Server Action call; the Wiki's only action creates a share. */
const SERVER_ACTION_HEADERS = ['x-rsc-action', 'next-action'] as const;

type ShareIngressBindings = {
  SHARE_IMAGE_RATE_LIMITER?: IngressRateLimiter;
  SHARE_CREATE_RATE_LIMITER?: IngressRateLimiter;
};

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
    const image = (method === 'GET' || method === 'HEAD')
      && boundaryPathname(request)?.replace(/\/$/u, '') === SHARE_OG_IMAGE_PATH;
    const create = method === 'POST' && SERVER_ACTION_HEADERS.some((name) => request.headers.has(name));
    if (!image && !create) return;

    const limiter = image ? bindings.SHARE_IMAGE_RATE_LIMITER : bindings.SHARE_CREATE_RATE_LIMITER;
    const admission = yield* admitIngress(request, image ? 'share_image' : 'share_create', limiter);
    if (admission.kind === 'admitted') return;
    return refusedIngressResponse(request, admission, image ? 10 : 60);
  }));
}
