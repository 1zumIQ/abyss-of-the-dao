import { workshopDymodEntrySchema, workshopDymodManifestPayloadSourceSchemaV3, workshopDymodManifestPayloadSourceSchemaV4, workshopDymodManifestPayloadSchemaV2, workshopDymodManifestPayloadSchemaV3, workshopDymodManifestPayloadSchemaV4 } from '@daoyuan/domain/dymod/contracts';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  lowerWorkshopEntryOrdering,
  normalizeWorkshopEntryOrdering,
  workshopEntryContentSchemaAt,
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  workshopEntryKindsAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';
import { assertStrictJson } from '@daoyuan/schema/canonical-json';
import type { DownlevelReadBack, DownlevelVersion } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  dymodManifestSchemaV1 as contentDymodManifestSchemaV1,
  dymodManifestSchemaV2 as contentDymodManifestSchemaV2,
  dymodManifestSchemaV3 as contentDymodManifestSchemaV3,
  dymodManifestSchemaV4 as contentDymodManifestSchemaV4,
  dymodSignatureAlgorithmSchema,
  manifestPayloadSchemaV1,
} from '@daoyuan/domain/mod-content/manifest';

export const DYMOD_SIGNATURE_CONTEXT = 'daoyuan.workshop.dymod' as const;

function rejectPrototypeMutationKeys(
  value: unknown,
  context: z.RefinementCtx,
  path: PropertyKey[] = [],
  visited = new WeakSet<object>(),
): void {
  if (typeof value !== 'object' || value === null || visited.has(value)) return;
  visited.add(value);

  if (!Array.isArray(value) && Object.hasOwn(value, '__proto__')) {
    context.addIssue({
      code: 'custom',
      path: [...path, '__proto__'],
      message: 'Cryptographic JSON objects cannot contain an own __proto__ key',
    });
  }
  for (const key of Object.keys(value)) {
    if (key === '__proto__') continue;
    path.push(key);
    rejectPrototypeMutationKeys((value as Readonly<Record<string, unknown>>)[key], context, path, visited);
    path.pop();
  }
}

/** Rejects object keys that Zod object cloning cannot preserve losslessly. */
export function withDymodCryptographicJsonPrecondition<Output>(
  schema: z.ZodType<Output>,
) {
  return z.unknown().superRefine((value, context) => {
    try {
      assertStrictJson(value);
    } catch {
      context.addIssue({
        code: 'custom',
        path: [],
        message: 'Cryptographic values must use the strict JSON data model',
      });
      return;
    }
    rejectPrototypeMutationKeys(value, context);
  }).pipe(schema);
}

export const dymodManifestSchemaV1 = withDymodCryptographicJsonPrecondition(
  contentDymodManifestSchemaV1,
);
export const dymodManifestSchemaV2 = withDymodCryptographicJsonPrecondition(contentDymodManifestSchemaV2);
export const dymodManifestSchemaV3 = withDymodCryptographicJsonPrecondition(contentDymodManifestSchemaV3);
export const dymodManifestSchemaV4 = withDymodCryptographicJsonPrecondition(contentDymodManifestSchemaV4);
/** Shipped Manifest versions, whose images are release-keyed; frozen inside PublicationBuild v4. */
export const dymodManifestWireSchemaV1V3 = z.union([dymodManifestSchemaV1, dymodManifestSchemaV2, dymodManifestSchemaV3]);
const manifestDiagnostics = z.union([dymodManifestSchemaV4, dymodManifestSchemaV1, dymodManifestSchemaV2, dymodManifestSchemaV3]);
const taggedManifest = withDymodCryptographicJsonPrecondition(z.discriminatedUnion('schemaVersion', [
  contentDymodManifestSchemaV1, contentDymodManifestSchemaV2, contentDymodManifestSchemaV3, contentDymodManifestSchemaV4,
]));
export const dymodManifestWireSchema = z.unknown().transform((input, context) => {
  const parsed = taggedManifest.safeParse(input);
  if (parsed.success) return parsed.data;
  const diagnostic = manifestDiagnostics.safeParse(input);
  if (diagnostic.success) return diagnostic.data;
  for (const issue of diagnostic.error.issues) context.addIssue({ ...issue, path: issue.path });
  return z.NEVER;
});
export const dymodManifestPayloadSchemaV2 = withDymodCryptographicJsonPrecondition(workshopDymodManifestPayloadSchemaV2);
export const dymodManifestPayloadSourceSchemaV2 = withDymodCryptographicJsonPrecondition(z.strictObject({ ...workshopDymodManifestPayloadSchemaV2.shape, files: z.never().optional() }).omit({ files: true }));
export const dymodManifestPayloadSchemaV3 = withDymodCryptographicJsonPrecondition(workshopDymodManifestPayloadSchemaV3);
export const dymodManifestPayloadSourceSchemaV3 = withDymodCryptographicJsonPrecondition(workshopDymodManifestPayloadSourceSchemaV3);
export const dymodManifestPayloadSchemaV4 = withDymodCryptographicJsonPrecondition(workshopDymodManifestPayloadSchemaV4);
export const dymodManifestPayloadSourceSchemaV4 = withDymodCryptographicJsonPrecondition(workshopDymodManifestPayloadSourceSchemaV4);

