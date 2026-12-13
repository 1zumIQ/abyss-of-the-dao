import type * as Effect from 'effect/Effect';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { stalledResponse } from '../../kernel/testing/stalled-response';
import { settleOnTestClock } from '../../kernel/testing/test-clock';
import { createWikiCloudflareClient, type WikiCloudflareClient } from './cloudflare';
import { runPromise } from '@daoyuan/effect-kit/run';

let clock: TestRunner | undefined;
afterEach(async () => {
  vi.unstubAllGlobals();
  await clock?.dispose();
  clock = undefined;
});

/** A client whose every request gets its headers and then a body that never arrives. */
function stalledClient(): Readonly<{ client: WikiCloudflareClient; test: TestRunner; sent: AbortSignal[] }> {
  const test = makeTestRunner();
  clock = test;
  const sent: AbortSignal[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.signal) sent.push(init.signal);
    return stalledResponse(init?.signal);
  }));
  const client = createWikiCloudflareClient({
    credentials: { accountId: 'a'.repeat(32), apiToken: 'account-token-value' },
    namespaceId: 'namespace',
    signal: new AbortController().signal,
  });
  return { client, test, sent };
}

describe('the Wiki Cloudflare client', () => {
  it.each<readonly [string, string, (client: WikiCloudflareClient) => Effect.Effect<unknown, unknown>]>([
    ['an enveloped JSON read', 'KV key listing', (client) => client.listKeys('wiki/')],
    ['a text read', 'KV read', (client) => client.getValue('wiki/key')],
  ])('fails %s at the 120 s request deadline when the body stalls after its headers', async (_shape, operation, read) => {
    const { client, test, sent } = stalledClient();

    await expect(settleOnTestClock(test, runPromise(read(client), { runner: test.runner }))).rejects.toMatchObject({
      status: 'failed',
      message: `Cloudflare ${operation} request failed: TimeoutError`,
      cause: { _tag: 'RequestTimedOut', timeoutMs: 120_000 },
    });
    expect(sent.map((signal) => signal.aborted)).toEqual([true]);
  });
});
