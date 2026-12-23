import { it as effectIt } from '@effect/vitest';
import * as Data from 'effect/Data';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readFailureKind, readFailureSpans } from '@daoyuan/effect-kit/failure-run';
import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { readFailurePhase, readFailureStage } from '@daoyuan/monitoring/failure-phase';
import { readInvocationFacts, runInvocation } from '@daoyuan/monitoring/invocation';
import { traceOperation } from '@daoyuan/monitoring/tracing';

type RecordedSpan = { id: number; name: string; parent: number | undefined; ended: boolean; failed: boolean; attributes?: object };

// A sampled trace whose active span follows the async context, as Cloudflare's
// `tracing.enterSpan` does: a span opened inside another is its child. It
// replaces the default provider, which Node resolves `#monitoring/tracing-provider` to.
const trace = vi.hoisted(() => ({ spans: [] as RecordedSpan[], sampled: true }));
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
    end(failure?: Readonly<{ error: unknown }>, attributes?: object) {
      span.failed = failure !== undefined;
      span.attributes = attributes;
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
    startActiveOperationSpan(name: string) {
      const span = open(name);
      if (!trace.sampled) return closer(span);
      return { ...closer(span), enter: <X>(work: () => X): X => active.run(span.id, work) };
    },
  };
});

class LeaseExpired extends Data.TaggedError('LeaseExpired')<{ readonly reason: string }> {}

afterEach(() => {
  trace.spans.length = 0;
  trace.sampled = true;
});

function span(name: string): RecordedSpan {
  const found = trace.spans.find((candidate) => candidate.name === name);
  expect(found, `span ${name}`).toBeDefined();
  return found!;
}

describe('withFailurePhase in a sampled trace', () => {
  it('makes the phase span the parent of the spans its work starts, across waits', async () => {
    const work = Effect.promise(() => Promise.resolve()).pipe(
      Effect.andThen(Effect.yieldNow),
      Effect.andThen(Effect.promise(() => traceOperation('registry.fetch_index', async () => 'index'))),
      Effect.andThen(Effect.void.pipe(withFailurePhase('registry_index_read'))),
      withFailurePhase('registry_read'),
    );

    await runPromise(work.pipe(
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
    const failure = new LeaseExpired({ reason: 'lease-expired' });
    const program = Effect.promise(() => Promise.resolve()).pipe(
      Effect.andThen(Effect.fail(failure)),
      withFailurePhase('registry_index_read'),
      withFailurePhase('registry_read'),
    );

    await expect(runPromise(program)).rejects.toBe(failure);

    expect(readFailurePhase(failure)).toMatchObject({ phase: 'registry_index_read' });
    expect(readFailureStage(failure)).toBe('registry_index_read');
    expect(readFailureSpans(failure)).toEqual(['registry_index_read', 'registry_read']);
    expect(readFailureKind(failure)).toBe('failure');
    expect(span('registry_index_read')).toMatchObject({ parent: span('registry_read').id, failed: true });
  });

  it('keeps what the work states about a rejection it settles, on the phase span alone', async () => {
    await runPromise(Effect.annotateCurrentSpan('daoyuan.reason', 'proof-replayed').pipe(
      withFailurePhase('dpop_request_authentication'),
      withFailurePhase('registry_read'),
    ));

    expect(span('dpop_request_authentication')).toMatchObject({
      failed: false, attributes: { 'daoyuan.reason': 'proof-replayed' },
    });
    expect(span('registry_read').attributes).toBeUndefined();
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

  // Sampled and unsampled runs differ only in where spans nest.
  it.each([true, false])('keeps a finalizer defect of a phase its caller interrupts (sampled: %s)', async (sampled) => {
    trace.sampled = sampled;
    const boom = new RangeError('release failed');
    const controller = new AbortController();
    const phase = Effect.acquireRelease(Effect.void, () => Effect.die(boom)).pipe(
      Effect.andThen(Effect.sync(() => { controller.abort(); })),
      Effect.andThen(Effect.never),
      Effect.scoped,
      withFailurePhase('registry_read'),
    );

    await expect(runPromise(phase, { signal: controller.signal })).rejects.toBe(boom);
    expect(readFailureKind(boom)).toBe('defect');
    if (sampled) expect(span('registry_read')).toMatchObject({ ended: true, failed: true });
  });

  it.each([true, false])('leaves a fiber the phase forked and returned running after it (sampled: %s)', async (sampled) => {
    trace.sampled = sampled;
    const program = Effect.gen(function* () {
      const release = yield* Deferred.make<string>();
      const fiber = yield* Effect.forkChild(Deferred.await(release)).pipe(withFailurePhase('registry_read'));
      yield* Deferred.succeed(release, 'released');
      return yield* Fiber.join(fiber);
    });

    await expect(runPromise(program)).resolves.toBe('released');
  });

  it('lists the phase as the invocation operation while its work runs', async () => {
    const running = await runInvocation({ trigger: 'rpc', operation: 'publication_step' }, () => (
      runPromise(Effect.sync(() => readInvocationFacts().activeOperations).pipe(withFailurePhase('publication.build_artifact')))
    ));

    expect(running).toEqual(['publication.build_artifact']);
  });
});
