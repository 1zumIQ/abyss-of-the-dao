import { describe, expect, it } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import { stalledResponse } from '../../kernel/testing/stalled-response';
import { settleOnTestClock } from '../../kernel/testing/test-clock';
import { observeDeployment } from './active-deployment';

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
      await expect(settleOnTestClock(clock, observeDeployment('daoyuan-wiki', request))).rejects.toMatchObject({
        status: 'failed',
        cause: { _tag: 'RequestTimedOut', timeoutMs: 30_000 },
      });
      // The body read was cancelled with the request, not left running.
      expect(sent?.aborted).toBe(true);
    } finally {
      await clock.dispose();
    }
  });
});
