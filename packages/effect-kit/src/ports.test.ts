import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  awaitPort,
  declareFailures,
  inTransaction,
  onDatabase,
  portStep,
  promiseFunction,
  settledPortStep,
  withDeadlineSignal,
  withExchangeSignal,
  withLent,
  type DatabaseExecutor,
  type TransactionalDatabase,
} from '@daoyuan/effect-kit/ports';
import { causeReport } from '@daoyuan/effect-kit/failure';
import { readFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';

class PortClosed extends Error {
  readonly code = 'port-closed';
}

describe('portStep', () => {
  it('fails with the rejection as raised', async () => {
    const failure = new PortClosed('closed');

    const error: unknown = await runPromise(portStep(() => Promise.reject(failure))).catch((caught: unknown) => caught);

    expect(error).toBe(failure);
  });

  it('fails with a synchronous throw of the call and takes a plain value', async () => {
    const failure = new PortClosed('closed');

    const error: unknown = await runPromise(portStep(() => {
      throw failure;
    })).catch((caught: unknown) => caught);

    expect(error).toBe(failure);
    await expect(runPromise(portStep(() => 'ready'))).resolves.toBe('ready');
  });

  it('aborts the signal when the step is interrupted', async () => {
    let seen: AbortSignal | undefined;
    const fiber = fork(portStep((signal) => {
      seen = signal;
      return new Promise<never>(() => {});
    }));
    await Promise.resolve();

    await runPromise(Fiber.interrupt(fiber));

    expect(seen?.aborted).toBe(true);
  });

  it('creates an AbortController only for a call that declares its signal', async () => {
    const created = vi.spyOn(globalThis, 'AbortController');
    try {
      await runPromise(portStep(() => Promise.resolve('plain')));
      expect(created).not.toHaveBeenCalled();

      const signal = await runPromise(portStep((received) => received));
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(created).toHaveBeenCalledOnce();
    } finally {
      created.mockRestore();
    }
  });
});

class StoreUnavailable extends Data.TaggedError('StoreUnavailable')<{ readonly cause: unknown }> {}

const closedOnly = (raised: unknown) => raised instanceof PortClosed ? raised : undefined;

describe('portStep with declared failures', () => {
  it('fails with the declared failure for a rejection or a synchronous throw', async () => {
    const failure = new PortClosed('closed');
    const unavailable = (cause: unknown) => new StoreUnavailable({ cause });

    const rejected = await runPromise(Effect.flip(portStep(() => Promise.reject(failure), unavailable)));
    const thrown = await runPromise(Effect.flip(portStep((): string => { throw failure; }, unavailable)));

    expect(rejected).toBeInstanceOf(StoreUnavailable);
    expect(rejected.cause).toBe(failure);
    expect(thrown.cause).toBe(failure);
  });

  it('keeps a recognized failure as raised and an unrecognized one a defect of the same value', async () => {
    const failure = new PortClosed('closed');
    const bug = new TypeError('not a function');

    await expect(runPromise(Effect.flip(portStep(() => Promise.reject(failure), closedOnly)))).resolves.toBe(failure);
    const exit = await runPromise(Effect.exit(portStep(() => Promise.reject(bug), closedOnly)));

    expect(Exit.isFailure(exit) && causeReport(exit.cause)).toMatchObject({ kind: 'defect', primary: { error: bug } });
  });

  it('aborts the signal and stays an interruption when the step is interrupted', async () => {
    let seen: AbortSignal | undefined;
    const declared: unknown[] = [];
    const fiber = fork(portStep((signal) => {
      seen = signal;
      return new Promise<never>(() => {});
    }, (raised) => {
      declared.push(raised);
      return closedOnly(raised);
    }), { onFailure: () => undefined });
    await Promise.resolve();

    await runPromise(Fiber.interrupt(fiber));
    const exit = await runPromise(Fiber.await(fiber));

    expect(seen?.aborted).toBe(true);
    expect(Exit.isFailure(exit) && causeReport(exit.cause).kind).toBe('interrupted');
    expect(declared).toEqual([]);
  });

  it('types the failure by what is declared, and leaves it unknown otherwise', () => {
    const call = () => Promise.resolve('ready');

    expectTypeOf(portStep(call)).toEqualTypeOf<Effect.Effect<string, unknown>>();
    expectTypeOf(portStep(call, closedOnly)).toEqualTypeOf<Effect.Effect<string, PortClosed>>();
    // @ts-expect-error -- handing the raised value back declares nothing.
    portStep(call, (raised) => raised);
  });
});

describe('declareFailures', () => {
  it('keeps the defect of a finalizer beside the declared failure, and the spans of both kinds', async () => {
    const failure = new PortClosed('closed');
    const bug = new TypeError('not a function');
    const read = (error: unknown) => declareFailures(
      Effect.fail(error).pipe(Effect.withSpan('store.read')),
      closedOnly,
    );

    await expect(runPromise(read(failure))).rejects.toBe(failure);
    await expect(runPromise(read(bug))).rejects.toBe(bug);
    const both = await runPromise(Effect.exit(declareFailures(
      Effect.failCause(Cause.combine(Cause.fail<unknown>(failure), Cause.die(bug))),
      closedOnly,
    )));

    expect(readFailureSpans(failure)).toEqual(['store.read']);
    expect(readFailureSpans(bug)).toEqual(['store.read']);
    expect(Exit.isFailure(both) && causeReport(both.cause)).toMatchObject({
      primary: { kind: 'failure', error: failure },
      others: [{ kind: 'defect', error: bug }],
    });
  });
});

describe('settledPortStep', () => {
  it('fails with the rejection or synchronous throw as raised', async () => {
    const failure = new PortClosed('closed');

    await expect(runPromise(settledPortStep(() => Promise.reject(failure)))).rejects.toBe(failure);
    await expect(runPromise(settledPortStep(() => {
      throw failure;
    }))).rejects.toBe(failure);
    await expect(runPromise(settledPortStep(() => 'ready'))).resolves.toBe('ready');
  });

  it('aborts the signal on interruption and waits for the call to settle', async () => {
    const events: string[] = [];
    let finish: (() => void) | undefined;
    const fiber = fork(settledPortStep((signal) => new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => {
        events.push('aborted');
        finish = () => {
          events.push('settled');
          resolve();
        };
      }, { once: true });
    })));
    await Promise.resolve();

    const interrupted = runPromise(Fiber.interrupt(fiber)).then(() => events.push('interrupted'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(['aborted']);
    finish?.();
    await interrupted;

    expect(events).toEqual(['aborted', 'settled', 'interrupted']);
  });

  it('keeps a failure the call raises while it is interrupted as a defect, and stays silent for the abort reason', async () => {
    const late = new PortClosed('write outcome unknown');
    const interrupted = async (settleWith: (signal: AbortSignal) => unknown) => {
      const fiber = fork(settledPortStep((signal) => new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(settleWith(signal)), { once: true });
      })), { onFailure: () => undefined });
      await settleTasks();
      await runPromise(Fiber.interrupt(fiber));
      return runPromise(Fiber.await(fiber));
    };

    const lateExit = await interrupted(() => late);
    const abortedExit = await interrupted((signal) => signal.reason);

    expect(Exit.isFailure(lateExit) && Cause.hasInterrupts(lateExit.cause)).toBe(true);
    expect(Exit.isFailure(lateExit) && causeReport(lateExit.cause)).toMatchObject({ kind: 'defect', primary: { error: late } });
    expect(Exit.isFailure(abortedExit) && Cause.hasInterruptsOnly(abortedExit.cause)).toBe(true);
  });
});

