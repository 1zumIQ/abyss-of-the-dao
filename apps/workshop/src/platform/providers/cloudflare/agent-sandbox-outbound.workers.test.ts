import { parseEnvelope, type ErrorEvent } from '@sentry/core';
import { afterEach, expect, it, vi } from 'vitest';

import { WorkshopScriptReviewOutbound } from './agent-sandbox';

const ENABLED = {
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
  SENTRY_DSN: 'https://public@sentry.example/42',
};

afterEach(() => vi.restoreAllMocks());

it('sends nothing to Sentry for a sandbox request the network fails', async () => {
  const events: ErrorEvent[] = [];
  const unreachable = new TypeError('fetch failed');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith('https://sentry.example/')) throw unreachable;
    for (const [header, payload] of parseEnvelope(init?.body as string | Uint8Array)[1]) {
      if (header.type === 'event') events.push(payload as ErrorEvent);
    }
    return new Response(null, { status: 200 });
  });
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const waits: Promise<unknown>[] = [];
  const outbound = new WorkshopScriptReviewOutbound({
    props: { attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37201', allow: ['registry.npmjs.org'] },
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    passThroughOnException() {},
  } as never, ENABLED as never);

  await expect(outbound.fetch(new Request('https://registry.npmjs.org/left-pad'))).rejects.toBe(unreachable);
  await Promise.all(waits);

  // The failure goes back to the sandbox's own request; the entrypoint reports nothing of it.
  expect(events).toEqual([]);
});
