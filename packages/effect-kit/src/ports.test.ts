import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import { describe, expect, it } from 'vitest';

import {
  awaitPort,
  inTransaction,
  onDatabase,
  portStep,
  promiseFunction,
  withLent,
  type DatabaseExecutor,
  type TransactionalDatabase,
} from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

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

  it('interrupts the lent operation with the step', async () => {
    let finalized = false;
    const fiber = fork(withLent(
      (use) => use('connection'),
      () => Effect.never.pipe(Effect.ensuring(Effect.sync(() => {
        finalized = true;
      }))),
    ));
    await new Promise((resolve) => setImmediate(resolve));

    await runPromise(Fiber.interrupt(fiber));

    expect(finalized).toBe(true);
  });
});
