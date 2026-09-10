import { describe, expect, it } from 'vitest';

import { unwrapValidationPersistenceResult } from './persistence-result';

describe('Workshop validation persistence failures', () => {
  it.each([
    ['VALIDATION_RATE_LIMITED', 60],
    ['VALIDATION_CAPACITY_EXCEEDED', 30],
    ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', undefined],
  ] as const)('preserves the %s reason and retry metadata', (code, retryAfterSeconds) => {
    let error: unknown;
    try {
      unwrapValidationPersistenceResult({
        ok: false,
        code,
        ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code });
    if (retryAfterSeconds === undefined) {
      expect(error).not.toHaveProperty('retryAfterSeconds');
    } else {
      expect(error).toMatchObject({ retryAfterSeconds });
    }
  });
});
