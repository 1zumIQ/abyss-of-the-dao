import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE } from '@daoyuan/domain/normalized-image';
import {
  WORKSHOP_DLC_PACKAGE_ID_PATTERN,
  WORKSHOP_MOD_PACKAGE_ID_PATTERN,
  isWorkshopPackageIdOfPublisher,
  workshopPublisherIdOf,
} from '@daoyuan/content/workshop-identity';
import {
  buildWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetIdentitySchemaV1,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { OPENING_PRESETS_PER_PACKAGE } from '@daoyuan/domain/opening/contracts';
import {
  createRegistryLosslessCanonicalWireSchema,
  registryOpeningDirectoryPathnameV1,
} from '@daoyuan/domain/registry/authority';
import {
  cardManifestDataSchemaV1,
  type CardManifestDataV1,
} from '@daoyuan/domain/card-manifest';
import { assertStrictJson, canonicalJsonByteLength } from '@daoyuan/schema/canonical-json';
import {
  lowerDownlevelExactly,
  lowestRepresentableDownlevel,
  type DownlevelReadBack,
  type DownlevelVersion,
} from '@daoyuan/schema/versioned-envelope';
import semver from 'semver';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
} from '@daoyuan/domain/mod-content/manifest';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  packageSummarySchema,
  packageTitleSchema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  installableWorkshopEntryKindsAt,
  workshopEntryKindsAt,
  type WorkshopEntryContentVersion,
  type WorkshopEntryKindAt,
} from '@daoyuan/domain/entry-content';

type CurrentEntryKind = WorkshopEntryKindAt<typeof CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION>;

import {
  RegistryIndexSchemaVersion,
  addRegistryRelationIssues,
  registryArtifactIdentitySchemaV1,
  registryPackageAvailabilitySchemaV1,
  parseRegistryImageLocatorPathname,
  parseRegistryReleaseLocatorPathnameV1,
  registryPublisherSummarySchemaV1,
  registryPublisherSummarySchemaV2,
  registryRelationMapSchemaV1,
  registryReleaseAvailabilitySchemaV1,
  registryReleaseDocumentLocatorSchemaV1,
  registryReleaseThumbnailLocatorSchemaV1,
  registryReleaseThumbnailLocatorSchemaV2,
  registryOpeningDirectoryLocatorSchemaV1,
} from './snapshot-common';
import { REGISTRY_INDEX_MAX_CANONICAL_BYTES, registrySha256Schema } from './authority';
import {
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELATION_EDGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
} from '@daoyuan/domain/registry/snapshot-limits';
import {
  authenticateRegistryVersionedCanonicalWireBytes,
  identifyRegistryCanonicalJson,
  UnsupportedRegistryWireSchemaVersionError,
  type RegistryCanonicalIdentity,
} from './snapshot-codec';

import {
  compactRegistryCardManifest,
  expandRegistryCardManifest,
  registryCardManifestSchemaV4,
  registryCardManifestSchema,
} from './index-card-manifest';

export const registryCardManifestSchemaV1 = cardManifestDataSchemaV1.refine((manifest) => manifest.contentVersion === undefined || manifest.contentVersion === 1, { message: 'Historical Registry Index requires entry-content 1' });

const registryReleasePresentationShapeV1 = {
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema,
  publishedAt: z.iso.datetime({ offset: true }),
  counts: z.strictObject({
    dependencies: z.number().int().positive().safe(),
    conflicts: z.number().int().nonnegative().safe(),
    worldbookEntries: z.number().int().nonnegative().safe(),
    characterEntries: z.number().int().nonnegative().safe(),
    regexEntries: z.number().int().nonnegative().safe(),
    styles: z.number().int().nonnegative().safe(),
    assets: z.number().int().nonnegative().safe(),
  }),
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
  releaseDocument: registryReleaseDocumentLocatorSchemaV1,
  thumbnail: registryReleaseThumbnailLocatorSchemaV1.nullable(),
} as const;

const registryAvailableReleaseSchemaV1 = z.strictObject({
  ...registryReleasePresentationShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  artifact: registryArtifactIdentitySchemaV1,
});

const registryYankedReleaseSchemaV1 = z.strictObject({
  ...registryReleasePresentationShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
  artifact: registryArtifactIdentitySchemaV1,
});

export const registryAvailablePackageReleaseSchemaV1 = z.union([
  registryAvailableReleaseSchemaV1,
  registryYankedReleaseSchemaV1,
]);

const availablePackageShapeV1 = {
  availability: z.literal(registryPackageAvailabilitySchemaV1.enum.available),
  releases: z.array(registryAvailablePackageReleaseSchemaV1)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
} as const;

const registryAvailableDlcPackageSchemaV1 = z.strictObject({
  ...availablePackageShapeV1,
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  publisher: z.null(),
}).superRefine(addAvailablePackageIssues);

const registryAvailableModPackageSchemaV1 = z.strictObject({
  ...availablePackageShapeV1,
  packageId: modPackageSchemaV1.shape.id,
  type: z.literal('mod'),
  publisher: registryPublisherSummarySchemaV1,
}).superRefine((value, context) => {
  addAvailablePackageIssues(value, context);
  if (!isWorkshopPackageIdOfPublisher(value.packageId, value.publisher.publisherId)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'MOD publisher must match its public package ID',
    });
  }
});

/** `<kind>Entries` count keys; Index v5 admits keys of kinds a reader may not know. */
const registryEntryCountKeyPattern = /^[a-z][a-z0-9]{0,31}Entries$/u;
export function isRegistryEntryCountKey(key: string): boolean {
  return registryEntryCountKeyPattern.test(key);
}
const registryCountSchema = z.number().int().nonnegative().safe();

/** Every `<kind>Entries` count, including kinds this reader does not know. */
function registryReleaseEntryCount(counts: Readonly<Record<string, number>>): number {
  return Object.entries(counts)
    .filter(([key]) => registryEntryCountKeyPattern.test(key))
    .reduce((total, [, count]) => total + count, 0);
}

const runtimeEntryCountKeys = installableWorkshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
  .map((kind) => `${kind}Entries`);

/**
 * Installable entries make a release an installation and resolver candidate;
 * opening presets and entries the host does not install alone do not.
 */
export function registryReleaseRuntimeEntryCount(counts: Readonly<Record<string, number>>): number {
  return runtimeEntryCountKeys.reduce((total, key) => total + (counts[key] ?? 0), 0);
}

/**
 * A release whose entry-content version this reader knows. A release under a
 * later version stays listed but is never installed or resolved here.
 */
export function isRegistryReleaseContentSupported(release: Readonly<{ contentVersion: number }>): boolean {
  return (WORKSHOP_ENTRY_CONTENT_VERSIONS as readonly number[]).includes(release.contentVersion);
}

function addAvailablePackageIssues(
  value: Readonly<{
    packageId: string;
    releases: readonly z.infer<typeof registryAvailablePackageReleaseSchemaV1>[];
  }>,
  context: z.RefinementCtx,
  current = false,
): void {
  const versions = new Set<string>();
  value.releases.forEach((release, index) => {
    if (versions.has(release.version)) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'version'],
        message: 'PackageRelease versions must be unique',
      });
    }
    versions.add(release.version);
    if (index > 0 && semver.compare(value.releases[index - 1].version, release.version) <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'version'],
        message: 'PackageRelease versions must use descending SemVer order',
      });
    }
    const openingPresets = 'openingPresets' in release.counts ? Number(release.counts.openingPresets) : 0;
    const entryCount = registryReleaseEntryCount(release.counts);
    addRegistryRelationIssues({
      packageId: value.packageId,
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    }, context, ['releases', index], !current || entryCount > 0);
    if (
      release.counts.dependencies !== Object.keys(release.dependencies).length
      || release.counts.conflicts !== Object.keys(release.conflicts).length
    ) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'counts'],
        message: 'Release relation counts must match the complete relation maps',
      });
    }
    if (entryCount + openingPresets < 1) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'counts'],
        message: 'Release entry counts must describe at least one entry',
      });
    }

    const documentLocator = parseRegistryReleaseLocatorPathnameV1(
      release.releaseDocument.pathname,
    );
    if (documentLocator?.version !== release.version) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'releaseDocument', 'pathname'],
        message: 'ReleaseDocument locator version must match its PackageRelease',
      });
    }
    if ('thumbnail' in release && release.thumbnail !== null) {
      // Each version's schema fixes the pathname layout it admits; a
      // package-shared pathname names no release version.
      const thumbnailLocator = parseRegistryImageLocatorPathname(
        release.thumbnail.pathname,
      );
      if (
        !thumbnailLocator
        || (thumbnailLocator.version !== null && thumbnailLocator.version !== release.version)
        || thumbnailLocator.packageRecordId !== documentLocator?.packageRecordId
        || thumbnailLocator.assetSha256 !== release.thumbnail.sha256
      ) {
        context.addIssue({
          code: 'custom',
          path: ['releases', index, 'thumbnail', 'pathname'],
          message: 'Thumbnail and ReleaseDocument locators must identify the same release',
        });
      }
    }
  });
}

