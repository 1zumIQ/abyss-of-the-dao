import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { authoring, jsonRequest, requestData } from './request';
import { sendWithin } from './request-deadline';

/** A server that answers each request only when the test says so; an aborted request rejects as `fetch` does. */
function heldServer() {
  const answers: ((response: Response) => void)[] = [];
  vi.stubGlobal('fetch', (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    answers.push(resolve);
    init?.signal?.addEventListener('abort', () => { reject(init.signal?.reason); }, { once: true });
  }));
  return {
    answer: () => answers.shift()?.(Response.json({ schemaVersion: 1, data: { saved: true } })),
  };
}

const save = (signal: AbortSignal) => requestData(
  '/workshop/api/authoring/characters',
  z.object({ saved: z.boolean() }),
  authoring('create_mod'),
  { ...jsonRequest('POST', { schemaVersion: 1, data: {} }), signal },
);

describe('sendWithin', () => {
  let test: TestRunner;

  beforeEach(() => {
    test = makeTestRunner();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await test.dispose();
  });

  it('treats a mutation still unanswered at its deadline as uncertain, as a platform timeout', async () => {
    heldServer();
    const sent = sendWithin('15 seconds', save, { runner: test.runner }).catch((caught: unknown) => caught);

    await test.advance('15 seconds');

    expect(await sent).toMatchObject({
      name: 'DraftMutationRequestError',
      uncertain: true,
      cause: { name: 'TimeoutError' },
    });
  });

  it('waits for an answer until the deadline', async () => {
    const server = heldServer();
    const sent = sendWithin('15 seconds', save, { runner: test.runner });

    await test.advance(14_999);
    server.answer();

    await expect(sent).resolves.toEqual({ saved: true });
  });
});
