/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { createRedisOperationDeadline, RedisOperationTimedOut } from './operation-deadline';

/** A command that waits until its signal aborts, as a fetch with no reply does. */
function unanswered(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => { reject(signal.reason); }, { once: true });
  });
}

describe('createRedisOperationDeadline', () => {
  it('shares one abort signal across every command in a logical operation', async () => {
    const deadline = createRedisOperationDeadline(2_000);
    let first: AbortSignal | undefined;
    let second: AbortSignal | undefined;

    await deadline.run(async () => {
      first = deadline.signal();
      await Promise.resolve();
      second = deadline.signal();
    });

    expect(first).toBe(second);
    expect(first?.aborted).toBe(false);
  });

  it('isolates concurrent operation deadlines and preserves a nested parent deadline', async () => {
    const deadline = createRedisOperationDeadline(2_000);
    let first: AbortSignal | undefined;
    let nested: AbortSignal | undefined;
    let second: AbortSignal | undefined;

    await Promise.all([
      deadline.run(async () => {
        first = deadline.signal();
        await deadline.run(async () => {
          nested = deadline.signal();
        });
      }),
      deadline.run(async () => {
        second = deadline.signal();
      }),
    ]);

    expect(first).toBe(nested);
    expect(first).not.toBe(second);
  });

  it('fails an unanswered operation with a timeout naming it once its budget passes', async () => {
    const test = makeTestRunner();
    const deadline = createRedisOperationDeadline(2_000, { operation: 'wiki.redis', runner: test.runner });
    let signal: AbortSignal | undefined;
    const outcome = deadline.run(() => {
      signal = deadline.signal();
      return unanswered(signal);
    }).catch((error: unknown) => error);

    await test.advance(1_999);
    expect(signal?.aborted).toBe(false);
    await test.advance(1);

    const failure = await outcome;
    expect(failure).toBeInstanceOf(RedisOperationTimedOut);
    expect(failure).toMatchObject({ _tag: 'RedisOperationTimedOut', name: 'TimeoutError', operation: 'wiki.redis', timeoutMs: 2_000 });
    expect(signal?.reason).toBe(failure);
    await test.dispose();
  });

  it('keeps the failure the operation raises in reaction to the abort', async () => {
    const test = makeTestRunner();
    const deadline = createRedisOperationDeadline(1_000, { runner: test.runner });
    class Wrapped extends Error {}
    const outcome = deadline.run(() => unanswered(deadline.signal()).catch((cause: unknown) => {
      throw new Wrapped('transport failed', { cause });
    })).catch((error: unknown) => error);

    await test.advance(1_000);

    const failure = await outcome;
    expect(failure).toBeInstanceOf(Wrapped);
    expect((failure as Wrapped).cause).toBeInstanceOf(RedisOperationTimedOut);
    await test.dispose();
  });

  it('stops the deadline once the operation settles', async () => {
    const test = makeTestRunner();
    const deadline = createRedisOperationDeadline(2_000, { runner: test.runner });
    let signal: AbortSignal | undefined;

    await deadline.run(async () => { signal = deadline.signal(); });
    await test.advance(10_000);

    expect(signal?.aborted).toBe(false);
    await test.dispose();
  });

  it('bounds a command outside any operation by its own deadline', async () => {
    const test = makeTestRunner();
    const deadline = createRedisOperationDeadline(2_000, { runner: test.runner });
    const signal = deadline.signal();

    await test.advance(2_000);

    expect(signal.reason).toBeInstanceOf(RedisOperationTimedOut);
    await test.dispose();
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid timeout %p', (timeout) => {
    expect(() => createRedisOperationDeadline(timeout)).toThrow(TypeError);
  });
});