export const dymodManifestPayloadSchemaV1 = withDymodCryptographicJsonPrecondition(
  manifestPayloadSchemaV1,
);

export const dymodManifestPayloadSourceSchemaV1 = withDymodCryptographicJsonPrecondition(
  manifestPayloadSchemaV1.omit({ files: true }),
);

type CurrentEntryKind = WorkshopEntryKindAt<typeof CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION>;
export type DymodEntryDocumentV1 = z.output<ReturnType<
  typeof workshopEntryContentSchemaAt<typeof CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'published', CurrentEntryKind>
>>;

const entryDocumentSchemas = new Map(WORKSHOP_ENTRY_CONTENT_VERSIONS.map((version) => [
  version,
  new Map(workshopEntryKindsAt(version).map((kind) => [
    kind, withDymodCryptographicJsonPrecondition<DymodEntryDocumentV1>(workshopDymodEntrySchema(kind, version)),
  ])),
]));

export function dymodEntryDocumentSchema(
  kind: CurrentEntryKind,
  version: WorkshopEntryContentVersion = CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
): z.ZodType<DymodEntryDocumentV1> {
  return entryDocumentSchemas.get(version)?.get(kind) ?? z.never();
}

/**
 * The exact JCS value protected by the Ed25519 signature. Keeping this value
 * separate from the wire manifest prevents the signature bytes from signing
 * themselves while binding the format domain, schema, algorithm, key, and
 * complete payload.
 */
function protectedSignatureSchema<const Version extends number, Payload extends z.ZodType>(version: Version, payload: Payload) {
  return z.strictObject({
    context: z.literal(DYMOD_SIGNATURE_CONTEXT),
    schemaVersion: z.literal(version),
    algorithm: dymodSignatureAlgorithmSchema,
    keyId: dymodKeyIdSchema,
    payload,
  });
}

const protectedSignatures = [
  protectedSignatureSchema(1, manifestPayloadSchemaV1),
  protectedSignatureSchema(2, workshopDymodManifestPayloadSchemaV2),
  protectedSignatureSchema(3, workshopDymodManifestPayloadSchemaV3),
  protectedSignatureSchema(4, workshopDymodManifestPayloadSchemaV4),
] as const;
export const dymodProtectedSignatureSchema = withDymodCryptographicJsonPrecondition(
  z.discriminatedUnion('schemaVersion', protectedSignatures),
);
export const dymodProtectedSignatureSchemaV1 = withDymodCryptographicJsonPrecondition(protectedSignatures[0]);

