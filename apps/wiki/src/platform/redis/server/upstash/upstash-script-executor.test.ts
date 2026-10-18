/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import { errors } from '@upstash/redis';
import {
  createRedisScriptExecutor,
  isExplicitNoScriptError,
} from './upstash-script-executor';

const TEST_SCRIPT = 'return ARGV[1]';

function harness() {
  const script = {
    evalsha: vi.fn<(keys: string[], args: string[]) => Promise<unknown>>(),
    eval: vi.fn<(keys: string[], args: string[]) => Promise<unknown>>(),
  };
  const createScript = vi.fn(() => script);
  const executor = createRedisScriptExecutor({ createScript } as never, TEST_SCRIPT);
  return { createScript, executor, script };
}

describe('createRedisScriptExecutor', () => {
  it('reuses one cached script and sends only EVALSHA on the warm path', async () => {
    const { createScript, executor, script } = harness();
    script.evalsha.mockResolvedValueOnce(['first']).mockResolvedValueOnce(['second']);

    await expect(executor.execute(['counts'], ['1'])).resolves.toEqual(['first']);
    await expect(executor.execute(['counts'], ['2'])).resolves.toEqual(['second']);

    expect(createScript).toHaveBeenCalledTimes(1);
    expect(createScript).toHaveBeenCalledWith(TEST_SCRIPT);
    expect(script.evalsha).toHaveBeenNthCalledWith(1, ['counts'], ['1']);
    expect(script.evalsha).toHaveBeenNthCalledWith(2, ['counts'], ['2']);
    expect(script.eval).not.toHaveBeenCalled();
  });

  it('performs exactly one EVAL fallback for an explicit Redis NOSCRIPT miss', async () => {
    const { executor, script } = harness();
    script.evalsha
      .mockRejectedValueOnce(new errors.UpstashError('NOSCRIPT No matching script. Please use EVAL.'))
      .mockResolvedValueOnce(['warm']);
    script.eval.mockResolvedValueOnce(['cold']);

    await expect(executor.execute(['counts'], ['cold-args'])).resolves.toEqual(['cold']);
    await expect(executor.execute(['counts'], ['warm-args'])).resolves.toEqual(['warm']);

    expect(script.evalsha).toHaveBeenCalledTimes(2);
    expect(script.eval).toHaveBeenCalledTimes(1);
    expect(script.eval).toHaveBeenCalledWith(['counts'], ['cold-args']);
  });

  it.each([
    ['network error mentioning a noscript hostname', new TypeError('network failure at noscript.invalid')],
    ['abort', new DOMException('request aborted', 'AbortError')],
    ['timeout', new DOMException('deadline exceeded', 'TimeoutError')],
    ['operational Redis error', new errors.UpstashError('WRONGTYPE NOSCRIPT is not the leading token')],
    ['generic Redis error', new errors.UpstashError('ERR upstream unavailable')],
  ])('never falls back for %s', async (_label, error) => {
    const { executor, script } = harness();
    script.evalsha.mockRejectedValueOnce(error);

    await expect(executor.execute(['counts'], ['args'])).rejects.toBe(error);
    expect(script.evalsha).toHaveBeenCalledTimes(1);
    expect(script.eval).not.toHaveBeenCalled();
  });

  it('returns malformed results to repository validation without replaying the script', async () => {
    const { executor, script } = harness();
    const malformed = { result: 'not-an-array' };
    script.evalsha.mockResolvedValueOnce(malformed);

    await expect(executor.execute(['counts'], ['args'])).resolves.toBe(malformed);
    expect(script.eval).not.toHaveBeenCalled();
  });

  it('does not issue a third request when the cold EVAL fallback fails', async () => {
    const { executor, script } = harness();
    const fallbackFailure = new TypeError('response lost after EVAL');
    script.evalsha.mockRejectedValueOnce(
      new errors.UpstashError('Command failed: NOSCRIPT No matching script'),
    );
    script.eval.mockRejectedValueOnce(fallbackFailure);

    await expect(executor.execute(['counts'], ['args'])).rejects.toBe(fallbackFailure);
    expect(script.evalsha).toHaveBeenCalledTimes(1);
    expect(script.eval).toHaveBeenCalledTimes(1);
  });
});

describe('isExplicitNoScriptError', () => {
  it('accepts only a leading NOSCRIPT token from the Upstash error type', () => {
    expect(isExplicitNoScriptError(new errors.UpstashError('NOSCRIPT missing'))).toBe(true);
    expect(isExplicitNoScriptError(new errors.UpstashError('Command failed: NOSCRIPT missing'))).toBe(true);
    expect(isExplicitNoScriptError(new errors.UpstashError('ERR contains NOSCRIPT later'))).toBe(false);
    expect(isExplicitNoScriptError(new Error('NOSCRIPT missing'))).toBe(false);
  });
});
