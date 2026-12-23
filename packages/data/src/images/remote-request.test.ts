import * as Effect from 'effect/Effect';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { boundedRequest, RemoteRequestTimedOut, retrying } from './remote-request';

let test: TestRunner | undefined;

afterEach(async () => {
  await test?.dispose();
  test = undefined;
  vi.restoreAllMocks();
});

function retry(operation: () => Promise<unknown>, { runner }: TestRunner, retries?: number): Promise<unknown> {
  const attempt = Effect.tryPromise({ try: operation, catch: (cause) => cause });
  return runPromise(retrying(attempt, 'Fetching', { ...(retries === undefined ? {} : { retries }), random: () => 0 }), { runner });
}

describe('image tool remote requests', () => {
  it('retries a failure after one, then two seconds, and resolves with the attempt that succeeds', async () => {
    test = makeTestRunner();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error('first'))
      .mockRejectedValueOnce(new Error('second'))
      .mockResolvedValueOnce('bytes');
    const outcome = retry(operation, test);

    expect(await test.nextWakeUp()).toBe(1_000);
    await test.advance(1_000);
    expect(await test.nextWakeUp()).toBe(2_000);
    await test.advance(2_000);

    await expect(outcome).resolves.toBe('bytes');
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('raises the last failure once the retries run out', async () => {
    test = makeTestRunner();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const last = new Error('still down');
    const operation = vi.fn().mockRejectedValue(last);
    const outcome = retry(operation, test, 1)
      .catch((error: unknown) => error);

    await test.advance(await test.nextWakeUp());

    expect(await outcome).toBe(last);
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('warns once before each of its three retries of a source that always fails', async () => {
    test = makeTestRunner();
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const operation = vi.fn().mockRejectedValue(new Error('down'));
    const outcome = retry(operation, test)
      .catch((error: unknown) => error);

    for (let retry = 0; retry < 3; retry += 1) await test.advance(await test.nextWakeUp());

    expect(await outcome).toBeInstanceOf(Error);
    expect(operation).toHaveBeenCalledTimes(4);
    expect(warnings.mock.calls.map(([line]) => String(line).match(/\[Retry (\d+)\/3\]/)?.[1]))
      .toEqual(['1', '2', '3']);
  });

  it('fails an exchange that outlives its deadline and aborts its request', async () => {
    test = makeTestRunner();
    let signal: AbortSignal | undefined;
    const outcome = runPromise(boundedRequest('Listing', 30_000, (handed) => {
      signal = handed;
      return new Promise<never>(() => {});
    }), { runner: test.runner }).catch((error: unknown) => error);

    await test.advance(30_000);

    expect(await outcome).toBeInstanceOf(RemoteRequestTimedOut);
    expect(signal?.aborted).toBe(true);
  });
});
