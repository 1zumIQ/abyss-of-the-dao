import {
  createRegistryLosslessCanonicalWireSchema,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';
import {
  cardComponentSchemaV1,
  cardCoreVersionSchema,
  cardManifestDataSchemaV2,
  cardSourceDescriptorSchemaV2,
  compareCardSourceNamesBinary,
  managedEntryDefinitionSchemaV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import semver from 'semver';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
} from '@/modules/content/domain';
import {
  packageSummarySchema,
  packageTitleSchema,
} from '@/modules/content/domain';
import { compareBinaryText } from '@/modules/resolution/domain';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELATION_EDGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  RegistryIndexSchemaVersion,
  RegistryIndexSchemaVersionV1,
  RegistryIndexSchemaVersionV2,
  addRegistryRelationIssues,
  registryArtifactIdentitySchemaV1,
  registryAvailableArtifactSchemaV1,
  registryPackageAvailabilitySchemaV1,
  parseRegistryReleaseLocatorPathnameV1,
  registryPublisherSummarySchemaV1,
  registryRelationMapSchemaV1,
  registryReleaseAvailabilitySchemaV1,
  registryReleaseDocumentLocatorSchemaV1,
  registryReleaseThumbnailLocatorSchemaV1,
  registrySha256Schema,
} from './snapshot-common';
import {
  identifyRegistryCanonicalJson,
  UnsupportedRegistryWireSchemaVersionError,
  type RegistryCanonicalIdentity,
} from './snapshot-codec';

export const registryCardManifestSchemaV1 = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  source: cardSourceDescriptorSchemaV2,
  components: z.array(cardComponentSchemaV1),
  entries: z.array(managedEntryDefinitionSchemaV1),
}).superRefine((manifest, context) => {
  manifest.source.aliases.forEach((name, index) => {
    if (
      index > 0
      && compareCardSourceNamesBinary(manifest.source.aliases[index - 1], name) >= 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['source', 'aliases', index],
        message: 'Card source aliases must use ascending binary order',
      });
    }
  });

  const officialManifest = cardManifestDataSchemaV2.safeParse({
    coreVersion: manifest.coreVersion,
    source: manifest.source,
    components: manifest.components,
    entries: manifest.entries,
  });
  if (!officialManifest.success) {
    context.addIssue({
      code: 'custom',
      message: 'Registry CardManifest projection must remain a valid reviewed CardManifest',
    });
  }
});

const registryReleasePresentationShapeV1 = {
  version: packageVersionSchema,
  displayName: packageTitleSchema,
  summary: packageSummarySchema,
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
} as const;