export const registryAvailablePackageSchemaV1 = z.union([
  registryAvailableDlcPackageSchemaV1,
  registryAvailableModPackageSchemaV1,
]);

const registryWithdrawnReleaseTombstoneSchemaV1 = z.strictObject({
  version: packageVersionSchema,
  artifact: z.strictObject({ sha256: registrySha256Schema }),
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
});

export const registryWithdrawnPackageSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  availability: z.literal(registryPackageAvailabilitySchemaV1.enum.withdrawn),
  releases: z.array(registryWithdrawnReleaseTombstoneSchemaV1)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine((value, context) => {
  const versions = new Set<string>();
  value.releases.forEach((release, index) => {
    if (versions.has(release.version)) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'version'],
        message: 'Withdrawn release versions must be unique',
      });
    }
    versions.add(release.version);
    if (index > 0 && semver.compare(value.releases[index - 1].version, release.version) <= 0) {
      context.addIssue({
        code: 'custom',
        path: ['releases', index, 'version'],
        message: 'Withdrawn release versions must use descending SemVer order',
      });
    }
    addRegistryRelationIssues({
      packageId: value.packageId,
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    }, context, ['releases', index]);
  });
});

export const registryPackageSchemaV1 = z.union([
  registryAvailablePackageSchemaV1,
  registryWithdrawnPackageSchemaV1,
]);

export const registryAvailablePackageReleaseSchemaV2 = z.union([
  registryAvailableReleaseSchemaV1.safeExtend({ counts: registryReleasePresentationShapeV1.counts.extend({
    dependencies: z.number().int().nonnegative().safe(), openingPresets: z.number().int().nonnegative().max(OPENING_PRESETS_PER_PACKAGE).safe(),
  }) }),
  registryYankedReleaseSchemaV1.safeExtend({ counts: registryReleasePresentationShapeV1.counts.extend({
    dependencies: z.number().int().nonnegative().safe(), openingPresets: z.number().int().nonnegative().max(OPENING_PRESETS_PER_PACKAGE).safe(),
  }) }),
]);
const availablePackageShapeV2 = { ...availablePackageShapeV1, releases: z.array(registryAvailablePackageReleaseSchemaV2).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE) };
export const registryAvailablePackageSchemaV3 = z.union([
  z.strictObject({ ...availablePackageShapeV2, packageId: dlcPackageSchemaV1.shape.id, type: z.literal('dlc'), publisher: z.null() })
    .superRefine((value, ctx) => addAvailablePackageIssues(value, ctx, true)),
  z.strictObject({ ...availablePackageShapeV2, packageId: modPackageSchemaV1.shape.id, type: z.literal('mod'), publisher: registryPublisherSummarySchemaV2 })
    .superRefine((value, ctx) => {
      addAvailablePackageIssues(value, ctx, true);
      if (!isWorkshopPackageIdOfPublisher(value.packageId, value.publisher.publisherId)) ctx.addIssue({code: 'custom', path: ['publisher', 'publisherId'], message: 'MOD publisher must match its public package ID'});
    }),
]);
export const registryAvailablePackageSchemaV2 = z.union([
  registryAvailablePackageSchemaV3.options[0],
  registryAvailablePackageSchemaV3.options[1].safeExtend({ publisher: registryPublisherSummarySchemaV1 }),
]);
// Tombstones do not carry runtime counts; empty relations can represent pure data history.
const registryWithdrawnPackageSchemaV2 = z.strictObject({
  packageId: packageIdSchemaV1, availability: z.literal('withdrawn'),
  releases: z.array(registryWithdrawnReleaseTombstoneSchemaV1).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine((value, ctx) => {
  value.releases.forEach((release, index) => {
    if (index > 0 && semver.compare(value.releases[index - 1].version, release.version) <= 0) ctx.addIssue({code: 'custom', path: ['releases', index, 'version'], message: 'Withdrawn releases must use unique descending SemVer order'});
    addRegistryRelationIssues({ packageId: value.packageId, ...release }, ctx, ['releases', index], false);
  });
});
export { registryWithdrawnPackageSchemaV2 };
const registryPackageSchemaV2 = z.union([registryAvailablePackageSchemaV2, registryWithdrawnPackageSchemaV2]);
const registryIndexObjectSchemaV2 = z.strictObject({
  schemaVersion: z.literal(2),
  cardManifests: z.array(registryCardManifestSchemaV1).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV2).max(REGISTRY_INDEX_MAX_PACKAGES),
  openingDirectory: registryOpeningDirectoryLocatorSchemaV1,
}).superRefine(addRegistryIndexIssues);
export const registryPackageSchemaV3 = z.union([registryAvailablePackageSchemaV3, registryWithdrawnPackageSchemaV2]);
const registryIndexObjectSchemaV3 = z.strictObject({
  ...registryIndexObjectSchemaV2.shape,
  schemaVersion: z.literal(3),
  packages: z.array(registryPackageSchemaV3).max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);
export const registryIndexWireSchemaV3 = createRegistryLosslessCanonicalWireSchema(
  registryIndexObjectSchemaV3, { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
);
export type RegistryAvailablePackageV3 = z.infer<typeof registryAvailablePackageSchemaV3>;
export type RegistryPackageV3 = z.infer<typeof registryPackageSchemaV3>;
type RegistryIndexWireV3 = z.infer<typeof registryIndexWireSchemaV3>;

/**
 * Current release counts: one `<kind>Entries` count per current kind, and the
 * counts of kinds of a later entry-content version this reader does not know.
 */
const registryReleaseCountsSchemaV5 = registryAvailablePackageReleaseSchemaV2.options[0].shape.counts.extend(
  Object.fromEntries(workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .map((kind) => [`${kind}Entries`, registryCountSchema])) as Record<`${CurrentEntryKind}Entries`, typeof registryCountSchema>,
).catchall(registryCountSchema).superRefine((counts, context) => {
  for (const key of Object.keys(counts)) {
    if (!(key in registryAvailablePackageReleaseSchemaV2.options[0].shape.counts.shape) && !registryEntryCountKeyPattern.test(key)) {
      context.addIssue({ code: 'custom', path: [key], message: 'Release counts must name an entry kind' });
    }
  }
});
/** The current release adds its entry-content version (1 before Index v5). */
const registryReleaseContentShapeV5 = {
  contentVersion: z.number().int().positive().safe(),
  counts: registryReleaseCountsSchemaV5,
};
export const registryAvailablePackageReleaseSchemaV5 = z.union([
  registryAvailableReleaseSchemaV1.extend(registryReleaseContentShapeV5),
  registryYankedReleaseSchemaV1.extend(registryReleaseContentShapeV5),
]);
const availablePackageShapeV5 = { ...availablePackageShapeV1, releases: z.array(registryAvailablePackageReleaseSchemaV5).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE) };
export const registryAvailablePackageSchemaV5 = z.union([
  z.strictObject({ ...availablePackageShapeV5, packageId: dlcPackageSchemaV1.shape.id, type: z.literal('dlc'), publisher: z.null() })
    .superRefine((value, ctx) => addAvailablePackageIssues(value, ctx, true)),
  z.strictObject({ ...availablePackageShapeV5, packageId: modPackageSchemaV1.shape.id, type: z.literal('mod'), publisher: registryPublisherSummarySchemaV2 })
    .superRefine((value, ctx) => {
      addAvailablePackageIssues(value, ctx, true);
      if (!isWorkshopPackageIdOfPublisher(value.packageId, value.publisher.publisherId)) ctx.addIssue({code: 'custom', path: ['publisher', 'publisherId'], message: 'MOD publisher must match its public package ID'});
    }),
]);
export const registryPackageSchemaV5 = z.union([registryAvailablePackageSchemaV5, registryWithdrawnPackageSchemaV2]);
/** Expanded form of the shipped compact Index v5, whose thumbnails are release-keyed. */
const registryIndexExpandedObjectSchemaV5 = z.strictObject({
  ...registryIndexObjectSchemaV3.shape,
  schemaVersion: z.literal(5),
  cardManifests: z.array(cardManifestDataSchemaV1).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV5).max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);
/** The current release names its thumbnail by a published image pathname of either layout. */
const registryReleaseContentShapeV6 = {
  ...registryReleaseContentShapeV5,
  thumbnail: registryReleaseThumbnailLocatorSchemaV2.nullable(),
};
// Tagged unions select their one possible option by its literal instead of
// parsing a whole release or package once per rejected option.
export const registryAvailablePackageReleaseSchemaV6 = z.discriminatedUnion('availability', [
  registryAvailableReleaseSchemaV1.extend(registryReleaseContentShapeV6),
  registryYankedReleaseSchemaV1.extend(registryReleaseContentShapeV6),
]);
const availablePackageShapeV6 = { ...availablePackageShapeV1, releases: z.array(registryAvailablePackageReleaseSchemaV6).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE) };
export const registryAvailablePackageSchemaV6 = z.discriminatedUnion('type', [
  z.strictObject({ ...availablePackageShapeV6, packageId: dlcPackageSchemaV1.shape.id, type: z.literal('dlc'), publisher: z.null() })
    .superRefine((value, ctx) => addAvailablePackageIssues(value, ctx, true)),
  z.strictObject({ ...availablePackageShapeV6, packageId: modPackageSchemaV1.shape.id, type: z.literal('mod'), publisher: registryPublisherSummarySchemaV2 })
    .superRefine((value, ctx) => {
      addAvailablePackageIssues(value, ctx, true);
      if (!isWorkshopPackageIdOfPublisher(value.packageId, value.publisher.publisherId)) ctx.addIssue({code: 'custom', path: ['publisher', 'publisherId'], message: 'MOD publisher must match its public package ID'});
    }),
]);
export const registryPackageSchemaV6 = z.discriminatedUnion('availability', [registryAvailablePackageSchemaV6, registryWithdrawnPackageSchemaV2]);
/**
 * Catalog validation of the expanded in-memory form of a decoded compact Index
 * v6. Its card manifests are not parsed again: the compact schema already
 * validated each expanded manifest with the owning CardManifest schema, and the
 * expansion is deterministic.
 */
const registryIndexExpandedCatalogSchemaV6 = z.strictObject({
  ...registryIndexObjectSchemaV3.shape,
  schemaVersion: z.literal(RegistryIndexSchemaVersion),
  cardManifests: z.array(z.custom<CardManifestDataV1>()).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV6).max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);
export type RegistryAvailablePackageReleaseV5 = z.infer<typeof registryAvailablePackageReleaseSchemaV5>;
export type RegistryAvailablePackageV5 = z.infer<typeof registryAvailablePackageSchemaV5>;
export type RegistryPackageV5 = z.infer<typeof registryPackageSchemaV5>;
export type RegistryAvailablePackageReleaseV6 = z.infer<typeof registryAvailablePackageReleaseSchemaV6>;
export type RegistryAvailablePackageV6 = z.infer<typeof registryAvailablePackageSchemaV6>;
export type RegistryPackageV6 = z.infer<typeof registryPackageSchemaV6>;
type RegistryIndexExpandedObjectV5 = z.infer<typeof registryIndexExpandedObjectSchemaV5>;
type RegistryIndexCurrentObject = z.infer<typeof registryIndexExpandedCatalogSchemaV6>;

/** Zero counts of the current kinds a release does not count. */
function currentEntryCounts(counts: Readonly<Record<string, number>>) {
  return Object.fromEntries(workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .map((kind) => [`${kind}Entries`, counts[`${kind}Entries`] ?? 0])) as Record<`${CurrentEntryKind}Entries`, number>;
}

/** Historical releases are entry-content 1; they gain the current kinds' zero counts. */
export function normalizeRegistryReleaseV2<Release extends Readonly<{ counts: Readonly<Record<string, number>> }>>(
  release: Release,
) {
  return { ...release, contentVersion: 1, counts: { ...release.counts, ...currentEntryCounts(release.counts) } };
}

export function normalizeRegistryPackageV3(pkg: RegistryPackageV3): RegistryPackageV6 {
  return pkg.availability === 'withdrawn' ? pkg : {
    ...pkg,
    releases: pkg.releases.map(normalizeRegistryReleaseV2),
  };
}
export const registryIndexWireSchemaV2 = createRegistryLosslessCanonicalWireSchema(
  registryIndexObjectSchemaV2, {maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES},
);
export type RegistryAvailablePackageReleaseV2 = z.infer<typeof registryAvailablePackageReleaseSchemaV2>;
export type RegistryAvailablePackageV2 = z.infer<typeof registryAvailablePackageSchemaV2>;
type RegistryPackageV2 = z.infer<typeof registryPackageSchemaV2>;
type RegistryIndexWireV2 = z.infer<typeof registryIndexWireSchemaV2>;
export function normalizeRegistryPackageV1(pkg: RegistryPackageV1): RegistryPackageV2 {
  return pkg.availability === 'withdrawn' ? pkg : { ...pkg, releases: pkg.releases.map(release => ({ ...release, counts: {...release.counts, openingPresets: 0} })) };
}

const registryIndexObjectSchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV1)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);

