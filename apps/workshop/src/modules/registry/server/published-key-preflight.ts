import 'server-only';

import { z } from 'zod';

import {
  dymodKeyIdSchema,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  type DymodTrustDomain,
} from '@daoyuan/domain/dymod/key-registry';

import type { DymodPublicKeyRegistryEnvelope } from '@/platform/dymod-keys/public-key-registry';

const publishedSigningKeyIdsSchema = z.array(dymodKeyIdSchema).readonly();

export type PublishedSigningKeyIdReader = (
  trustDomain: DymodTrustDomain,
) => Promise<unknown>;

export class DymodPublicKeyRegistryPreflightError extends Error {
  readonly code = 'WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_PREFLIGHT_FAILED';

  constructor(options?: ErrorOptions) {
    super('The public .dymod key registry cannot cover published artifacts', options);
    this.name = 'DymodPublicKeyRegistryPreflightError';
  }
}

/**
 * Enforces the append-only public-key contract against published release facts.
 * The reader result is decoded as unknown because it crosses the database
 * boundary; callers receive one generic failure and never the missing key ID.
 */
export function assertDymodPublicKeyRegistryCoversPublishedKeys(
  registry: DymodPublicKeyRegistryEnvelope,
  publishedSigningKeyIds: unknown,
): void {
  const decoded = publishedSigningKeyIdsSchema.safeParse(publishedSigningKeyIds);
  if (!decoded.success) throw new DymodPublicKeyRegistryPreflightError();

  const trustedKeyIds = new Set(Object.keys(registry.data.keys));
  if (decoded.data.some((keyId) => !trustedKeyIds.has(keyId))) {
    throw new DymodPublicKeyRegistryPreflightError();
  }
}
