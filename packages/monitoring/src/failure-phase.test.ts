import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  readFailureErrorChain,
  readFailurePhase,
  recordFailurePhase,
  runFailurePhase,
  runFailurePhaseSync,
  transferFailurePhase,
} from '@daoyuan/monitoring/failure-phase';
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
    vi.spyOn(performance, 'now')
      .mockReturnValueOnce(100).mockReturnValueOnce(103)
      .mockReturnValueOnce(120).mockReturnValueOnce(140);
    await expect(runFailurePhase('read', () => (
      runFailurePhaseSync('decode', () => { throw error; })
    ))).rejects.toBe(error);
    expect(readFailurePhase(error)).toEqual({ phase: 'decode', durationMs: 17 });
    expect(JSON.stringify(readFailurePhase(error))).not.toContain('private');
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
    expect(JSON.stringify(readFailurePhase(mapped))).not.toContain('private');
  });

  it('does not attach failure diagnostics when only tracing an operation', async () => {
    const result = { complete: true };
    await expect(traceOperation('business.read', async () => result)).resolves.toBe(result);
    const error = new Error('caller owned');
    await expect(traceOperation('business.read', () => { throw error; })).rejects.toBe(error);
    expect(readFailurePhase(error)).toBeUndefined();
  });
});
