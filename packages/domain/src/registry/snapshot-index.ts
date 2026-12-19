import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE } from '@daoyuan/domain/normalized-image';
import {
  isWorkshopPackageIdOfPublisher,
  workshopPublisherIdOf,
} from '@daoyuan/content/workshop-identity';
import {
  buildWorkshopDymodReleaseAssetPathnameV2,
  workshopDymodReleaseAssetIdentitySchemaV1,
  readWorkshopDymodReleaseAssetIdentity,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { OPENING_PRESETS_PER_PACKAGE } from '@daoyuan/domain/opening/contracts';
import {
  createRegistryLosslessCanonicalWireSchema,
  registryOpeningDirectoryPathnameV1,
} from '@daoyuan/domain/registry/authority';
import {
  cardManifestDataSchemaV1,
  type PublishedCardManifest,
} from '@daoyuan/domain/card-manifest';
import { assertStrictJson, requireCanonicalJson, sameParsedJson } from '@daoyuan/schema/canonical-json';
import {
  downlevelReadBackEquals,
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
  registryCardManifestSchemaV1,
  registryCardManifestSchemaV4,
  registryCardManifestSchemaV7,
  registryCardManifestSchema,
} from './index-card-manifest';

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
      const thumbnailLocator = readWorkshopDymodReleaseAssetIdentity(
        release.thumbnail.pathname,
      );
      if (
        !thumbnailLocator
        || (thumbnailLocator.version !== null && thumbnailLocator.version !== release.version)
        || thumbnailLocator.packageRecordId !== documentLocator?.packageRecordId
        || thumbnailLocator.sha256 !== release.thumbnail.sha256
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

const registryReleaseCountsSchemaV2 = registryReleasePresentationShapeV1.counts.extend({
  dependencies: z.number().int().nonnegative().safe(),
  openingPresets: z.number().int().nonnegative().max(OPENING_PRESETS_PER_PACKAGE).safe(),
});
export const registryAvailablePackageReleaseSchemaV2 = z.union([
  registryAvailableReleaseSchemaV1.safeExtend({ counts: registryReleaseCountsSchemaV2 }),
  registryYankedReleaseSchemaV1.safeExtend({ counts: registryReleaseCountsSchemaV2 }),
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

/**
 * Current release counts: one `<kind>Entries` count per current kind, and the
 * counts of kinds of a later entry-content version this reader does not know.
 */
const registryReleaseCountsSchemaV5 = registryReleaseCountsSchemaV2.extend(
  Object.fromEntries(workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .map((kind) => [`${kind}Entries`, registryCountSchema])) as Record<`${CurrentEntryKind}Entries`, typeof registryCountSchema>,
).catchall(registryCountSchema).superRefine((counts, context) => {
  for (const key of Object.keys(counts)) {
    if (!(key in registryReleaseCountsSchemaV2.shape) && !registryEntryCountKeyPattern.test(key)) {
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
 * v7. Its card manifests are not parsed again: the compact schema already
 * validated each expanded manifest with the owning CardManifest schema, and the
 * expansion is deterministic.
 */
const registryIndexExpandedCatalogSchema = z.strictObject({
  ...registryIndexObjectSchemaV3.shape,
  schemaVersion: z.literal(RegistryIndexSchemaVersion),
  cardManifests: z.array(z.custom<PublishedCardManifest>()).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV6).max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);
export type RegistryAvailablePackageReleaseV5 = z.infer<typeof registryAvailablePackageReleaseSchemaV5>;
export type RegistryAvailablePackageV5 = z.infer<typeof registryAvailablePackageSchemaV5>;
export type RegistryPackageV5 = z.infer<typeof registryPackageSchemaV5>;
export type RegistryAvailablePackageReleaseV6 = z.infer<typeof registryAvailablePackageReleaseSchemaV6>;
export type RegistryAvailablePackageV6 = z.infer<typeof registryAvailablePackageSchemaV6>;
export type RegistryPackageV6 = z.infer<typeof registryPackageSchemaV6>;
type RegistryIndexExpandedObjectV5 = z.infer<typeof registryIndexExpandedObjectSchemaV5>;
type RegistryIndexCurrentObject = z.infer<typeof registryIndexExpandedCatalogSchema>;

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

export function normalizeRegistryPackageV3(pkg: RegistryAvailablePackageV3): RegistryAvailablePackageV6;
export function normalizeRegistryPackageV3(pkg: RegistryPackageV3): RegistryPackageV6;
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

export function normalizeRegistryReleaseV1(release: RegistryAvailablePackageReleaseV1): RegistryAvailablePackageReleaseV2 {
  return { ...release, counts: { ...release.counts, openingPresets: 0 } };
}

export function normalizeRegistryPackageV1(pkg: RegistryAvailablePackageV1): RegistryAvailablePackageV2;
export function normalizeRegistryPackageV1(pkg: RegistryPackageV1): RegistryPackageV2;
export function normalizeRegistryPackageV1(pkg: RegistryPackageV1): RegistryPackageV2 {
  return pkg.availability === 'withdrawn' ? pkg : { ...pkg, releases: pkg.releases.map(normalizeRegistryReleaseV1) };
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
    cardManifests: readonly PublishedCardManifest[];
    packages: readonly (RegistryPackageV1 | RegistryPackageV3 | RegistryPackageV5 | RegistryPackageV6)[];
  }>,
  context: z.RefinementCtx,
): void {
  const cardNameOwner = new Map<string, number>();
  const cardPackages = new Set(index.cardManifests.flatMap(card =>
    'preinstalledDlcs' in card ? card.preinstalledDlcs?.map(dlc => dlc.packageId) ?? [] : []));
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
    if (cardPackages.has(pkg.packageId)) {
      context.addIssue({
        code: 'custom',
        path: ['packages', packageIndex, 'packageId'],
        message: 'A built-in DLC cannot also have an external release',
      });
    }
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
  schemaVersion: z.literal(6),
  packages: z.array(registryPackageCompactSchemaV6).max(REGISTRY_INDEX_MAX_PACKAGES),
});

// V7 retains compact historical cards and carries native single-core data for new cards.
const registryIndexCompactSchemaV7 = registryIndexCompactSchemaV6.extend({
  schemaVersion: z.literal(RegistryIndexSchemaVersion),
  cardManifests: z.array(registryCardManifestSchemaV7).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
});

type CompactRegistryIndex = z.infer<typeof registryIndexCompactSchemaV7> | z.infer<typeof registryIndexCompactSchemaV6>
  | z.infer<typeof registryIndexCompactSchemaV5> | z.infer<typeof registryIndexCompactSchemaV4>;

const emptyEntryCounts = currentEntryCounts({});

function expandCompactRegistryIndex(index: CompactRegistryIndex): RegistryIndexCurrentObject {
  return {
    schemaVersion: RegistryIndexSchemaVersion,
    openingDirectory: { ...index.openingDirectory, pathname: registryOpeningDirectoryPathnameV1(index.openingDirectory.sha256) },
    cardManifests: index.cardManifests.map(card => 'entryGroups' in card ? card : expandRegistryCardManifest(card)),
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

function checkCompactCatalog(index: CompactRegistryIndex, context: z.RefinementCtx) {
  const expanded = registryIndexExpandedCatalogSchema.safeParse(expandCompactRegistryIndex(index));
  if (!expanded.success) {
    context.addIssue({ code: 'custom', message: 'Compact Registry Index must describe a valid Registry catalog' });
  }
}
const registryIndexObjectSchemaV6 = registryIndexCompactSchemaV6.superRefine(checkCompactCatalog);
const registryIndexObjectSchemaV7 = registryIndexCompactSchemaV7.superRefine(checkCompactCatalog);
type RegistryIndexWireV7 = z.infer<typeof registryIndexObjectSchemaV7>;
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
 * The compact v4–v7 layout. Zero counts are omitted; v5 keeps a release's
 * entry-content version unless it is 1. Strict v4 rejects a later version's
 * counts, and reads every release as entry-content 1. V6 and later mark a
 * package-shared thumbnail; v4 and v5 read every thumbnail as release-keyed.
 */
function compactRegistryIndexWire<const SchemaVersion extends 4 | 5 | 6 | typeof RegistryIndexSchemaVersion>(
  index: RegistryIndex,
  schemaVersion: SchemaVersion,
) {
  if (index.openingDirectory === null) throw new TypeError('A new Registry Index requires an opening directory');
  return {
    schemaVersion,
    cardManifests: index.cardManifests.map(card => 'entryGroups' in card ? card : compactRegistryCardManifest(card)),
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
              ...(schemaVersion >= 6
                && readWorkshopDymodReleaseAssetIdentity(release.thumbnail.pathname)?.version === null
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

/** No v4–v6 reader holds a native single-core card. */
function hasNativeCard(index: RegistryIndex): boolean {
  return index.cardManifests.some(card => 'entryGroups' in card);
}

function someVisibleRelease(
  index: RegistryIndex,
  predicate: (release: RegistryAvailablePackageReleaseV6) => boolean,
): boolean {
  return index.packages.some(pkg => pkg.availability !== 'withdrawn' && pkg.releases.some(predicate));
}

/** v4 and v5 readers rebuild every thumbnail locator from its release version. */
function hasSharedThumbnail(index: RegistryIndex): boolean {
  return someVisibleRelease(index, release => (
    release.thumbnail !== null
    && readWorkshopDymodReleaseAssetIdentity(release.thumbnail.pathname)?.version === null
  ));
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
  // The v4 reader reads every release as entry-content 1.
  mayRepresent: (index) => !hasNativeCard(index)
    && !hasSharedThumbnail(index)
    && !someVisibleRelease(index, release => release.contentVersion !== 1),
};

/**
 * Down-level Index v5: the shipped compact layout with entry-content tags. It
 * represents an Index exactly while every thumbnail is release-keyed.
 */
const registryIndexDownlevelV5: DownlevelVersion<RegistryIndex, 5, RegistryIndexWireV5> = {
  schemaVersion: 5,
  schema: registryIndexWireSchemaV5,
  lower: (index) => compactRegistryIndexWire(index, 5),
  mayRepresent: (index) => !hasNativeCard(index) && !hasSharedThumbnail(index),
};

/**
 * The compact layout restores locators and defaults on read, so an exact
 * representation must read back to what the current v7 wire reads back as.
 */
function encodeCurrentRegistryIndexWire(index: RegistryIndex) {
  const wire = compactRegistryIndexWire(index, RegistryIndexSchemaVersion);
  return { wire, reference: readBackRegistryIndex(wire) };
}

const registryIndexDownlevelV6: DownlevelVersion<RegistryIndex, 6, RegistryIndexWireV6> = {
  schemaVersion: 6,
  schema: registryIndexWireSchemaV6,
  lower: (index) => compactRegistryIndexWire(index, 6),
  mayRepresent: (index) => !hasNativeCard(index),
};
type HistoricalCompactWire = RegistryIndexWireV4 | RegistryIndexWireV5 | RegistryIndexWireV6;
type RegistryIndexEncodedWire = HistoricalCompactWire | RegistryIndexWireV7;

/**
 * Lowest first. Each exactness check lowers, validates and reads back the
 * whole Index, card manifests included, so each version declares beside its
 * lowering the facts its frozen reader cannot restore and is not tried for
 * an Index that holds one.
 */
const registryIndexDownlevels: readonly DownlevelVersion<RegistryIndex, 4 | 5 | 6, HistoricalCompactWire>[] = [
  registryIndexDownlevelV4,
  registryIndexDownlevelV5,
  registryIndexDownlevelV6,
];

/**
 * New publications emit the lowest registered version that represents the
 * Index exactly: v4 while every release is entry-content 1 with a release-keyed
 * thumbnail, v5 with script counts, v6 with shared thumbnails and v7 with native single-core cards. An Index
 * the current wire cannot read back is returned as is for the canonical
 * verifier to reject. Historical identities are never re-encoded.
 */
export function encodeRegistryIndexWire(index: RegistryIndex): RegistryIndexEncodedWire {
  const currentWire = compactRegistryIndexWire(index, RegistryIndexSchemaVersion);
  const reference = readBackRegistryIndex(currentWire);
  if (!reference.success) return currentWire as RegistryIndexEncodedWire;
  const lowered = lowestRepresentableDownlevel<RegistryIndex, HistoricalCompactWire>(
    registryIndexDownlevels,
    index,
    readBackRegistryIndex,
    reference.data,
  );
  return lowered.success ? lowered.data : currentWire as RegistryIndexEncodedWire;
}

function canonicalRegistryIndexBytes(wire: unknown): Uint8Array {
  return new TextEncoder().encode(requireCanonicalJson(wire));
}

/**
 * The authenticated Index whose bytes are those of `encodeRegistryIndexWire`.
 * Each candidate's canonical readback, which the writer needs anyway, is also
 * its exactness check, so no wire is validated and read back twice. Rejects
 * when the current version cannot represent the Index.
 */
export async function encodeVerifiedRegistryIndex(index: RegistryIndex) {
  const reference = (await authenticateRegistryIndexCanonicalBytes(
    canonicalRegistryIndexBytes(compactRegistryIndexWire(index, RegistryIndexSchemaVersion)),
  )).decode();
  for (const downlevel of registryIndexDownlevels) {
    if (downlevel.mayRepresent?.(index) === false) continue;
    const wire = downlevel.lower(index);
    let candidate: typeof reference;
    try {
      candidate = (await authenticateRegistryIndexCanonicalBytes(canonicalRegistryIndexBytes(wire))).decode();
    } catch {
      // Like a failed schema check: this version cannot hold the Index.
      continue;
    }
    if (candidate.sourceSchemaVersion === downlevel.schemaVersion
      && downlevelReadBackEquals(candidate.current, reference.current)) return candidate;
  }
  return reference;
}

/**
 * Encodes at exactly one registered version for sealed replay, never
 * re-choosing. V4 through v6 must still represent the Index exactly.
 */
export function encodeRegistryIndexWireAt(
  schemaVersion: 4 | 5 | 6 | typeof RegistryIndexSchemaVersion,
  index: RegistryIndex,
): RegistryIndexEncodedWire {
  const current = encodeCurrentRegistryIndexWire(index);
  if (schemaVersion === RegistryIndexSchemaVersion) return current.wire as RegistryIndexEncodedWire;
  const downlevel: DownlevelVersion<RegistryIndex, 4 | 5 | 6, HistoricalCompactWire> =
    schemaVersion === 4 ? registryIndexDownlevelV4 : schemaVersion === 5 ? registryIndexDownlevelV5 : registryIndexDownlevelV6;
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
    registryIndexObjectSchemaV7,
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
export type RegistryIndexWireSchemaVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type RegistryIndex = Omit<RegistryIndexCurrentObject, 'openingDirectory'> & { openingDirectory: RegistryIndexCurrentObject['openingDirectory'] | null };
/** The verified snapshot codec freezes its arrays. Editable inputs must stay live. */
function lookupRegistryItem<Item>(identify: (item: Item) => string) {
  const indexes = new WeakMap<readonly Item[], ReadonlyMap<string, Item>>();
  return (items: readonly Item[], key: string): Item | undefined => {
    if (!Object.isFrozen(items)) return items.find(item => identify(item) === key);
    let index = indexes.get(items);
    if (!index) {
      const byKey = new Map<string, Item>();
      for (const item of items) {
        const id = identify(item);
        if (!byKey.has(id)) byKey.set(id, item);
      }
      indexes.set(items, byKey);
      index = byKey;
    }
    return index.get(key);
  };
}

const packageById = lookupRegistryItem<RegistryPackageV6>(pkg => pkg.packageId);
const releaseByVersion = lookupRegistryItem<RegistryPackageV6['releases'][number]>(release => release.version);

export function registryPackageById(index: RegistryIndex, packageId: string) {
  return packageById(index.packages, packageId);
}

export function registryReleaseByVersion<Package extends RegistryPackageV6>(
  pkg: Package,
  version: string,
): Package['releases'][number] | undefined {
  return releaseByVersion(pkg.releases, version) as Package['releases'][number] | undefined;
}

/**
 * The release every public projection shows for a package: the newest
 * available release of an available package, or null when nothing is visible.
 */
export function registryVisibleRelease(
  pkg: RegistryPackageV6,
): Extract<RegistryAvailablePackageReleaseV6, Readonly<{ availability: 'available' }>> | null {
  if (pkg.availability !== 'available') return null;
  return pkg.releases.find((release): release is Extract<
    RegistryAvailablePackageReleaseV6,
    Readonly<{ availability: 'available' }>
  > => release.availability === 'available') ?? null;
}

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
    : normalizeRegistryPackageV1(registryAvailablePackageSchemaV1.parse(input)));
}

const indexVersionProbe = z.object({
  schemaVersion: z.number().int().positive(),
});

function requireRegistryIndexSchemaVersion(input: unknown): number {
  assertStrictJson(input);
  const probe = indexVersionProbe.parse(input);
  return probe.schemaVersion;
}

// On read, expand compact packages once and check their catalog semantics
// on the result. The compact schemas have already validated their fields.
const indexReadShape = z.discriminatedUnion('schemaVersion', [
  registryIndexObjectSchemaV1,
  registryIndexObjectSchemaV2,
  registryIndexObjectSchemaV3,
  registryIndexCompactSchemaV4.extend({
    packages: z.array(z.union([registryPackageSchemaV4.options[1], registryPackageSchemaV4.options[0], registryPackageSchemaV4.options[2]])).max(REGISTRY_INDEX_MAX_PACKAGES),
  }),
  registryIndexCompactSchemaV5.extend({
    packages: z.array(z.union([registryPackageCompactSchemaV5.options[1], registryPackageCompactSchemaV5.options[0], registryPackageCompactSchemaV5.options[2]])).max(REGISTRY_INDEX_MAX_PACKAGES),
  }),
  registryIndexCompactSchemaV6,
  registryIndexCompactSchemaV7,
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

const indexReadSchema = createRegistryLosslessCanonicalWireSchema(
  indexReadShape, { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
);

export function authenticateRegistryIndexCanonicalBytes(bytes: Uint8Array, expectedIdentity?: Readonly<{ byteLength: number; sha256: string }>) {
  return authenticateRegistryVersionedCanonicalWireBytes({
    lineage: 'registry-index', bytes, expectedIdentity, maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    decode: input => decodeRegistryIndex(input, true),
  });
}

export function decodeRegistryIndexVersionedWire(
  input: unknown,
): DecodedRegistryIndex {
  return decodeRegistryIndex(input, false);
}

function decodeRegistryIndex(input: unknown, canonicalBytesVerified: boolean): DecodedRegistryIndex {
  const parsed = (canonicalBytesVerified ? indexReadShape : indexReadSchema).safeParse(input);
  if (!parsed.success) {
    const version = requireRegistryIndexSchemaVersion(input);
    if (version > RegistryIndexSchemaVersion) {
      throw new UnsupportedRegistryWireSchemaVersionError('registry-index', version);
    }
    throw parsed.error;
  }
  const persisted = parsed.data;
  if (canonicalBytesVerified && !sameParsedJson(input, persisted)) {
    throw new z.ZodError([{ code: 'custom', path: [], message: 'Registry wire decoding must preserve every JSON member' }]);
  }
  if (persisted.schemaVersion === 4 || persisted.schemaVersion === 5 || persisted.schemaVersion === 6 || persisted.schemaVersion === 7) {
    const current = expandCompactRegistryIndex(persisted);
    // Only v4 predates the compact CardManifest's expanded-form validation.
    if (persisted.schemaVersion === 4) {
      for (const card of current.cardManifests) registryCardManifestSchemaV1.parse(card);
    }
    compactCatalogSemantics.parse(current);
    return Object.freeze({ sourceSchemaVersion: persisted.schemaVersion, current });
  }
  const historical = persisted.schemaVersion === 1
    ? { ...persisted, packages: persisted.packages.map(normalizeRegistryPackageV1), openingDirectory: null }
    : persisted;
  return Object.freeze({
    sourceSchemaVersion: persisted.schemaVersion,
    current: {
      ...historical,
      schemaVersion: RegistryIndexSchemaVersion,
      packages: historical.packages.map(normalizeRegistryPackageV3),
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
