import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';
import { workshopDymodReleaseAssetIdentitySchemaV1 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-asset-pathname';
import { OPENING_PRESETS_PER_PACKAGE } from '@daoyuan/catalog/opening/contracts';
import {
  createRegistryLosslessCanonicalWireSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';
import {
  cardManifestDataSchemaV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import semver from 'semver';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdFromModPackageId,
  workshopPackageTagsSchema,
} from '@/modules/content/domain';
import {
  packageSummarySchema,
  packageTitleSchema,
} from '@/modules/content/domain';
import { compareBinaryText } from '@/modules/resolution/domain/graph';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELATION_EDGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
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
  registrySha256Schema,
  registryOpeningDirectoryLocatorSchemaV1,
} from './snapshot-common';
import {
  identifyRegistryCanonicalJson,
  UnsupportedRegistryWireSchemaVersionError,
  type RegistryCanonicalIdentity,
} from './snapshot-codec';

import {
  compactRegistryCardManifest,
  expandRegistryCardManifest,
  registryCardManifestSchemaV4,
} from './index-card-manifest';

export const registryCardManifestSchemaV1 = cardManifestDataSchemaV1;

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
  if (!value.packageId.startsWith(`mod:${value.publisher.publisherId}.`)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'MOD publisher must match its public package ID',
    });
  }
});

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
    const runtimeCount = release.counts.worldbookEntries + release.counts.characterEntries + release.counts.regexEntries;
    addRegistryRelationIssues({
      packageId: value.packageId,
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    }, context, ['releases', index], !current || runtimeCount > 0);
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
    if (
      release.counts.worldbookEntries
        + release.counts.characterEntries
        + release.counts.regexEntries
        + openingPresets
      < 1
    ) {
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
      const thumbnailLocator = parseRegistryReleaseLocatorPathnameV1(
        release.thumbnail.pathname,
      );
      if (
        thumbnailLocator?.version !== release.version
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

export const registryWithdrawnReleaseTombstoneSchemaV1 = z.strictObject({
  version: packageVersionSchema,
  artifact: z.strictObject({ sha256: registrySha256Schema }),
  dependencies: registryRelationMapSchemaV1,
  conflicts: registryRelationMapSchemaV1,
});

export const registryWithdrawnPackageSchemaV1 = z.strictObject({
  packageId: z.union([dlcPackageSchemaV1.shape.id, modPackageSchemaV1.shape.id]),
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
      if (!value.packageId.startsWith(`mod:${value.publisher.publisherId}.`)) ctx.addIssue({code: 'custom', path: ['publisher', 'publisherId'], message: 'MOD publisher must match its public package ID'});
    }),
]);
export const registryAvailablePackageSchemaV2 = z.union([
  registryAvailablePackageSchemaV3.options[0],
  registryAvailablePackageSchemaV3.options[1].safeExtend({ publisher: registryPublisherSummarySchemaV1 }),
]);
// Tombstones do not carry runtime counts; empty relations can represent pure data history.
const registryWithdrawnPackageSchemaV2 = z.strictObject({
  packageId: z.union([dlcPackageSchemaV1.shape.id, modPackageSchemaV1.shape.id]), availability: z.literal('withdrawn'),
  releases: z.array(registryWithdrawnReleaseTombstoneSchemaV1).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
}).superRefine((value, ctx) => {
  value.releases.forEach((release, index) => {
    if (index > 0 && semver.compare(value.releases[index - 1].version, release.version) <= 0) ctx.addIssue({code: 'custom', path: ['releases', index, 'version'], message: 'Withdrawn releases must use unique descending SemVer order'});
    addRegistryRelationIssues({ packageId: value.packageId, ...release }, ctx, ['releases', index], false);
  });
});
export { registryWithdrawnPackageSchemaV2 };
export const registryPackageSchemaV2 = z.union([registryAvailablePackageSchemaV2, registryWithdrawnPackageSchemaV2]);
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
export type RegistryIndexWireV3 = z.infer<typeof registryIndexWireSchemaV3>;
export const registryIndexWireSchemaV2 = createRegistryLosslessCanonicalWireSchema(
  registryIndexObjectSchemaV2, {maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES},
);
export type RegistryAvailablePackageReleaseV2 = z.infer<typeof registryAvailablePackageReleaseSchemaV2>;
export type RegistryAvailablePackageV2 = z.infer<typeof registryAvailablePackageSchemaV2>;
export type RegistryPackageV2 = z.infer<typeof registryPackageSchemaV2>;
export type RegistryIndexWireV2 = z.infer<typeof registryIndexWireSchemaV2>;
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
    packages: readonly (RegistryPackageV1 | RegistryPackageV3)[];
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
    packageId: z.union([dlcPackageSchemaV1.shape.id, modPackageSchemaV1.shape.id]),
    availability: z.literal('withdrawn'),
    releases: z.array(z.strictObject({
      version: packageVersionSchema,
      artifact: z.strictObject({ sha256: registrySha256Schema }),
      ...registryRelationsShapeV4,
    })).min(1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
  }),
]);
const registryIndexCompactSchemaV4 = z.strictObject({
  schemaVersion: z.literal(RegistryIndexSchemaVersion),
  cardManifests: z.array(registryCardManifestSchemaV4).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV4).max(REGISTRY_INDEX_MAX_PACKAGES),
  openingDirectory: z.strictObject({
    sha256: registryOpeningDirectoryLocatorSchemaV1.shape.sha256,
    byteLength: registryOpeningDirectoryLocatorSchemaV1.shape.byteLength,
  }),
});