function addRegistryIndexIssues(
  index: Readonly<{
    cardManifests: readonly z.infer<typeof registryCardManifestSchemaV1>[];
    packages: readonly (RegistryPackageV1 | RegistryPackageV3 | RegistryPackageV5 | RegistryPackageV6)[];
  }>,
  context: z.RefinementCtx,
): void {
  const cardNameOwner = new Map<string, number>();
  const publisherSummaries = new Map<string, Readonly<{
    currentDisplayName: string;
    currentAvatarUrl: string | null;
    packageIndex: number;
  }>>();
  index.cardManifests.forEach((manifest, manifestIndex) => {
    if (
      manifestIndex > 0
      && semver.compare(
        index.cardManifests[manifestIndex - 1].coreVersion,
        manifest.coreVersion,
      ) >= 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['cardManifests', manifestIndex, 'coreVersion'],
        message: 'CardManifests must use ascending core SemVer order',
      });
    }
    for (const name of [manifest.source.formalName, ...manifest.source.aliases]) {
      const existingOwner = cardNameOwner.get(name);
      if (existingOwner !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['cardManifests', manifestIndex, 'source'],
          message: `Card source name is already owned by manifest ${existingOwner}`,
        });
      } else {
        cardNameOwner.set(name, manifestIndex);
      }
    }
  });

  let releaseCount = 0;
  let relationEdgeCount = 0;
  index.packages.forEach((pkg, packageIndex) => {
    if (
      packageIndex > 0
      && compareBinaryText(index.packages[packageIndex - 1].packageId, pkg.packageId) >= 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['packages', packageIndex, 'packageId'],
        message: 'Registry packages must use ascending binary package ID order',
      });
    }
    if (pkg.availability === 'available' && pkg.publisher !== null) {
      const prior = publisherSummaries.get(pkg.publisher.publisherId);
      if (
        prior
        && (
          prior.currentDisplayName !== pkg.publisher.currentDisplayName
          || prior.currentAvatarUrl !== pkg.publisher.currentAvatarUrl
        )
      ) {
        context.addIssue({
          code: 'custom',
          path: ['packages', packageIndex, 'publisher'],
          message: `Publisher summary must match package ${prior.packageIndex}`,
        });
      } else if (!prior) {
        publisherSummaries.set(pkg.publisher.publisherId, {
          currentDisplayName: pkg.publisher.currentDisplayName,
          currentAvatarUrl: pkg.publisher.currentAvatarUrl,
          packageIndex,
        });
      }
    }
    releaseCount += pkg.releases.length;
    for (const release of pkg.releases) {
      relationEdgeCount += Object.keys(release.dependencies).length;
      relationEdgeCount += Object.keys(release.conflicts).length;
    }
  });
  if (releaseCount > REGISTRY_INDEX_MAX_RELEASES) {
    context.addIssue({
      code: 'custom',
      path: ['packages'],
      message: `Registry Index cannot contain more than ${REGISTRY_INDEX_MAX_RELEASES} releases`,
    });
  }
  if (relationEdgeCount > REGISTRY_INDEX_MAX_RELATION_EDGES) {
    context.addIssue({
      code: 'custom',
      path: ['packages'],
      message: `Registry Index cannot contain more than ${REGISTRY_INDEX_MAX_RELATION_EDGES} relation edges`,
    });
  }
}

