import {
  workshopDymodCharacterEntrySchemaV1,
  workshopDymodRegexEntrySchemaV1,
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  DymodManifestSchemaVersion,
  dymodKeyIdSchema,
  dymodManifestSchemaV1 as contentDymodManifestSchemaV1,
  dymodManifestSchemaV2 as contentDymodManifestSchemaV2,
  manifestPayloadSchemaV2,
  type DymodManifestV2,
  dymodSignatureAlgorithmSchema,
  dymodSignatureSchemaV1,
  dymodSignatureValueSchema,
  manifestPayloadSchemaV1,
  type DymodManifestV1,
} from '@/modules/content/domain';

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
export const dymodManifestWireSchema = z.union([dymodManifestSchemaV1, dymodManifestSchemaV2]);
export const dymodManifestPayloadSchemaV2 = withDymodCryptographicJsonPrecondition(manifestPayloadSchemaV2);
export const dymodManifestPayloadSourceSchemaV2 = withDymodCryptographicJsonPrecondition(z.strictObject({ ...manifestPayloadSchemaV2.shape, files: z.never().optional() }).omit({ files: true }));

export const dymodManifestPayloadSchemaV1 = withDymodCryptographicJsonPrecondition(
  manifestPayloadSchemaV1,
);

export const dymodManifestPayloadSourceSchemaV1 = withDymodCryptographicJsonPrecondition(
  manifestPayloadSchemaV1.omit({ files: true }),
);

export const dymodEntryDocumentSchemasV1 = Object.freeze({
  worldbook: withDymodCryptographicJsonPrecondition(
    workshopDymodWorldbookEntitySchemaV1,
  ),
  character: withDymodCryptographicJsonPrecondition(
    workshopDymodCharacterEntrySchemaV1,
  ),
  regex: withDymodCryptographicJsonPrecondition(workshopDymodRegexEntrySchemaV1),
});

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

export function createDymodProtectedSignatureV1(
  manifest: DymodManifestV1,
): DymodProtectedSignatureV1 {
  return dymodProtectedSignatureSchemaV1.parse({
    context: DYMOD_SIGNATURE_CONTEXT,
    schemaVersion: manifest.schemaVersion,
    algorithm: manifest.signature.algorithm,
    keyId: manifest.signature.keyId,
    payload: manifest.payload,
  });
}

export {
  DymodManifestSchemaVersion,
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
  dymodSignatureSchemaV1,
  dymodSignatureValueSchema,
  manifestPayloadSchemaV1,
};

export type DymodManifestWire = z.infer<typeof dymodManifestWireSchema>;
export type DymodManifestPayloadV1 = z.infer<typeof dymodManifestPayloadSchemaV1>;
export type DymodManifestPayloadSourceV1 = z.infer<
  typeof dymodManifestPayloadSourceSchemaV1
>;
export type DymodEntryDocumentV1 = z.infer<
  typeof dymodEntryDocumentSchemasV1[keyof typeof dymodEntryDocumentSchemasV1]
>;
export type DymodEntryDocumentsV1 = Readonly<Record<string, DymodEntryDocumentV1>>;
export type DymodProtectedSignatureV1 = z.infer<
  typeof dymodProtectedSignatureSchemaV1
>;
export type { DymodManifestV1 };

export const dymodProtectedSignatureSchemaV2 = withDymodCryptographicJsonPrecondition(z.strictObject({ context: z.literal(DYMOD_SIGNATURE_CONTEXT), schemaVersion: z.literal(2), algorithm: dymodSignatureAlgorithmSchema, keyId: dymodKeyIdSchema, payload: dymodManifestPayloadSchemaV2 }));
export type DymodManifestPayloadV2 = z.infer<typeof dymodManifestPayloadSchemaV2>;
export type DymodManifestPayloadSourceV2 = z.infer<typeof dymodManifestPayloadSourceSchemaV2>;
export { manifestPayloadSchemaV2 };
export type { DymodManifestV2 };
