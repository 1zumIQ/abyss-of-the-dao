import { z } from 'zod';
import { formatWorkshopManagedEntryMarkerV1, splitWorkshopManagedEntryMarker } from '@daoyuan/domain/tavern';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import {
  entryIdSchema,
  packageTitleSchema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';

const packageReleaseArtifactHashPrefixSchema = z.string()
  .regex(/^[0-9a-f]{16}$/u);

const packageReleaseMarkerTitleSchema = packageTitleSchema.refine(
  (title) => !title.includes('[') && !title.includes(']'),
  'PackageRelease marker title must not contain brackets',
);

const packageReleaseMarkerIdentitySchema = z.strictObject({
  packageType: packageTypeSchemaV1,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifactSha256Prefix: packageReleaseArtifactHashPrefixSchema,
}).superRefine((identity, context) => {
  if (workshopPackageTypeOf(identity.packageId) !== identity.packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Package type must match the package ID namespace',
    });
  }
});

export const packageReleaseMarkerSchema = z.strictObject({
  title: packageReleaseMarkerTitleSchema,
  identity: packageReleaseMarkerIdentitySchema,
  entryId: entryIdSchema,
});

export type PackageReleaseMarkerIdentity = z.infer<
  typeof packageReleaseMarkerIdentitySchema
>;
export type PackageReleaseMarker = z.infer<typeof packageReleaseMarkerSchema>;

const packageReleaseMarkerTextSchema = z.string().transform((value, context) => {
  const fields = splitWorkshopManagedEntryMarker(value);
  // File imports require an uppercase namespace and canonical Workshop identifiers.
  if (!fields || (fields.namespace !== 'DLC' && fields.namespace !== 'MOD')) {
    context.addIssue({ code: 'custom', message: 'Expected a five-part DLC or MOD marker' });
    return z.NEVER;
  }
  const { namespace, title, entryId, ...identity } = fields;
  return { title, entryId, identity: { ...identity, packageType: namespace.toLowerCase() } };
}).pipe(packageReleaseMarkerSchema);

export function parsePackageReleaseMarker(value: unknown): PackageReleaseMarker {
  return packageReleaseMarkerTextSchema.parse(value);
}

export function safeParsePackageReleaseMarker(value: unknown) {
  return packageReleaseMarkerTextSchema.safeParse(value);
}

export function formatPackageReleaseMarker(value: PackageReleaseMarker): string {
  const marker = packageReleaseMarkerSchema.parse(value);
  return formatWorkshopManagedEntryMarkerV1({
    title: marker.title, entryId: marker.entryId, ...marker.identity,
  });
}
