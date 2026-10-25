import {
  registryContentBaseUrlSchema,
  registrySignatureSchemaV1,
  registryTrustDomainSchema,
  type RegistryTrustDomain,
} from '@daoyuan/domain/registry/snapshot';
import {
  dymodPublicKeyRegistryCodec,
} from '@daoyuan/domain/dymod/key-registry';

type WorkshopRegistryBuildTrustKey = Readonly<{
  keyId: string;
  rawPublicKey: Uint8Array;
}>;

/**
 * Public trust material compiled into the Workshop consumer build. Registry
 * responses may select an existing key ID, but can never add to this set.
 */
export type WorkshopRegistryBuildTrustRoot = Readonly<{
  trustDomain: RegistryTrustDomain;
  contentBaseUrl: string;
  keys: readonly WorkshopRegistryBuildTrustKey[];
}>;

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

export function snapshotWorkshopRegistryBuildTrustRoot(
  input: WorkshopRegistryBuildTrustRoot,
): StableWorkshopRegistryBuildTrustRoot {
  const trustDomain = registryTrustDomainSchema.parse(input.trustDomain);
  const contentBaseUrl = registryContentBaseUrlSchema.parse(input.contentBaseUrl);
  const keys = new Map<string, Uint8Array>();

  for (const key of input.keys) {
    const keyId = registrySignatureSchemaV1.shape.keyId.safeParse(key.keyId);
    if (
      !keyId.success
      || keys.has(keyId.data)
      || !(key.rawPublicKey instanceof Uint8Array)
      || key.rawPublicKey.byteLength !== 32
    ) {
      throw new TypeError('Workshop Registry build trust root is invalid');
    }
    keys.set(keyId.data, Uint8Array.from(key.rawPublicKey));
  }
  if (keys.size === 0) {
    throw new TypeError('Workshop Registry build trust root is invalid');
  }

  return Object.freeze({
    trustDomain,
    contentBaseUrl,
    findRawPublicKey(keyId: string): Uint8Array | null {
      const key = keys.get(keyId);
      return key ? Uint8Array.from(key) : null;
    },
  });
}

function decodeRawEd25519PublicKey(value: string): Uint8Array {
  const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new TypeError('Workshop Registry build trust root is invalid');
  }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.byteLength !== 32) {
    throw new TypeError('Workshop Registry build trust root is invalid');
  }
  return bytes;
}

/**
 * Converts build-inlined public configuration into the only key allowlist the
 * browser acceptance path can use. The runtime public-key route is purposely
 * absent from this API, so it cannot expand RegistrySnapshot trust.
 */
export function decodeWorkshopRegistryBuildTrustRootConstants(
  constants: WorkshopRegistryBuildTrustRootConstants,
): WorkshopRegistryBuildTrustRoot {
  const registry = dymodPublicKeyRegistryCodec.safeDecodeJson(
    constants.publicKeyRegistryJson,
  );
  if (!registry.success) {
    throw new TypeError('Workshop Registry build trust root is invalid');
  }
  const contentBaseUrl = registryContentBaseUrlSchema.parse(constants.contentBaseUrl);
  const keys = Object.entries(registry.data.data.keys).map(([keyId, key]) => (
    Object.freeze({ keyId, rawPublicKey: decodeRawEd25519PublicKey(key.value) })
  ));

  return Object.freeze({
    trustDomain: registry.data.data.trustDomain,
    contentBaseUrl,
    keys: Object.freeze(keys),
  });
}

/**
 * Browser/Worker materializer for the two values captured by next.config at
 * build time. Literal property access is intentional: Next replaces these
 * expressions in the client bundle, so no runtime environment or HTTP source
 * can change the allowlist.
 */
export function getWorkshopRegistryBuildTrustRoot(): WorkshopRegistryBuildTrustRoot {
  return decodeWorkshopRegistryBuildTrustRootConstants({
    publicKeyRegistryJson:
      process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_PUBLIC_KEY_REGISTRY
        ?? '',
    contentBaseUrl:
      process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_REGISTRY_BUILD_CONTENT_BASE_URL
        ?? '',
  });
}
