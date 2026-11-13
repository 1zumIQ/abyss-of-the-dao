import { workshopDymodManifestPayloadSourceSchemaV3, workshopDymodManifestPayloadSourceSchemaV4 } from '@daoyuan/domain/dymod/contracts';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  lowerWorkshopEntryOrdering,
  normalizeWorkshopEntryOrdering,
  workshopEntryContentSchemaAt,
  workshopEntryKindsAt,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { DownlevelReadBack, DownlevelVersion } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  DymodManifestSchemaVersion,
  dymodKeyIdSchema,
  dymodManifestSchemaV1 as contentDymodManifestSchemaV1,
  dymodManifestSchemaV2 as contentDymodManifestSchemaV2,
  dymodManifestSchemaV3 as contentDymodManifestSchemaV3,
  dymodManifestSchemaV4 as contentDymodManifestSchemaV4,
  manifestPayloadSchemaV2,
  manifestPayloadSchemaV3,
  manifestPayloadSchemaV4,
  type DymodManifestV2,
  type DymodManifestV3,
  type DymodManifestV4,
  dymodSignatureAlgorithmSchema,
  dymodSignatureSchemaV1,
  dymodSignatureValueSchema,
  manifestPayloadSchemaV1,
  type DymodManifestV1,
} from '@daoyuan/domain/mod-content';

export const DYMOD_SIGNATURE_CONTEXT = 'daoyuan.workshop.dymod' as const;

function rejectPrototypeMutationKeys(
  value: unknown,
  context: z.RefinementCtx,
  path: readonly PropertyKey[] = [],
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
    rejectPrototypeMutationKeys(
      (value as Readonly<Record<string, unknown>>)[key],
      context,
      [...path, key],
      visited,
    );
  }
}

/** Rejects object keys that Zod object cloning cannot preserve losslessly. */
export function withDymodCryptographicJsonPrecondition<Output>(
  schema: z.ZodType<Output>,
) {
  return z.unknown().superRefine((value, context) => {
    try {
      requireCanonicalJson(value);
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
export const dymodManifestWireSchema = z.union([dymodManifestSchemaV1, dymodManifestSchemaV2, dymodManifestSchemaV3, dymodManifestSchemaV4]);
export const dymodManifestPayloadSchemaV2 = withDymodCryptographicJsonPrecondition(manifestPayloadSchemaV2);
export const dymodManifestPayloadSourceSchemaV2 = withDymodCryptographicJsonPrecondition(z.strictObject({ ...manifestPayloadSchemaV2.shape, files: z.never().optional() }).omit({ files: true }));
export const dymodManifestPayloadSchemaV3 = withDymodCryptographicJsonPrecondition(manifestPayloadSchemaV3);
export const dymodManifestPayloadSourceSchemaV3 = withDymodCryptographicJsonPrecondition(workshopDymodManifestPayloadSourceSchemaV3);
export const dymodManifestPayloadSchemaV4 = withDymodCryptographicJsonPrecondition(manifestPayloadSchemaV4);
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

const entryDocumentSchemas = new Map(
  workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).map((kind) => [
    kind,
    withDymodCryptographicJsonPrecondition<DymodEntryDocumentV1>(
      workshopEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, 'published', kind),
    ),
  ] as const),
);

/** The signed entry document of one kind: its current published body. */
export function dymodEntryDocumentSchema(kind: CurrentEntryKind) {
  return entryDocumentSchemas.get(kind)!;
}

/**
 * The exact JCS value protected by the Ed25519 signature. Keeping this value
 * separate from the wire manifest prevents the signature bytes from signing
 * themselves while binding the format domain, schema, algorithm, key, and
 * complete payload.
 */
export const dymodProtectedSignatureSchemaV1 = withDymodCryptographicJsonPrecondition(
  z.strictObject({
    context: z.literal(DYMOD_SIGNATURE_CONTEXT),
    schemaVersion: z.literal(1),
    algorithm: dymodSignatureAlgorithmSchema,
    keyId: dymodKeyIdSchema,
    payload: dymodManifestPayloadSchemaV1,
  }),
);

export {
  DymodManifestSchemaVersion,
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
  dymodSignatureSchemaV1,
  dymodSignatureValueSchema,
  manifestPayloadSchemaV1,
};

export type DymodManifestWire = z.infer<typeof dymodManifestWireSchema>;
export type DymodManifestPayloadSourceV1 = z.infer<
  typeof dymodManifestPayloadSourceSchemaV1
>;
export type DymodEntryDocumentsV1 = Readonly<Record<string, DymodEntryDocumentV1>>;
export type { DymodManifestV1 };

export const dymodProtectedSignatureSchemaV2 = withDymodCryptographicJsonPrecondition(z.strictObject({ context: z.literal(DYMOD_SIGNATURE_CONTEXT), schemaVersion: z.literal(2), algorithm: dymodSignatureAlgorithmSchema, keyId: dymodKeyIdSchema, payload: dymodManifestPayloadSchemaV2 }));
export const dymodProtectedSignatureSchemaV3 = withDymodCryptographicJsonPrecondition(z.strictObject({ context: z.literal(DYMOD_SIGNATURE_CONTEXT), schemaVersion: z.literal(3), algorithm: dymodSignatureAlgorithmSchema, keyId: dymodKeyIdSchema, payload: dymodManifestPayloadSchemaV3 }));
export const dymodProtectedSignatureSchemaV4 = withDymodCryptographicJsonPrecondition(z.strictObject({ context: z.literal(DYMOD_SIGNATURE_CONTEXT), schemaVersion: z.literal(4), algorithm: dymodSignatureAlgorithmSchema, keyId: dymodKeyIdSchema, payload: dymodManifestPayloadSchemaV4 }));
export type DymodManifestPayloadSourceV2 = z.infer<typeof dymodManifestPayloadSourceSchemaV2>;
export type DymodManifestPayloadSourceV3 = z.infer<typeof dymodManifestPayloadSourceSchemaV3>;
export type DymodManifestPayloadSourceV4 = z.infer<typeof dymodManifestPayloadSourceSchemaV4>;
export { manifestPayloadSchemaV2, manifestPayloadSchemaV3, manifestPayloadSchemaV4 };
export type { DymodManifestV2, DymodManifestV3, DymodManifestV4 };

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

/** The compiler's down-level check reads a v2 or v3 payload source back. */
export const readBackDymodManifestPayloadSource: DownlevelReadBack = (wire) => {
  const parsed = z.union([dymodManifestPayloadSourceSchemaV3, dymodManifestPayloadSourceSchemaV2]).safeParse(wire);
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