export type DymodManifestWire = z.infer<typeof dymodManifestWireSchema>;
export type DymodManifestPayloadSourceV1 = z.infer<
  typeof dymodManifestPayloadSourceSchemaV1
>;
export type DymodEntryDocumentsV1 = Readonly<Record<string, DymodEntryDocumentV1>>;

export const dymodProtectedSignatureSchemaV2 = withDymodCryptographicJsonPrecondition(protectedSignatures[1]);
export const dymodProtectedSignatureSchemaV3 = withDymodCryptographicJsonPrecondition(protectedSignatures[2]);
export const dymodProtectedSignatureSchemaV4 = withDymodCryptographicJsonPrecondition(protectedSignatures[3]);
export type DymodManifestPayloadSourceV2 = z.infer<typeof dymodManifestPayloadSourceSchemaV2>;
export type DymodManifestPayloadSourceV3 = z.infer<typeof dymodManifestPayloadSourceSchemaV3>;
export type DymodManifestPayloadSourceV4 = z.infer<typeof dymodManifestPayloadSourceSchemaV4>;

/**
 * The Manifest payload a source reads as: the signed entry-content tag (v1/v2
 * are entry-content 1) and every current entry ordering.
 */
export function readDymodManifestPayloadSource(
  // A v4 source has the v3 shape.
  source: DymodManifestPayloadSourceV2 | DymodManifestPayloadSourceV3,
) {
  return {
    ...source,
    contentVersion: 'contentVersion' in source ? source.contentVersion : 1,
    ordering: normalizeWorkshopEntryOrdering(source.ordering),
  };
}

const payloadSourceSchema = z.union([dymodManifestPayloadSourceSchemaV3, dymodManifestPayloadSourceSchemaV2]);

/** The compiler's down-level check reads a v2 or v3 payload source back. */
export const readBackDymodManifestPayloadSource: DownlevelReadBack = (wire) => {
  const parsed = payloadSourceSchema.safeParse(wire);
  return parsed.success ? { success: true, data: readDymodManifestPayloadSource(parsed.data) } : { success: false };
};

/**
 * Down-level Manifest v2: the signed payload Scripts runtimes released before
 * script support verify. It represents exactly the entry-content 1 payloads.
 */
export const dymodManifestPayloadSourceDownlevelV2: DownlevelVersion<DymodManifestPayloadSourceV3, 2, DymodManifestPayloadSourceV2> = {
  schemaVersion: 2,
  schema: dymodManifestPayloadSourceSchemaV2,
  lower: ({ contentVersion: ignoredContentVersion, ordering, ...payload }) => {
    void ignoredContentVersion;
    return { ...payload, ordering: lowerWorkshopEntryOrdering(ordering, 1) };
  },
};

/**
 * A v4 payload names its published images by package-shared pathnames, which no
 * earlier version can mean. Only a payload without images reads the same below.
 */
function lowerImagelessDymodManifestPayloadSource<Wire>(
  lower: (payload: DymodManifestPayloadSourceV3) => Wire,
): (payload: DymodManifestPayloadSourceV4) => Wire | undefined {
  return (payload) => (payload.blobs.length === 0 ? lower(payload) : undefined);
}

/**
 * Down-level versions of Manifest v4, lowest first: v2 for entry-content 1 and
 * v3 otherwise, each only for a payload that publishes no image.
 */
export const dymodManifestPayloadSourceDownlevelFromV4: readonly DownlevelVersion<
  DymodManifestPayloadSourceV4,
  2 | 3,
  DymodManifestPayloadSourceV2 | DymodManifestPayloadSourceV3
>[] = [
  {
    schemaVersion: 2,
    schema: dymodManifestPayloadSourceSchemaV2,
    lower: lowerImagelessDymodManifestPayloadSource(dymodManifestPayloadSourceDownlevelV2.lower),
  },
  {
    schemaVersion: 3,
    schema: dymodManifestPayloadSourceSchemaV3,
    lower: lowerImagelessDymodManifestPayloadSource((payload) => payload),
  },
];