export const registryIndexWireSchemaV1 =
  createRegistryLosslessCanonicalWireSchema(
    registryIndexObjectSchemaV1,
    { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
  );

const registryReleaseCountsSchemaV4 = registryAvailablePackageReleaseSchemaV2.options[0]
  .shape.counts.omit({ dependencies: true, conflicts: true }).partial();
const registryRelationsShapeV4 = {
  dependencies: registryRelationMapSchemaV1.optional(),
  conflicts: registryRelationMapSchemaV1.optional(),
};
const registryThumbnailSchemaV4 = z.strictObject({
  sha256: registryReleaseThumbnailLocatorSchemaV1.shape.sha256,
  byteLength: registryReleaseThumbnailLocatorSchemaV1.shape.byteLength,
  width: registryReleaseThumbnailLocatorSchemaV1.shape.width,
  height: registryReleaseThumbnailLocatorSchemaV1.shape.height,
  blurDataURL: registryReleaseThumbnailLocatorSchemaV1.shape.blurDataURL,
});
const registryReleaseSchemaV4 = z.strictObject({
  version: packageVersionSchema,
  availability: registryReleaseAvailabilitySchemaV1.optional(),
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
  tags: workshopPackageTagsSchema.optional(),
  publishedAt: registryReleasePresentationShapeV1.publishedAt,
  counts: registryReleaseCountsSchemaV4,
  ...registryRelationsShapeV4,
  artifact: registryArtifactIdentitySchemaV1.omit({ mediaType: true }),
  releaseDocument: registryReleaseDocumentLocatorSchemaV1.omit({ pathname: true, mediaType: true }),
  thumbnail: registryThumbnailSchemaV4.nullable().optional(),
});
const registryAvailablePackageShapeV4 = {
  availability: z.literal('available').optional(),
  packageRecordId: workshopDymodReleaseAssetIdentitySchemaV1.shape.packageRecordId,
  releases: z.array(registryReleaseSchemaV4).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
};
const registryPackageSchemaV4 = z.union([
  z.strictObject({
    ...registryAvailablePackageShapeV4,
    packageId: dlcPackageSchemaV1.shape.id,
  }),
  z.strictObject({
    ...registryAvailablePackageShapeV4,
    packageId: modPackageSchemaV1.shape.id,
    publisher: z.strictObject({
      currentDisplayName: registryPublisherSummarySchemaV2.shape.currentDisplayName,
      currentAvatarUrl: registryPublisherSummarySchemaV2.shape.currentAvatarUrl.optional(),
    }),
  }),
  z.strictObject({
    packageId: packageIdSchemaV1,
    availability: z.literal('withdrawn'),
    releases: z.array(z.strictObject({
      version: packageVersionSchema,
      artifact: z.strictObject({ sha256: registrySha256Schema }),
      ...registryRelationsShapeV4,
    })).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
  }),
]);
const registryIndexCompactSchemaV4 = z.strictObject({
  schemaVersion: z.literal(4),
  cardManifests: z.array(registryCardManifestSchemaV4).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV4).max(REGISTRY_INDEX_MAX_PACKAGES),
  openingDirectory: z.strictObject({
    sha256: registryOpeningDirectoryLocatorSchemaV1.shape.sha256,
    byteLength: registryOpeningDirectoryLocatorSchemaV1.shape.byteLength,
  }),
});