describe('awaitPort', () => {
  it('takes a plain value, a Promise and a thenable as await does', async () => {
    const thenable: PromiseLike<string> = {
      then: (onfulfilled) => Promise.resolve('lazy').then(onfulfilled),
    };

    await expect(runPromise(awaitPort(1))).resolves.toBe(1);
    await expect(runPromise(awaitPort(Promise.resolve('eager')))).resolves.toBe('eager');
    await expect(runPromise(awaitPort(thenable))).resolves.toBe('lazy');
  });
});

describe('promiseFunction', () => {
  it('runs the operation for each call', async () => {
    const double = promiseFunction((value: number) => Effect.succeed(value * 2));

    await expect(double(4)).resolves.toBe(8);
  });
});

describe('lent resources', () => {
  it('runs the operation on the database the executor opens', async () => {
    const environments: unknown[] = [];
    const execute: DatabaseExecutor<{ readonly name: string }, string> = (operation, environment) => {
      environments.push(environment);
      return operation({ name: 'workshop' });
    };

    const name = await runPromise(onDatabase(execute, (database) => Effect.succeed(database.name), 'preview'));

    expect(name).toBe('workshop');
    expect(environments).toEqual(['preview']);
  });

  it('rolls the transaction back with the failure as raised', async () => {
    const failure = new PortClosed('closed');
    const outcomes: string[] = [];
    const database: TransactionalDatabase<'transaction', { readonly isolation: string }> = {
      transaction: async (body, config) => {
        outcomes.push(`begin ${config?.isolation}`);
        try {
          const result = await body('transaction');
          outcomes.push('commit');
          return result;
        } catch (error) {
          outcomes.push('rollback');
          throw error;
        }
      },
    };

    const error: unknown = await runPromise(
      inTransaction(database, () => Effect.fail(failure), { isolation: 'serializable' }),
    ).catch((caught: unknown) => caught);

    expect(error).toBe(failure);
    expect(outcomes).toEqual(['begin serializable', 'rollback']);
  });

  it('interrupts the operation and waits for the lender to roll back', async () => {
    const events: string[] = [];
    const rollback = gate();
    const transactions: TransactionalDatabase<'transaction', never> = {
      transaction: async (body) => {
        events.push('begin');
        try {
          return await body('transaction');
        } catch (error) {
          await rollback.opened;
          events.push('rollback');
          throw error;
        }
      },
    };
    const fiber = fork(inTransaction(transactions, () => Effect.never.pipe(
      Effect.ensuring(Effect.sync(() => events.push('body interrupted'))),
    )));
    await settleTasks();

    const interrupted = runPromise(Fiber.interrupt(fiber)).then(() => events.push('interrupt returned'));
    await settleTasks();
    expect(events).toEqual(['begin', 'body interrupted']);

    rollback.open();
    await interrupted;
    expect(events).toEqual(['begin', 'body interrupted', 'rollback', 'interrupt returned']);
  });

  it('runs nothing in a callback the lender starts after interruption', async () => {
    const events: string[] = [];
    const begin = gate();
    const transactions: TransactionalDatabase<'transaction', never> = {
      transaction: async (body) => {
        await begin.opened;
        events.push('begin');
        try {
          const result = await body('transaction');
          events.push('commit');
          return result;
        } catch (error) {
          events.push('rollback');
          throw error;
        }
      },
    };
    const fiber = fork(inTransaction(transactions, () => Effect.sync(() => events.push('body'))));
    await settleTasks();

    const interrupted = runPromise(Fiber.interrupt(fiber)).then(() => events.push('interrupt returned'));
    await settleTasks();
    begin.open();
    await interrupted;

    expect(events).toEqual(['begin', 'rollback', 'interrupt returned']);
  });

  it('keeps the operation\'s Cause when the lender rejects with its failure', async () => {
    const defect = new RangeError('unexpected row');
    const expected = new PortClosed('closed');
    const cleanup = new TypeError('release failed');
    const transparent = <Result>(use: (resource: 'connection') => Promise<Result>) => use('connection');

    const died = await runPromise(Effect.exit(withLent(transparent, () => Effect.die(defect))));
    const failedTwice = await runPromise(Effect.exit(withLent(transparent, () => Effect.fail(expected).pipe(
      Effect.ensuring(Effect.die(cleanup)),
    ))));

    expect(Exit.isFailure(died) && causeReport(died.cause)).toEqual({
      kind: 'defect', primary: expect.objectContaining({ kind: 'defect', error: defect }), others: [],
    });
    // A finalizer that fails turns the run's failure into a defect too; both stay in the Cause.
    expect(Exit.isFailure(failedTwice) && causeReport(failedTwice.cause)).toEqual({
      kind: 'defect',
      primary: expect.objectContaining({ kind: 'defect', error: expected }),
      others: [expect.objectContaining({ kind: 'defect', error: cleanup })],
    });
  });

  it('fails with the lender\'s own error and keeps the operation\'s Cause beside it', async () => {
    const defect = new RangeError('unexpected row');
    const rollbackFailed = new PortClosed('rollback failed');
    const replacing = async <Result>(use: (resource: 'connection') => Promise<Result>): Promise<Result> => {
      await use('connection').catch(() => undefined);
      throw rollbackFailed;
    };

    const exit = await runPromise(Effect.exit(withLent(replacing, () => Effect.die(defect))));

    expect(Exit.isFailure(exit) && causeReport(exit.cause)).toEqual({
      kind: 'failure',
      primary: expect.objectContaining({ kind: 'failure', error: rollbackFailed }),
      others: [expect.objectContaining({ kind: 'defect', error: defect })],
    });
  });

  it('keeps a failed cleanup as a defect of the interruption', async () => {
    const cleanupFailure = new PortClosed('rollback failed');
    const reported: unknown[] = [];
    const fiber = fork(withLent(
      async (use) => {
        try {
          return await use('connection');
        } catch {
          throw cleanupFailure;
        }
      },
      () => Effect.never,
    ), { onFailure: (report) => reported.push(report.primary?.error) });
    await settleTasks();

    await runPromise(Fiber.interrupt(fiber));
    const exit = await runPromise(Fiber.await(fiber));

    expect(reported).toEqual([cleanupFailure]);
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
    expect(Exit.isFailure(exit) && exit.cause.reasons.some((reason) => (
      Cause.isDieReason(reason) && reason.defect === cleanupFailure
    ))).toBe(true);
  });
});

