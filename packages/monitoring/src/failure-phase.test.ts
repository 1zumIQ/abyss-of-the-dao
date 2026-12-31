import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import {
  readFailureErrorChain,
  readFailurePhase,
  readRuntimeFailureFacts,
  recordFailurePhase,
  runFailurePhase,
  runFailurePhaseSync,
  serializeFailure,
  transferFailurePhase,
} from '@daoyuan/monitoring/failure-phase';
import { runInvocation } from '@daoyuan/monitoring/invocation';
import { traceOperation } from '@daoyuan/monitoring/tracing';

afterEach(() => vi.restoreAllMocks());

describe('shared failure-phase diagnostics', () => {
  it('loads in Node tooling that selects Cloudflare app adapters', () => {
    const output = execFileSync(process.execPath, [
      '--conditions=react-server', '--conditions=cloudflare', '--input-type=module',
      '--eval', `
        import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
        console.log(await runFailurePhase('tooling.read', async () => 42));
      `,
    ], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' });
    expect(output.trim()).toBe('42');
  });

  it('keeps the deepest synchronous phase and original error inside an async operation', async () => {
    const error = Object.freeze(new Error('private input'));
    const readings = [100, 103, 120, 140];
    const now = () => readings.shift()!;
    await expect(runFailurePhase('read', () => (
      runFailurePhaseSync('decode', () => { throw error; }, now)
    ), now)).rejects.toBe(error);
    expect(readFailurePhase(error)).toEqual({ phase: 'decode', durationMs: 17 });
  });

  it('isolates concurrent failures and leaves primitive throws unchanged', async () => {
    const first = new Error('first');
    const second = new Error('second');
    const results = await Promise.allSettled([
      runFailurePhase('read', async () => { throw first; }),
      runFailurePhase('write', async () => { throw second; }),
    ]);
    expect(results).toEqual([
      { status: 'rejected', reason: first }, { status: 'rejected', reason: second },
    ]);
    expect(readFailurePhase(first)?.phase).toBe('read');
    expect(readFailurePhase(second)?.phase).toBe('write');
    await expect(runFailurePhase('read', async () => { throw 'private'; })).rejects.toBe('private');
    expect(readFailurePhase('private')).toBeUndefined();
  });

  it('transfers the original classification source without exposing it in diagnostics', () => {
    const cause = Object.assign(new Error('private provider URL'), { code: 'ETIMEDOUT' });
    const source = new Error('wrapped', { cause });
    recordFailurePhase(source, 'redis.read', 12.4);
    const mapped = new Error('owner error');
    transferFailurePhase(source, mapped);
    recordFailurePhase(mapped, 'outer', 99);
    expect(readFailurePhase(mapped)).toEqual({ phase: 'redis.read', durationMs: 12 });
    expect(readFailureErrorChain(mapped)).toEqual([source, cause]);
  });

  it('reads the phase and facts from the error and every cause its report covers', () => {
    const origin = new TypeError('origin');
    let reported: Error = origin;
    for (let index = 0; index < REPORTED_FAILURE_LIMITS.causes; index += 1) {
      reported = new Error(`wrapper ${index}`, { cause: reported });
    }
    const beyond = new Error('beyond', { cause: reported });
    expect(readFailureErrorChain(reported)).toHaveLength(REPORTED_FAILURE_LIMITS.causes + 1);
    expect(readRuntimeFailureFacts(reported).errorType).toBe('TypeError');
    expect(readRuntimeFailureFacts(beyond).errorType).toBe('Error');

    recordFailurePhase(origin, 'origin.read', 3);
    expect(readFailurePhase(reported)).toEqual({ phase: 'origin.read', durationMs: 3 });
    expect(readFailurePhase(beyond)).toBeUndefined();
  });

  it('does not attach failure diagnostics when only tracing an operation', async () => {
    const result = { complete: true };
    await expect(traceOperation('business.read', async () => result)).resolves.toBe(result);
    const error = new Error('caller owned');
    await expect(traceOperation('business.read', () => { throw error; })).rejects.toBe(error);
    expect(readFailurePhase(error)).toBeUndefined();
  });

  it('projects documented runtime flags and the original exception with its cause chain', () => {
    const remote = Object.assign(new Error('Durable Object storage state'), {
      retryable: true, overloaded: false, remote: true,
    });
    const mapped = new Error('Notification storage is unavailable', { cause: remote });
    recordFailurePhase(mapped, 'notifications.read', 3);
    expect(readRuntimeFailureFacts(new Error('owner mapping', { cause: mapped }))).toEqual({
      errorType: 'Error', retryable: true, overloaded: false, remote: true,
      exception: {
        name: 'Error', message: 'owner mapping', stack: expect.any(String),
        cause: {
          name: 'Error', message: 'Notification storage is unavailable', stack: expect.any(String),
          cause: {
            name: 'Error', message: 'Durable Object storage state', stack: expect.any(String),
            properties: { retryable: true, overloaded: false, remote: true },
          },
        },
      },
      invocation: expect.any(Object),
    });
    expect(readRuntimeFailureFacts(new DOMException('aborted', 'AbortError'))).toMatchObject({
      errorType: 'AbortError', exception: { name: 'AbortError', message: 'aborted' },
    });
    expect(readRuntimeFailureFacts(Object.assign(new Error('x'), { name: 'ProviderError' })).errorType)
      .toBe('ProviderError');
    expect(readRuntimeFailureFacts('timeout')).toEqual({
      errorType: 'non_error', exception: { name: 'string', message: 'timeout' }, invocation: expect.any(Object),
    });
  });

  it('names the invocation and the isolate a failure happened in', async () => {
    const facts = await runInvocation(
      { trigger: 'queue', operation: 'registry_metadata_delivery', workItemId: 'message-1' },
      async () => readRuntimeFailureFacts(new Error('failed')),
    );
    expect(facts.invocation).toMatchObject({
      isolateId: expect.stringMatching(/^[0-9a-f]{16}$/u),
      trigger: 'queue',
      operation: 'registry_metadata_delivery',
      workItemId: 'message-1',
    });
  });

  it('serializes the original failure behind an owner mapping without credentials or getters', () => {
    const original = Object.assign(new Error(
      'Internal error in Durable Object storage caused object to be reset; reference = v3t0s5c1qe58cc5uuetkleu8',
    ), {
      retryable: true,
      providerStatus: 503,
      request: { url: 'https://provider.example/v1/items?X-Amz-Signature=provider-token', headers: { Authorization: 'Bearer provider-token' } },
      accessToken: 'provider-token',
    });
    const getter = vi.fn(() => 'application getter');
    Object.defineProperty(original, 'detail', { enumerable: true, get: getter });
    recordFailurePhase(original, 'registry.read', 4);
    const mapped = new Error('Registry read failed: "https://r2.example/current.json?token=provider-token#v1"');
    transferFailurePhase(original, mapped);

    expect(serializeFailure(mapped)).toEqual({
      name: 'Error', message: 'Registry read failed: "https://r2.example/current.json?[Redacted]#v1"',
      stack: expect.stringContaining('https://r2.example/current.json?[Redacted]#v1'),
      origin: {
        name: 'Error', message: original.message, stack: expect.any(String),
        properties: {
          retryable: true,
          providerStatus: 503,
          request: { url: 'https://provider.example/v1/items?[Redacted]', headers: { Authorization: '[Redacted]' } },
          accessToken: '[Redacted]',
        },
      },
    });
    expect(JSON.stringify(serializeFailure(mapped))).not.toContain('provider-token');
    // Neither the error text nor its properties come from an application getter.
    expect(serializeFailure(Object.defineProperties({}, {
      message: { get: getter }, detail: { get: getter, enumerable: true },
      query: { get: getter, enumerable: true }, params: { get: getter, enumerable: true },
    }))).toEqual({ name: 'Object', message: '' });
    expect(getter).not.toHaveBeenCalled();
  });

  it.each([
    ['multiline', 'raw-discord-id\nprivate-bound-value'],
    ['long', `raw-discord-id-${'x'.repeat(20_000)}\nprivate-bound-value`],
  ])('excludes %s bound query values while preserving SQL, frames and the driver cause', (_kind, boundValue) => {
    const query = 'select "discord_id", \'$&\' from "profiles" where "discord_id" = $1';
    const cause = Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
    const error = Object.assign(new Error(`Failed query: ${query}\nparams: ${boundValue}`), {
      query, params: [boundValue], cause, stage: 'profile_lookup',
    });
    error.stack = `Error: ${error.message}\n    at lookup (profile.ts:42:7)`;

    const serialized = serializeFailure(error);
    expect(serialized).toEqual({
      name: 'Error', message: `Failed query: ${query}`,
      stack: `Error: Failed query: ${query}\n    at lookup (profile.ts:42:7)`,
      properties: { query, params: '[Redacted]', stage: 'profile_lookup' },
      cause: {
        name: 'Error', message: cause.message, stack: expect.any(String),
        properties: { code: 'ECONNRESET' },
      },
    });
    const logged = JSON.stringify(serialized);
    expect(logged).not.toContain('raw-discord-id');
    expect(logged).not.toContain('private-bound-value');
  });

  it('preserves ordinary error text and unrelated query properties', () => {
    const message = 'Lookup failed for identifier 123456789012345678\nparams: diagnostic context';
    const error = Object.assign(new Error(message), { query: 'lookup', params: ['diagnostic context'] });
    expect(serializeFailure(error)).toEqual({
      name: 'Error', message, stack: error.stack,
      properties: { query: 'lookup', params: ['diagnostic context'] },
    });
  });

  it('records a Zod error by its issues once, without Zod internals or the parsed input', () => {
    const parsed = z.strictObject({ runId: z.uuid(), attempt: z.string() })
      .safeParse({ runId: 'private-input-value', attempt: 7, extra: true }, { reportInput: true });
    const error = new Error('Workflow input is invalid', { cause: parsed.error });

    const serialized = serializeFailure(error);

    expect(serialized.cause).toEqual({
      name: 'ZodError',
      message: '3 issues',
      stack: expect.stringMatching(/^ZodError: 3 issues(?:\n    at |$)/u),
      properties: {
        issues: [
          { path: ['runId'], code: 'invalid_format', message: expect.any(String) },
          { path: ['attempt'], code: 'invalid_type', expected: 'string', message: expect.any(String) },
          { path: [], code: 'unrecognized_keys', message: expect.any(String) },
        ],
      },
    });
    const logged = JSON.stringify(serialized);
    expect(logged.split('invalid_format')).toHaveLength(2);
    expect(logged).not.toContain('_zod');
    expect(logged).not.toContain('private-input-value');
  });

  it('keeps call frames when replacing a lazy Zod stack header', () => {
    const error = z.number().safeParse('private', { reportInput: true }).error!;
    error.stack = `ZodError: ${error.message}\n    at parseInput (input.ts:7:3)`;
    expect(serializeFailure(error).stack).toBe('ZodError: 1 issue\n    at parseInput (input.ts:7:3)');
  });

  it('bounds circular causes and serializes primitive throws', () => {
    const first = new Error('first');
    const second = new Error('second', { cause: first });
    Object.assign(first, { cause: second });
    expect(serializeFailure(second)).toMatchObject({
      message: 'second', cause: { message: 'first', cause: { name: 'Circular' } },
    });
    expect(serializeFailure(undefined)).toEqual({ name: 'undefined', message: 'undefined' });
  });

  it('treats framework navigation as control flow rather than a failed phase', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), {
      digest: 'NEXT_REDIRECT;replace;/workshop/login;307;',
    });
    await expect(runFailurePhase('draft_read', async () => { throw redirect; })).rejects.toBe(redirect);
    expect(readFailurePhase(redirect)).toBeUndefined();
  });
});