function expandRegistryIndexV4(index: Omit<z.infer<typeof registryIndexCompactSchemaV4>, 'packages' | 'cardManifests'> & { cardManifests: z.infer<typeof registryCardManifestSchema>[] } & {
  packages: z.infer<typeof registryIndexCompactSchemaV4>['packages'] | z.infer<typeof registryIndexCompactSchemaV5>['packages'];
}) {
  return {
    schemaVersion: 3 as const,
    cardManifests: index.cardManifests.map(expandRegistryCardManifest),
    openingDirectory: {
      ...index.openingDirectory,
      pathname: registryOpeningDirectoryPathnameV1(index.openingDirectory.sha256),
    },
    packages: index.packages.map((pkg) => {
      if (pkg.availability === 'withdrawn') {
        return {
          ...pkg,
          releases: pkg.releases.map(release => ({
            ...release, dependencies: release.dependencies ?? {}, conflicts: release.conflicts ?? {},
          })),
        };
      }
      return {
        packageId: pkg.packageId,
        availability: 'available' as const,
        ...('publisher' in pkg ? {
          type: 'mod' as const,
          publisher: {
            publisherId: workshopPublisherIdOf(pkg.packageId),
            currentDisplayName: pkg.publisher.currentDisplayName,
            currentAvatarUrl: pkg.publisher.currentAvatarUrl ?? null,
          },
        } : { type: 'dlc' as const, publisher: null }),
        releases: pkg.releases.map(release => ({
          ...release,
          availability: release.availability ?? 'available' as const,
          tags: release.tags ?? [],
          dependencies: release.dependencies ?? {},
          conflicts: release.conflicts ?? {},
          counts: {
            dependencies: Object.keys(release.dependencies ?? {}).length,
            conflicts: Object.keys(release.conflicts ?? {}).length,
            worldbookEntries: release.counts.worldbookEntries ?? 0,
            characterEntries: release.counts.characterEntries ?? 0,
            regexEntries: release.counts.regexEntries ?? 0,
            styles: release.counts.styles ?? 0,
            assets: release.counts.assets ?? 0,
            openingPresets: release.counts.openingPresets ?? 0,
          },
          artifact: { ...release.artifact, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
          releaseDocument: {
            ...release.releaseDocument,
            pathname: `packages/${pkg.packageRecordId}/releases/${release.version}/release-document.json`,
            mediaType: 'application/json' as const,
          },
          thumbnail: release.thumbnail ? {
            ...release.thumbnail,
            pathname: `packages/${pkg.packageRecordId}/releases/${release.version}/assets/${release.thumbnail.sha256}.webp`,
            mediaType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
          } : null,
        })),
      };
    }),
  };
}

// The compact representation shares the existing semantic validator. Defaults
// are restored only after raw canonical identity has been established.
const registryIndexObjectSchemaV4 = registryIndexCompactSchemaV4.superRefine((index, context) => {
  const expanded = registryIndexObjectSchemaV3.safeParse(expandRegistryIndexV4(index));
  if (!expanded.success) {
    context.addIssue({ code: 'custom', message: 'Compact Registry Index must describe a valid Registry catalog' });
  }
});
export const registryIndexWireSchemaV4 = createRegistryLosslessCanonicalWireSchema(
  registryIndexObjectSchemaV4, { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
);
type RegistryIndexWireV4 = z.infer<typeof registryIndexWireSchemaV4>;

/**
 * Compact v5 counts: zero counts omitted, one `<kind>Entries` key per counted
 * kind of the release's entry-content version.
 */
const registryReleaseCountsCompactSchemaV5 = z.record(z.string(), registryCountSchema.positive());
const registryReleaseContentCompactShapeV5 = {
  // Omitted for entry-content 1; a later tag is kept even when unknown here.
  contentVersion: z.number().int().min(2).safe().optional(),
  counts: registryReleaseCountsCompactSchemaV5,
};
function addCompactReleaseCountIssues(
  release: Readonly<{ contentVersion?: number; counts: Readonly<Record<string, number>> }>,
  context: z.RefinementCtx,
): void {
  const contentVersion = release.contentVersion ?? 1;
  const kinds = isRegistryReleaseContentSupported({ contentVersion })
    ? new Set<string>(workshopEntryKindsAt(contentVersion as WorkshopEntryContentVersion).map((kind) => `${kind}Entries`))
    : null;
  for (const key of Object.keys(release.counts)) {
    const known = key in registryReleaseCountsSchemaV4.shape;
    if (registryEntryCountKeyPattern.test(key) ? kinds !== null && !kinds.has(key) : !known) {
      context.addIssue({ code: 'custom', path: ['counts', key], message: 'Release counts must name a kind of its entry-content version' });
    }
  }
}
const registryReleaseCompactSchemaV5 = registryReleaseSchemaV4
  .extend(registryReleaseContentCompactShapeV5)
  .superRefine(addCompactReleaseCountIssues);
const registryPackageCompactSchemaV5 = z.union([
  registryPackageSchemaV4.options[0].extend({
    releases: z.array(registryReleaseCompactSchemaV5).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
  }),
  registryPackageSchemaV4.options[1].extend({
    releases: z.array(registryReleaseCompactSchemaV5).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
  }),
  registryPackageSchemaV4.options[2],
]);
/**
 * Index v5 keeps the v4 compact layout and adds each release's entry-content
 * version with counts keyed by that version's kinds.
 */
const registryIndexCompactSchemaV5 = registryIndexCompactSchemaV4.extend({
  schemaVersion: z.literal(5),
  cardManifests: z.array(registryCardManifestSchema).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageCompactSchemaV5).max(REGISTRY_INDEX_MAX_PACKAGES),
});

function expandRegistryIndexV5(index: z.infer<typeof registryIndexCompactSchemaV5>): RegistryIndexExpandedObjectV5 {
  const expanded = expandRegistryIndexV4({ ...index, schemaVersion: 4 });
  return {
    ...expanded,
    schemaVersion: 5,
    packages: expanded.packages.map((pkg, packageIndex) => {
      const compact = index.packages[packageIndex]!;
      if (pkg.availability === 'withdrawn' || compact.availability === 'withdrawn') return pkg;
      return {
        ...pkg,
        releases: pkg.releases.map((release, releaseIndex) => {
          const { contentVersion, counts } = compact.releases[releaseIndex]!;
          const entryCounts = Object.entries(counts).filter(([key]) => registryEntryCountKeyPattern.test(key));
          return {
            ...release,
            contentVersion: contentVersion ?? 1,
            counts: { ...release.counts, ...currentEntryCounts({}), ...Object.fromEntries(entryCounts) },
          };
        }),
      };
    }),
  } as RegistryIndexExpandedObjectV5;
}

const registryIndexObjectSchemaV5 = registryIndexCompactSchemaV5.superRefine((index, context) => {
  const expanded = registryIndexExpandedObjectSchemaV5.safeParse(expandRegistryIndexV5(index));
  if (!expanded.success) {
    context.addIssue({ code: 'custom', message: 'Compact Registry Index must describe a valid Registry catalog' });
  }
});
export const registryIndexWireSchemaV5 = createRegistryLosslessCanonicalWireSchema(
  registryIndexObjectSchemaV5, { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
);
type RegistryIndexWireV5 = z.infer<typeof registryIndexWireSchemaV5>;

const registryThumbnailCompactSchemaV6 = registryThumbnailSchemaV4.extend({
  // Omitted for a release-keyed (V1) pathname; 2 is the package-shared pathname.
  pathnameVersion: z.literal(2).optional(),
});
const registryReleaseCompactSchemaV6 = registryReleaseSchemaV4
  .extend({
    ...registryReleaseContentCompactShapeV5,
    thumbnail: registryThumbnailCompactSchemaV6.nullable().optional(),
  })
  .superRefine(addCompactReleaseCountIssues);
// The options are mutually exclusive, so their order changes only diagnostics.
// MOD packages are most of the catalog: trying their option first parses each
// one once.
const registryPackageCompactSchemaV6 = z.union([
  registryPackageSchemaV4.options[1].extend({
    releases: z.array(registryReleaseCompactSchemaV6).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
  }),
  registryPackageSchemaV4.options[0].extend({
    releases: z.array(registryReleaseCompactSchemaV6).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
  }),
  registryPackageSchemaV4.options[2],
]);
/**
 * Index v6 keeps the v5 compact layout and lets a thumbnail state that it is a
 * package-shared image. Earlier versions carry no thumbnail pathname and read
 * every thumbnail as release-keyed.
 */
const registryIndexCompactSchemaV6 = registryIndexCompactSchemaV5.extend({
  schemaVersion: z.literal(RegistryIndexSchemaVersion),
  packages: z.array(registryPackageCompactSchemaV6).max(REGISTRY_INDEX_MAX_PACKAGES),
});

type CompactRegistryIndex = z.infer<typeof registryIndexCompactSchemaV6>
  | z.infer<typeof registryIndexCompactSchemaV5> | z.infer<typeof registryIndexCompactSchemaV4>;

const emptyEntryCounts = currentEntryCounts({});

function expandRegistryIndexV6(index: CompactRegistryIndex): RegistryIndexCurrentObject {
  return {
    schemaVersion: RegistryIndexSchemaVersion,
    openingDirectory: { ...index.openingDirectory, pathname: registryOpeningDirectoryPathnameV1(index.openingDirectory.sha256) },
    cardManifests: index.cardManifests.map(expandRegistryCardManifest),
    packages: index.packages.map((pkg): RegistryPackageV6 => {
      if (pkg.availability === 'withdrawn') {
        return { ...pkg, releases: pkg.releases.map(release => ({
          ...release, dependencies: release.dependencies ?? {}, conflicts: release.conflicts ?? {},
        })) };
      }
      const releases = pkg.releases.map((release): RegistryAvailablePackageReleaseV6 => {
        const dependencies = release.dependencies ?? {};
        const conflicts = release.conflicts ?? {};
        const thumbnail = release.thumbnail;
        const releaseDirectory = `packages/${pkg.packageRecordId}/releases/${release.version}`;
        return {
          version: release.version, displayName: release.displayName, summary: release.summary,
          availability: release.availability ?? 'available', publishedAt: release.publishedAt,
          tags: release.tags ?? [], dependencies, conflicts,
          contentVersion: 'contentVersion' in release ? release.contentVersion ?? 1 : 1,
          counts: {
            ...emptyEntryCounts,
            ...Object.fromEntries(Object.entries(release.counts).filter(([key]) => registryEntryCountKeyPattern.test(key))),
            styles: release.counts.styles ?? 0, assets: release.counts.assets ?? 0,
            openingPresets: release.counts.openingPresets ?? 0,
            dependencies: Object.keys(dependencies).length, conflicts: Object.keys(conflicts).length,
          },
          artifact: { ...release.artifact, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
          releaseDocument: {
            ...release.releaseDocument, mediaType: 'application/json', pathname: `${releaseDirectory}/release-document.json`,
          },
          thumbnail: thumbnail ? {
            sha256: thumbnail.sha256, byteLength: thumbnail.byteLength,
            width: thumbnail.width, height: thumbnail.height, blurDataURL: thumbnail.blurDataURL,
            mediaType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
            pathname: 'pathnameVersion' in thumbnail && thumbnail.pathnameVersion === 2
              ? buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId: pkg.packageRecordId, sha256: thumbnail.sha256 })
              : `${releaseDirectory}/assets/${thumbnail.sha256}.webp`,
          } : null,
        };
      });
      return 'publisher' in pkg ? {
        availability: 'available', type: 'mod', packageId: pkg.packageId, releases,
        publisher: { publisherId: workshopPublisherIdOf(pkg.packageId),
          currentDisplayName: pkg.publisher.currentDisplayName, currentAvatarUrl: pkg.publisher.currentAvatarUrl ?? null },
      } : { availability: 'available', type: 'dlc', packageId: pkg.packageId, publisher: null, releases };
    }),
  };
}

const registryIndexObjectSchemaV6 = registryIndexCompactSchemaV6.superRefine((index, context) => {
  const expanded = registryIndexExpandedCatalogSchemaV6.safeParse(expandRegistryIndexV6(index));
  if (!expanded.success) {
    context.addIssue({ code: 'custom', message: 'Compact Registry Index must describe a valid Registry catalog' });
  }
});
export const registryIndexWireSchemaV6 = createRegistryLosslessCanonicalWireSchema(
  registryIndexObjectSchemaV6, { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
);
type RegistryIndexWireV6 = z.infer<typeof registryIndexWireSchemaV6>;

function compactRegistryRelations(release: { dependencies: Record<string, string>; conflicts: Record<string, string> }) {
  return {
    ...(Object.keys(release.dependencies).length > 0 ? { dependencies: release.dependencies } : {}),
    ...(Object.keys(release.conflicts).length > 0 ? { conflicts: release.conflicts } : {}),
  };
}

/**
 * The compact v4/v5/v6 layout. Zero counts are omitted; v5 keeps a release's
 * entry-content version unless it is 1. Strict v4 rejects a later version's
 * counts, and reads every release as entry-content 1. Only v6 marks a
 * package-shared thumbnail; v4 and v5 read every thumbnail as release-keyed.
 */
function compactRegistryIndexWire<const SchemaVersion extends 4 | 5 | typeof RegistryIndexSchemaVersion>(
  index: RegistryIndex,
  schemaVersion: SchemaVersion,
) {
  if (index.openingDirectory === null) throw new TypeError('A new Registry Index requires an opening directory');
  return {
    schemaVersion,
    cardManifests: index.cardManifests.map(compactRegistryCardManifest),
    openingDirectory: { sha256: index.openingDirectory.sha256, byteLength: index.openingDirectory.byteLength },
    packages: index.packages.map((pkg) => {
      if (pkg.availability === 'withdrawn') {
        return { ...pkg, releases: pkg.releases.map(release => ({
          version: release.version, artifact: release.artifact, ...compactRegistryRelations(release),
        })) };
      }
      const packageRecordId = parseRegistryReleaseLocatorPathnameV1(pkg.releases[0].releaseDocument.pathname)!.packageRecordId;
      return {
        packageId: pkg.packageId,
        packageRecordId,
        ...(pkg.type === 'mod' ? { publisher: {
          currentDisplayName: pkg.publisher.currentDisplayName,
          ...(pkg.publisher.currentAvatarUrl !== null ? { currentAvatarUrl: pkg.publisher.currentAvatarUrl } : {}),
        } } : {}),
        releases: pkg.releases.map((release) => {
          if (release.releaseDocument.pathname !== `packages/${packageRecordId}/releases/${release.version}/release-document.json`) {
            throw new TypeError('Registry releases must belong to the same package record');
          }
          return {
            version: release.version,
            ...(release.availability === 'yanked' ? { availability: 'yanked' as const } : {}),
            ...(schemaVersion !== 4 && release.contentVersion !== 1 ? { contentVersion: release.contentVersion } : {}),
            displayName: release.displayName,
            summary: release.summary,
            publishedAt: release.publishedAt,
            ...(release.tags.length > 0 ? { tags: release.tags } : {}),
            counts: Object.fromEntries(Object.entries(release.counts)
              .filter(([key, value]) => key !== 'dependencies' && key !== 'conflicts' && value !== 0)),
            ...compactRegistryRelations(release),
            artifact: { sha256: release.artifact.sha256, byteLength: release.artifact.byteLength },
            releaseDocument: { sha256: release.releaseDocument.sha256, byteLength: release.releaseDocument.byteLength },
            ...(release.thumbnail !== null ? { thumbnail: {
              sha256: release.thumbnail.sha256,
              byteLength: release.thumbnail.byteLength,
              width: release.thumbnail.width,
              height: release.thumbnail.height,
              blurDataURL: release.thumbnail.blurDataURL,
              ...(schemaVersion === RegistryIndexSchemaVersion
                && parseRegistryImageLocatorPathname(release.thumbnail.pathname)?.version === null
                ? { pathnameVersion: 2 as const }
                : {}),
            } } : {}),
          };
        }),
      };
    }),
  };
}


function readBackRegistryIndex(wire: unknown): ReturnType<DownlevelReadBack> {
  try {
    return { success: true, data: decodeRegistryIndexWire(wire) };
  } catch {
    return { success: false };
  }
}

/**
 * Down-level Index v4: the shipped compact layout, which Scripts runtimes
 * released before script support read, including metadata-only publications.
 * It represents an Index exactly while every release is entry-content 1.
 */
const registryIndexDownlevelV4: DownlevelVersion<RegistryIndex, 4, RegistryIndexWireV4> = {
  schemaVersion: 4,
  schema: registryIndexWireSchemaV4,
  lower: (index) => compactRegistryIndexWire(index, 4),
};

/**
 * Down-level Index v5: the shipped compact layout with entry-content tags. It
 * represents an Index exactly while every thumbnail is release-keyed.
 */
const registryIndexDownlevelV5: DownlevelVersion<RegistryIndex, 5, RegistryIndexWireV5> = {
  schemaVersion: 5,
  schema: registryIndexWireSchemaV5,
  lower: (index) => compactRegistryIndexWire(index, 5),
};

/**
 * The compact layout restores locators and defaults on read, so an exact
 * representation must read back to what the current v6 wire reads back as.
 */
function encodeCurrentRegistryIndexWire(index: RegistryIndex) {
  const wire = compactRegistryIndexWire(index, RegistryIndexSchemaVersion);
  return { wire, reference: readBackRegistryIndex(wire) };
}

type RegistryIndexEncodedWire = RegistryIndexWireV4 | RegistryIndexWireV5 | RegistryIndexWireV6;

/**
 * New publications emit the lowest registered version that represents the
 * Index exactly: v4 while every release is entry-content 1 with a release-keyed
 * thumbnail, v5 while every thumbnail is release-keyed, otherwise v6. An Index
 * the current wire cannot read back is returned as is for the canonical
 * verifier to reject. Historical identities are never re-encoded.
 */
export function encodeRegistryIndexWire(index: RegistryIndex): RegistryIndexEncodedWire {
  const currentWire = compactRegistryIndexWire(index, RegistryIndexSchemaVersion);
  let versions: readonly (typeof registryIndexDownlevelV4 | typeof registryIndexDownlevelV5)[] = [registryIndexDownlevelV4, registryIndexDownlevelV5];
  for (const pkg of currentWire.packages) {
    if (!('packageRecordId' in pkg)) continue;
    for (const release of pkg.releases) {
      if (release.thumbnail?.pathnameVersion === 2) return currentWire as RegistryIndexEncodedWire;
      if (release.contentVersion !== undefined) versions = [registryIndexDownlevelV5];
    }
  }
  const current = { wire: currentWire, reference: readBackRegistryIndex(currentWire) };
  if (!current.reference.success) return current.wire as RegistryIndexEncodedWire;
  const lowered = lowestRepresentableDownlevel<RegistryIndex, RegistryIndexWireV4 | RegistryIndexWireV5>(
    versions,
    index,
    readBackRegistryIndex,
    current.reference.data,
  );
  return lowered.success ? lowered.data : current.wire as RegistryIndexEncodedWire;
}

/**
 * Encodes at exactly one registered version for sealed replay, never
 * re-choosing; v4 and v5 must still represent the Index exactly.
 */
export function encodeRegistryIndexWireAt(
  schemaVersion: 4 | 5 | typeof RegistryIndexSchemaVersion,
  index: RegistryIndex,
): RegistryIndexEncodedWire {
  const current = encodeCurrentRegistryIndexWire(index);
  if (schemaVersion === RegistryIndexSchemaVersion) return current.wire as RegistryIndexEncodedWire;
  const downlevel: DownlevelVersion<RegistryIndex, 4 | 5, RegistryIndexWireV4 | RegistryIndexWireV5> =
    schemaVersion === 4 ? registryIndexDownlevelV4 : registryIndexDownlevelV5;
  const lowered = current.reference.success
    ? lowerDownlevelExactly(downlevel, index, readBackRegistryIndex, current.reference.data)
    : { success: false as const };
  if (!lowered.success) throw new TypeError(`Registry Index v${schemaVersion} cannot represent this Index exactly`);
  return lowered.data;
}

// Select the shipped version inside one lossless canonical boundary. Trying
// each wrapped schema would canonicalize the entire Index for every version.
const registryIndexPersistedWireSchema = createRegistryLosslessCanonicalWireSchema(
  z.discriminatedUnion('schemaVersion', [
    registryIndexObjectSchemaV1,
    registryIndexObjectSchemaV2,
    registryIndexObjectSchemaV3,
    registryIndexObjectSchemaV4,
    registryIndexObjectSchemaV5,
    registryIndexObjectSchemaV6,
  ]),
  { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
);

export type RegistryCardManifestV1 = z.infer<typeof registryCardManifestSchemaV1>;
export type RegistryAvailablePackageReleaseV1 = z.infer<
  typeof registryAvailablePackageReleaseSchemaV1
>;
export type RegistryAvailablePackageV1 = z.infer<
  typeof registryAvailablePackageSchemaV1
>;
export type RegistryPackageV1 = z.infer<typeof registryPackageSchemaV1>;
type RegistryIndexWireV1 = z.infer<typeof registryIndexWireSchemaV1>;
export type RegistryIndexWireSchemaVersion = 1 | 2 | 3 | 4 | 5 | 6;
export type RegistryIndex = Omit<RegistryIndexCurrentObject, 'openingDirectory'> & { openingDirectory: RegistryIndexCurrentObject['openingDirectory'] | null };
type DecodedRegistryIndex = Readonly<{
  sourceSchemaVersion: RegistryIndexWireSchemaVersion;
  current: RegistryIndex;
}>;

export function projectRegistryWithdrawnPackageV1(
  pkg: RegistryAvailablePackageV1 | RegistryAvailablePackageV3 | RegistryAvailablePackageV6,
): Extract<RegistryPackageV2, { availability: 'withdrawn' }> {
  return {
    packageId: pkg.packageId,
    availability: 'withdrawn',
    releases: pkg.releases.map((release) => ({
      version: release.version,
      artifact: { sha256: release.artifact.sha256 },
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    })),
  };
}

export function decodeRegistryAvailablePackage(
  input: unknown,
): RegistryAvailablePackageV6 {
  // The current shape also reads a v5 package, whose thumbnail is release-keyed.
  const current = registryAvailablePackageSchemaV6.safeParse(input);
  if (current.success) return current.data;
  const v3 = registryAvailablePackageSchemaV3.safeParse(input);
  return normalizeRegistryPackageV3(v3.success
    ? v3.data
    : normalizeRegistryPackageV1(registryAvailablePackageSchemaV1.parse(input)) as RegistryAvailablePackageV2) as RegistryAvailablePackageV6;
}

const indexVersionProbe = z.object({
  schemaVersion: z.number().int().positive(),
});

function requireRegistryIndexSchemaVersion(input: unknown): number {
  assertStrictJson(input);
  const probe = indexVersionProbe.parse(input);
  return probe.schemaVersion;
}

function decodeRegistryIndexPersistedWire(input: unknown): RegistryIndexWireV1 | RegistryIndexWireV2 | RegistryIndexWireV3 | RegistryIndexWireV4 | RegistryIndexWireV5 | RegistryIndexWireV6 {
  const parsed = registryIndexPersistedWireSchema.safeParse(input);
  if (parsed.success) return parsed.data;

  const schemaVersion = requireRegistryIndexSchemaVersion(input);
  if (
    schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3 && schemaVersion !== 4
    && schemaVersion !== 5 && schemaVersion !== RegistryIndexSchemaVersion
  ) {
    throw new UnsupportedRegistryWireSchemaVersionError(
      'registry-index',
      schemaVersion,
    );
  }
  return registryIndexPersistedWireSchema.parse(input);
}

// Only call on strict JSON (or a parsed, authenticated wire). Each compact
// record must account for every own member before it can bypass the wire schema.
function wireRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const compactReleaseFields = new Set(Object.keys(registryReleaseCompactSchemaV6.shape));
const compactPackageFields = new Set(Object.keys(registryPackageSchemaV4.options[1].shape));
const countKeysByVersion = new Map<number, Set<string>>(WORKSHOP_ENTRY_CONTENT_VERSIONS.map(version =>
  [version, new Set(workshopEntryKindsAt(version).map(kind => `${kind}Entries`))]));

function compactIdentity(value: unknown, maxBytes = Number.MAX_SAFE_INTEGER) {
  if (!wireRecord(value) || Object.keys(value).length !== 2
    || !Object.hasOwn(value, 'sha256') || !Object.hasOwn(value, 'byteLength')
    || typeof value.sha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(value.sha256)
    || typeof value.byteLength !== 'number' || !Number.isSafeInteger(value.byteLength)
    || value.byteLength < 1 || value.byteLength > maxBytes) return;
  return { sha256: value.sha256, byteLength: value.byteLength };
}

function checkedText(schema: z.ZodType<string>) {
  const checked = new Set<string>();
  return (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    if (checked.has(value)) return true;
    if (!/^[\p{ASCII}]*$/u.test(value) || !schema.safeParse(value).success) return false;
    checked.add(value);
    return true;
  };
}

function createReleaseDecoder(version: 4 | 5 | 6) {
  const validVersion = checkedText(packageVersionSchema);
  const validTitle = checkedText(packageTitleSchema);
  const validSummary = checkedText(packageSummarySchema);
  const validDate = checkedText(registryReleasePresentationShapeV1.publishedAt);
  const validRange = checkedText(registryRelationMapSchemaV1.valueType);
  const targets = new Set<string>();
  function relations(value: unknown, packageId: string): Record<string, string> | undefined {
    if (value === undefined) return {};
    if (!wireRecord(value)) return;
    const result: Record<string, string> = {};
    for (const key of Object.keys(value)) {
      const range = value[key];
      if (key === packageId || !validRange(range)) return;
      if (!targets.has(key)) {
        // The owning map also checks the target namespace. Zod may strip a
        // reserved record key, so require the singleton to survive parsing.
        const parsed = registryRelationMapSchemaV1.safeParse({ [key]: range });
        if (!parsed.success || !Object.hasOwn(parsed.data, key)) return;
        targets.add(key);
      }
      result[key] = range;
    }
    return result;
  }

  return (raw: unknown, packageId: string, recordId: string): RegistryAvailablePackageReleaseV6 | undefined => {
    if (!wireRecord(raw) || !Object.keys(raw).every(key => compactReleaseFields.has(key))
      || !validVersion(raw.version) || !validTitle(raw.displayName) || !validSummary(raw.summary)
      || !validDate(raw.publishedAt) || !wireRecord(raw.counts)) return;
    const availability = raw.availability ?? 'available';
    if (raw.availability === null || (availability !== 'available' && availability !== 'yanked')) return;
    const contentVersion = raw.contentVersion === undefined ? 1 : raw.contentVersion;
    if (typeof contentVersion !== 'number' || (raw.contentVersion !== undefined && (version === 4
      || !Number.isSafeInteger(contentVersion) || contentVersion < 2))) return;

    const counts = { ...emptyEntryCounts, styles: 0, assets: 0, openingPresets: 0, dependencies: 0, conflicts: 0 };
    let entries = 0;
    for (const key of Object.keys(raw.counts)) {
      const n = raw.counts[key];
      if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < (version === 4 ? 0 : 1)) return;
      if (key === 'openingPresets') {
        if (n > OPENING_PRESETS_PER_PACKAGE) return;
      } else if (key !== 'styles' && key !== 'assets') {
        if (!registryEntryCountKeyPattern.test(key)) return;
        const kinds = countKeysByVersion.get(contentVersion);
        if (kinds && !kinds.has(key)) return;
        entries += n;
      }
      (counts as Record<string, number>)[key] = n;
    }
    if (!entries && !counts.openingPresets) return;
    const dependencies = relations(raw.dependencies, packageId);
    const conflicts = relations(raw.conflicts, packageId);
    if (!dependencies || !conflicts) return;
    counts.dependencies = Object.keys(dependencies).length;
    const conflictKeys = Object.keys(conflicts);
    counts.conflicts = conflictKeys.length;
    if ((entries > 0 && counts.dependencies === 0) || conflictKeys.some(key => Object.hasOwn(dependencies, key))) return;
    const artifact = compactIdentity(raw.artifact);
    const document = compactIdentity(raw.releaseDocument, RELEASE_DOCUMENT_MAX_CANONICAL_BYTES);
    if (!artifact || !document) return;
    const tags = raw.tags === undefined ? [] : workshopPackageTagsSchema.safeParse(raw.tags).data;
    if (!tags) return;
    const directory = `packages/${recordId}/releases/${raw.version}`;
    // Both path segments are validated by their owning wire schemas above.
    let thumbnail: RegistryAvailablePackageReleaseV6['thumbnail'] = null;
    if (raw.thumbnail !== undefined && raw.thumbnail !== null) {
      const parsed = (version === 6 ? registryThumbnailCompactSchemaV6 : registryThumbnailSchemaV4).safeParse(raw.thumbnail);
      if (!parsed.success) return;
      const { sha256, byteLength, width, height, blurDataURL } = parsed.data;
      const pathname = 'pathnameVersion' in parsed.data && parsed.data.pathnameVersion === 2
        ? buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId: recordId, sha256 })
        : `${directory}/assets/${sha256}.webp`;
      thumbnail = { sha256, byteLength, width, height, blurDataURL, pathname, mediaType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE };
    }
    return {
      version: raw.version, displayName: raw.displayName, summary: raw.summary, availability, publishedAt: raw.publishedAt,
      tags, dependencies, conflicts, contentVersion, counts,
      artifact: { ...artifact, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
      releaseDocument: { ...document, mediaType: 'application/json', pathname: `${directory}/release-document.json` },
      thumbnail,
    };
  };
}

const cardSequence = z.custom<RegistryIndexCurrentObject['cardManifests']>().superRefine((cardManifests, context) => {
  addRegistryIndexIssues({ cardManifests, packages: [] }, context);
});

const compactIndexShape = z.discriminatedUnion('schemaVersion', [
  registryIndexCompactSchemaV4.extend({
    packages: z.array(z.union([registryPackageSchemaV4.options[1], registryPackageSchemaV4.options[0], registryPackageSchemaV4.options[2]])).max(REGISTRY_INDEX_MAX_PACKAGES),
  }),
  registryIndexCompactSchemaV5.extend({
    packages: z.array(z.union([registryPackageCompactSchemaV5.options[1], registryPackageCompactSchemaV5.options[0], registryPackageCompactSchemaV5.options[2]])).max(REGISTRY_INDEX_MAX_PACKAGES),
  }),
  registryIndexCompactSchemaV6,
]);

const compactCatalogSemantics = z.custom<RegistryIndexCurrentObject>().superRefine((index, context) => {
  for (const pkg of index.packages) {
    if (pkg.availability === 'withdrawn') {
      if (!registryWithdrawnPackageSchemaV2.safeParse(pkg).success) {
        context.addIssue({ code: 'custom', message: 'Invalid withdrawn package' });
      }
    } else {
      if (pkg.releases.some(release => release.counts.openingPresets > OPENING_PRESETS_PER_PACKAGE)) {
        context.addIssue({ code: 'custom', message: 'Invalid opening preset count' });
      }
      addAvailablePackageIssues(pkg, context, true);
      if (pkg.type === 'mod' && !isWorkshopPackageIdOfPublisher(pkg.packageId, pkg.publisher.publisherId)) {
        context.addIssue({ code: 'custom', message: 'Invalid publisher identity' });
      }
    }
  }
  addRegistryIndexIssues(index, context);
});

function tryDecodeCompactIndex(input: unknown, canonicalBytesVerified: boolean): DecodedRegistryIndex | undefined {
  if (!wireRecord(input)) return;
  const version: unknown = Object.getOwnPropertyDescriptor(input, 'schemaVersion')?.value;
  if (version !== 4 && version !== 5 && version !== 6) return;
  if (!canonicalBytesVerified) {
    try {
      if (canonicalJsonByteLength(input) > REGISTRY_INDEX_MAX_CANONICAL_BYTES) return;
    } catch { return; }
  }
  return decodeAdmittedCompact(input, version) ?? decodeCompactWithSchema(input, version);
}

// The existing compact schema path handles Unicode and other non-specialized
// shapes. Full historical parsing remains the authority for failures.
function decodeCompactWithSchema(input: unknown, version: 4 | 5 | 6): DecodedRegistryIndex | undefined {
  const compact = compactIndexShape.safeParse(input);
  if (!compact.success || !sameParsedJson(input, compact.data)) return;
  const current = expandRegistryIndexV6(compact.data);
  if (version === 4 && current.cardManifests.some(card => !registryCardManifestSchemaV1.safeParse(card).success)) return;
  if (!compactCatalogSemantics.safeParse(current).success) return;
  return Object.freeze({ sourceSchemaVersion: version, current });
}

function decodeAdmittedCompact(input: Record<string, unknown>, version: 4 | 5 | 6): DecodedRegistryIndex | undefined {
  if (Object.keys(input).length !== 4 || !Array.isArray(input.packages)
    || input.packages.length > REGISTRY_INDEX_MAX_PACKAGES) return;
  const compactSchema = version === 4 ? registryIndexCompactSchemaV4 : registryIndexCompactSchemaV6;
  const cards = compactSchema.shape.cardManifests.safeParse(input.cardManifests);
  const directory = compactSchema.shape.openingDirectory.safeParse(input.openingDirectory);
  if (!cards.success || !directory.success || !sameParsedJson(input.cardManifests, cards.data)
    || !sameParsedJson(input.openingDirectory, directory.data)) return;
  const cardManifests = cards.data.map(expandRegistryCardManifest);
  if (cardManifests.some(card => !(version === 4 ? registryCardManifestSchemaV1 : cardManifestDataSchemaV1).safeParse(card).success)) return;

  if (!cardSequence.safeParse(cardManifests).success) return;
  const decodeRelease = createReleaseDecoder(version);
  const publishers = new Map<string, { currentDisplayName: string; currentAvatarUrl: string | null }>();
  let releaseCount = 0;
  let relationCount = 0;
  let previousId = '';
  const packages: RegistryPackageV6[] = [];
  for (const raw of input.packages as unknown[]) {
    if (!wireRecord(raw) || typeof raw.packageId !== 'string' || !Array.isArray(raw.releases)
      || !raw.releases.length || raw.releases.length > REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE) return;
    // Package ID schemas admit ASCII only, so this is also their UTF-8 byte order.
    if (raw.packageId <= previousId) return;
    previousId = raw.packageId;
    releaseCount += raw.releases.length;
    if (releaseCount > REGISTRY_INDEX_MAX_RELEASES) return;
    if (raw.availability === 'withdrawn') {
      const compact = registryPackageSchemaV4.options[2].safeParse(raw);
      if (!compact.success || !sameParsedJson(raw, compact.data)) return;
      const tombstone = { ...compact.data, releases: compact.data.releases.map(release => ({
        ...release, dependencies: release.dependencies ?? {}, conflicts: release.conflicts ?? {},
      })) };
      if (!registryWithdrawnPackageSchemaV2.safeParse(tombstone).success) return;
      for (const release of tombstone.releases) {
        relationCount += Object.keys(release.dependencies).length + Object.keys(release.conflicts).length;
      }
      if (relationCount > REGISTRY_INDEX_MAX_RELATION_EDGES) return;
      packages.push(tombstone);
      continue;
    }
    if (!Object.keys(raw).every(key => compactPackageFields.has(key))
      || (raw.availability !== undefined && raw.availability !== 'available')
      || typeof raw.packageRecordId !== 'string'
      || !workshopDymodReleaseAssetIdentitySchemaV1.shape.packageRecordId.safeParse(raw.packageRecordId).success) return;
    const releases: RegistryAvailablePackageReleaseV6[] = [];
    for (const item of raw.releases as unknown[]) {
      const release = decodeRelease(item, raw.packageId, raw.packageRecordId);
      if (!release || (releases.length && semver.compare(releases[releases.length - 1]!.version, release.version) <= 0)) return;
      relationCount += release.counts.dependencies + release.counts.conflicts;
      if (relationCount > REGISTRY_INDEX_MAX_RELATION_EDGES) return;
      releases.push(release);
    }
    if (raw.publisher === undefined) {
      if (!WORKSHOP_DLC_PACKAGE_ID_PATTERN.test(raw.packageId)) return;
      packages.push({ availability: 'available', type: 'dlc', packageId: raw.packageId, releases, publisher: null });
    } else {
      if (!WORKSHOP_MOD_PACKAGE_ID_PATTERN.test(raw.packageId)) return;
      const parsed = registryPackageSchemaV4.options[1].shape.publisher.safeParse(raw.publisher);
      if (!parsed.success) return;
      const publisher = { publisherId: workshopPublisherIdOf(raw.packageId), currentDisplayName: parsed.data.currentDisplayName,
        currentAvatarUrl: parsed.data.currentAvatarUrl ?? null };
      const previous = publishers.get(publisher.publisherId);
      if (previous && (previous.currentDisplayName !== publisher.currentDisplayName || previous.currentAvatarUrl !== publisher.currentAvatarUrl)) return;
      if (!previous) publishers.set(publisher.publisherId, publisher);
      packages.push({ availability: 'available', type: 'mod', packageId: raw.packageId, releases, publisher });
    }
  }
  const current = {
    schemaVersion: RegistryIndexSchemaVersion,
    openingDirectory: { ...directory.data, pathname: registryOpeningDirectoryPathnameV1(directory.data.sha256) },
    cardManifests, packages,
  };
  return Object.freeze({ sourceSchemaVersion: version, current });
}

// Both operands have passed strict JSON admission; Zod has detached the right
// side. Compare their members without repeating descriptor/Unicode validation.
function sameParsedJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key =>
    Object.hasOwn(right, key) && sameParsedJson(Reflect.get(left, key), Reflect.get(right, key)));
}

