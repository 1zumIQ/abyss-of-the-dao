/**
 * @jest-environment node
 */

import { createRedisOperationDeadline } from './redis-operation-deadline';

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

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid timeout %p', (timeout) => {
    expect(() => createRedisOperationDeadline(timeout)).toThrow(TypeError);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid override timeout %p', (timeout) => {
    const deadline = createRedisOperationDeadline(2_000);
    expect(() => deadline.runWithTimeout(timeout, async () => undefined)).toThrow(TypeError);
  });
});
