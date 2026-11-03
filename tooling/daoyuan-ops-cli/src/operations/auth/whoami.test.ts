import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { OPERATOR_TOKEN_VARIABLE } from '@daoyuan/cli/credentials';
import { OperationOutcomeError } from '@daoyuan/cli/operation';
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import whoami from './whoami';

const token = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const operator = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  roles: ['admin'],
};

afterEach(() => { vi.unstubAllGlobals(); });

async function run(response: Response | Error, environment: Record<string, string> = { [OPERATOR_TOKEN_VARIABLE]: token }) {
  const fetch = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fetch);
  const home = await mkdtemp(join(tmpdir(), 'daoyuan-whoami-'));
  const { context, steps } = await createTestOperationContext({ environment: { HOME: home, ...environment } });
  const outcome = await whoami.run({ target: 'preview' }, context).catch((error: unknown) => error);
  return { outcome, steps, fetch };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('auth whoami', () => {
  it('reports the verified administrator of the target server', async () => {
    const { outcome, fetch } = await run(json(200, {
      schemaVersion: 1,
      data: { environment: 'preview', operator, permissions: ['identity.read'] },
    }));

    expect(outcome).toMatchObject({
      status: 'passed',
      data: {
        target: 'preview',
        endpoint: 'https://preview.daoyuan.mayuworld.com/workshop/api/operator/whoami',
        credential: { source: 'environment', fingerprint: expect.stringMatching(/^[0-9a-f]{12}$/u) },
        operator,
        permissions: ['identity.read'],
      },
    });
    expect(fetch).toHaveBeenCalledWith(
      'https://preview.daoyuan.mayuworld.com/workshop/api/operator/whoami',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
        redirect: 'error',
      }),
    );
  });

  it('is blocked without a credential and never calls the server', async () => {
    const { outcome, fetch } = await run(json(200, {}), {});

    expect(outcome).toBeInstanceOf(OperationOutcomeError);
    expect(outcome).toMatchObject({ status: 'blocked', missing: [OPERATOR_TOKEN_VARIABLE] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [json(401, { schemaVersion: 1, data: { code: 'UNAUTHORIZED', message: 'no' } }), 'blocked', /rejected the operator token/u],
    [json(403, { schemaVersion: 1, data: { code: 'OPERATOR_PROFILE_FORBIDDEN', message: 'The configured operator Profile is not active.' } }), 'blocked', /OPERATOR_PROFILE_FORBIDDEN: The configured operator Profile is not active/u],
    [new Response(null, { status: 404 }), 'blocked', /not enabled on preview/u],
    [json(503, { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'later' } }), 'failed', /SERVICE_UNAVAILABLE: later/u],
    [json(200, { schemaVersion: 2, data: {} }), 'failed', /unrecognized identity response/u],
    [json(200, { schemaVersion: 1, data: { environment: 'production', operator, permissions: [] } }), 'failed', /environment production, not preview/u],
    [new TypeError('fetch failed'), 'failed', /Could not reach/u],
  ] as const)('maps a server answer to an operation outcome (%#)', async (response, status, message) => {
    const { outcome } = await run(response);

    expect(outcome).toBeInstanceOf(OperationOutcomeError);
    expect(outcome).toMatchObject({ status, message: expect.stringMatching(message) });
  });

  it('records the server query as its own step', async () => {
    const { steps } = await run(new Response(null, { status: 404 }));

    expect(steps.map(({ name, status }) => [name, status])).toEqual([
      ['resolve-credential', 'passed'],
      ['query-operator-route', 'blocked'],
    ]);
  });
});
