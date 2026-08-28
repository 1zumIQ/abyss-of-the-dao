import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  dymodPublicKeyRegistryCodec,
} from '@/modules/dymod/domain/key-registry';

import {
  resolveDymodTrustDomain,
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
  WorkshopDymodKeyConfigurationError,
} from './key-environment';

export type DymodPublicKeyRegistryEnvelope = ReturnType<
  typeof dymodPublicKeyRegistryCodec.encode
>;

export type DymodPublicKeyRegistryDocument = Readonly<{
  envelope: DymodPublicKeyRegistryEnvelope;
  canonicalJson: string;
  bytes: Uint8Array;
  sha256: string;
  etag: string;
}>;

/**
 * Reads only the public registry and deployment trust domain. This entry point
 * deliberately has no signing-key, Blob, or database dependency so public key
 * distribution cannot become a secret-bearing runtime composition path.
 */
export function readDymodPublicKeyRegistry(
  environment: Readonly<Record<string, string | undefined>>,
): DymodPublicKeyRegistryEnvelope {
  const trustDomain = resolveDymodTrustDomain(environment);
  const variableName = WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES
    .trustedPublicKeyRegistry;
  const raw = environment[variableName];
  const decoded = typeof raw === 'string'
    ? dymodPublicKeyRegistryCodec.safeDecodeJson(raw)
    : null;

  if (!decoded?.success || decoded.data.data.trustDomain !== trustDomain) {
    throw new WorkshopDymodKeyConfigurationError(trustDomain, variableName);
  }

  // Re-encode the normalized current data so public writers never forward raw
  // environment bytes or a historical wire representation.
  return dymodPublicKeyRegistryCodec.encode(decoded.data.data);
}

export function readDymodPublicKeyRegistryDocument(
  environment: Readonly<Record<string, string | undefined>>,
): DymodPublicKeyRegistryDocument {
  const envelope = readDymodPublicKeyRegistry(environment);
  const canonicalJson = requireCanonicalJson(envelope);
  const bytes = new TextEncoder().encode(canonicalJson);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  return Object.freeze({
    envelope,
    canonicalJson,
    bytes,
    sha256,
    etag: `"${sha256}"`,
  });
}
