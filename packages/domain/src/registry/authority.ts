import { canonicalHttpsUrl } from '@daoyuan/domain/assets/object-url';
import { canonicalBase64UrlBytesSchema } from '@daoyuan/schema/base64';
import { canonicalJsonByteLength, canonicalJsonEquals, sameParsedJson } from '@daoyuan/schema/canonical-json';
import * as z from 'zod';

export const RegistrySnapshotDescriptorSchemaVersion = 1 as const;
export const REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT =
  'daoyuan.workshop.registry-snapshot' as const;
export const REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS =
  7 * 24 * 60 * 60 * 1_000;
export const REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES = 64 * 1_024;
export const REGISTRY_INDEX_MAX_CANONICAL_BYTES = 16 * 1_024 * 1_024;
export const REGISTRY_CONTENT_BASE_URL_MAX_LENGTH = 2_048;

export const registryGenerationSchema = z.string().regex(
  /^[1-9][0-9]*$/u,
  'Registry generation must be a positive decimal string',
);
export const registrySha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
export const registryByteLengthSchema = z.number().int().positive().safe();
export const registryTrustDomainSchema = z.enum(['production', 'preview']);

export const registryContentBaseUrlSchema = z.url()
  .max(REGISTRY_CONTENT_BASE_URL_MAX_LENGTH)
  .refine((value) => {
    const parsed = canonicalHttpsUrl(value);
    return parsed !== null && parsed.search === '' && parsed.pathname.endsWith('/');
  }, 'Registry content base URL must be a canonical HTTPS directory URL');

/**
 * The URL of an object a signed document names by pathname, or null when the
 * pathname would resolve outside the authenticated content base.
 */
export function registryContentUrl(contentBaseUrl: string, pathname: string): string | null {
  const resolved = new URL(pathname, contentBaseUrl).toString();
  return resolved === `${contentBaseUrl}${pathname}` ? resolved : null;
}

/**
 * Every Registry snapshot object (the current pointer, Indexes and opening
 * directories) is stored below this pathname, and the main origin serves it
 * at the same path, inside Workshop's asset prefix. It has no regular
 * expression syntax characters, so the pathname patterns embed it as is.
 * Database's `workshop_registry_objects` check constraints restate it.
 */
export const REGISTRY_OBJECT_PATHNAME_PREFIX_V1 = 'workshop-static/registry/v1/';
/** The mutable pointer to the current signed snapshot descriptor. */
export const REGISTRY_CURRENT_PATHNAME_V1 = `${REGISTRY_OBJECT_PATHNAME_PREFIX_V1}current.json`;
/** Where every client discovers the Registry: the current pointer's path on the main origin. */
export const REGISTRY_DISCOVERY_PATH_V1 = `/${REGISTRY_CURRENT_PATHNAME_V1}`;

export function registryIndexPathnameV1(sha256: string): string {
  return `${REGISTRY_OBJECT_PATHNAME_PREFIX_V1}indexes/${sha256}.json`;
}

export function registryOpeningDirectoryPathnameV1(sha256: string): string {
  return `${REGISTRY_OBJECT_PATHNAME_PREFIX_V1}opening-directories/${sha256}.json`;
}

export const registryIndexPathnameSchemaV1 = z.string()
  .max(512)
  .regex(
    new RegExp(`^${REGISTRY_OBJECT_PATHNAME_PREFIX_V1}indexes/[0-9a-f]{64}\\.json$`, 'u'),
    'Registry Index locator must use the V1 hash-addressed pathname',
  );

const registryKeyIdSchema = z.string().regex(
  /^[a-z0-9][a-z0-9._-]{0,63}$/u,
);
const registrySignatureValueSchema = canonicalBase64UrlBytesSchema(64);

export const registrySignatureSchemaV1 = z.strictObject({
  algorithm: z.literal('Ed25519'),
  keyId: registryKeyIdSchema,
  value: registrySignatureValueSchema,
});

const registrySnapshotDescriptorUnsignedPayloadShapeV1 = {
  trustDomain: registryTrustDomainSchema,
  generation: registryGenerationSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  contentBaseUrl: registryContentBaseUrlSchema,
  indexPath: registryIndexPathnameSchemaV1,
  indexSha256: registrySha256Schema,
  indexByteLength: registryByteLengthSchema.max(
    REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  ),
} as const;

function addRegistrySnapshotUnsignedPayloadIssuesV1(
  payload: Readonly<{
    createdAt: string;
    expiresAt: string;
    indexPath: string;
    indexSha256: string;
  }>,
  context: z.RefinementCtx,
): void {
  if (
    Date.parse(payload.expiresAt) - Date.parse(payload.createdAt)
      !== REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS
  ) {
    context.addIssue({
      code: 'custom',
      path: ['expiresAt'],
      message: 'RegistrySnapshot descriptor validity must be exactly seven days',
    });
  }
  if (!payload.indexPath.endsWith(`indexes/${payload.indexSha256}.json`)) {
    context.addIssue({
      code: 'custom',
      path: ['indexPath'],
      message: 'Registry Index pathname must be addressed by its SHA-256',
    });
  }
}

