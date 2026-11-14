import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { isWorkshopPackageIdOfPublisher, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { cardManifestDataSchemaV1 } from '@daoyuan/domain/card-manifest';
import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  parseRegistryReleaseLocatorPathnameV1,
  registryArtifactPathnameSchemaV1,
  registryPublisherSummarySchemaV1,
  registryPublisherSummarySchemaV2,
  registryAvailablePackageReleaseSchemaV1,
  registryAvailablePackageReleaseSchemaV2,
  registryAvailablePackageReleaseSchemaV5,
  registryAvailablePackageReleaseSchemaV6,
  registryAvailablePackageSchemaV2,
  registryAvailablePackageSchemaV3,
  registryAvailablePackageSchemaV5,
  registryAvailablePackageSchemaV6,
  type RegistryAvailablePackageV6,
  type RegistryPackageV3,
  type RegistryPackageV5,
  type RegistryPackageV6,
  type RegistryPackageV1,
  registryWithdrawnPackageSchemaV2,
  normalizeRegistryPackageV1,
  normalizeRegistryPackageV3,
  normalizeRegistryReleaseV2,
  registryAvailablePackageSchemaV1,
  registryCardManifestSchemaV1,
  registryWithdrawnPackageSchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  registryByteLengthSchema,
  registrySha256Schema,
} from '@daoyuan/domain/registry/authority';
import { REGISTRY_INDEX_MAX_CARD_MANIFESTS } from '@daoyuan/domain/registry/snapshot-limits';

const RegistrySnapshotPublicationSourceSchemaVersion = 5 as const;
export const REGISTRY_SNAPSHOT_PUBLICATION_SOURCE_MAX_CANONICAL_BYTES =
  32 * 1_024 * 1_024;

const utf8Encoder = new TextEncoder();

const registrySnapshotIndexIdentitySchemaV1 = z.strictObject({
  sha256: registrySha256Schema,
  byteLength: registryByteLengthSchema.max(REGISTRY_INDEX_MAX_CANONICAL_BYTES),
});

const registryReleasePublishedDlcPackageSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  publisher: z.null(),
});

const registryReleasePublishedModPackageSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: modPackageSchemaV1.shape.id,
  type: z.literal('mod'),
  publisher: registryPublisherSummarySchemaV1,
}).superRefine((pkg, context) => {
  if (!isWorkshopPackageIdOfPublisher(pkg.packageId, pkg.publisher.publisherId)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'Frozen MOD publisher must own the public package ID',
    });
  }
});

const registryReleasePublishedPackageSchemaV1 = z.discriminatedUnion('type', [
  registryReleasePublishedDlcPackageSchemaV1,
  registryReleasePublishedModPackageSchemaV1,
]);

const registryReleasePublisherAuthoritySchemaV1 = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('dlc'), publisher: z.null() }),
  z.strictObject({
    type: z.literal('mod'),
    publisher: z.strictObject({
      publisherId: publisherIdSchema,
      publicProjectionRevision: z.number().int().nonnegative().safe(),
      publicProjectionChangedAt: z.iso.datetime(),
    }),
  }),
]);

const registryReleasePublishedMutationSchemaV1 = z.object({
  kind: z.literal('release_published'),
  // Foreign Publication identity: Registry validates transport shape without
  // redefining Publication lifecycle or status semantics.
  releasePublicationId: z.uuidv7(),
  plannedReleaseId: z.uuidv7(),
  package: registryReleasePublishedPackageSchemaV1,
  release: registryAvailablePackageReleaseSchemaV1,
  targetPackage: registryAvailablePackageSchemaV1,
  publisherAuthority: registryReleasePublisherAuthoritySchemaV1,
}).superRefine(addReleasePublishedIssues);

