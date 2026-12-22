import 'server-only';

import * as Effect from 'effect/Effect';

import { WORKSHOP_DATABASE_COLUMNS_PATH } from '@daoyuan/content/workshop-identity';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

import { workshopRegistryHttpError } from '@/app/workshop/api/registry/_lib/http';
import { createWorkshopProviderCacheHeaders } from './cache-headers';

const artifactPath = /^\/workshop\/api\/registry\/packages\/[^/]+\/releases\/[^/]+\/artifact\/?$/u;

/** The anonymous reads that reach the database on every request. */
function isLimitedPath(pathname: string): boolean {
  return pathname === WORKSHOP_DATABASE_COLUMNS_PATH || artifactPath.test(pathname);
}

type ArtifactIngressBindings = {
  DAOYUAN_WORKSHOP_ZONE_ENABLED?: string;
  ARTIFACT_RATE_LIMITER?: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
};

function artifactIngressError(status: 429 | 503, head: boolean): Response {
  const limited = status === 429;
  const response = workshopRegistryHttpError(limited ? 'RATE_LIMITED' : 'SERVICE_UNAVAILABLE', {
    'Referrer-Policy': 'no-referrer',
    'Retry-After': limited ? '10' : '5',
  });
  return head ? new Response(null, response) : response;
}

export function checkArtifactIngress(
  request: Request,
  bindings: ArtifactIngressBindings,
): Promise<Response | undefined> {
  return runPromise(Effect.gen(function* () {
    const head = request.method === 'HEAD';
    if ((!head && request.method !== 'GET') || !isLimitedPath(new URL(request.url).pathname)) return;
    if (!isWorkshopZoneEnabled(bindings)) {
      return new Response(null, {
        status: 404,
        headers: {
          ...createWorkshopProviderCacheHeaders('no-store'),
          'Cache-Control': 'private, no-store',
          'X-Daoyuan-Zone': 'workshop',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      });
    }

    const limiter = bindings.ARTIFACT_RATE_LIMITER;
    if (!limiter) return artifactIngressError(503, head);
    const key = request.headers.get('CF-Connecting-IP') || 'unattributed';
    return yield* portStep(() => limiter.limit({ key })).pipe(Effect.match({
      onSuccess: (outcome) => (outcome.success ? undefined : artifactIngressError(429, head)),
      // A limiter that cannot answer closes the ingress for now.
      onFailure: () => artifactIngressError(503, head),
    }));
  }));
}
