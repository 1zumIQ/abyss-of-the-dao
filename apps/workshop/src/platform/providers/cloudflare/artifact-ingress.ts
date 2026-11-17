import 'server-only';

import { workshopRegistryHttpError } from '@/app/workshop/api/registry/_lib/http';
import { createWorkshopProviderCacheHeaders } from './cache-headers';

const artifactPath = /^\/workshop\/api\/registry\/packages\/[^/]+\/releases\/[^/]+\/artifact\/?$/u;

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

export async function checkArtifactIngress(
  request: Request,
  bindings: ArtifactIngressBindings,
): Promise<Response | undefined> {
  const head = request.method === 'HEAD';
  if ((!head && request.method !== 'GET') || !artifactPath.test(new URL(request.url).pathname)) return;
  if (bindings.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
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
  try {
    if ((await limiter.limit({ key })).success) return;
  } catch {
    return artifactIngressError(503, head);
  }
  return artifactIngressError(429, head);
}
