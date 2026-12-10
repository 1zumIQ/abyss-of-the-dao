import { it as effectIt } from '@effect/vitest';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';
import { describe, expect, it, vi } from 'vitest';

import { readFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { runServerEffect, withFailurePhase } from '@daoyuan/monitoring/effect';
import { readFailureKind, readFailurePhase, readFailureStage } from '@daoyuan/monitoring/failure-phase';
import { readInvocationFacts, runInvocation } from '@daoyuan/monitoring/invocation';
import { traceOperation } from '@daoyuan/monitoring/tracing';

type RecordedSpan = { id: number; name: string; parent: number | undefined; ended: boolean; failed: boolean };

// A sampled trace whose active span follows the async context, as Cloudflare's
// `tracing.enterSpan` does: a span opened inside another is its child. It
// replaces the default provider, which Node resolves `#monitoring/tracing-provider` to.
const trace = vi.hoisted(() => ({ spans: [] as RecordedSpan[] }));
// oxlint-disable-next-line daoyuan-boundaries/path-imports -- The test replaces the private provider module behind the tracing entry, which no public entry exposes.
vi.mock('./tracing/vercel', async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks');
  const active = new AsyncLocalStorage<number>();
  const open = (name: string): RecordedSpan => {
    const span = { id: trace.spans.length + 1, name, parent: active.getStore(), ended: false, failed: false };
    trace.spans.push(span);
    return span;
  };
  const closer = (span: RecordedSpan) => ({
    end(failure?: Readonly<{ error: unknown }>) {
      span.failed = failure !== undefined;
      span.ended = true;
    },
  });
  return {
    async traceOperation<Result>(name: string, operation: () => Promise<Result>): Promise<Result> {
      const span = open(name);
      return active.run(span.id, async () => {
        try {
          return await operation();
        } catch (error) {
          span.failed = true;
          throw error;
        } finally {
          span.ended = true;
        }
      });
    },
    startOperationSpan: (name: string) => closer(open(name)),
    startActiveOperationSpan(name: string, start: () => void) {
      const span = open(name);
      active.run(span.id, start);
      return closer(span);
    },
  };
});

class LeaseExpired extends Data.TaggedError('LeaseExpired')<{ readonly reason: string }> {}

function span(name: string): RecordedSpan {
  const found = trace.spans.find((candidate) => candidate.name === name);
  expect(found, `span ${name}`).toBeDefined();
  return found!;
}

describe('withFailurePhase in a sampled trace', () => {
  it('makes the phase span the parent of the spans its work starts, across waits', async () => {
    trace.spans.length = 0;
    const work = Effect.promise(() => Promise.resolve()).pipe(
      Effect.andThen(Effect.yieldNow),
      Effect.andThen(Effect.promise(() => traceOperation('registry.fetch_index', async () => 'index'))),
      Effect.andThen(Effect.void.pipe(withFailurePhase('registry_index_read'))),
      withFailurePhase('registry_read'),
    );

    await runServerEffect(work.pipe(
      Effect.andThen(Effect.promise(() => traceOperation('registry.respond', async () => undefined))),
    ));

    const phase = span('registry_read');
    expect(phase).toMatchObject({ parent: undefined, ended: true, failed: false });
    expect(span('registry.fetch_index').parent).toBe(phase.id);
    expect(span('registry_index_read').parent).toBe(phase.id);
    // The caller's own work after the phase is not attributed to it.
    expect(span('registry.respond').parent).toBeUndefined();
  });

  it('records the same phase, stage, spans and kind on a failure, and marks the span failed', async () => {
    trace.spans.length = 0;
    const failure = new LeaseExpired({ reason: 'lease-expired' });
    const program = Effect.promise(() => Promise.resolve()).pipe(
      Effect.andThen(Effect.fail(failure)),
      withFailurePhase('registry_index_read'),
      withFailurePhase('registry_read'),
    );

    await expect(runServerEffect(program)).rejects.toBe(failure);

    expect(readFailurePhase(failure)).toEqual({ phase: 'registry_index_read', durationMs: 0 });
    expect(readFailureStage(failure)).toBe('registry_index_read');
    expect(readFailureSpans(failure)).toEqual(['registry_index_read', 'registry_read']);
    expect(readFailureKind(failure)).toBe('failure');
    expect(span('registry_index_read')).toMatchObject({ parent: span('registry_read').id, failed: true });
  });

  effectIt.effect('times the phase on the caller\'s clock', () => Effect.gen(function* () {
    const failure = new LeaseExpired({ reason: 'lease-expired' });
    const fiber = yield* Effect.forkChild(
      Effect.sleep('5 seconds').pipe(Effect.andThen(Effect.fail(failure)), withFailurePhase('registry_current_read')),
    );

    yield* TestClock.adjust('5 seconds');
    yield* Fiber.await(fiber);

    expect(readFailurePhase(failure)).toEqual({ phase: 'registry_current_read', durationMs: 5_000 });
  }));

  effectIt.effect('releases an interrupted phase\'s resources before the caller goes on', () => Effect.gen(function* () {
    const events: string[] = [];
    const held = Effect.acquireRelease(
      Effect.sync(() => events.push('acquired')),
      () => Effect.promise(() => Promise.resolve()).pipe(Effect.andThen(Effect.sync(() => events.push('released')))),
    ).pipe(Effect.andThen(Effect.never), Effect.scoped, withFailurePhase('registry_current_read'));
    const fiber = yield* Effect.forkChild(held.pipe(
      Effect.timeoutOrElse({ duration: '1 second', orElse: () => Effect.sync(() => events.push('timed out')) }),
      Effect.andThen(Effect.sync(() => events.push('caller done'))),
    ));

    yield* TestClock.adjust('1 second');
    yield* Fiber.join(fiber);

    expect(events).toEqual(['acquired', 'released', 'timed out', 'caller done']);
  }));

  it('lists the phase as the invocation operation while its work runs', async () => {
    const running = await runInvocation({ trigger: 'rpc', operation: 'publication_step' }, () => (
      runServerEffect(Effect.sync(() => readInvocationFacts().activeOperations).pipe(withFailurePhase('publication.build_artifact')))
    ));

    expect(running).toEqual(['publication.build_artifact']);
  });
});
