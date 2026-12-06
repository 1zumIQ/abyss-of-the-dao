import semver from 'semver';
import { canonicalBase64UrlBytesSchema } from '@daoyuan/schema/base64';
import { z } from 'zod';
import {
  WORKSHOP_DLC_PACKAGE_NAME_PATTERN,
  WORKSHOP_MOD_PACKAGE_NAME_PATTERN,
  WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH,
  WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN,
  WORKSHOP_PACKAGE_TYPES,
  WORKSHOP_PUBLISHER_ID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import {
  workshopDymodManifestEntrySchemaV1,
  workshopDymodManifestPayloadSchemaV2,
  workshopDymodManifestPayloadSchemaV3,
  workshopDymodManifestPayloadSchemaV4,
} from '@daoyuan/domain/dymod/contracts';
import { workshopNormalizedImageMediaTypeSchema } from '@daoyuan/domain/normalized-image';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  displayLabelSchema,
  dlcPackageIdSchemaV1,
  entryIdSchema,
  modPackageIdSchemaV1,
  packageTitleSchema,
  sha256Schema,
} from './primitives';

export const DymodManifestSchemaVersion = 4 as const;

export const publisherIdSchema = z.string().regex(WORKSHOP_PUBLISHER_ID_PATTERN);

/** The local name that ends a package's name, which versioned schemas never bounded. */
export const packageLocalNameSchema = z.string().regex(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN);

/** The local name a new package is created with, within Workshop's creation cap. */
export const newPackageLocalNameSchema = z.string()
  .max(WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH)
  .regex(WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN);

const stableReleasePattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const packageVersionSchema = z.string()
  .regex(stableReleasePattern)
  .refine((value) => {
    if (stableReleasePattern.test(value)) {
      return value.length < 20 || value.split('.').every(part => Number.isSafeInteger(Number(part)));
    }
    // Invalid stable releases retain the separate historical SemVer issue.
    return semver.valid(value) === value;
  }, 'Expected a canonical release SemVer');

export const semverRangeSchema = z.string().min(1).refine(
  (value) => semver.validRange(value) !== null,
  'Expected a valid SemVer range',
);

export const packageTypeSchemaV1 = z.enum(WORKSHOP_PACKAGE_TYPES);

export const dlcPackageSchemaV1 = z.strictObject({
  type: z.literal('dlc'),
  id: dlcPackageIdSchemaV1,
  name: z.string().regex(WORKSHOP_DLC_PACKAGE_NAME_PATTERN),
  version: packageVersionSchema,
  displayName: packageTitleSchema,
});

export const modPackageSchemaV1 = z.strictObject({
  type: z.literal('mod'),
  id: modPackageIdSchemaV1,
  name: z.string().regex(WORKSHOP_MOD_PACKAGE_NAME_PATTERN),
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  publisherId: publisherIdSchema,
});

export const packageIdentitySchemaV1 = z.discriminatedUnion('type', [
  dlcPackageSchemaV1,
  modPackageSchemaV1,
]);

const fileIndexSchemaV1 = z.strictObject({
  path: z.string().min(1),
  sha256: sha256Schema,
  byteLength: z.number().int().nonnegative(),
});

const assetIndexSchemaV1 = z.strictObject({
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
});

/** Shipped without the normalized caps; the accepted set stays unchanged. */
const blobIndexSchemaV1 = z.strictObject({
  blobId: blobIdSchema,
  url: z.url().startsWith('https://'),
  sha256: sha256Schema,
  mimeType: workshopNormalizedImageMediaTypeSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byteLength: z.number().int().positive(),
});

export const dymodSignatureAlgorithmSchema = z.literal('Ed25519');
export const dymodKeyIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
export const dymodSignatureValueSchema = canonicalBase64UrlBytesSchema(
  64,
  'Expected a canonical unpadded Base64URL Ed25519 signature',
);

export const dymodSignatureSchemaV1 = z.strictObject({
  algorithm: dymodSignatureAlgorithmSchema,
  keyId: dymodKeyIdSchema,
  value: dymodSignatureValueSchema,
});

export const manifestPayloadSchemaV1 = z.strictObject({
  package: packageIdentitySchemaV1,
  dependencies: z.record(z.string().min(1), semverRangeSchema)
    .refine((value) => Object.keys(value).length > 0, 'At least one dependency is required'),
  conflicts: z.record(z.string().min(1), semverRangeSchema),
  entries: z.record(entryIdSchema, workshopDymodManifestEntrySchemaV1)
    .refine((value) => Object.keys(value).length > 0, 'At least one entry is required'),
  ordering: z.strictObject({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
    styleOrder: z.array(z.string().regex(/^assets\/[a-z][a-z0-9_-]*\.css$/)),
  }),
  files: z.array(fileIndexSchemaV1),
  assets: z.record(assetIdSchema, assetIndexSchemaV1),
  blobs: z.array(blobIndexSchemaV1),
});

export const dymodManifestSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  payload: manifestPayloadSchemaV1,
  signature: dymodSignatureSchemaV1,
});

export type DymodManifestV1 = z.infer<typeof dymodManifestSchemaV1>;
export type ManifestPayloadV1 = z.infer<typeof manifestPayloadSchemaV1>;
export type PackageIdentityV1 = z.infer<typeof packageIdentitySchemaV1>;
export const dymodManifestSchemaV2 = z.strictObject({ schemaVersion: z.literal(2), payload: workshopDymodManifestPayloadSchemaV2, signature: dymodSignatureSchemaV1 });
export type DymodManifestV2 = z.infer<typeof dymodManifestSchemaV2>;
export type ManifestPayloadV2 = z.infer<typeof workshopDymodManifestPayloadSchemaV2>;
export const dymodManifestSchemaV3 = z.strictObject({ schemaVersion: z.literal(3), payload: workshopDymodManifestPayloadSchemaV3, signature: dymodSignatureSchemaV1 });
export type DymodManifestV3 = z.infer<typeof dymodManifestSchemaV3>;
export type ManifestPayloadV3 = z.infer<typeof workshopDymodManifestPayloadSchemaV3>;
export const dymodManifestSchemaV4 = z.strictObject({ schemaVersion: z.literal(4), payload: workshopDymodManifestPayloadSchemaV4, signature: dymodSignatureSchemaV1 });
export type DymodManifestV4 = z.infer<typeof dymodManifestSchemaV4>;
export type ManifestPayloadV4 = z.infer<typeof workshopDymodManifestPayloadSchemaV4>;

const manifestVersions = [dymodManifestSchemaV1, dymodManifestSchemaV2, dymodManifestSchemaV3, dymodManifestSchemaV4] as const;
const taggedManifest = z.discriminatedUnion('schemaVersion', manifestVersions);
const manifestDiagnostics = z.union(manifestVersions);
export const dymodManifestWireSchema = z.unknown().transform((input, context) => {
  const parsed = taggedManifest.safeParse(input);
  if (parsed.success) return parsed.data;
  const original = manifestDiagnostics.safeParse(input);
  if (original.success) return original.data;
  for (const issue of original.error.issues) context.addIssue({ ...issue, path: issue.path });
  return z.NEVER;
});
export type DymodManifestWire = z.infer<typeof dymodManifestWireSchema>;