function addReleasePublishedIssues(
  mutation: {
    package: { packageRecordId: string; packageId: string; type: WorkshopPackageType; publisher: z.infer<typeof registryPublisherSummarySchemaV2> | null };
    release: z.infer<typeof registryAvailablePackageReleaseSchemaV1>;
    targetPackage: z.infer<typeof registryAvailablePackageSchemaV1> | z.infer<typeof registryAvailablePackageSchemaV3> | z.infer<typeof registryAvailablePackageSchemaV5> | z.infer<typeof registryAvailablePackageSchemaV6>;
    publisherAuthority: z.infer<typeof registryReleasePublisherAuthoritySchemaV1>;
  },
  context: z.RefinementCtx,
): void {
  if (mutation.release.availability !== 'available') {
    context.addIssue({
      code: 'custom',
      path: ['release', 'availability'],
      message: 'A newly published release must be available',
    });
  }
  addPackageTargetIssues({
    packageRecordId: mutation.package.packageRecordId,
    package: mutation.targetPackage,
  }, context);
  const targetRelease = mutation.targetPackage.releases.find(
    ({ version }) => version === mutation.release.version,
  );
  if (
    targetRelease === undefined
    || mutation.targetPackage.packageId !== mutation.package.packageId
    || mutation.targetPackage.type !== mutation.package.type
    || (targetRelease !== undefined
      && requireCanonicalJson(targetRelease) !== requireCanonicalJson(mutation.release))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['targetPackage'],
      message: 'Release target must contain the exact frozen release and package identity',
    });
  }
  if (mutation.package.type === 'dlc') {
    if (
      mutation.targetPackage.publisher !== null
      || mutation.publisherAuthority.type !== 'dlc'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['publisherAuthority'],
        message: 'DLC release target must not claim publisher authority',
      });
    }
    return;
  }
  if (
    mutation.targetPackage.publisher === null
    || mutation.publisherAuthority.type !== 'mod'
    || mutation.package.publisher?.publisherId
      !== mutation.publisherAuthority.publisher.publisherId
    || mutation.targetPackage.publisher.publisherId
      !== mutation.publisherAuthority.publisher.publisherId
    || requireCanonicalJson(mutation.targetPackage.publisher)
      !== requireCanonicalJson(mutation.package.publisher)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['publisherAuthority'],
      message: 'MOD release target must match its current publisher authority',
    });
  }
}

const registryAvailabilityRevisionSchemaV1 = z.number().int().positive().safe();

const registryCardManifestsChangedMutationSchemaV1 = z.object({
  kind: z.literal('card_manifests_changed'),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
});

const registryReleaseAvailabilityMutationShapeV1 = {
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  releaseId: z.uuidv7(),
  availabilityRevision: registryAvailabilityRevisionSchemaV1,
  availabilityUpdatedAt: z.iso.datetime(),
} as const;

const registryReleaseYankedMutationSchemaV1 = z.object({
  kind: z.literal('release_yanked'),
  ...registryReleaseAvailabilityMutationShapeV1,
}).superRefine((mutation, context) => {
  if (mutation.availabilityRevision % 2 !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Yanked release revisions must be odd',
    });
  }
});

const registryReleaseRestoredMutationSchemaV1 = z.object({
  kind: z.literal('release_restored'),
  ...registryReleaseAvailabilityMutationShapeV1,
  artifactPathname: registryArtifactPathnameSchemaV1,
}).superRefine((mutation, context) => {
  const artifact = parseRegistryReleaseLocatorPathnameV1(mutation.artifactPathname);
  if (artifact?.version !== mutation.version) {
    context.addIssue({
      code: 'custom',
      path: ['artifactPathname'],
      message: 'Restored artifact pathname must match the frozen release version',
    });
  }
  if (mutation.availabilityRevision % 2 !== 0) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available release revisions must be even',
    });
  }
});

const registryPackageAvailabilityMutationShapeV1 = {
  packageRecordId: z.uuidv7(),
  availabilityRevision: registryAvailabilityRevisionSchemaV1,
  availabilityUpdatedAt: z.iso.datetime(),
} as const;

function addPackageTargetIssues(
  mutation: Readonly<{
    packageRecordId: string;
    package: RegistryPackageV1 | RegistryPackageV3 | RegistryPackageV5 | RegistryPackageV6;
  }>,
  context: z.RefinementCtx,
): void {
  if (mutation.package.availability !== 'available') return;
  mutation.package.releases.forEach((release, index) => {
    const document = parseRegistryReleaseLocatorPathnameV1(
      release.releaseDocument.pathname,
    );
    if (
      document?.packageRecordId !== mutation.packageRecordId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['package', 'releases', index],
        message: 'Package target locators must use its frozen package record',
      });
    }
  });
}

