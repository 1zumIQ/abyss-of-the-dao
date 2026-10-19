import { afterEach, describe, expect, it, vi } from 'vitest';

import { sanitizedWorkshopFailureSchema } from '@/platform/observability';
import { reportWorkshopFailure } from '@/platform/observability/server';
import { registerWorkshopObservability } from './observability-server';

type TraceRecord = { name: string; attributes: Record<string, string | number | boolean> };
const traceState = vi.hoisted(() => ({ active: undefined as TraceRecord | undefined }));

vi.mock('cloudflare:workers', () => ({
  env: { DAOYUAN_ENVIRONMENT: 'preview' },
  tracing: {
    enterSpan<T>(name: string, callback: (span: {
      setAttributes(values: Record<string, string | number | boolean | undefined>): void;
    }) => T): T {
      const previous = traceState.active;
      const current: TraceRecord = { name, attributes: {} };
      traceState.active = current;
      try {
        return callback({
          setAttributes(values) {
            // Match the platform: undefined is a no-op, not attribute removal.
            for (const [key, value] of Object.entries(values)) {
              if (value !== undefined) current.attributes[key] = value;
            }
          },
        });
      } finally {
        traceState.active = previous;
      }
    },
  },
}));

afterEach(() => vi.restoreAllMocks());

describe('Cloudflare failure trace context', () => {
  it('writes each unchanged diagnostic log inside its own span without stale optional fields', () => {
    const logs: { failure: unknown; span: TraceRecord | undefined }[] = [];
    const capture = (serialized: string) => {
      logs.push({ failure: JSON.parse(serialized), span: traceState.active });
    };
    vi.spyOn(console, 'error').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    registerWorkshopObservability();

    reportWorkshopFailure(new Error('raw provider payload'), {
      boundary: 'http', subsystem: 'registry', operation: 'get_package_counts',
      actionId: 'action_first', requestId: 'request_first',
      method: 'GET', routeType: 'route', httpStatus: 503, httpCode: 'SERVICE_UNAVAILABLE', retryable: false,
      errorProjection: { kind: 'RegistryFailure', code: 'UPSTREAM_UNAVAILABLE',
        phase: 'registry_current_read', classification: 'provider_response', durationMs: 0, providerStatus: 504 },
    });
    reportWorkshopFailure(new Error('another raw payload'), {
      level: 'warning', boundary: 'maintenance', subsystem: 'assets', operation: 'cleanup_asset',
    });

    expect(logs).toHaveLength(2);
    const first = sanitizedWorkshopFailureSchema.parse(logs[0]?.failure);
    const second = sanitizedWorkshopFailureSchema.parse(logs[1]?.failure);
    expect(logs[0]?.span).toMatchObject({
      name: 'workshop.failure: registry.get_package_counts',
      attributes: {
        'workshop.failure_id': first.failureId,
        'workshop.failure.summary': 'Workshop registry.get_package_counts: UPSTREAM_UNAVAILABLE',
        'workshop.action_id': 'action_first', 'workshop.request_id': 'request_first',
        'workshop.environment': 'preview', 'workshop.failure.http_status': 503,
        'workshop.failure.duration_ms': 0, 'workshop.failure.retryable': false,
      },
    });
    expect(logs[1]?.span?.attributes).toMatchObject({
      'workshop.failure_id': second.failureId, 'workshop.failure.level': 'warning',
      'workshop.operation': 'cleanup_asset',
    });
    for (const key of ['workshop.action_id', 'workshop.request_id', 'workshop.failure.phase',
      'workshop.failure.http_status', 'workshop.failure.duration_ms', 'workshop.failure.provider_status']) {
      expect(logs[1]?.span?.attributes).not.toHaveProperty(key);
    }
    expect(JSON.stringify(logs)).not.toContain('raw');
  });
});
