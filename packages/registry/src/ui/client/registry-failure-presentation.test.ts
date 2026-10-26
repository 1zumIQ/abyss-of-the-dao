import { describe, expect, it } from 'vitest';

import { presentWorkshopRegistryFailure } from './registry-failure-presentation';

describe('Registry verification failure guidance', () => {
  it.each(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED'] as const)(
    'distinguishes %s from untrusted or malformed content', (reason) => {
      const { title, description } = presentWorkshopRegistryFailure(reason, 'en');
      const message = `${title}. ${description}`;

      expect(message).toMatch(reason === 'CRYPTO_OPERATION_FAILED' ? /verification/i : /browser/i);
      expect(message).not.toMatch(/content validation failed|trust configuration mismatch/iu);
    },
  );
});
