import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  decodeDpopAttemptResultResponse,
  encodeBoundDpopAttempt,
  encodeDpopAttemptResultRequest,
} from '@daoyuan/auth/contracts';

const repository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));

vi.mock('@/modules/auth/dpop-consumer/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/auth/dpop-consumer/server')>(),
  createRuntimeDpopAttemptRepository: () => repository,
}));

import { POST } from './route';

const URL = 'https://daoyuan.mayuworld.com/api/auth/dpop/attempt/result';
const POLL_SECRET = 'p'.repeat(43);
const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
});

function resultRequest(secret = POLL_SECRET): Request {
  return new Request(URL, {
    method: 'POST',
    headers: {
      Origin: 'https://daoyuan.mayuworld.com',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(encodeDpopAttemptResultRequest({
      attempt: ATTEMPT,
      pollSecret: secret,
    })),
  });
}

describe('/api/auth/dpop/attempt/result', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('consumes success once and returns a short bound token without a Cookie', async () => {
    const completed = {
      status: 'completed' as const,
      attempt: ATTEMPT,
      secretDigest: createHash('sha256').update(POLL_SECRET).digest('hex'),
      result: { ok: true as const, subject: 'b'.repeat(64) },
    };
    repository.read.mockResolvedValueOnce(completed);
    repository.consume.mockResolvedValueOnce(completed);

    const response = await POST(resultRequest());
    const decoded = decodeDpopAttemptResultResponse(await response.json());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(decoded).toMatchObject({
      status: 'succeeded',
      attempt: ATTEMPT,
      accessToken: expect.any(String),
    });
    expect(Date.parse(decoded!.status === 'succeeded' ? decoded!.expiresAt : ''))
      .toBeGreaterThan(Date.now());
    expect(repository.consume).toHaveBeenCalledTimes(1);
  });

  it('keeps a matching in-progress attempt pending and rejects a wrong secret', async () => {
    repository.read.mockResolvedValueOnce({
      status: 'started',
      attempt: ATTEMPT,
      secretDigest: createHash('sha256').update(POLL_SECRET).digest('hex'),
    });
    expect(decodeDpopAttemptResultResponse(await (await POST(resultRequest())).json()))
      .toEqual({ status: 'pending' });
    expect(repository.consume).not.toHaveBeenCalled();

    repository.read.mockResolvedValueOnce({
      status: 'completed',
      attempt: ATTEMPT,
      secretDigest: createHash('sha256').update(POLL_SECRET).digest('hex'),
      result: { ok: false, error: 'failed' },
    });
    expect((await POST(resultRequest('x'.repeat(43)))).status).toBe(401);
    expect(repository.consume).not.toHaveBeenCalled();
  });
});
