/**
 * @vitest-environment node
 */

import { errors } from '@upstash/redis';
import { readFailurePhase, readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RedisStore } from '../redis-store';
import { createUpstashRedisStore } from './redis-store';

// Distinctive stand-ins for the credentials Auth repositories keep in keys, values and script arguments.
const externalAttemptId = 'attempt-5f1c9e2a7b3d4e6f';
const sessionToken = 'session-token-8d2b4f6a1c3e5a7b';
const attemptId = 'attempt-3c7e9a1b5d2f4c6e';
const dpopGrant = 'eyJhbGciOiJFUzI1NiJ9.dpop-grant-6a8c0e2f.c2lnbmF0dXJl';
const credentials = [externalAttemptId, sessionToken, attemptId, dpopGrant];

const externalKey = `daoyuan:auth:preview:external-embed-attempt:v2:${externalAttemptId}`;
const attemptKey = `daoyuan:auth:preview:dpop-attempt:v2:${attemptId}`;

/** A store whose Upstash REST endpoint answers every command with `response`. */
function storeAnswering(response: () => Response): RedisStore {
  vi.stubGlobal('fetch', vi.fn(async () => response()));
  return createUpstashRedisStore({
    url: 'https://redis.example',
    token: 'rest-token',
    failurePhasePrefix: 'test.redis',
    retry: false,
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Redis store failures', () => {
  it.each([
    {
      command: 'SET NX with a sensitive value',
      response: () => Response.json({ error: 'ERR max requests limit exceeded' }, { status: 400 }),
      run: (store: RedisStore) => store.setIfAbsentWithExpiry(
        externalKey, { schemaVersion: 1, data: { sessionToken } }, { seconds: 60 },
      ),
      error: errors.UpstashError, errorType: 'UpstashError', phase: 'test.redis.set', detail: 'ERR max requests limit exceeded',
    },
    {
      command: 'GETDEL of an external attempt',
      response: () => Response.json({ error: 'WRONGPASS invalid password' }, { status: 401 }),
      run: (store: RedisStore) => store.getAndDelete(externalKey),
      error: errors.UpstashError, errorType: 'UpstashError', phase: 'test.redis.getdel', detail: 'WRONGPASS invalid password',
    },
    {
      command: 'script completing a DPoP attempt with its grant',
      response: () => Response.json({ error: 'ERR max request size exceeded' }, { status: 400 }),
      run: (store: RedisStore) => store.createScript('return 1').execute(
        [attemptKey], [JSON.stringify({ ok: true, grant: dpopGrant })],
      ),
      error: errors.UpstashError, errorType: 'UpstashError', phase: 'test.redis.script', detail: 'ERR max request size exceeded',
    },
    {
      command: 'GETDEL Redis does not know',
      response: () => Response.json({
        error: `ERR unknown command 'getdel', with args beginning with: '${externalKey}' `,
      }),
      run: (store: RedisStore) => store.getAndDelete(externalKey),
      error: errors.UpstashError, errorType: 'UpstashError', phase: 'test.redis.getdel', detail: "ERR unknown command 'getdel'",
    },
    {
      command: 'GET answered with an unparseable session token',
      response: () => new Response(`upstream reply {"result":"${sessionToken}"`),
      run: (store: RedisStore) => store.get(attemptKey),
      error: errors.UpstashJSONParseError, errorType: 'SyntaxError', phase: 'test.redis.get', detail: 'Unable to parse response body',
    },
  ])('reports a failed $command without its credentials', async ({ response, run, error, errorType, phase, detail }) => {
    const failure: unknown = await run(storeAnswering(response)).catch((thrown: unknown) => thrown);
    const facts = readRuntimeFailureFacts(failure);
    const reported = JSON.stringify(facts);

    for (const credential of credentials) expect(reported).not.toContain(credential);
    expect(failure).toBeInstanceOf(error);
    expect(facts).toMatchObject({ errorType, exception: { message: expect.stringContaining(detail) } });
    expect(facts.exception?.message).toContain(phase);
    expect(readFailurePhase(failure)?.phase).toBe(phase);
  });
});
