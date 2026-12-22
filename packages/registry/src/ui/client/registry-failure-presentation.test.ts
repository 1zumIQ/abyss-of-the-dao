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

  it.each(['DESCRIPTOR_TRANSFER_INTERRUPTED', 'INDEX_TRANSFER_INTERRUPTED'] as const)(
    'explains %s as a connection problem, unlike content that failed validation', (reason) => {
      expect(presentWorkshopRegistryFailure(reason, 'en'))
        .toEqual(presentWorkshopRegistryFailure('INDEX_SOURCE_UNAVAILABLE', 'en'));
      expect(presentWorkshopRegistryFailure('INDEX_INTEGRITY_INVALID', 'en').category).toBe('integrity');
    },
  );

  it('asks for a clock correction when a signed descriptor has not started for this device', () => {
    // #1201: Production devices whose clock ran a day behind rejected every newly signed directory.
    const { category, title, description } = presentWorkshopRegistryFailure('DESCRIPTOR_NOT_YET_VALID', 'en');

    expect(category).toBe('freshness');
    expect(`${title}. ${description}`).toMatch(/date and time/u);
    expect(presentWorkshopRegistryFailure('DESCRIPTOR_EXPIRED', 'en').title).not.toMatch(/date and time/u);
  });
});