/** Current writers freeze the complete target projection, not a transition delta. */
const registryPackageWithdrawnMutationSchemaV1 = z.object({
  kind: z.literal('package_withdrawn'),
  ...registryPackageAvailabilityMutationShapeV1,
  package: registryWithdrawnPackageSchemaV1,
}).superRefine((mutation, context) => {
  if (mutation.availabilityRevision % 2 !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Withdrawn package revisions must be odd',
    });
  }
});

/** Current writers freeze the complete target projection, including current yanks. */
const registryPackageRestoredMutationSchemaV1 = z.object({
  kind: z.literal('package_restored'),
  ...registryPackageAvailabilityMutationShapeV1,
  package: registryAvailablePackageSchemaV1,
}).superRefine((mutation, context) => {
  addPackageTargetIssues(mutation, context);
  if (mutation.availabilityRevision % 2 !== 0) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Available package revisions must be even',
    });
  }
});

function addPublisherProfileIssues(
  mutation: Readonly<{
    publisherId: string;
    publisher: z.infer<typeof registryPublisherSummarySchemaV2>;
  }>,
  context: z.RefinementCtx,
): void {
  if (mutation.publisher.publisherId !== mutation.publisherId) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'Publisher profile projection must match its frozen publisher ID',
    });
  }
}

const registryPublisherProfileChangedMutationSchemaV1 = z.object({
  kind: z.literal('publisher_profile_changed'),
  publisherId: publisherIdSchema,
  publisher: registryPublisherSummarySchemaV1,
  publicProjectionRevision: z.number().int().nonnegative().safe(),
  publicProjectionChangedAt: z.iso.datetime(),
}).superRefine(addPublisherProfileIssues);

const registrySnapshotRenewalMutationSchemaV1 = z.object({
  kind: z.literal('snapshot_renewal'),
  indexIdentity: registrySnapshotIndexIdentitySchemaV1,
});

const registrySnapshotPublicationSourceDataSchemaV1Base = z.discriminatedUnion(
  'kind',
  [
    registryReleasePublishedMutationSchemaV1,
    registryCardManifestsChangedMutationSchemaV1,
    registryReleaseYankedMutationSchemaV1,
    registryReleaseRestoredMutationSchemaV1,
    registryPackageWithdrawnMutationSchemaV1,
    registryPackageRestoredMutationSchemaV1,
    registryPublisherProfileChangedMutationSchemaV1,
    registrySnapshotRenewalMutationSchemaV1,
  ],
);

function addRegistrySnapshotPublicationSourceBudgetIssue(
  value: unknown,
  context: z.RefinementCtx,
): void {
  let canonicalJson: string;
  try {
    canonicalJson = requireCanonicalJson(value);
  } catch {
    context.addIssue({
      code: 'custom',
      message: 'Registry publication source must be canonical JSON',
    });
    return;
  }

  if (
    utf8Encoder.encode(canonicalJson).byteLength
    > REGISTRY_SNAPSHOT_PUBLICATION_SOURCE_MAX_CANONICAL_BYTES
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Registry publication source exceeds the 32 MiB canonical byte limit',
    });
  }
}

const registrySnapshotPublicationSourceDataSchemaV1 = z.unknown()
  .superRefine((data, context) => {
    addRegistrySnapshotPublicationSourceBudgetIssue({
      schemaVersion: 1,
      data,
    }, context);
  })
  .pipe(registrySnapshotPublicationSourceDataSchemaV1Base);

const registrySnapshotPublicationSourcePersistedSchemaV1 = z.unknown()
  .superRefine(addRegistrySnapshotPublicationSourceBudgetIssue)
  .pipe(createEnvelopeSchema(
    1,
    registrySnapshotPublicationSourceDataSchemaV1Base,
  ));

