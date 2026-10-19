import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { reportWorkshopFailure } from '@/platform/observability/server';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { readWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';
import { traceOperation } from '@daoyuan/monitoring/tracing';
import { registerWorkshopObservability } from './observability-server';

type TraceRecord = { name: string; ended: boolean; status?: { code: 'error' } };
const traceState = vi.hoisted(() => ({ spans: [] as TraceRecord[] }));

vi.mock('cloudflare:workers', () => ({
  env: { DAOYUAN_ENVIRONMENT: 'preview' },
  tracing: {
    enterSpan(name: string, callback: (span: {
      setStatus(status: { code: 'error' }): void;
    }) => Promise<unknown>): Promise<unknown> {
      const span: TraceRecord = { name, ended: false };
      traceState.spans.push(span);
      return callback({ setStatus(status) { span.status = status; } })
        .finally(() => { span.ended = true; });
    },
  },
}));

beforeAll(() => registerWorkshopObservability());
beforeEach(() => { traceState.spans = []; });
afterEach(() => vi.restoreAllMocks());

describe('Cloudflare operation spans', () => {
  it.each([false, true])('waits for asynchronous work without logging or classifying it (failure: %s)', async (fail) => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warningLog = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let finish!: () => void;
    const work = new Promise<void>(resolve => { finish = resolve; });
    const error = new Error('owned by the caller');
    const result = traceOperation('publication.build_artifact', async () => {
      await work;
      if (fail) throw error;
      return 42;
    });

    expect(traceState.spans).toEqual([{ name: 'publication.build_artifact', ended: false }]);
    finish();
    if (fail) {
      await expect(result).rejects.toBe(error);
      expect(readWorkshopFailurePhase(error)).not.toHaveProperty('phase');
    } else await expect(result).resolves.toBe(42);
    expect(traceState.spans).toEqual([{
      name: 'publication.build_artifact', ended: true,
      ...(fail ? { status: { code: 'error' } } : {}),
    }]);
    expect(errorLog).not.toHaveBeenCalled();
    expect(warningLog).not.toHaveBeenCalled();
  });

  it('marks failed operations and preserves one safe owner log without creating a logging span', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('raw provider payload'), { code: 'ECONNRESET' });
    await expect(runFailurePhase('registry_read', () => (
      runFailurePhase('registry_current_read', async () => { throw error; })
    ))).rejects.toBe(error);
    reportWorkshopFailure(error, {
      boundary: 'http', subsystem: 'registry', operation: 'get_package_counts',
    });

    expect(traceState.spans).toEqual([
      { name: 'registry_read', ended: true, status: { code: 'error' } },
      { name: 'registry_current_read', ended: true, status: { code: 'error' } },
    ]);
    expect(output).toHaveBeenCalledTimes(1);
    expect(JSON.parse(output.mock.calls[0]![0])).toMatchObject({
      operation: 'get_package_counts',
      error: { phase: 'registry_current_read', code: 'ECONNRESET', durationMs: expect.any(Number) },
    });
    expect(JSON.stringify([traceState.spans, output.mock.calls])).not.toContain('raw provider payload');
  });
});