export function authenticateRegistryIndexCanonicalBytes(bytes: Uint8Array, expectedIdentity?: Readonly<{ byteLength: number; sha256: string }>) {
  return authenticateRegistryVersionedCanonicalWireBytes({
    lineage: 'registry-index', bytes, expectedIdentity, maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    decode: input => tryDecodeCompactIndex(input, true) ?? decodeHistoricalOrInvalidIndex(input),
  });
}

export function decodeRegistryIndexVersionedWire(
  input: unknown,
): DecodedRegistryIndex {
  return tryDecodeCompactIndex(input, false) ?? decodeHistoricalOrInvalidIndex(input);
}

function decodeHistoricalOrInvalidIndex(input: unknown): DecodedRegistryIndex {
  const persisted = decodeRegistryIndexPersistedWire(input);
  if (persisted.schemaVersion === RegistryIndexSchemaVersion) {
    return Object.freeze({ sourceSchemaVersion: persisted.schemaVersion, current: expandRegistryIndexV6(persisted) });
  }
  if (persisted.schemaVersion === 5) {
    return Object.freeze({
      sourceSchemaVersion: persisted.schemaVersion,
      current: { ...expandRegistryIndexV5(persisted), schemaVersion: RegistryIndexSchemaVersion },
    });
  }
  const historical = persisted.schemaVersion === 4 ? expandRegistryIndexV4(persisted)
    : persisted.schemaVersion === 1 ? { ...persisted, schemaVersion: 3 as const, packages: persisted.packages.map(normalizeRegistryPackageV1), openingDirectory: null }
      : { ...persisted, schemaVersion: 3 as const };
  return Object.freeze({
    sourceSchemaVersion: persisted.schemaVersion,
    current: {
      ...historical,
      schemaVersion: RegistryIndexSchemaVersion,
      packages: historical.packages.map((pkg) => normalizeRegistryPackageV3(pkg as RegistryPackageV3)),
    },
  });
}

export function decodeRegistryIndexWire(input: unknown): RegistryIndex {
  return decodeRegistryIndexVersionedWire(input).current;
}

export function identifyRegistryIndex(
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  return identifyRegistryCanonicalJson(registryIndexPersistedWireSchema, input);
}
