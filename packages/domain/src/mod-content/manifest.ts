import semver from 'semver';
import { replacementOwnerPolicy } from '@daoyuan/domain/entry-content/facts';
import { z } from 'zod';
import {
  WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH,
  WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN,
  WORKSHOP_PACKAGE_TYPES,
} from '@daoyuan/content/workshop-identity';
import {
  workshopDymodManifestPayloadSchemaV1,
  workshopDymodManifestSchemaV1,
  workshopDymodManifestSchemaV2 as dymodManifestSchemaV2,
  workshopDymodManifestSchemaV3 as dymodManifestSchemaV3,
  workshopDymodManifestSchemaV4 as dymodManifestSchemaV4,
} from '@daoyuan/domain/dymod/contracts';

import { packageIdentitySchemaV1 } from './primitives';

export {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageIdentitySchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from './primitives';
export { dymodManifestSchemaV2, dymodManifestSchemaV3, dymodManifestSchemaV4 };

export const DymodManifestSchemaVersion = 4 as const;

/** The local name that ends a package's name, which versioned schemas never bounded. */
export const packageLocalNameSchema = z.string().regex(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN);

/** The local name a new package is created with, within Workshop's creation cap. */
export const newPackageLocalNameSchema = z.string()
  .max(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH)
  .regex(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN);

/** Highest available owner version admitted by the declared dependency. */
export function replacementOwnerVersion(versions: readonly string[], range: string | undefined): string | null {
  return range ? semver.maxSatisfying([...versions], range) : null;
}

export { replacementOwnerPolicy, type ReplacementOwnerPolicy } from '@daoyuan/domain/entry-content/facts';

function isExactOwnerVersion(value: string): boolean {
  return semver.valid(value) !== null;
}

export function replacementOwnerNeedsPin(
  entry: Parameters<typeof replacementOwnerPolicy>[0],
  range: string,
): boolean {
  return replacementOwnerPolicy(entry).kind === 'exact-version-required'
    && !isExactOwnerVersion(range);
}

export const semverRangeSchema = z.string().min(1).refine(
  (value) => semver.validRange(value) !== null,
  'Expected a valid SemVer range',
);

export const packageTypeSchemaV1 = z.enum(WORKSHOP_PACKAGE_TYPES);

export const dymodSignatureSchemaV1 = workshopDymodManifestSchemaV1.shape.signature;
export const {
  algorithm: dymodSignatureAlgorithmSchema,
  keyId: dymodKeyIdSchema,
  value: dymodSignatureValueSchema,
} = dymodSignatureSchemaV1.shape;

// This historical reader accepted arbitrary non-empty paths and relation targets,
// and positive blob dimensions without the archive's normalized caps.
const manifest = workshopDymodManifestPayloadSchemaV1.shape;
const relationMap = z.record(z.string().min(1), semverRangeSchema);
export const manifestPayloadSchemaV1 = z.strictObject({
  ...manifest,
  dependencies: relationMap.refine((value) => Object.keys(value).length > 0, 'At least one dependency is required'),
  conflicts: relationMap,
  entries: z.record(manifest.entries.keyType, manifest.entries.valueType)
    .refine((value) => Object.keys(value).length > 0, 'At least one entry is required'),
  files: z.array(manifest.files.element.extend({ path: z.string().min(1) })),
  assets: z.record(manifest.assets.keyType, manifest.assets.valueType),
  blobs: z.array(manifest.blobs.element.extend({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    byteLength: z.number().int().positive(),
  })),
});

export const dymodManifestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  payload: manifestPayloadSchemaV1,
  signature: dymodSignatureSchemaV1,
});

export type DymodManifestV1 = z.infer<typeof dymodManifestSchemaV1>;
export type ManifestPayloadV1 = z.infer<typeof manifestPayloadSchemaV1>;
export type PackageIdentityV1 = z.infer<typeof packageIdentitySchemaV1>;
export type DymodManifestV2 = z.infer<typeof dymodManifestSchemaV2>;
export type ManifestPayloadV2 = DymodManifestV2['payload'];
export type DymodManifestV3 = z.infer<typeof dymodManifestSchemaV3>;
export type ManifestPayloadV3 = DymodManifestV3['payload'];
export type DymodManifestV4 = z.infer<typeof dymodManifestSchemaV4>;
export type ManifestPayloadV4 = DymodManifestV4['payload'];

export const dymodManifestWireSchema = z.discriminatedUnion('schemaVersion', [
  dymodManifestSchemaV1,
  dymodManifestSchemaV2,
  dymodManifestSchemaV3,
  dymodManifestSchemaV4,
]);
export type DymodManifestWire = z.infer<typeof dymodManifestWireSchema>;
