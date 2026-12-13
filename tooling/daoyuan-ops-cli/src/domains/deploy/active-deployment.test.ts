import { describe, expect, it } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { stalledResponse } from '../../kernel/testing/stalled-response';
import { settleOnTestClock } from '../../kernel/testing/test-clock';
import { observeDeployment } from './active-deployment';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('a Cloudflare API read', () => {
  it('fails at the 30 s request deadline when the response body stalls after its headers', async () => {
    const clock = makeTestRunner();
    let sent: AbortSignal | undefined;
    const request = {
      credentials: { accountId: 'a'.repeat(32), apiToken: 'account-token-value' },
      buildsApiToken: 'builds-token-value',
      signal: new AbortController().signal,
      runner: clock.runner,
      fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
        sent = init?.signal ?? undefined;
        return stalledResponse(sent);
      }) as typeof fetch,
    };

    try {
      await expect(settleOnTestClock(clock, runPromise(observeDeployment('daoyuan-wiki', request), { runner: request.runner }))).rejects.toMatchObject({
        status: 'failed',
        cause: { _tag: 'RequestTimedOut', timeoutMs: 30_000 },
      });
      // The body read was cancelled with the request, not left running.
      expect(sent?.aborted).toBe(true);
    } finally {
      await clock.dispose();
    }
  });

  it('fails as unreachable, with the cause, when the body breaks off after its headers', async () => {
    const clock = makeTestRunner();
    const broken = new TypeError('terminated');
    const request = {
      credentials: { accountId: 'a'.repeat(32), apiToken: 'account-token-value' },
      buildsApiToken: 'builds-token-value',
      signal: new AbortController().signal,
      runner: clock.runner,
      fetch: (async () => new Response(new ReadableStream({
        start(controller) {
          controller.error(broken);
        },
      }))) as typeof fetch,
    };

    try {
      await expect(runPromise(observeDeployment('daoyuan-wiki', request), { runner: request.runner })).rejects.toMatchObject({
        status: 'failed',
        message: expect.stringContaining('Could not reach the Cloudflare API'),
        cause: broken,
      });
    } finally {
      await clock.dispose();
    }
  });
});
