// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_FAILURE_ID_HEADER } from '@daoyuan/auth/contracts';

import { defineAuthRoute } from './route';

function failureRecords(output: { mock: { calls: unknown[][] } }) {
  return output.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Auth route failure boundary', () => {
  it('reports a failure the route did not answer once, as a defect at the step it reached', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => {});
    const route = defineAuthRoute({
      operation: 'read_example',
      async handler(_request, { stage }) {
        stage('read_store');
        throw new Error('store unavailable');
      },
    });

    const response = await route(new Request('https://wiki.example/api/auth/example'));

    expect(response.status).toBe(503);
    const records = failureRecords(output);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      event: 'auth_request_failure', operation: 'read_example', stage: 'read_store', failureKind: 'defect',
    });
    expect(response.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(records[0]!.failureId);
  });

  it('answers a browser write from another origin before any work, without a report', async () => {
    const output = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = vi.fn(() => new Response(null, { status: 204 }));
    const route = defineAuthRoute({ operation: 'write_example', attestation: 'browser-write', handler });

    const response = await route(new Request('https://wiki.example/api/auth/example', {
      method: 'POST',
      headers: { Origin: 'https://elsewhere.example', 'Sec-Fetch-Site': 'cross-site' },
    }));

    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(handler).not.toHaveBeenCalled();
    expect(output).not.toHaveBeenCalled();
  });
});
