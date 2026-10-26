// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { postTavernJson } from './persistence-http';

describe('Tavern persistence diagnostics', () => {
  it.each([
    ['network rejection', async (): Promise<unknown> => { throw new Error('private endpoint'); }, 'host-request-failed'],
    ['HTTP rejection', async (): Promise<unknown> => ({ ok: false, status: 403 }), 'host-http-error'],
    ['invalid response', async (): Promise<unknown> => null, 'host-response-invalid'],
    ['invalid JSON', async (): Promise<unknown> => ({ ok: true, json: async (): Promise<unknown> => { throw new SyntaxError('private body'); } }), 'host-json-invalid'],
  ] as const)('distinguishes %s at the persistence boundary', async (_label, fetch, reason) => {
    const source = { fetch } as unknown as Window;
    const error = await postTavernJson(source, { getRequestHeaders: () => ({}) }, '/api/settings/get', {})
      .catch((error: unknown) => error);
    expect(error).toMatchObject({
      reason,
      request: { method: 'POST', pathname: '/api/settings/get', elapsedMs: expect.any(Number) },
    });
    if (reason === 'host-http-error') expect(error).toMatchObject({ providerStatus: 403 });
  });

  it('reports a cancelled body read as a cancelled request rather than invalid JSON', async () => {
    const cancellation = new AbortController();
    const source = { fetch: async (): Promise<unknown> => ({ ok: true, json: async (): Promise<unknown> => {
      cancellation.abort(new Error('wait expired'));
      throw new DOMException('The operation was aborted.', 'AbortError');
    } }) } as unknown as Window;
    await expect(postTavernJson(
      source, { getRequestHeaders: () => ({}) }, '/api/settings/get', {}, cancellation.signal,
    )).rejects.toMatchObject({ reason: 'host-request-failed', message: 'SillyTavern request was cancelled' });
  });
});