export const registryReleasePublishedMutationSchemaV2 = registryReleasePublishedMutationSchemaV1.safeExtend({
  release: registryAvailablePackageReleaseSchemaV2, targetPackage: registryAvailablePackageSchemaV2,
});
const registryPackageWithdrawnMutationSchemaV2 = registryPackageWithdrawnMutationSchemaV1.safeExtend({ package: registryWithdrawnPackageSchemaV2 });
const registryPackageRestoredMutationSchemaV2 = registryPackageRestoredMutationSchemaV1.safeExtend({ package: registryAvailablePackageSchemaV2 });
const registrySnapshotPublicationSourceDataSchemaV2Base = z.discriminatedUnion('kind', [
  registryReleasePublishedMutationSchemaV2, registryCardManifestsChangedMutationSchemaV1,
  registryReleaseYankedMutationSchemaV1, registryReleaseRestoredMutationSchemaV1,
  registryPackageWithdrawnMutationSchemaV2, registryPackageRestoredMutationSchemaV2,
  registryPublisherProfileChangedMutationSchemaV1, registrySnapshotRenewalMutationSchemaV1,
]);
const registrySnapshotPublicationSourceDataSchemaV2 = z.unknown().superRefine(addRegistrySnapshotPublicationSourceBudgetIssue).pipe(registrySnapshotPublicationSourceDataSchemaV2Base);
export const registrySnapshotPublicationSourceEnvelopeSchemaV1 = createEnvelopeSchema(1, registrySnapshotPublicationSourceDataSchemaV1);
const registrySnapshotPublicationSourceEnvelopeSchemaV2 = z.unknown().superRefine(addRegistrySnapshotPublicationSourceBudgetIssue).pipe(createEnvelopeSchema(2, registrySnapshotPublicationSourceDataSchemaV2));
export const registryReleasePublishedPackageSchemaV2 = z.discriminatedUnion('type', [
  registryReleasePublishedDlcPackageSchemaV1,
  z.strictObject({ ...registryReleasePublishedModPackageSchemaV1.shape, publisher: registryPublisherSummarySchemaV2 })
    .refine(pkg => isWorkshopPackageIdOfPublisher(pkg.packageId, pkg.publisher.publisherId), 'Frozen MOD publisher must own the public package ID'),
]);
const registryReleasePublishedMutationSchemaV3 = z.object({
  ...registryReleasePublishedMutationSchemaV2.shape,
  package: registryReleasePublishedPackageSchemaV2,
  targetPackage: registryAvailablePackageSchemaV3,
}).superRefine(addReleasePublishedIssues);
const registryPackageRestoredMutationSchemaV3 = z.object({
  ...registryPackageRestoredMutationSchemaV2.shape,
  package: registryAvailablePackageSchemaV3,
}).superRefine((mutation, context) => {
  addPackageTargetIssues(mutation, context);
  if (mutation.availabilityRevision % 2 !== 0) context.addIssue({ code: 'custom', path: ['availabilityRevision'], message: 'Available package revisions must be even' });
});
const registryPublisherProfileChangedMutationSchemaV2 = z.object({
  ...registryPublisherProfileChangedMutationSchemaV1.shape,
  publisher: registryPublisherSummarySchemaV2,
}).superRefine(addPublisherProfileIssues);
const registrySnapshotPublicationSourceDataSchemaV3Base = z.discriminatedUnion('kind', [
  registryReleasePublishedMutationSchemaV3, registryCardManifestsChangedMutationSchemaV1,
  registryReleaseYankedMutationSchemaV1, registryReleaseRestoredMutationSchemaV1,
  registryPackageWithdrawnMutationSchemaV2, registryPackageRestoredMutationSchemaV3,
  registryPublisherProfileChangedMutationSchemaV2, registrySnapshotRenewalMutationSchemaV1,
]);
const registrySnapshotPublicationSourceEnvelopeSchemaV3 = z.unknown()
  .superRefine(addRegistrySnapshotPublicationSourceBudgetIssue)
  .pipe(createEnvelopeSchema(3, registrySnapshotPublicationSourceDataSchemaV3Base));
