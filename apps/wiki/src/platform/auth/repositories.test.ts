import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmbedGrant, redeemEmbedGrant } from '@daoyuan/auth/wiki/embed-session';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { RedisOperationTimedOut } from '@daoyuan/redis/server';
import { createRuntimeEmbedGrantRepository } from './repositories';
import { runPromise } from '@daoyuan/effect-kit/run';

const REDIS_ENV = {
  KV_REST_API_URL: 'https://redis.example.com',
  KV_REST_API_TOKEN: 'test-token',
};

type Repository = ReturnType<typeof createRuntimeEmbedGrantRepository>;

const operations = [
  { operation: 'create', run: (repository: Repository) => runPromise(createEmbedGrant('session-token', repository)) },
  { operation: 'redeem', run: (repository: Repository) => redeemEmbedGrant('a'.repeat(32), repository) },
];

/** A Redis endpoint that never answers and fails a request once its signal aborts. */
function unansweredRedis() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => new Promise<never>((_resolve, reject) => {
    const signal = init!.signal!;
    signal.addEventListener('abort', () => { reject(signal.reason); }, { once: true });
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runtime Auth embed grant Redis transport', () => {
  it.each(operations)('sends one request for $operation and keeps its network failure', async ({ run }) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'));

    await expect(run(createRuntimeEmbedGrantRepository('development', REDIS_ENV))).rejects.toThrow('network down');
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it.each(operations)('fails $operation after two seconds without a reply and aborts the request', async ({ run }) => {
    const test = makeTestRunner();
    const fetchSpy = unansweredRedis();
    const outcome = run(createRuntimeEmbedGrantRepository('development', REDIS_ENV, { runner: test.runner }))
      .catch((error: unknown) => error);
    const signal = (await vi.waitFor(() => fetchSpy.mock.calls[0]![1]!.signal!));

    await test.advance(1_999);
    expect(signal.aborted).toBe(false);
    await test.advance(1);

    const failure = await outcome;
    expect(failure).toBeInstanceOf(RedisOperationTimedOut);
    expect(failure).toMatchObject({ operation: 'wiki.redis', timeoutMs: 2_000 });
    expect(signal.aborted).toBe(true);
    expect(fetchSpy).toHaveBeenCalledOnce();
    await test.dispose();
  });
});
