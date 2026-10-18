import {
  requireVerifiedRegistryIndex,
  VerifiedRegistryIndexRequiredError,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';

/** Descriptor-bound Registry Index verification capability for one realm. */
export type VerifiedPinnedRegistryIndexV1 = VerifiedRegistryIndex;

export class VerifiedPinnedRegistryIndexRequiredError extends Error {
  readonly code = 'VERIFIED_PINNED_REGISTRY_INDEX_REQUIRED' as const;

  constructor() {
    super('A verified pinned Registry Index is required');
    this.name = 'VerifiedPinnedRegistryIndexRequiredError';
  }
}

/**
 * Preserves the local-preview error contract while delegating proof to the
 * Registry verifier's module-private O(1) capability set.
 */
export function requireVerifiedPinnedRegistryIndexV1(
  input: unknown,
): VerifiedPinnedRegistryIndexV1 {
  try {
    return requireVerifiedRegistryIndex(input);
  } catch (error) {
    if (error instanceof VerifiedRegistryIndexRequiredError) {
      throw new VerifiedPinnedRegistryIndexRequiredError();
    }
    throw error;
  }
}
