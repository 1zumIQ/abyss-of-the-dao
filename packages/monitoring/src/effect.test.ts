import { it as effectIt } from '@effect/vitest';
import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';
import { describe, expect, it } from 'vitest';

import { readFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import {
  effectFailureReport,
  runInvocationEffect,
  runServerEffect,
  withFailurePhase,
  WorkerBackground,
  type EffectFailureReport,
} from '@daoyuan/monitoring/effect';
import {
  readFailureKind,
  readFailurePhase,
  readFailureStage,
  readRuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import { readInvocationFacts, runInvocation } from '@daoyuan/monitoring/invocation';

class LeaseExpired extends Data.TaggedError('LeaseExpired')<{ readonly reason: string; readonly cause?: unknown }> {}

describe('effectFailureReport', () => {
  it('reports the declared failure first and keeps the run\'s other failure with it', async () => {
    const declared = new LeaseExpired({ reason: 'lease-expired' });
    const finalizer = new RangeError('release failed');
    const read = Effect.fn('registry.read-lease')(function* () {
      return yield* Effect.failCause(Cause.combine(Cause.die(finalizer), Cause.fail(declared)));
    });
    const exit = await Effect.runPromiseExit(read());

    const report = exit._tag === 'Failure' ? effectFailureReport(exit.cause) : undefined;

    expect(report).toMatchObject({
      primary: { error: declared, kind: 'failure', operation: 'registry.read-lease', stage: 'registry.read-lease' },
      others: [{ error: finalizer, kind: 'defect' }],
    });
    expect(readRuntimeFailureFacts(declared)).toMatchObject({
      failureKind: 'failure',
      exception: { name: 'LeaseExpired', related: [{ name: 'RangeError', message: 'release failed' }] },
    });
  });

  it('reports nothing for an interruption', async () => {
    const exit = await Effect.runPromiseExit(Effect.interrupt);

    expect(exit._tag === 'Failure' ? effectFailureReport(exit.cause) : 'success').toBeUndefined();
  });
});

describe('runServerEffect', () => {
  it('rejects with a defect as raised and records that it was not declared', async () => {
    const defect = new TypeError('row is not an object');

    const error = await runServerEffect(Effect.die(defect)).catch((caught: unknown) => caught);

    expect(error).toBe(defect);
    expect(readFailureKind(defect)).toBe('defect');
  });

  it('rejects with the abort reason when its signal interrupts it', async () => {
    const controller = new AbortController();
    const reason = new Error('client went away');
    const pending = runServerEffect(Effect.never, { signal: controller.signal }).catch((caught: unknown) => caught);

    controller.abort(reason);

    await expect(pending).resolves.toBe(reason);
  });
});

describe('withFailurePhase', () => {
  effectIt.effect('records the phase and its elapsed time on the clock', () => Effect.gen(function* () {
    const failure = new LeaseExpired({ reason: 'lease-expired' });
    const fiber = yield* Effect.forkChild(
      Effect.sleep('5 seconds').pipe(Effect.andThen(Effect.fail(failure)), withFailurePhase('registry_current_read')),
    );

    yield* TestClock.adjust('5 seconds');
    yield* Fiber.await(fiber);

    expect(readFailurePhase(failure)).toEqual({ phase: 'registry_current_read', durationMs: 5_000 });
  }));

  effectIt.effect('releases a timed-out phase\'s resources before the caller goes on', () => Effect.gen(function* () {
    const events: string[] = [];
    // The release settles a promise, as cancelling a stream reader does.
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

  it('lists the phase as the invocation operation while it runs', async () => {
    const running = await runInvocation({ trigger: 'rpc', operation: 'publication_step' }, () => (
      runServerEffect(Effect.sync(() => readInvocationFacts().activeOperations).pipe(withFailurePhase('publication.build_artifact')))
    ));

    expect(running).toEqual(['publication.build_artifact']);
  });

  it('keeps the stage an inner phase recorded', async () => {
    const failure = new LeaseExpired({ reason: 'lease-expired' });
    const program = Effect.fail(failure).pipe(withFailurePhase('registry_index_read'), withFailurePhase('registry_read'));

    await runServerEffect(program).catch(() => undefined);

    expect(readFailureStage(failure)).toBe('registry_index_read');
    expect(readFailureSpans(failure)).toEqual(['registry_index_read', 'registry_read']);
  });
});

describe('runInvocationEffect', () => {
  function lifetime() {
    const pending: Promise<unknown>[] = [];
    return { pending, context: { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } } };
  }

  it('keeps the invocation alive for its background work and reports a background failure', async () => {
    const { pending, context } = lifetime();
    const background = new RangeError('cache write failed');
    const reports: EffectFailureReport[] = [];
    const program = Effect.gen(function* () {
      const work = yield* WorkerBackground;
      yield* work.run(Effect.sleep('1 millis').pipe(Effect.andThen(Effect.die(background))));
      return 'response';
    });

    const result = await runInvocationEffect(program, {
      context,
      onFailure: () => 'failure response',
      onBackgroundFailure: (report) => { reports.push(report); },
    });
    await Promise.all(pending);

    expect(result).toBe('response');
    expect(reports).toMatchObject([{ primary: { error: background, kind: 'defect' } }]);
  });

  it('maps a declared failure through onFailure instead of treating it as a defect', async () => {
    const failure = new LeaseExpired({ reason: 'lease-expired' });

    const result = await runInvocationEffect(Effect.fail(failure), {
      context: lifetime().context,
      onFailure: (error) => `mapped ${error.reason}`,
      onDefect: () => 'defect',
      onBackgroundFailure: () => undefined,
    });

    expect(result).toBe('mapped lease-expired');
  });

  it('rejects with a defect as raised when the caller has no defect mapping', async () => {
    const defect = new TypeError('broken invariant');

    await expect(runInvocationEffect(Effect.die(defect), {
      context: lifetime().context,
      onFailure: () => 'failure',
      onBackgroundFailure: () => undefined,
    })).rejects.toBe(defect);
  });
});