function expandRegistryIndexV4(index: z.infer<typeof registryIndexCompactSchemaV4>) {
  return {
    schemaVersion: 3 as const,
    cardManifests: index.cardManifests.map(expandRegistryCardManifest),
    openingDirectory: {
      ...index.openingDirectory,
      pathname: `workshop-static/registry/v1/opening-directories/${index.openingDirectory.sha256}.json`,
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
            publisherId: publisherIdFromModPackageId(pkg.packageId),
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
            mediaType: 'image/webp' as const,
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
export type RegistryIndexWireV4 = z.infer<typeof registryIndexWireSchemaV4>;

function compactRegistryRelations(release: { dependencies: Record<string, string>; conflicts: Record<string, string> }) {
  return {
    ...(Object.keys(release.dependencies).length > 0 ? { dependencies: release.dependencies } : {}),
    ...(Object.keys(release.conflicts).length > 0 ? { conflicts: release.conflicts } : {}),
  };
}

/** New publications emit only V4; historical identities are never re-encoded. */
export function encodeRegistryIndexWire(index: RegistryIndex): RegistryIndexWireV4 {
  if (index.openingDirectory === null) throw new TypeError('A new Registry Index requires an opening directory');
  return {
    schemaVersion: RegistryIndexSchemaVersion,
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
            } } : {}),
          };
        }),
      };
    }),
  };
}

// Select the shipped version inside one lossless canonical boundary. Trying
// each wrapped schema would canonicalize the entire Index for every version.
const registryIndexPersistedWireSchema = createRegistryLosslessCanonicalWireSchema(
  z.discriminatedUnion('schemaVersion', [
    registryIndexObjectSchemaV1,
    registryIndexObjectSchemaV2,
    registryIndexObjectSchemaV3,
    registryIndexObjectSchemaV4,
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
export type RegistryIndexWireV1 = z.infer<typeof registryIndexWireSchemaV1>;
export type RegistryIndexWireSchemaVersion = 1 | 2 | 3 | 4;
export type RegistryIndex = Omit<RegistryIndexWireV3, 'openingDirectory'> & { openingDirectory: RegistryIndexWireV3['openingDirectory'] | null };
export type DecodedRegistryIndex = Readonly<{
  sourceSchemaVersion: RegistryIndexWireSchemaVersion;
  current: RegistryIndex;
}>;

export function projectRegistryWithdrawnPackageV1(
  pkg: RegistryAvailablePackageV1 | RegistryAvailablePackageV3,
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
): RegistryAvailablePackageV3 {
  const current = registryAvailablePackageSchemaV3.safeParse(input);
  if (current.success) return current.data;
  return normalizeRegistryPackageV1(registryAvailablePackageSchemaV1.parse(input)) as RegistryAvailablePackageV2;
}

function requireRegistryIndexSchemaVersion(input: unknown): number {
  requireCanonicalJson(input);
  const probe = z.object({
    schemaVersion: z.number().int().positive(),
  }).parse(input);
  return probe.schemaVersion;
}

function decodeRegistryIndexPersistedWire(input: unknown): RegistryIndexWireV1 | RegistryIndexWireV2 | RegistryIndexWireV3 | RegistryIndexWireV4 {
  const parsed = registryIndexPersistedWireSchema.safeParse(input);
  if (parsed.success) return parsed.data;

  const schemaVersion = requireRegistryIndexSchemaVersion(input);
  if (
    schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3 && schemaVersion !== RegistryIndexSchemaVersion
  ) {
    throw new UnsupportedRegistryWireSchemaVersionError(
      'registry-index',
      schemaVersion,
    );
  }
  return registryIndexPersistedWireSchema.parse(input);
}

export function decodeRegistryIndexVersionedWire(
  input: unknown,
): DecodedRegistryIndex {
  const persisted = decodeRegistryIndexPersistedWire(input);
  return Object.freeze({
    sourceSchemaVersion: persisted.schemaVersion,
    current: persisted.schemaVersion === 4 ? expandRegistryIndexV4(persisted)
      : persisted.schemaVersion === 1 ? { ...persisted, schemaVersion: 3 as const, packages: persisted.packages.map(normalizeRegistryPackageV1), openingDirectory: null }
        : { ...persisted, schemaVersion: 3 as const },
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
