import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_FAILURE_ID_HEADER,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  dpopTokenExchangeErrorCodec,
  dpopTokenExchangeSuccessCodec,
  encodeDpopTokenExchangeRequest,
  type DpopTokenExchangeError,
} from '@daoyuan/auth/contracts';

const exchange = vi.hoisted(() => vi.fn());

vi.mock('@daoyuan/auth/wiki/dpop-consumer', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/dpop-consumer')>(),
  exchangeDpopConsumerToken: exchange,
}));
vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeDpopReplayPort: () => ({ claimProof: vi.fn() }),
}));

import { POST } from './route';

function request(body: unknown = encodeDpopTokenExchangeRequest({
  grant: 'grant.payload.signature',
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
})): Request {
  return new Request('https://wiki.internal/api/auth/dpop/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      DPoP: 'proof.header.signature',
    },
    body: JSON.stringify(body),
  });
}

describe('/api/auth/dpop/token', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', 'https://preview.daoyuan.example');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns a no-store success envelope without setting a Cookie', async () => {
    exchange.mockResolvedValue({
      kind: 'success',
      value: {
        consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        tokenType: 'DPoP',
        accessToken: 'access.payload.signature',
        expiresAt: '2026-07-24T08:05:00.000Z',
      },
    });

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(dpopTokenExchangeSuccessCodec.decode(await response.json()).data).toEqual({
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      tokenType: 'DPoP',
      accessToken: 'access.payload.signature',
      expiresAt: '2026-07-24T08:05:00.000Z',
    });
  });

  it('rejects unsupported or oversized boundary input with invalid-request', async () => {
    exchange.mockResolvedValue({ kind: 'error', error: 'reauth-required' });
    const current = encodeDpopTokenExchangeRequest({
      grant: 'grant.payload.signature',
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    });
    const unsupported = await POST(request({ ...current, schemaVersion: 99 }));
    expect(unsupported.status).toBe(400);
    expect(dpopTokenExchangeErrorCodec.decode(await unsupported.json()).data)
      .toEqual({ error: 'invalid-request' });
    expect(exchange).not.toHaveBeenCalled();

    const oversizedRequest = request(current);
    oversizedRequest.headers.set('Content-Length', '9000');
    const oversized = await POST(oversizedRequest);
    expect(oversized.status).toBe(400);
    expect(dpopTokenExchangeErrorCodec.decode(await oversized.json()).data)
      .toEqual({ error: 'invalid-request' });
    expect(exchange).not.toHaveBeenCalled();

    const accepted = await POST(request(current));
    expect(accepted.status).toBe(401);
    expect(dpopTokenExchangeErrorCodec.decode(await accepted.json()).data)
      .toEqual({ error: 'reauth-required' });
  });

  it.each([
    ['invalid-dpop-proof', 400],
    ['reauth-required', 401],
    ['consumer-not-authorized', 403],
    ['rate-limited', 429],
    ['service-unavailable', 503],
  ] as const)('maps %s to the exact typed status', async (error, status) => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    exchange.mockResolvedValue({
      kind: 'error',
      error: error satisfies DpopTokenExchangeError,
      ...(error === 'rate-limited' ? { retryAfterSeconds: 19 } : {}),
    });

    const response = await POST(request());
    expect(response.status).toBe(status);
    if (status === 503) {
      expect(output).toHaveBeenCalledOnce();
      expect(response.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(JSON.parse(String(output.mock.calls[0]?.[0])).failureId);
      expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toMatchObject({ event: 'auth_request_failure', operation: 'exchange_dpop_token', stage: 'exchange' });
    } else expect(output).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(dpopTokenExchangeErrorCodec.decode(await response.json()).data).toEqual({ error });
    expect(response.headers.get('retry-after')).toBe(
      error === 'rate-limited' ? '19' : null,
    );
  });
});
