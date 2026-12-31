import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  dpopAttemptResultResponseCodec,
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

vi.mock('@daoyuan/auth/wiki/dpop-consumer', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/dpop-consumer')>(),
}));
vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeDpopAttemptRepository: () => repository,
}));

import { POST } from './route';

const URL = 'https://daoyuan.mayuworld.com/api/auth/dpop/attempt/result';
const POLL_SECRET = 'p'.repeat(43);
const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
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
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('consumes success once and returns only the bound grant without a Cookie', async () => {
    const completed = {
      status: 'completed' as const,
      attempt: ATTEMPT,
      secretDigest: createHash('sha256').update(POLL_SECRET).digest('hex'),
      result: { ok: true as const, grant: 'grant.payload.signature' },
    };
    repository.read.mockResolvedValueOnce(completed);
    repository.consume.mockResolvedValueOnce(completed);

    const response = await POST(resultRequest());
    const decoded = dpopAttemptResultResponseCodec.decode(await response.json()).data;

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(decoded).toMatchObject({
      status: 'succeeded',
      attempt: ATTEMPT,
      grant: 'grant.payload.signature',
    });
    expect(repository.consume).toHaveBeenCalledTimes(1);
  });

  it('keeps a matching in-progress attempt pending and rejects a wrong secret', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    repository.read.mockResolvedValueOnce({
      status: 'started',
      attempt: ATTEMPT,
      secretDigest: createHash('sha256').update(POLL_SECRET).digest('hex'),
    });
    expect(dpopAttemptResultResponseCodec.decode(await (await POST(resultRequest())).json()).data)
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
    expect(errors).not.toHaveBeenCalled();
  });

  it('reports polling infrastructure failure without request credentials', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = new Error('poll store offline');
    repository.read.mockRejectedValueOnce(cause);
    expect((await POST(resultRequest())).status).toBe(503);
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'auth_request_failure', operation: 'poll_dpop_attempt', stage: 'poll_attempt',
      exception: { message: cause.message },
    });
    expect(JSON.stringify(errors.mock.calls)).not.toContain(POLL_SECRET);
  });
});
