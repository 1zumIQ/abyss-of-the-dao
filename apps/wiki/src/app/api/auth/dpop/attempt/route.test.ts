import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_FAILURE_ID_HEADER,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  dpopAttemptCreateResponseCodec,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';

const repository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));

vi.mock('@daoyuan/auth/wiki/dpop-consumer', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/dpop-consumer')>(),
}));
vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeDpopAttemptRepository: () => repository,
}));

import { POST } from './route';

const ROUTE_URL = 'https://daoyuan.mayuworld.com/api/auth/dpop/attempt';
const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function createRequest(body: unknown = ATTEMPT, attested = true): Request {
  return new Request(ROUTE_URL, {
    method: 'POST',
    headers: {
      ...(attested ? {
        Origin: 'https://daoyuan.mayuworld.com',
        'Sec-Fetch-Site': 'same-origin',
      } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function brokenBody(cause: Error): ReadableStream {
  return new ReadableStream({ start(controller) { controller.error(cause); } });
}

describe('/api/auth/dpop/attempt', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', 'https://daoyuan.mayuworld.com');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', '123456789012345678');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', 'discord-secret');
    repository.create.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates a no-store bound attempt without exposing policy controls in its URL', async () => {
    const response = await POST(createRequest());
    const decoded = dpopAttemptCreateResponseCodec.decode(await response.json()).data;

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(decoded?.attempt).toEqual(ATTEMPT);
    expect(decoded?.pollSecret).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    const startUrl = new URL(decoded!.startUrl);
    expect(startUrl.pathname).toBe('/api/auth/discord/start');
    expect([...startUrl.searchParams.keys()]).toEqual(['mode', 'attemptId']);
    expect(startUrl.searchParams.get('mode')).toBe('dpop');
    expect(startUrl.searchParams.get('attemptId')).toBe(ATTEMPT.data.attemptId);
    expect(startUrl.searchParams.has('legalVersion')).toBe(false);
    expect(repository.create).toHaveBeenCalledWith(
      ATTEMPT,
      expect.stringMatching(/^[a-f0-9]{64}$/u),
      300,
    );
  });

  it('rejects policy overrides and requests without same-origin attestation', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await POST(createRequest({
      ...ATTEMPT,
      data: { ...ATTEMPT.data, scope: 'admin' },
    }))).status).toBe(400);
    expect((await POST(createRequest(ATTEMPT, false))).status).toBe(403);
    expect(errors).not.toHaveBeenCalled();
  });

  it('answers every body it cannot accept with the same opaque 400 and no report', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const attested = { Origin: 'https://daoyuan.mayuworld.com', 'Sec-Fetch-Site': 'same-origin' };
    const send = (body: BodyInit, contentType = 'application/json') => POST(new Request(ROUTE_URL, {
      method: 'POST', headers: { ...attested, 'Content-Type': contentType }, body, duplex: 'half',
    } as RequestInit));
    const responses = await Promise.all([
      send('{oops'),
      send(JSON.stringify('x'.repeat(8_192))),
      send(JSON.stringify(ATTEMPT), 'text/plain'),
      // workerd's error for a client that closed its connection mid-body.
      send(brokenBody(Object.assign(new Error('Network connection lost.'), { retryable: true }))),
    ]);
    const answers = await Promise.all(responses.map(async (response) => ({
      status: response.status, headers: [...response.headers], body: await response.text(),
    })));

    expect(answers[0]!.status).toBe(400);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(errors).not.toHaveBeenCalled();
  });

  it('reports a body this server could not read as a failure, not as a malformed request', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await POST(new Request(ROUTE_URL, {
      method: 'POST',
      headers: {
        Origin: 'https://daoyuan.mayuworld.com', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json',
      },
      body: brokenBody(new TypeError('stream is broken')),
      duplex: 'half',
    } as RequestInit));

    expect(response.status).toBe(503);
    const record = JSON.parse(String(errors.mock.calls[0]![0]));
    expect(record).toMatchObject({ stage: 'parse_request', failureId: response.headers.get(AUTH_FAILURE_ID_HEADER) });
    expect(JSON.stringify(record)).toContain('read-failed');
  });

  it('reports an unavailable attempt store with its original error and fixed stage', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = new Error('attempt store offline');
    repository.create.mockRejectedValueOnce(cause);
    const response = await POST(createRequest());
    expect(response.status).toBe(503);
    expect(response.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(JSON.parse(String(errors.mock.calls[0]![0])).failureId);
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'auth_request_failure', operation: 'create_dpop_attempt', stage: 'create_attempt',
      exception: { message: cause.message },
    });
    expect(JSON.stringify(errors.mock.calls)).not.toContain(ATTEMPT.data.jkt);
  });
});
