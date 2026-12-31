import * as Effect from 'effect/Effect';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { readInvocationFacts, runInvocation } from '@daoyuan/monitoring/invocation';
import { traceOperation } from '@daoyuan/monitoring/tracing';

type TraceRecord = { name: string; parent?: string; ended: boolean; failed: boolean };

// Native spans nest by async context. `mode` is the trace the invocation is in:
// sampled, not sampled, or one whose `enterSpan` fails after opening the span.
const traceState = vi.hoisted(() => ({
  spans: [] as TraceRecord[],
  mode: 'sampled' as 'sampled' | 'unsampled' | 'failing',
}));

vi.mock('cloudflare:workers', async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks');
  const active = new AsyncLocalStorage<TraceRecord>();
  return {
    env: { DAOYUAN_ENVIRONMENT: 'preview' },
    tracing: {
      enterSpan(name: string, callback: (span: {
        readonly isTraced: boolean;
        setStatus(status: { code: 'error' }): void;
        recordException(exception: unknown): void;
      }) => Promise<unknown>): Promise<unknown> {
        const parent = active.getStore()?.name;
        const record: TraceRecord = { name, ...(parent === undefined ? {} : { parent }), ended: false, failed: false };
        traceState.spans.push(record);
        const settled = active.run(record, () => callback({
          isTraced: traceState.mode !== 'unsampled',
          setStatus() { record.failed = true; },
          recordException() {},
        })).finally(() => { record.ended = true; });
        if (traceState.mode === 'failing') throw new Error('span export failed');
        return settled;
      },
    },
  };
});

afterEach(() => {
  traceState.spans = [];
  traceState.mode = 'sampled';
});

/** Work that waits, then starts its own trace span, inside the `registry_read` phase. */
const read = Effect.promise(() => Promise.resolve()).pipe(
  Effect.andThen(Effect.promise(() => traceOperation('registry.fetch_index', async () => 'index'))),
  withFailurePhase('registry_read'),
);

describe('the Cloudflare failure-phase span', () => {
  it('is the parent of the spans its work starts in a sampled trace', async () => {
    await expect(runPromise(read)).resolves.toBe('index');

    expect(traceState.spans).toEqual([
      { name: 'registry_read', ended: true, failed: false },
      { name: 'registry.fetch_index', parent: 'registry_read', ended: true, failed: false },
    ]);
  });

  it('ends at once and runs the work where it is when the invocation is not sampled', async () => {
    traceState.mode = 'unsampled';

    await expect(runPromise(read)).resolves.toBe('index');

    expect(traceState.spans).toEqual([
      { name: 'registry_read', ended: true, failed: false },
      { name: 'registry.fetch_index', ended: true, failed: false },
    ]);
  });

  it('ends its span, leaves the operation and still runs the work when enterSpan fails', async () => {
    traceState.mode = 'failing';

    // `traceOperation` would fail the same way, so this work starts no span of its own.
    const work = Effect.promise(() => Promise.resolve('index')).pipe(withFailurePhase('registry_read'));
    const after = await runInvocation({ trigger: 'rpc', operation: 'registry_step' }, async () => {
      await expect(runPromise(work)).resolves.toBe('index');
      return readInvocationFacts();
    });

    // The facts list no running operation once the phase has left.
    expect(after).not.toHaveProperty('activeOperations');
    expect(traceState.spans[0]).toMatchObject({ name: 'registry_read', ended: true });
  });
});