const registryAvailableReleaseSchemaV1 = z.strictObject({
  ...registryReleasePresentationShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  artifact: registryAvailableArtifactSchemaV1,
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

const registryAvailableReleaseSchemaV2 = z.strictObject({
  ...registryReleasePresentationShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  artifact: registryArtifactIdentitySchemaV1,
});

const registryYankedReleaseSchemaV2 = z.strictObject({
  ...registryReleasePresentationShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
  artifact: registryArtifactIdentitySchemaV1,
});

export const registryAvailablePackageReleaseSchemaV2 = z.union([
  registryAvailableReleaseSchemaV2,
  registryYankedReleaseSchemaV2,
]);

const registryReleasePresentationShapeV3 = {
  ...registryReleasePresentationShapeV1,
  thumbnail: registryReleaseThumbnailLocatorSchemaV1.nullable(),
} as const;

const registryAvailableReleaseSchemaV3 = z.strictObject({
  ...registryReleasePresentationShapeV3,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  artifact: registryArtifactIdentitySchemaV1,
});

const registryYankedReleaseSchemaV3 = z.strictObject({
  ...registryReleasePresentationShapeV3,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
  artifact: registryArtifactIdentitySchemaV1,
});

export const registryAvailablePackageReleaseSchemaV3 = z.union([
  registryAvailableReleaseSchemaV3,
  registryYankedReleaseSchemaV3,
]);

const availablePackageShapeV1 = {
  availability: z.literal(registryPackageAvailabilitySchemaV1.enum.available),
  releases: z.array(registryAvailablePackageReleaseSchemaV1)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
} as const;

const availablePackageShapeV2 = {
  availability: z.literal(registryPackageAvailabilitySchemaV1.enum.available),
  releases: z.array(registryAvailablePackageReleaseSchemaV2)
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
} as const;

const availablePackageShapeV3 = {
  availability: z.literal(registryPackageAvailabilitySchemaV1.enum.available),
  releases: z.array(registryAvailablePackageReleaseSchemaV3)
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

const registryAvailableDlcPackageSchemaV2 = z.strictObject({
  ...availablePackageShapeV2,
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  publisher: z.null(),
}).superRefine(addAvailablePackageIssues);

const registryAvailableModPackageSchemaV2 = z.strictObject({
  ...availablePackageShapeV2,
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

const registryAvailableDlcPackageSchemaV3 = z.strictObject({
  ...availablePackageShapeV3,
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  publisher: z.null(),
}).superRefine(addAvailablePackageIssues);

const registryAvailableModPackageSchemaV3 = z.strictObject({
  ...availablePackageShapeV3,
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
    releases: readonly z.infer<
      typeof registryAvailablePackageReleaseSchemaV1
      | typeof registryAvailablePackageReleaseSchemaV2
      | typeof registryAvailablePackageReleaseSchemaV3
    >[];
  }>,
  context: z.RefinementCtx,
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
    addRegistryRelationIssues({
      packageId: value.packageId,
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    }, context, ['releases', index]);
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
    if (release.availability === 'available' && 'pathname' in release.artifact) {
      const artifactLocator = parseRegistryReleaseLocatorPathnameV1(
        release.artifact.pathname,
      );
      if (
        artifactLocator?.version !== release.version
        || artifactLocator.packageRecordId !== documentLocator?.packageRecordId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['releases', index, 'artifact', 'pathname'],
          message: 'Artifact and ReleaseDocument locators must identify the same release',
        });
      }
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

export const registryAvailablePackageSchemaV2 = z.union([
  registryAvailableDlcPackageSchemaV2,
  registryAvailableModPackageSchemaV2,
]);

export const registryAvailablePackageSchemaV3 = z.union([
  registryAvailableDlcPackageSchemaV3,
  registryAvailableModPackageSchemaV3,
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

export const registryPackageSchemaV2 = z.union([
  registryAvailablePackageSchemaV2,
  registryWithdrawnPackageSchemaV1,
]);

export const registryPackageSchemaV3 = z.union([
  registryAvailablePackageSchemaV3,
  registryWithdrawnPackageSchemaV1,
]);

const registryIndexObjectSchemaV1 = z.strictObject({
  schemaVersion: z.literal(RegistryIndexSchemaVersionV1),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV1)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);

const registryIndexObjectSchemaV2 = z.strictObject({
  schemaVersion: z.literal(RegistryIndexSchemaVersionV2),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV2)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);

const registryIndexObjectSchemaV3 = z.strictObject({
  schemaVersion: z.literal(RegistryIndexSchemaVersion),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryPackageSchemaV3)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
}).superRefine(addRegistryIndexIssues);

function addRegistryIndexIssues(
  index: Readonly<{
    cardManifests: readonly z.infer<typeof registryCardManifestSchemaV1>[];
    packages: readonly (
      z.infer<typeof registryPackageSchemaV1>
      | z.infer<typeof registryPackageSchemaV2>
      | z.infer<typeof registryPackageSchemaV3>
    )[];
  }>,
  context: z.RefinementCtx,
): void {
  const cardNameOwner = new Map<string, number>();
  const publisherSummaries = new Map<string, Readonly<{
    currentDisplayName: string;
    currentAvatarUrl: null;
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

export const registryIndexWireSchemaV2 =
  createRegistryLosslessCanonicalWireSchema(
    registryIndexObjectSchemaV2,
    { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
  );

export const registryIndexWireSchemaV3 =
  createRegistryLosslessCanonicalWireSchema(
    registryIndexObjectSchemaV3,
    { maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES },
  );

export const registryIndexPersistedWireSchema =
  createRegistryLosslessCanonicalWireSchema(
    z.discriminatedUnion('schemaVersion', [
      registryIndexObjectSchemaV1,
      registryIndexObjectSchemaV2,
      registryIndexObjectSchemaV3,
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
export type RegistryAvailablePackageReleaseV2 = z.infer<
  typeof registryAvailablePackageReleaseSchemaV2
>;
export type RegistryAvailablePackageV2 = z.infer<
  typeof registryAvailablePackageSchemaV2
>;
export type RegistryAvailablePackageReleaseV3 = z.infer<
  typeof registryAvailablePackageReleaseSchemaV3
>;
export type RegistryAvailablePackageV3 = z.infer<
  typeof registryAvailablePackageSchemaV3
>;
export type RegistryPackageV1 = z.infer<typeof registryPackageSchemaV1>;
export type RegistryPackageV2 = z.infer<typeof registryPackageSchemaV2>;
export type RegistryPackageV3 = z.infer<typeof registryPackageSchemaV3>;
export type RegistryIndexWireV1 = z.infer<typeof registryIndexWireSchemaV1>;
export type RegistryIndexWireV2 = z.infer<typeof registryIndexWireSchemaV2>;
export type RegistryIndexWireV3 = z.infer<typeof registryIndexWireSchemaV3>;
export type RegistryIndexPersistedWire = z.infer<
  typeof registryIndexPersistedWireSchema
>;
export type RegistryIndexWireSchemaVersion =
  RegistryIndexPersistedWire['schemaVersion'];
export type RegistryIndex = RegistryIndexWireV3;
export type DecodedRegistryIndex = Readonly<{
  sourceSchemaVersion: RegistryIndexWireSchemaVersion;
  current: RegistryIndex;
}>;

export function migrateRegistryAvailablePackageReleaseV1ToCurrent(
  input: RegistryAvailablePackageReleaseV1,
): RegistryAvailablePackageReleaseV3 {
  const historical = registryAvailablePackageReleaseSchemaV1.parse(input);
  return registryAvailablePackageReleaseSchemaV3.parse({
    ...historical,
    thumbnail: null,
    artifact: {
      sha256: historical.artifact.sha256,
      byteLength: historical.artifact.byteLength,
      mediaType: historical.artifact.mediaType,
    },
  });
}

export function migrateRegistryAvailablePackageV1ToCurrent(
  input: RegistryAvailablePackageV1,
): RegistryAvailablePackageV3 {
  const historical = registryAvailablePackageSchemaV1.parse(input);
  return registryAvailablePackageSchemaV3.parse({
    ...historical,
    releases: historical.releases.map(
      migrateRegistryAvailablePackageReleaseV1ToCurrent,
    ),
  });
}

export function migrateRegistryAvailablePackageReleaseV2ToCurrent(
  input: RegistryAvailablePackageReleaseV2,
): RegistryAvailablePackageReleaseV3 {
  const historical = registryAvailablePackageReleaseSchemaV2.parse(input);
  return registryAvailablePackageReleaseSchemaV3.parse({
    ...historical,
    thumbnail: null,
  });
}

export function migrateRegistryAvailablePackageV2ToCurrent(
  input: RegistryAvailablePackageV2,
): RegistryAvailablePackageV3 {
  const historical = registryAvailablePackageSchemaV2.parse(input);
  return registryAvailablePackageSchemaV3.parse({
    ...historical,
    releases: historical.releases.map(
      migrateRegistryAvailablePackageReleaseV2ToCurrent,
    ),
  });
}

export function decodeRegistryAvailablePackage(
  input: unknown,
): RegistryAvailablePackageV3 {
  const current = registryAvailablePackageSchemaV3.safeParse(input);
  if (current.success) return current.data;
  const previous = registryAvailablePackageSchemaV2.safeParse(input);
  if (previous.success) return migrateRegistryAvailablePackageV2ToCurrent(previous.data);
  return migrateRegistryAvailablePackageV1ToCurrent(
    registryAvailablePackageSchemaV1.parse(input),
  );
}

function requireRegistryIndexSchemaVersion(input: unknown): number {
  requireCanonicalJson(input);
  const probe = z.object({
    schemaVersion: z.number().int().positive(),
  }).parse(input);
  return probe.schemaVersion;
}

function decodeRegistryIndexPersistedWire(input: unknown): RegistryIndexPersistedWire {
  const parsed = registryIndexPersistedWireSchema.safeParse(input);
  if (parsed.success) return parsed.data;

  const schemaVersion = requireRegistryIndexSchemaVersion(input);
  if (
    schemaVersion !== RegistryIndexSchemaVersionV1
    && schemaVersion !== RegistryIndexSchemaVersionV2
    && schemaVersion !== RegistryIndexSchemaVersion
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
  if (persisted.schemaVersion === RegistryIndexSchemaVersionV1) {
    return Object.freeze({
      sourceSchemaVersion: persisted.schemaVersion,
      current: migrateRegistryIndexWireToCurrent(persisted),
    });
  }
  if (persisted.schemaVersion === RegistryIndexSchemaVersionV2) {
    return Object.freeze({
      sourceSchemaVersion: persisted.schemaVersion,
      current: migrateRegistryIndexWireV2ToCurrent(persisted),
    });
  }
  return Object.freeze({
    sourceSchemaVersion: persisted.schemaVersion,
    current: registryIndexWireSchemaV3.parse(persisted),
  });
}

export function decodeRegistryIndexWire(input: unknown): RegistryIndex {
  return decodeRegistryIndexVersionedWire(input).current;
}

/** Historical v1 bytes are immutable; migration removes only the public artifact locator. */
export function migrateRegistryIndexWireToCurrent(
  wire: RegistryIndexWireV1,
): RegistryIndex {
  const historical = registryIndexWireSchemaV1.parse(wire);
  return registryIndexWireSchemaV3.parse({
    schemaVersion: RegistryIndexSchemaVersion,
    cardManifests: historical.cardManifests,
    packages: historical.packages.map((pkg) => (
      pkg.availability === 'withdrawn'
        ? pkg
        : migrateRegistryAvailablePackageV1ToCurrent(pkg)
    )),
  });
}

export function migrateRegistryIndexWireV2ToCurrent(
  wire: RegistryIndexWireV2,
): RegistryIndex {
  const historical = registryIndexWireSchemaV2.parse(wire);
  return registryIndexWireSchemaV3.parse({
    schemaVersion: RegistryIndexSchemaVersion,
    cardManifests: historical.cardManifests,
    packages: historical.packages.map((pkg) => (
      pkg.availability === 'withdrawn'
        ? pkg
        : migrateRegistryAvailablePackageV2ToCurrent(pkg)
    )),
  });
}

export function identifyRegistryIndex(
  input: unknown,
): Promise<RegistryCanonicalIdentity> {
  return identifyRegistryCanonicalJson(registryIndexWireSchemaV3, input);
}
