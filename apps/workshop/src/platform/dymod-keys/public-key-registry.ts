import 'server-only';

import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

import {
  dymodPublicKeyRegistryCodec,
  type DymodPublicKeyRegistryEnvelope,
} from '@daoyuan/domain/dymod/key-registry';
import { WorkshopDymodKeyConfigurationError } from '@daoyuan/domain/dymod/signing';

import {
  resolveDymodTrustDomain,
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
} from './key-environment';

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
  const { canonicalJson, sha256 } = canonicalJsonIdentity(envelope);

  return Object.freeze({
    envelope,
    canonicalJson,
    bytes: new TextEncoder().encode(canonicalJson),
    sha256,
    etag: `"${sha256}"`,
  });
}
