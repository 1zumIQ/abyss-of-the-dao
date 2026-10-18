import {
  EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  encodeEmbedCookieProbeResponse,
} from '@daoyuan/auth/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDefaultBrowserAuthPorts } from './default-adapters';
import type { AuthAdapterFailure } from './types';

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

async function probeWithResponses(...responses: Array<Response | Error>) {
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  for (const response of responses) {
    if (response instanceof Error) fetchMock.mockRejectedValueOnce(response);
    else fetchMock.mockResolvedValueOnce(response);
  }
  return createDefaultBrowserAuthPorts().http.probeEmbedCookie(
    new AbortController().signal,
  );
}

describe('default embed Cookie probe HTTP adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('performs one issue/confirm round trip and returns only capability evidence', async () => {
    const challenge = 'a'.repeat(43);
    const result = await probeWithResponses(
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      })),
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'confirmed',
        cookieRoundTrip: 'available',
      })),
    );

    expect(result).toEqual({ kind: 'success', value: 'available' });
    expect(fetch).toHaveBeenNthCalledWith(1, '/api/auth/embed/cookie-probe', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    }));
    expect(fetch).toHaveBeenNthCalledWith(2, '/api/auth/embed/cookie-probe', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    }));
  });

  it('returns capability-unavailable only for a valid explicit missed round trip', async () => {
    const challenge = 'a'.repeat(43);
    const result = await probeWithResponses(
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'issued',
        challenge,
      })),
      jsonResponse(encodeEmbedCookieProbeResponse({
        operation: 'confirmed',
        cookieRoundTrip: 'unavailable',
      })),
    );

    expect(result).toEqual({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
  });

  it.each<readonly [string, Response | Error, AuthAdapterFailure]>([
    [
      'network rejection',
      new TypeError('offline'),
      { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
    ],
    [
      'server unavailability',
      new Response(null, { status: 503 }),
      { kind: 'retryable', stage: 'capability-probe', reason: 'server-unavailable' },
    ],
    [
      'non-JSON success',
      new Response('<html>', { status: 200 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'response-not-json' },
    ],
    [
      'invalid current schema',
      jsonResponse({
        schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
        data: { operation: 'issued', challenge: 'short' },
      }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'invalid-schema' },
    ],
    [
      'unknown future schema',
      jsonResponse({
        schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION + 1,
        data: { operation: 'issued', challenge: 'a'.repeat(43) },
      }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'unsupported-schema' },
    ],
    [
      'invalid request',
      new Response(null, { status: 400 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'invalid-request' },
    ],
    [
      'unauthorized request',
      new Response(null, { status: 401 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'unauthorized' },
    ],
    [
      'forbidden request',
      new Response(null, { status: 403 }),
      { kind: 'terminal', stage: 'capability-probe', reason: 'forbidden' },
    ],
    [
      'unexpected status',
      new Response(null, { status: 418 }),
      {
        kind: 'terminal',
        stage: 'capability-probe',
        reason: 'unexpected-http-status',
        status: 418,
      },
    ],
  ])('preserves %s without converting it to capability-unavailable', async (
    _label,
    response,
    failure,
  ) => {
    const result = await probeWithResponses(response);

    expect(result).toEqual({ kind: 'failure', failure });
  });
});
