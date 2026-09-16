import { discordPublicAvatarUrlSchema } from '@daoyuan/auth/contracts';
import {
  parseWorkshopDymodReleaseAssetPathnameV1,
  workshopDymodReleaseAssetPathnameSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-asset-pathname';
import {
  registryByteLengthSchema,
  registrySha256Schema,
  registrySignatureSchemaV1,
  registryTrustDomainSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { z } from 'zod';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  workshopImageBlurDataUrlSchema,
} from '@/modules/assets/domain';
import {
  normalizedTextSchema,
  packageVersionSchema,
  publisherIdSchema,
  semverRangeSchema,
} from '@/modules/content/domain';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@/modules/dymod/domain';
import {
  packageIdSchemaV1,
  resolutionNodeIdSchemaV1,
} from '@/modules/resolution/domain';

export {
  REGISTRY_CONTENT_BASE_URL_MAX_LENGTH,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT,
  RegistrySnapshotDescriptorSchemaVersion,
  registryByteLengthSchema,
  registryContentBaseUrlSchema,
  registryGenerationSchema,
  registryIndexPathnameSchemaV1,
  registrySha256Schema,
  registrySignatureSchemaV1,
  registryTrustDomainSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';

export const RegistryIndexSchemaVersion = 3 as const;
export const ReleaseDocumentSchemaVersion = 2 as const;

export const REGISTRY_INDEX_MAX_BROTLI_BYTES = 4 * 1_024 * 1_024;
export const REGISTRY_INDEX_MAX_PACKAGES = 10_000;
export const REGISTRY_INDEX_MAX_RELEASES = 10_000;
export const REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE = 256;
export const REGISTRY_INDEX_MAX_RELATION_EDGES = 100_000;
export const REGISTRY_INDEX_MAX_CARD_MANIFESTS = 64;
export const RELEASE_DOCUMENT_MAX_CANONICAL_BYTES = 12 * 1_024 * 1_024;
/** One ReleaseDocument's entry count. A single document is not the installation. */
export const RELEASE_DOCUMENT_MAX_ENTRIES = 4_096;
/**
 * One preview's release and entry closure. Both derive from the Tavern host
 * protocol so a previewable installation is always appliable; the byte budget
 * is the browser memory gate for the same closure.
 */
export const REGISTRY_PREVIEW_MAX_RELEASES =
  WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages;
export const REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES = 64 * 1_024 * 1_024;
export const REGISTRY_PREVIEW_MAX_ENTRIES =
  WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries;
export const REGISTRY_BUDGET_WARNING_RATIO = 0.75;

export const registryReleaseDocumentPathnameSchemaV1 = z.string()
  .max(512)
  .regex(
    /^packages\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/releases\/(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\/release-document\.json$/u,
    'ReleaseDocument locator must use the immutable V1 release pathname',
  );

export const registryArtifactPathnameSchemaV1 = z.string()
  .max(512)
  .regex(
    /^packages\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/releases\/(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\/artifact\.dymod$/u,
    'Artifact locator must use the immutable V1 release pathname',
  );

export const registryAssetPathnameSchemaV1 = workshopDymodReleaseAssetPathnameSchemaV1;

const registryReleaseNonAssetLocatorPattern = /^packages\/(?<packageRecordId>[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/releases\/(?<version>(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))\/(?<resource>release-document\.json|artifact\.dymod)$/u;

export type RegistryReleaseLocatorPartsV1 = Readonly<{
  packageRecordId: string;
  version: string;
  resource: 'release-document.json' | 'artifact.dymod' | `assets/${string}.webp`;
  assetSha256: string | null;
}>;

export function parseRegistryReleaseLocatorPathnameV1(
  pathname: string,
): RegistryReleaseLocatorPartsV1 | null {
  const asset = workshopDymodReleaseAssetPathnameSchemaV1.safeParse(pathname);
  if (asset.success) {
    const identity = parseWorkshopDymodReleaseAssetPathnameV1(asset.data);
    return Object.freeze({
      packageRecordId: identity.packageRecordId,
      version: identity.version,
      resource: `assets/${identity.sha256}.webp`,
      assetSha256: identity.sha256,
    });
  }
  const groups = registryReleaseNonAssetLocatorPattern.exec(pathname)?.groups;
  if (!groups) return null;
  return Object.freeze({
    packageRecordId: groups.packageRecordId!,
    version: groups.version!,
    resource: groups.resource! as RegistryReleaseLocatorPartsV1['resource'],
    assetSha256: groups.assetSha256 ?? null,
  });
}

export const registryPackageAvailabilitySchemaV1 = z.enum([
  'available',
  'withdrawn',
]);
export const registryReleaseAvailabilitySchemaV1 = z.enum([
  'available',
  'yanked',
]);

export const registryArtifactIdentitySchemaV1 = z.strictObject({
  sha256: registrySha256Schema,
  byteLength: registryByteLengthSchema,
  mediaType: z.literal(DYMOD_ARTIFACT_MEDIA_TYPE),
});

export const registryAvailableArtifactSchemaV1 = z.strictObject({
  ...registryArtifactIdentitySchemaV1.shape,
  pathname: registryArtifactPathnameSchemaV1,
});

export const registryReleaseDocumentLocatorSchemaV1 = z.strictObject({
  pathname: registryReleaseDocumentPathnameSchemaV1,
  sha256: registrySha256Schema,
  byteLength: registryByteLengthSchema.max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES),
  mediaType: z.literal('application/json'),
});

export const registryReleaseThumbnailLocatorSchemaV1 = z.strictObject({
  pathname: registryAssetPathnameSchemaV1,
  sha256: registrySha256Schema,
  byteLength: registryByteLengthSchema.max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
  mediaType: z.literal('image/webp'),
  width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE).safe(),
  height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE).safe(),
  blurDataURL: workshopImageBlurDataUrlSchema,
}).superRefine((thumbnail, context) => {
  const locator = parseRegistryReleaseLocatorPathnameV1(thumbnail.pathname);
  if (locator?.assetSha256 !== thumbnail.sha256) {
    context.addIssue({
      code: 'custom',
      path: ['pathname'],
      message: 'Thumbnail pathname must contain its SHA-256',
    });
  }
});

export const registryPublisherSummarySchemaV1 = z.strictObject({
  publisherId: publisherIdSchema,
  currentDisplayName: normalizedTextSchema
    .min(1)
    .max(256)
    .refine((value) => value === value.trim(), 'Display name must be canonical'),
  currentAvatarUrl: z.null(),
});

export const registryPublisherSummarySchemaV2 = registryPublisherSummarySchemaV1.extend({
  currentAvatarUrl: discordPublicAvatarUrlSchema.nullable(),
});

export const registryRelationMapSchemaV1 = z.record(
  z.string().min(1),
  semverRangeSchema,
).superRefine((relations, context) => {
  for (const targetId of Object.keys(relations)) {
    if (!resolutionNodeIdSchemaV1.safeParse(targetId).success) {
      context.addIssue({
        code: 'custom',
        path: [targetId],
        message: 'Registry relation target must be a CardComponent or package ID',
      });
    }
  }
});

export const registryReleaseIdentitySchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifact: registryArtifactIdentitySchemaV1,
});

export function addRegistryRelationIssues(
  value: Readonly<{
    packageId: string;
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
  }>,
  context: z.RefinementCtx,
  pathPrefix: readonly PropertyKey[] = [],
  requireRuntimeDependency = true,
): void {
  if (requireRuntimeDependency && Object.keys(value.dependencies).length === 0) {
    context.addIssue({
      code: 'custom',
      path: [...pathPrefix, 'dependencies'],
      message: 'A PackageRelease must declare a dependency path to daoyuan.core',
    });
  }
  if (Object.hasOwn(value.dependencies, value.packageId)) {
    context.addIssue({
      code: 'custom',
      path: [...pathPrefix, 'dependencies', value.packageId],
      message: 'A PackageRelease cannot depend on itself',
    });
  }
  if (Object.hasOwn(value.conflicts, value.packageId)) {
    context.addIssue({
      code: 'custom',
      path: [...pathPrefix, 'conflicts', value.packageId],
      message: 'A PackageRelease cannot conflict with itself',
    });
  }
  for (const targetId of Object.keys(value.conflicts)) {
    if (!Object.hasOwn(value.dependencies, targetId)) continue;
    context.addIssue({
      code: 'custom',
      path: [...pathPrefix, 'conflicts', targetId],
      message: 'A relation target cannot be both a dependency and a conflict',
    });
  }
}

export type RegistryTrustDomain = z.infer<typeof registryTrustDomainSchema>;
export type RegistrySignatureV1 = z.infer<typeof registrySignatureSchemaV1>;
export type RegistryArtifactIdentityV1 = z.infer<
  typeof registryArtifactIdentitySchemaV1
>;
export type RegistryReleaseDocumentLocatorV1 = z.infer<
  typeof registryReleaseDocumentLocatorSchemaV1
>;
export type RegistryReleaseThumbnailLocatorV1 = z.infer<
  typeof registryReleaseThumbnailLocatorSchemaV1
>;

export const OPENING_DIRECTORY_MAX_CANONICAL_BYTES = 8 * 1_024 * 1_024;
export const registryOpeningDirectoryPathnameSchemaV1 = z.string().regex(
  /^workshop-static\/registry\/v1\/opening-directories\/[0-9a-f]{64}\.json$/u,
);
export const registryOpeningDirectoryLocatorSchemaV1 = z.strictObject({
  pathname: registryOpeningDirectoryPathnameSchemaV1,
  sha256: registrySha256Schema,
  byteLength: registryByteLengthSchema.max(OPENING_DIRECTORY_MAX_CANONICAL_BYTES),
}).superRefine((value, context) => {
  if (value.pathname !== `workshop-static/registry/v1/opening-directories/${value.sha256}.json`) {
    context.addIssue({ code: 'custom', path: ['pathname'], message: 'Opening directory pathname must contain its SHA-256' });
  }
});
export type RegistryOpeningDirectoryLocatorV1 = z.infer<typeof registryOpeningDirectoryLocatorSchemaV1>;