/** Source v4 freezes Index v5 package projections: each release is tagged and counted by kind. */
const registryReleasePublishedMutationSchemaV4 = z.object({
  ...registryReleasePublishedMutationSchemaV3.shape,
  release: registryAvailablePackageReleaseSchemaV5,
  targetPackage: registryAvailablePackageSchemaV5,
}).superRefine(addReleasePublishedIssues);
const registryPackageRestoredMutationSchemaV4 = z.object({
  ...registryPackageRestoredMutationSchemaV3.shape,
  package: registryAvailablePackageSchemaV5,
}).superRefine((mutation, context) => {
  addPackageTargetIssues(mutation, context);
  if (mutation.availabilityRevision % 2 !== 0) context.addIssue({ code: 'custom', path: ['availabilityRevision'], message: 'Available package revisions must be even' });
});
const registryCardManifestsChangedMutationSchemaV4 = registryCardManifestsChangedMutationSchemaV1.extend({
  cardManifests: z.array(cardManifestDataSchemaV1).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
});
const registrySnapshotPublicationSourceDataSchemaV4Base = z.discriminatedUnion('kind', [
  registryReleasePublishedMutationSchemaV4, registryCardManifestsChangedMutationSchemaV4,
  registryReleaseYankedMutationSchemaV1, registryReleaseRestoredMutationSchemaV1,
  registryPackageWithdrawnMutationSchemaV2, registryPackageRestoredMutationSchemaV4,
  registryPublisherProfileChangedMutationSchemaV2, registrySnapshotRenewalMutationSchemaV1,
]);
const registrySnapshotPublicationSourceEnvelopeSchemaV4 = z.unknown()
  .superRefine(addRegistrySnapshotPublicationSourceBudgetIssue)
  .pipe(createEnvelopeSchema(4, registrySnapshotPublicationSourceDataSchemaV4Base));
/** Source v5 freezes Index v6 package projections: a thumbnail may name a package-shared image. */
const registryReleasePublishedMutationSchemaV5 = z.object({
  ...registryReleasePublishedMutationSchemaV4.shape,
  release: registryAvailablePackageReleaseSchemaV6,
  targetPackage: registryAvailablePackageSchemaV6,
}).superRefine(addReleasePublishedIssues);
const registryPackageRestoredMutationSchemaV5 = z.object({
  ...registryPackageRestoredMutationSchemaV4.shape,
  package: registryAvailablePackageSchemaV6,
}).superRefine((mutation, context) => {
  addPackageTargetIssues(mutation, context);
  if (mutation.availabilityRevision % 2 !== 0) context.addIssue({ code: 'custom', path: ['availabilityRevision'], message: 'Available package revisions must be even' });
});
const registrySnapshotPublicationSourceDataSchemaV5Base = z.discriminatedUnion('kind', [
  registryReleasePublishedMutationSchemaV5, registryCardManifestsChangedMutationSchemaV4,
  registryReleaseYankedMutationSchemaV1, registryReleaseRestoredMutationSchemaV1,
  registryPackageWithdrawnMutationSchemaV2, registryPackageRestoredMutationSchemaV5,
  registryPublisherProfileChangedMutationSchemaV2, registrySnapshotRenewalMutationSchemaV1,
]);
const registrySnapshotPublicationSourceDataSchemaV5 = z.unknown()
  .superRefine((data, context) => addRegistrySnapshotPublicationSourceBudgetIssue({ schemaVersion: 5, data }, context))
  .pipe(registrySnapshotPublicationSourceDataSchemaV5Base);
const registrySnapshotPublicationSourceEnvelopeSchemaV5 = z.unknown()
  .superRefine(addRegistrySnapshotPublicationSourceBudgetIssue)
  .pipe(createEnvelopeSchema(5, registrySnapshotPublicationSourceDataSchemaV5Base));