export const registrySnapshotDescriptorUnsignedPayloadSchemaV1 =
  z.strictObject(registrySnapshotDescriptorUnsignedPayloadShapeV1)
    .superRefine(addRegistrySnapshotUnsignedPayloadIssuesV1);

const registrySnapshotDescriptorObjectSchemaV1 = z.strictObject({
  schemaVersion: z.literal(RegistrySnapshotDescriptorSchemaVersion),
  ...registrySnapshotDescriptorUnsignedPayloadShapeV1,
  signature: registrySignatureSchemaV1,
}).superRefine(addRegistrySnapshotUnsignedPayloadIssuesV1);

const registrySnapshotProtectedMessageObjectSchemaV1 = z.strictObject({
  context: z.literal(REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT),
  schemaVersion: z.literal(RegistrySnapshotDescriptorSchemaVersion),
  algorithm: z.literal('Ed25519'),
  keyId: registrySignatureSchemaV1.shape.keyId,
  payload: registrySnapshotDescriptorUnsignedPayloadSchemaV1,
});

const droppedMemberIssue = {
  code: 'custom',
  path: [],
  message: 'Registry wire decoding must preserve every JSON member',
} satisfies z.core.$ZodIssue;

/**
 * The member check alone, for a value read from bytes already proven canonical
 * and within the byte limit: `createRegistryLosslessCanonicalWireSchema` would
 * measure and compare the tree again.
 */
export function assertRegistryWireMembersPreserved(input: unknown, parsed: unknown): void {
  if (!sameParsedJson(input, parsed)) throw new z.ZodError([droppedMemberIssue]);
}

/**
 * Preserves every member of a Registry cryptographic wire while composing its
 * domain schema with the strict canonical JSON representation boundary.
 */
export function createRegistryLosslessCanonicalWireSchema<Output>(
  schema: z.ZodType<Output>,
  options: Readonly<{ maxCanonicalByteLength?: number }> = {},
) {
  return z.unknown().transform((input, context): Output => {
    // Counting the canonical bytes also proves the strict JSON data model, and
    // equality below compares trees: neither builds the serialization.
    let sourceCanonicalByteLength: number;
    try {
      sourceCanonicalByteLength = canonicalJsonByteLength(input);
    } catch (error) {
      context.addIssue({
        code: 'custom',
        message: error instanceof Error
          ? error.message
          : 'Registry wire value must use the strict JSON data model',
      });
      return z.NEVER;
    }
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        context.addIssue({ ...issue, path: issue.path });
      }
      return z.NEVER;
    }
    if (!canonicalJsonEquals(parsed.data, input)) {
      context.addIssue(droppedMemberIssue);
      return z.NEVER;
    }
    const maxCanonicalByteLength = options.maxCanonicalByteLength;
    if (
      maxCanonicalByteLength !== undefined
      && sourceCanonicalByteLength > maxCanonicalByteLength
    ) {
      context.addIssue({
        code: 'custom',
        message: `Registry canonical JSON exceeds ${maxCanonicalByteLength} bytes`,
      });
      return z.NEVER;
    }
    return parsed.data;
  });
}

export const registrySnapshotDescriptorWireSchemaV1 =
  createRegistryLosslessCanonicalWireSchema(
    registrySnapshotDescriptorObjectSchemaV1,
    {
      maxCanonicalByteLength:
        REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
    },
  );

export const registrySnapshotProtectedMessageSchemaV1 =
  createRegistryLosslessCanonicalWireSchema(
    registrySnapshotProtectedMessageObjectSchemaV1,
  );

export function createRegistrySnapshotProtectedMessageV1(
  descriptorInput: unknown,
): RegistrySnapshotProtectedMessageV1 {
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse(
    descriptorInput,
  );
  return createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1({
    trustDomain: descriptor.trustDomain,
    generation: descriptor.generation,
    createdAt: descriptor.createdAt,
    expiresAt: descriptor.expiresAt,
    contentBaseUrl: descriptor.contentBaseUrl,
    indexPath: descriptor.indexPath,
    indexSha256: descriptor.indexSha256,
    indexByteLength: descriptor.indexByteLength,
  }, descriptor.signature.keyId);
}

export function createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1(
  payloadInput: unknown,
  keyIdInput: unknown,
): RegistrySnapshotProtectedMessageV1 {
  return registrySnapshotProtectedMessageSchemaV1.parse({
    context: REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT,
    schemaVersion: RegistrySnapshotDescriptorSchemaVersion,
    algorithm: 'Ed25519',
    keyId: registrySignatureSchemaV1.shape.keyId.parse(keyIdInput),
    payload: registrySnapshotDescriptorUnsignedPayloadSchemaV1.parse(
      payloadInput,
    ),
  });
}

export type RegistrySnapshotDescriptorWireV1 = z.infer<
  typeof registrySnapshotDescriptorWireSchemaV1
>;
export type RegistrySnapshotProtectedMessageV1 = z.infer<
  typeof registrySnapshotProtectedMessageSchemaV1
>;
