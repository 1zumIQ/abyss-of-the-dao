import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { enrichWorkshopFailureContext } from '@daoyuan/workshop-observability/server/failure-phase';

import { workshopDownloadRankingRuntimeHandlers } from './download-ranking-runtime-handler';
import { artifactHttpHandlers } from './materialized-artifact-runtime-handler';

// Fail at the production runtime's first configuration boundary, before any IO.
vi.mock(import('@daoyuan/schema/workshop-runtime-environment'), async (importOriginal) => ({
  ...await importOriginal(),
  resolveWorkshopDeploymentEnvironment: () => {
    throw new Error('private bootstrap configuration');
  },
}));

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.unstubAllEnvs();
});

const cases = [
  {
    operation: 'initialize_private_artifact_download',
    method: 'GET',
    cacheControl: 'private, no-store',
    classification: 'configuration',
    invoke: (request: Request) => artifactHttpHandlers.GET(request, Promise.resolve({})),
  },
  {
    operation: 'initialize_private_artifact_download',
    method: 'HEAD',
    cacheControl: 'private, no-store',
    classification: 'configuration',
    invoke: (request: Request) => artifactHttpHandlers.HEAD(request, Promise.resolve({})),
  },
  {
    operation: 'initialize_download_rankings',
    method: 'GET',
    cacheControl: 'no-store',
    classification: 'unknown',
    invoke: (request: Request) => workshopDownloadRankingRuntimeHandlers.rankings(request),
  },
  {
    operation: 'initialize_package_download_count',
    method: 'GET',
    cacheControl: 'no-store',
    classification: 'unknown',
    invoke: (request: Request) => workshopDownloadRankingRuntimeHandlers.packageCount(request, Promise.resolve({})),
  },
  {
    operation: 'initialize_package_download_counts',
    method: 'GET',
    cacheControl: 'no-store',
    classification: 'unknown',
    invoke: (request: Request) => workshopDownloadRankingRuntimeHandlers.packageCounts(request),
  },
] as const;

describe('Registry HTTP bootstrap failure correlation', () => {
  it.each(cases)('$method $operation returns its single sanitized report identity', async ({
    operation, method, cacheControl, classification, invoke,
  }) => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    const events: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const event = createSanitizedWorkshopFailure(
        error, 'cloudflare-worker', enrichWorkshopFailureContext(error, context),
      );
      if (event) events.push(event);
      return event;
    });

    const response = await invoke(new Request('https://daoyuan.example/workshop/api/registry', { method }));

    expect(events).toHaveLength(1);
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(events[0]?.failureId);
    expect(events[0]).toMatchObject({ boundary: 'http', subsystem: 'registry', operation, method, httpStatus: 503 });
    expect(events[0]?.error).toMatchObject({
      phase: 'runtime_initialization', classification, durationMs: expect.any(Number),
    });
    expect(response.status).toBe(503);
    expect(response.body).toBeNull();
    expect(response.headers.get('cache-control')).toBe(cacheControl);
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('5');
    if (cacheControl === 'private, no-store') {
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }
    expect(JSON.stringify({ events, headers: [...response.headers] })).not.toContain('private bootstrap configuration');
  });
});
