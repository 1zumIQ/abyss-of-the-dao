import { describe, expect, it } from '@jest/globals';

import { createDrizzlePublishedSigningKeyIdReader } from './drizzle-published-signing-key-id-reader';

describe('published .dymod signing-key ID reader composition', () => {
  it('does not resolve environment or initialize the database when composed', () => {
    const guardedEnvironment = new Proxy({}, {
      get() {
        throw new Error('lazy reader composition must not resolve environment');
      },
      ownKeys() {
        throw new Error('lazy reader composition must not enumerate environment');
      },
    });

    expect(createDrizzlePublishedSigningKeyIdReader(guardedEnvironment))
      .toEqual(expect.any(Function));
  });
});
