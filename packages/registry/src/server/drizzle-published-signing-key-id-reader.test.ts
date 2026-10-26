import { describe, expect, it, vi } from 'vitest';

import { createDrizzlePublishedSigningKeyIdReader } from './drizzle-published-signing-key-id-reader';

describe('published .dymod signing-key ID reader composition', () => {
  it('does not resolve environment or open the database when composed', () => {
    const execute = vi.fn();
    const guardedEnvironment = new Proxy({}, {
      get() {
        throw new Error('lazy reader composition must not resolve environment');
      },
      ownKeys() {
        throw new Error('lazy reader composition must not enumerate environment');
      },
    });

    expect(createDrizzlePublishedSigningKeyIdReader(execute, guardedEnvironment))
      .toEqual(expect.any(Function));
    expect(execute).not.toHaveBeenCalled();
  });
});
