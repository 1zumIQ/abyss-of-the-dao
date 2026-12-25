import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { cliDefectStack, formatCliFailure, safeFailureCode } from './failure';

describe('CLI failure output', () => {
  it('keeps every aggregated failure and cause after the deployment outcome', () => {
    const registry = new Error('Registry Queue handoff failed', {
      cause: new Error('HTTP 500 from https://api.cloudflare.com/client/v4/queues?token=private'),
    });
    const sentry = new Error('Sentry release tracking failed', { cause: new Error('Authorization: Bearer sntrys_private') });
    const output = formatCliFailure(new AggregateError(
      [sentry, registry],
      'Worker was deployed, but Sentry release tracking and Registry Queue handoff failed',
    ), 'Workshop deployment command failed');

    expect(output.split('\n')).toEqual([
      'Worker was deployed, but Sentry release tracking and Registry Queue handoff failed',
      '  [1/2] Sentry release tracking failed',
      '    Cause: Authorization: Bearer [Redacted]',
      '  [2/2] Registry Queue handoff failed',
      '    Cause: HTTP 500 from https://api.cloudflare.com/client/v4/queues?[Redacted]',
    ]);
  });

  it('redacts secret assignments and bounds a cyclic cause chain', () => {
    const error = new Error('wrangler failed with CLOUDFLARE_API_TOKEN=abc123');
    error.cause = error;
    expect(formatCliFailure(error, 'failed')).toBe('wrangler failed with CLOUDFLARE_API_TOKEN=[Redacted]');
    expect(formatCliFailure(undefined, 'Workshop deployment command failed')).toBe('Workshop deployment command failed');
    expect(formatCliFailure(new Error('authorization: bearer abc.def'), 'failed')).toBe('authorization: bearer [Redacted]');
  });

  it('names rejected fields and codes, never a received value', () => {
    const parsed = z.object({ token: z.string(), nested: z.array(z.number()) })
      .safeParse({ token: 7, nested: [1, 'private-value'] });
    const output = formatCliFailure(new Error('Unreadable answer', { cause: parsed.error }), 'failed');
    expect(output).toBe('Unreadable answer\n  Cause: Schema mismatch (token: invalid_type, nested.1: invalid_type)');
  });

  it('drops the input a JSON parse error quotes and the paths of this machine', () => {
    const parse = (() => {
      try {
        return JSON.parse('sntrys_private') as unknown;
      } catch (error) {
        return error;
      }
    })();
    const output = formatCliFailure(new Error(`Cannot read ${join(homedir(), 'secrets/file.env')}`, { cause: parse }), 'failed');
    expect(output).not.toContain('sntrys');
    expect(output).toContain('Cannot read ~/secrets/file.env');
  });

  it('prints the stack of a defect only', async () => {
    const raised = (step: Effect.Effect<never, unknown>) => runPromise(step).catch((error: unknown) => error);
    const refusal = await raised(Effect.fail(new Error('refused')));
    expect(cliDefectStack(new Error('outer', { cause: refusal }))).toBeNull();

    const bug = await raised(Effect.sync(() => { throw new TypeError('not a function'); }));
    const wrapped = await raised(Effect.fail(new Error('Step failed', { cause: bug })));
    const stack = cliDefectStack(wrapped);
    expect(stack).toMatch(/^TypeError: not a function\n\s+at /u);
    expect(stack).toContain('tooling/cli/src/failure.test.ts');
    expect(stack).not.toContain(resolve(import.meta.dirname, '../../..'));
  });
});

describe('safeFailureCode', () => {
  const pattern = /^EXAMPLE_[A-Z_]+$/u;

  it('keeps an allow-listed code or message and replaces anything else', () => {
    expect(safeFailureCode(Object.assign(new Error('connect to db.internal'), { code: 'EXAMPLE_DOWN' }), pattern, 'FALLBACK'))
      .toBe('EXAMPLE_DOWN');
    expect(safeFailureCode(new Error('EXAMPLE_INVALID'), pattern, 'FALLBACK')).toBe('EXAMPLE_INVALID');
    expect(safeFailureCode(new Error('password=hunter2'), pattern, 'FALLBACK')).toBe('FALLBACK');
    expect(safeFailureCode('EXAMPLE_INVALID', pattern, 'FALLBACK')).toBe('FALLBACK');
    expect(safeFailureCode(new Error('EXAMPLE_INVALID'), /^EXAMPLE_[A-Z_]+$/gu, 'FALLBACK')).toBe('EXAMPLE_INVALID');
  });
});
