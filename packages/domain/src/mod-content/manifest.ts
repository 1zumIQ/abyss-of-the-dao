import semver from 'semver';
import { z } from 'zod';
import {
  workshopDymodManifestPayloadSchemaV2,
  workshopDymodManifestPayloadSchemaV3,
} from '@daoyuan/domain/dymod/contracts';

import {
  assetIdSchema,
  blobIdSchema,
  displayLabelSchema,
  entryIdSchema,
  packageTitleSchema,
  sha256Schema,
} from './primitives';

export const DymodManifestSchemaVersion = 3 as const;

export const publisherIdSchema = z.string().regex(/^pub_v[1-9]\d*_[0-9a-f]{32}$/);

export const packageVersionSchema = z.string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  .refine((value) => semver.valid(value) === value, 'Expected a canonical release SemVer');

export const semverRangeSchema = z.string().min(1).refine(
  (value) => semver.validRange(value) !== null,
  'Expected a valid SemVer range',
);

export const packageTypeSchemaV1 = z.enum(['dlc', 'mod']);

export const dlcPackageSchemaV1 = z.strictObject({
  type: z.literal('dlc'),
  id: z.string().regex(/^dlc:daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  name: z.string().regex(/^daoyuan\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/),
  version: packageVersionSchema,
  displayName: packageTitleSchema,
});

export const modPackageSchemaV1 = z.strictObject({
  type: z.literal('mod'),
  id: z.string().regex(
    /^mod:pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/,
  ),
  name: z.string().regex(
    /^pub_v[1-9]\d*_[0-9a-f]{32}\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/,
  ),
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  publisherId: publisherIdSchema,
});

export const packageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

/** `<name>` of a package ID that satisfies `packageIdSchemaV1`. */
export function packageNameFromId(packageId: string): string {
  return packageId.slice(packageId.indexOf(':') + 1);
}

/** Publisher ID that prefixes the name of a `mod:<publisherId>.<slug>` package ID. */
export function publisherIdFromModPackageId(packageId: string): string {
  const name = packageNameFromId(packageId);
  const separator = name.indexOf('.');
  return separator === -1 ? name : name.slice(0, separator);
}

export const packageIdentitySchemaV1 = z.discriminatedUnion('type', [
  dlcPackageSchemaV1,
  modPackageSchemaV1,
]);

const worldbookEntryPathSchemaV1 = z.string().regex(
  /^worldbooks\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
);
const characterEntryPathSchemaV1 = z.string().regex(
  /^characters\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
);
const regexEntryPathSchemaV1 = z.string().regex(
  /^regex\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
);

/** Shipped Manifest v1/v2 and PackageRelease v1-v3 entry document paths. */
export const entryDocumentPathSchemaV1 = z.union([
  worldbookEntryPathSchemaV1,
  characterEntryPathSchemaV1,
  regexEntryPathSchemaV1,
]);

/** Manifest v3 adds one canonical JSON document per script entry. */
export const entryDocumentPathSchemaV3 = z.union([
  worldbookEntryPathSchemaV1,
  characterEntryPathSchemaV1,
  regexEntryPathSchemaV1,
  z.string().regex(
    /^scripts\/entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/,
  ),
]);

const entryPathSchemas = {
  worldbook: worldbookEntryPathSchemaV1,
  character: characterEntryPathSchemaV1,
  regex: regexEntryPathSchemaV1,
} as const;

const entryIndexSchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('worldbook'),
    path: entryPathSchemas.worldbook,
    defaultEnabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('character'),
    path: entryPathSchemas.character,
    defaultEnabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('regex'),
    path: entryPathSchemas.regex,
    defaultEnabled: z.boolean(),
  }),
]);

const fileIndexSchemaV1 = z.strictObject({
  path: z.string().min(1),
  sha256: sha256Schema,
  byteLength: z.number().int().nonnegative(),
});

export const assetPathSchemaV1 = z.string()
  .max(240)
  .regex(/^assets\/(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}\.webp$/);

const assetIndexSchemaV1 = z.strictObject({
  label: displayLabelSchema,
  path: assetPathSchemaV1,
  blobId: blobIdSchema,
});

const blobIndexSchemaV1 = z.strictObject({
  blobId: blobIdSchema,
  url: z.url().startsWith('https://'),
  sha256: sha256Schema,
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byteLength: z.number().int().positive(),
});

export const dymodSignatureAlgorithmSchema = z.literal('Ed25519');
export const dymodKeyIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
export const dymodSignatureValueSchema = z.string().regex(
  /^[A-Za-z0-9_-]{85}[AQgw]$/,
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
  entries: z.record(entryIdSchema, entryIndexSchemaV1)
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

export const manifestPayloadSchemaV2 = workshopDymodManifestPayloadSchemaV2;
export const dymodManifestSchemaV2 = z.strictObject({ schemaVersion: z.literal(2), payload: manifestPayloadSchemaV2, signature: dymodSignatureSchemaV1 });
export type DymodManifestV2 = z.infer<typeof dymodManifestSchemaV2>;
export type ManifestPayloadV2 = z.infer<typeof manifestPayloadSchemaV2>;

export const manifestPayloadSchemaV3 = workshopDymodManifestPayloadSchemaV3;
export const dymodManifestSchemaV3 = z.strictObject({ schemaVersion: z.literal(3), payload: manifestPayloadSchemaV3, signature: dymodSignatureSchemaV1 });
export type DymodManifestV3 = z.infer<typeof dymodManifestSchemaV3>;
export type ManifestPayloadV3 = z.infer<typeof manifestPayloadSchemaV3>;

export const dymodManifestWireSchema = z.union([dymodManifestSchemaV1, dymodManifestSchemaV2, dymodManifestSchemaV3]);
export type DymodManifestWire = z.infer<typeof dymodManifestWireSchema>;
