import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type { CauseReport } from '@daoyuan/effect-kit/failure';
import { readFailureKind, readFailureSpans, readRelatedFailures } from '@daoyuan/effect-kit/failure-run';
import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { failWithRaisedDefects, fork, liveRunner, raiseDefects, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';

class OfferRejected extends Data.TaggedError('OfferRejected')<{ readonly code: string; readonly cause?: unknown }> {}

describe('runPromise', () => {
  it('rejects with the failure as raised', async () => {
    const cause = new TypeError('port closed');
    const offer = Effect.fn('tavern.offer')(function* () {
      return yield* new OfferRejected({ code: 'port-closed', cause });
    });

    const error: unknown = await runPromise(offer()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(OfferRejected);
    expect(error).toMatchObject({ code: 'port-closed', cause });
  });

  it('rejects with the abort reason after the finalizers ran', async () => {
    const controller = new AbortController();
    const reason = new Error('session disposed');
    let released = false;
    const pending = runPromise(
      Effect.never.pipe(Effect.ensuring(Effect.sync(() => { released = true; }))),
      { signal: controller.signal },
    ).catch((caught: unknown) => ({ caught, released }));

    controller.abort(reason);

    await expect(pending).resolves.toEqual({ caught: reason, released: true });
  });

  it('rejects with an AbortError when the Effect interrupts itself', async () => {
    await expect(runPromise(Effect.interrupt)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('every exit from Effect', () => {
  const exits: Record<string, (effect: Effect.Effect<void, unknown>) => Promise<unknown>> = {
    runPromise: (effect) => runPromise(effect).catch((error: unknown) => error),
    fork: (effect) => new Promise((resolve) => {
      fork(effect, { onFailure: (report) => { resolve(report.primary?.error); } });
    }),
    'Lifetime.await': (effect) => new Promise((resolve) => {
      createLifetime(liveRunner).await(effect, (outcome) => { resolve(outcome.kind === 'failed' ? outcome.error : undefined); });
    }),
  };

  it.each(Object.entries(exits))('%s keeps the kind, spans and other failures with the error', async (_name, leave) => {
    const failure = new OfferRejected({ code: 'port-closed' });
    const cleanup = new RangeError('release failed');
    const send = Effect.fn('tavern.send')(() => (
      Effect.failCause(Cause.combine(Cause.die(cleanup), Cause.fail(failure)))
    ));
    const offer = Effect.fn('tavern.offer')(() => send());

    await expect(leave(offer())).resolves.toBe(failure);

    expect(readRelatedFailures(failure)).toEqual([cleanup]);
    expect([failure, cleanup].map(readFailureKind)).toEqual(['failure', 'defect']);
    expect([failure, cleanup].map(readFailureSpans)).toEqual([['tavern.send', 'tavern.offer'], ['tavern.send', 'tavern.offer']]);
  });
});

describe('fork', () => {
  it('hands an unhandled failure to onFailure', async () => {
    const reports: CauseReport[] = [];
    const defect = new RangeError('offset');

    await liveRunner.runPromiseExit(Effect.sync(() => {
      fork(Effect.die(defect), { onFailure: (report) => { reports.push(report); } });
    }).pipe(Effect.andThen(Effect.yieldNow)));

    expect(reports).toMatchObject([{ kind: 'defect', primary: { error: defect } }]);
  });

  it('raises every failure nobody handled, the primary and a finalizer defect, each once', async () => {
    const raised = captureUncaught();
    const expected = new OfferRejected({ code: 'port-closed' });
    const cleanup = new TypeError('release failed');

    await settledFork(Effect.failCause(Cause.combine(Cause.fail(expected), Cause.die(cleanup))));
    await settledFork(Effect.failCause(Cause.combine(Cause.die(cleanup), Cause.fail(cleanup))));

    expect(raised).toEqual([expected, cleanup, cleanup]);
  });

  it('leaves declared failures to the joiners and raises only the defects beside them', async () => {
    const raised = captureUncaught();
    const expected = new OfferRejected({ code: 'port-closed' });
    const cleanup = new TypeError('release failed');

    await settledFork(Effect.failCause(Cause.combine(Cause.fail(expected), Cause.die(cleanup))), raiseDefects);
    await settledFork(Effect.fail(expected), raiseDefects);

    expect(raised).toEqual([cleanup]);
  });

  it('stays silent when its owner interrupts it', async () => {
    const reports: CauseReport[] = [];
    const fiber = fork(Effect.never, { onFailure: (report) => { reports.push(report); } });

    fiber.interruptUnsafe();
    await new Promise<void>((resolve) => { fiber.addObserver(() => { resolve(); }); });

    expect(reports).toEqual([]);
  });
});

describe('failWithRaisedDefects', () => {
  it('raises a defect and still lets the step handle it, and raises no declared failure', async () => {
    const raised = captureUncaught();
    const defect = new TypeError('no such field');
    const declared = new OfferRejected({ code: 'port-closed' });
    const shown = (step: Effect.Effect<never, unknown>) => runPromise(Effect.flip(failWithRaisedDefects(step)));

    expect(await shown(Effect.die(defect))).toBe(defect);
    expect(await shown(Effect.fail(declared))).toBe(declared);

    expect(raised).toEqual([defect]);
    expect(readFailureKind(defect)).toBe('defect');
  });
});

/** Collects what the runtime's uncaught-error handler receives during this test. */
function captureUncaught(): unknown[] {
  const raised: unknown[] = [];
  vi.stubGlobal('reportError', (error: unknown) => { raised.push(error); });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  return raised;
}

/** Forks `effect` and waits until it and its failure handler have finished. */
async function settledFork(effect: Effect.Effect<unknown, unknown>, onFailure?: (report: CauseReport) => void): Promise<void> {
  const fiber = fork(effect, onFailure === undefined ? {} : { onFailure });
  await new Promise<void>((resolve) => { fiber.addObserver(() => { queueMicrotask(resolve); }); });
}

/**
 * The shape an imperative owner takes: a scope for its lifetime, one
 * `FiberHandle` per timer slot, and an injected runner for its clock.
 */
function createSession(runner: EffectRunner, onDeadline: () => void) {
  const scope = Scope.makeUnsafe();
  const deadline = runner.runSync(Scope.provide(FiberHandle.make(), scope));
  return {
    arm: (seconds: number) => {
      fork(FiberHandle.run(deadline, Effect.sleep(`${seconds} seconds`).pipe(Effect.andThen(Effect.sync(onDeadline)))), { runner });
    },
    dispose: () => runner.runPromiseExit(Scope.close(scope, Exit.void)),
  };
}

describe('an owner on an injected runner', () => {
  it('fires its deadline when virtual time reaches it', async () => {
    const test = makeTestRunner();
    let fired = 0;
    const session = createSession(test.runner, () => { fired += 1; });

    session.arm(20);
    await test.advance('19 seconds');
    const before = fired;
    await test.advance('1 second');

    expect({ before, after: fired }).toEqual({ before: 0, after: 1 });
    await test.dispose();
  });

  it('replaces the armed deadline instead of adding a second one', async () => {
    const test = makeTestRunner();
    let fired = 0;
    const session = createSession(test.runner, () => { fired += 1; });

    session.arm(20);
    session.arm(5);
    await test.advance('60 seconds');

    expect(fired).toBe(1);
    await test.dispose();
  });

  it('never fires after dispose', async () => {
    const test = makeTestRunner();
    let fired = 0;
    const session = createSession(test.runner, () => { fired += 1; });

    session.arm(20);
    await session.dispose();
    await test.advance('60 seconds');

    expect(fired).toBe(0);
    await test.dispose();
  });
});
