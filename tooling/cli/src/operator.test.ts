import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { createOperatorClient, resolveOperatorCredential } from '@daoyuan/cli/operator';

const FAILURE_ID = '3f2b8a52-6a1c-4d7e-9b1a-0c5d2e7f9a10';
const token = 'operator-token-value-0123456789abcdef';
const environment = { DAOYUAN_WORKSHOP_OPERATOR_TOKEN: token, HOME: '/nonexistent' };
const schema = z.object({ schemaVersion: z.literal(1), data: z.object({ ok: z.boolean() }) });
const errorBody = (code: string, message: string) => ({ schemaVersion: 1, data: { code, message } });

async function client() {
  const credential = await resolveOperatorCredential('preview', environment);
  return createOperatorClient('preview', credential, new AbortController().signal);
}

function answer(status: number, body: unknown = null, headers: Record<string, string> = {}) {
  const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => (
    body === null ? new Response(null, { status, headers }) : Response.json(body, { status, headers })
  ));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('operator client', () => {
  it('blocks without a token and names the variable to set', async () => {
    await expect(resolveOperatorCredential('preview', { HOME: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent' })).rejects.toMatchObject({
      status: 'blocked',
      missing: ['DAOYUAN_WORKSHOP_OPERATOR_TOKEN'],
    });
  });

  it('sends the Bearer token as JSON without following redirects and decodes the body', async () => {
    const fetch = answer(201, { schemaVersion: 1, data: { ok: true } });
    const operator = await client();
    const response = await operator.json({ method: 'POST', path: '/workshop/api/x', body: { a: 1 }, schema, statuses: [201] });

    expect(response).toMatchObject({ status: 201, data: { data: { ok: true } } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://preview.example.com/workshop/api/x');
    expect(init).toMatchObject({
      method: 'POST',
      body: '{"a":1}',
      redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    expect(operator.credential).toEqual({ source: 'environment', fingerprint: expect.stringMatching(/^[0-9a-f]{12}$/u) });
  });

  it.each([
    [401, '/workshop/api/drafts/x', null, /rejected the operator token \(fingerprint [0-9a-f]{12}\)/u],
    [403, '/workshop/api/drafts/x', errorBody('OPERATOR_PROFILE_FORBIDDEN', 'Not an admin'), /not an active administrator/u],
    [403, '/workshop/api/review/x', errorBody('FORBIDDEN', 'No'), /not permitted to GET/u],
    [404, '/workshop/api/operator/whoami', null, /operator route is not enabled/u],
  ])('blocks on %i from %s', async (status, path, body, reason) => {
    answer(status, body);
    const failure = await (await client()).json({ path, schema }).then(() => null, (error: unknown) => error as Error & { status: string });

    expect(failure).toMatchObject({ status: 'blocked', message: expect.stringMatching(reason) });
    expect(failure?.message).not.toContain(token);
  });

  it.each([
    [409, errorBody('DRAFT_REVISION_CONFLICT', 'The Workshop draft revision is stale'), 'DRAFT_REVISION_CONFLICT: The Workshop draft revision is stale'],
    [404, errorBody('NOT_FOUND', 'Missing'), 'NOT_FOUND: Missing'],
    [503, null, 'HTTP 503'],
  ])('fails on %i with the server code', async (status, body, reason) => {
    answer(status, body);
    await expect((await client()).json({ path: '/workshop/api/drafts/x', schema })).rejects.toMatchObject({
      status: 'failed',
      message: expect.stringContaining(reason),
    });
  });

  it('names the failure ID and Ray ID that find a rejected request in the server records', async () => {
    answer(500, errorBody('INTERNAL_ERROR', 'Failed'), { 'x-daoyuan-failure-id': FAILURE_ID, 'cf-ray': '8f0c1d2e3f4a5b6c-SJC' });
    await expect((await client()).json({ path: '/workshop/api/drafts/x', schema })).rejects.toThrow(
      `INTERNAL_ERROR: Failed (failure ${FAILURE_ID}, ray 8f0c1d2e3f4a5b6c-SJC)`,
    );
  });

  it('fails on an unrecognized body, with the rejected fields, or an unreachable server', async () => {
    answer(200, { schemaVersion: 2, data: {} });
    await expect((await client()).json({ path: '/workshop/api/x', schema })).rejects.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('unrecognized response'),
      cause: { issues: [{ path: ['schemaVersion'] }, { path: ['data', 'ok'] }] },
    });
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))));
    await expect((await client()).head('/workshop/api/x')).rejects.toMatchObject({
      status: 'failed',
      message: 'Could not reach https://preview.example.com/workshop/api/x',
    });
  });

  it('separates a non-JSON body from a body that breaks off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200 })));
    await expect((await client()).json({ path: '/workshop/api/x', schema })).rejects.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('HTTP 200 without JSON'),
    });

    const broken = new TypeError('terminated');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
      start(controller) {
        controller.error(broken);
      },
    }), { status: 200 })));
    await expect((await client()).json({ path: '/workshop/api/x', schema })).rejects.toMatchObject({
      status: 'failed',
      message: 'Could not read the response of GET https://preview.example.com/workshop/api/x',
      cause: broken,
    });
  });
});