describe('withExchangeSignal', () => {
  it('aborts the one signal of its calls when a deadline interrupts a later call', async () => {
    const test = makeTestRunner();
    const signals: AbortSignal[] = [];
    const exchange = withExchangeSignal((signal) => portStep(() => { signals.push(signal); return 'headers'; }).pipe(
      Effect.andThen(portStep(() => { signals.push(signal); return new Promise<never>(() => {}); })),
    ));
    const outcome = runPromise(exchange.pipe(Effect.timeoutOrElse({
      duration: 1_000,
      orElse: () => Effect.fail(new PortClosed('late')),
    })), { runner: test.runner }).catch((error: unknown) => error);

    await test.advance(await test.nextWakeUp());

    expect(await outcome).toBeInstanceOf(PortClosed);
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBe(signals[1]);
    expect(signals[0]?.aborted).toBe(true);
    await test.dispose();
  });

  it('leaves the signal alone when the exchange settles', async () => {
    let seen: AbortSignal | undefined;
    await expect(runPromise(withExchangeSignal((signal) => {
      seen = signal;
      return Effect.succeed('body');
    }))).resolves.toBe('body');
    expect(seen?.aborted).toBe(false);
  });
});

describe('withDeadlineSignal', () => {
  it('aborts the signal with the expiry and still awaits the work', async () => {
    const test = makeTestRunner();
    const expiry = new PortClosed('expired');
    const settled = gate();
    let seen: AbortSignal | undefined;
    const outcome = runPromise(withDeadlineSignal(1_000, () => expiry, (signal) => {
      seen = signal;
      return portStep(() => settled.opened).pipe(Effect.as('settled'));
    }), { runner: test.runner });

    await test.advance(await test.nextWakeUp());
    expect(seen?.reason).toBe(expiry);
    settled.open();

    await expect(outcome).resolves.toBe('settled');
    await test.dispose();
  });

  it('ends its deadline with the work', async () => {
    const test = makeTestRunner();
    let seen: AbortSignal | undefined;
    const failure = new PortClosed('refused');

    await expect(runPromise(withDeadlineSignal(1_000, () => new PortClosed('expired'), (signal) => {
      seen = signal;
      return Effect.fail(failure);
    }), { runner: test.runner })).rejects.toBe(failure);

    expect(test.pendingSleeps()).toBe(0);
    await test.advance(2_000);
    expect(seen?.aborted).toBe(false);
    await test.dispose();
  });
});

/** A Promise the test opens by hand, standing in for a database round trip. */
function gate(): Readonly<{ opened: Promise<void>; open: () => void }> {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** Lets every pending Promise callback and Effect step run. */
async function settleTasks(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}
