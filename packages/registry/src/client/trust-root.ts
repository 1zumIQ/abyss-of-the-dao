import type { RegistryTrustDomain } from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import {
  dymodPublicKeyRegistryCodec,
} from '@daoyuan/domain/dymod/key-registry';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';

export type WorkshopRegistryBuildTrustRootConstants = Readonly<{
  /** Build-inlined canonical Envelope; never fetch this value at runtime. */
  publicKeyRegistryJson: string;
  /** Build-inlined canonical public content directory, including its trailing slash. */
  contentBaseUrl: string;
}>;

export const WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES = Object.freeze({
  publicKeyRegistry:
    'NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY',
  contentBaseUrl:
    'NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL',
} as const);

export type StableWorkshopRegistryBuildTrustRoot = Readonly<{
  trustDomain: RegistryTrustDomain;
  contentBaseUrl: string;
  findRawPublicKey: (keyId: string) => Uint8Array | null;
}>;

/**
 * Converts build-inlined public configuration into the only key allowlist the
 * browser acceptance path can use. The runtime public-key route is purposely
 * absent from this API, so it cannot expand RegistrySnapshot trust.
 */
export function decodeWorkshopRegistryBuildTrustRootConstants(
  constants: WorkshopRegistryBuildTrustRootConstants,
): StableWorkshopRegistryBuildTrustRoot {
  const registry = dymodPublicKeyRegistryCodec.safeDecodeJson(
    constants.publicKeyRegistryJson,
  );
  if (!registry.success) {
    throw new TypeError('Workshop Registry build trust root is invalid');
  }
  const { trustDomain, keys } = registry.data.data;
  return Object.freeze({
    trustDomain,
    contentBaseUrl: registryContentBaseUrlSchema.parse(constants.contentBaseUrl),
    // The build codec already checked each key. Decode only the selected key,
    // yielding private bytes for each verifier without a second key table.
    findRawPublicKey(keyId: string): Uint8Array | null {
      return Object.hasOwn(keys, keyId) ? decodeCanonicalBase64Url(keys[keyId].value) : null;
    },
  });
}

/**
 * Browser/Worker materializer for the two values captured by next.config at
 * build time. Literal property access is intentional: Next replaces these
 * expressions in the client bundle, so no runtime environment or HTTP source
 * can change the allowlist.
 */
export function getWorkshopRegistryBuildTrustRoot(): StableWorkshopRegistryBuildTrustRoot {
  return decodeWorkshopRegistryBuildTrustRootConstants({
    publicKeyRegistryJson:
      process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY
        ?? '',
    contentBaseUrl:
      process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL
        ?? '',
  });
}
