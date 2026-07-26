import {
  RegistryIndexSchemaVersion,
  RegistryIndexSchemaVersionV1,
  RegistryIndexSchemaVersionV2,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';

/** Descriptor-bound Registry Index verification handle for one browser session. */
export type VerifiedPinnedRegistryIndexV1 =
  VerifiedRegistryIndex;

export class VerifiedPinnedRegistryIndexRequiredError extends Error {
  readonly code = 'VERIFIED_PINNED_REGISTRY_INDEX_REQUIRED' as const;

  constructor() {
    super('A verified pinned Registry Index is required');
    this.name = 'VerifiedPinnedRegistryIndexRequiredError';
  }
}

function isDeepFrozenJson(root: unknown): boolean {
  if (typeof root !== 'object' || root === null) return true;
  const pending: object[] = [root];
  const visited = new WeakSet<object>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);
    if (!Object.isFrozen(current)) return false;
    for (const value of Object.values(
      current as Readonly<Record<string, unknown>>,
    )) {
      if (typeof value === 'object' && value !== null) pending.push(value);
    }
  }
  return true;
}

/**
 * Central guard preventing a merely decoded or caller-constructed Index from
 * becoming the identity authority for local private content.
 */
export function requireVerifiedPinnedRegistryIndexV1(
  input: unknown,
): VerifiedPinnedRegistryIndexV1 {
  if (
    typeof input !== 'object'
    || input === null
    || !Object.isFrozen(input)
    || !('identity' in input)
    || !('current' in input)
    || !('sourceSchemaVersion' in input)
  ) {
    throw new VerifiedPinnedRegistryIndexRequiredError();
  }
  const candidate = input as Partial<VerifiedPinnedRegistryIndexV1>;
  const identity = candidate.identity;
  if (
    typeof identity !== 'object'
    || identity === null
    || !Object.isFrozen(identity)
    || !isDeepFrozenJson(candidate.current)
    || (
      candidate.sourceSchemaVersion !== RegistryIndexSchemaVersionV1
      && candidate.sourceSchemaVersion !== RegistryIndexSchemaVersionV2
      && candidate.sourceSchemaVersion !== RegistryIndexSchemaVersion
    )
    || !(identity.bytes instanceof Uint8Array)
    || identity.bytes.byteLength !== identity.byteLength
    || !Number.isSafeInteger(identity.byteLength)
    || identity.byteLength <= 0
    || !/^[0-9a-f]{64}$/u.test(identity.sha256 ?? '')
    || typeof identity.canonicalJson !== 'string'
  ) {
    throw new VerifiedPinnedRegistryIndexRequiredError();
  }
  return input as VerifiedPinnedRegistryIndexV1;
}