export type RegistryReleasePublishedPackageV2 = z.infer<typeof registryReleasePublishedPackageSchemaV2>;
export type RegistryReleasePublishedMutationV5 = z.infer<typeof registryReleasePublishedMutationSchemaV5>;
export type RegistryPackageRestoredMutationV5 = z.infer<typeof registryPackageRestoredMutationSchemaV5>;
export type RegistryPublisherProfileChangedMutationV2 = z.infer<typeof registryPublisherProfileChangedMutationSchemaV2>;
export type RegistrySnapshotPublicationSourceDataV5 = z.infer<typeof registrySnapshotPublicationSourceDataSchemaV5>;
export type RegistrySnapshotPublicationSourceEnvelopeV5 = z.infer<typeof registrySnapshotPublicationSourceEnvelopeSchemaV5>;

/**
 * Historical sources are entry-content 1. Their frozen bytes keep their own
 * source hash; only the decoded projection gains the tag and zero counts.
 */
function migrateRegistrySnapshotPublicationSourceV3(
  source: z.infer<typeof registrySnapshotPublicationSourceDataSchemaV3Base>,
): RegistrySnapshotPublicationSourceDataV5 {
  if (source.kind === 'release_published') {
    return {
      ...source,
      release: normalizeRegistryReleaseV2(source.release),
      targetPackage: normalizeRegistryPackageV3(source.targetPackage) as RegistryAvailablePackageV6,
    };
  }
  if (source.kind === 'package_restored') {
    return { ...source, package: normalizeRegistryPackageV3(source.package) as RegistryAvailablePackageV6 };
  }
  return source;
}

/**
 * Source v4 thumbnails are release-keyed, which Index v6 still reads as is.
 * Its frozen bytes keep their own source hash; the decoded projection is
 * already a v5 value.
 */
function migrateRegistrySnapshotPublicationSourceV4(
  source: z.infer<typeof registrySnapshotPublicationSourceDataSchemaV4Base>,
): RegistrySnapshotPublicationSourceDataV5 {
  return source;
}

export const registrySnapshotPublicationSourceCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistrySnapshotPublicationSourceSchemaVersion,
  dataSchema: registrySnapshotPublicationSourceDataSchemaV5,
  persistedSchema: z.union([
    registrySnapshotPublicationSourcePersistedSchemaV1,
    registrySnapshotPublicationSourceEnvelopeSchemaV2,
    registrySnapshotPublicationSourceEnvelopeSchemaV3,
    registrySnapshotPublicationSourceEnvelopeSchemaV4,
    registrySnapshotPublicationSourceEnvelopeSchemaV5,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === 5) return persisted.data;
    if (persisted.schemaVersion === 4) return migrateRegistrySnapshotPublicationSourceV4(persisted.data);
    if (persisted.schemaVersion !== 1) return migrateRegistrySnapshotPublicationSourceV3(persisted.data);
    const source = persisted.data;
    if (source.kind === 'release_published') return migrateRegistrySnapshotPublicationSourceV3({ ...source,
      release: { ...source.release, counts: { ...source.release.counts, openingPresets: 0 } },
      targetPackage: registryAvailablePackageSchemaV2.parse(normalizeRegistryPackageV1(source.targetPackage)),
    } as z.infer<typeof registrySnapshotPublicationSourceDataSchemaV3Base>);
    if (source.kind === 'package_restored') return migrateRegistrySnapshotPublicationSourceV3({ ...source, package: registryAvailablePackageSchemaV2.parse(normalizeRegistryPackageV1(source.package)) } as z.infer<typeof registrySnapshotPublicationSourceDataSchemaV3Base>);
    return source;
  },
});
export type RegistryPackageWithdrawnMutationV2 = z.infer<typeof registryPackageWithdrawnMutationSchemaV2>;
export type RegistrySnapshotPublicationSourceDataV2 = z.infer<typeof registrySnapshotPublicationSourceDataSchemaV2>;
export type RegistryReleaseYankedMutationV1 = z.infer<
  typeof registryReleaseYankedMutationSchemaV1
>;
export type RegistryReleaseRestoredMutationV1 = z.infer<
  typeof registryReleaseRestoredMutationSchemaV1
>;
export type RegistryPackageWithdrawnMutationV1 = z.infer<
  typeof registryPackageWithdrawnMutationSchemaV1
>;
export type RegistrySnapshotPublicationSourceReadData = z.infer<
  typeof registrySnapshotPublicationSourceDataSchemaV5
>;
