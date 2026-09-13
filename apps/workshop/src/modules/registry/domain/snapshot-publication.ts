import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  parseRegistryReleaseLocatorPathnameV1,
  registryArtifactPathnameSchemaV1,
  registryByteLengthSchema,
  registryPublisherSummarySchemaV1,
  registryPublisherSummarySchemaV2,
  registrySha256Schema,
} from './snapshot-common';
import {
  registryAvailablePackageReleaseSchemaV1,
  registryAvailablePackageReleaseSchemaV2,
  registryAvailablePackageSchemaV2,
  registryAvailablePackageSchemaV3,
  type RegistryPackageV3,
  type RegistryPackageV1,
  registryWithdrawnPackageSchemaV2,
  normalizeRegistryPackageV1,
  registryAvailablePackageSchemaV1,
  registryCardManifestSchemaV1,
  registryWithdrawnPackageSchemaV1,
} from './snapshot-index';

export const RegistrySnapshotPublicationSourceSchemaVersion = 3 as const;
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
  if (!pkg.packageId.startsWith(`mod:${pkg.publisher.publisherId}.`)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'Frozen MOD publisher must own the public package ID',
    });
  }
});

export const registryReleasePublishedPackageSchemaV1 = z.discriminatedUnion('type', [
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

export const registryReleasePublishedMutationSchemaV1 = z.object({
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
    package: { packageRecordId: string; packageId: string; type: 'dlc' | 'mod'; publisher: z.infer<typeof registryPublisherSummarySchemaV2> | null };
    release: z.infer<typeof registryAvailablePackageReleaseSchemaV1>;
    targetPackage: z.infer<typeof registryAvailablePackageSchemaV1> | z.infer<typeof registryAvailablePackageSchemaV3>;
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

const registryPackageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

const registryAvailabilityRevisionSchemaV1 = z.number().int().positive().safe();

export const registryCardManifestsChangedMutationSchemaV1 = z.object({
  kind: z.literal('card_manifests_changed'),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
});

const registryReleaseAvailabilityMutationShapeV1 = {
  packageId: registryPackageIdSchemaV1,
  version: packageVersionSchema,
  releaseId: z.uuidv7(),
  availabilityRevision: registryAvailabilityRevisionSchemaV1,
  availabilityUpdatedAt: z.iso.datetime(),
} as const;

export const registryReleaseYankedMutationSchemaV1 = z.object({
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

export const registryReleaseRestoredMutationSchemaV1 = z.object({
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
    package: RegistryPackageV1 | RegistryPackageV3;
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
export const registryPackageWithdrawnMutationSchemaV1 = z.object({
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
export const registryPackageRestoredMutationSchemaV1 = z.object({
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

export const registryPublisherProfileChangedMutationSchemaV1 = z.object({
  kind: z.literal('publisher_profile_changed'),
  publisherId: publisherIdSchema,
  publisher: registryPublisherSummarySchemaV1,
  publicProjectionRevision: z.number().int().nonnegative().safe(),
  publicProjectionChangedAt: z.iso.datetime(),
}).superRefine(addPublisherProfileIssues);

export const registrySnapshotRenewalMutationSchemaV1 = z.object({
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

export const registrySnapshotPublicationSourceDataSchemaV1 = z.unknown()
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
export const registryPackageWithdrawnMutationSchemaV2 = registryPackageWithdrawnMutationSchemaV1.safeExtend({ package: registryWithdrawnPackageSchemaV2 });
export const registryPackageRestoredMutationSchemaV2 = registryPackageRestoredMutationSchemaV1.safeExtend({ package: registryAvailablePackageSchemaV2 });
const registrySnapshotPublicationSourceDataSchemaV2Base = z.discriminatedUnion('kind', [
  registryReleasePublishedMutationSchemaV2, registryCardManifestsChangedMutationSchemaV1,
  registryReleaseYankedMutationSchemaV1, registryReleaseRestoredMutationSchemaV1,
  registryPackageWithdrawnMutationSchemaV2, registryPackageRestoredMutationSchemaV2,
  registryPublisherProfileChangedMutationSchemaV1, registrySnapshotRenewalMutationSchemaV1,
]);
export const registrySnapshotPublicationSourceDataSchemaV2 = z.unknown().superRefine(addRegistrySnapshotPublicationSourceBudgetIssue).pipe(registrySnapshotPublicationSourceDataSchemaV2Base);
export const registrySnapshotPublicationSourceEnvelopeSchemaV1 = createEnvelopeSchema(1, registrySnapshotPublicationSourceDataSchemaV1);
const registrySnapshotPublicationSourceEnvelopeSchemaV2Base = z.unknown().superRefine(addRegistrySnapshotPublicationSourceBudgetIssue).pipe(createEnvelopeSchema(2, registrySnapshotPublicationSourceDataSchemaV2));
export const registryReleasePublishedPackageSchemaV2 = z.discriminatedUnion('type', [
  registryReleasePublishedDlcPackageSchemaV1,
  z.strictObject({ ...registryReleasePublishedModPackageSchemaV1.shape, publisher: registryPublisherSummarySchemaV2 })
    .refine(pkg => pkg.packageId.startsWith(`mod:${pkg.publisher.publisherId}.`), 'Frozen MOD publisher must own the public package ID'),
]);
export const registryReleasePublishedMutationSchemaV3 = z.object({
  ...registryReleasePublishedMutationSchemaV2.shape,
  package: registryReleasePublishedPackageSchemaV2,
  targetPackage: registryAvailablePackageSchemaV3,
}).superRefine(addReleasePublishedIssues);
export const registryPackageRestoredMutationSchemaV3 = z.object({
  ...registryPackageRestoredMutationSchemaV2.shape,
  package: registryAvailablePackageSchemaV3,
}).superRefine((mutation, context) => {
  addPackageTargetIssues(mutation, context);
  if (mutation.availabilityRevision % 2 !== 0) context.addIssue({ code: 'custom', path: ['availabilityRevision'], message: 'Available package revisions must be even' });
});
export const registryPublisherProfileChangedMutationSchemaV2 = z.object({
  ...registryPublisherProfileChangedMutationSchemaV1.shape,
  publisher: registryPublisherSummarySchemaV2,
}).superRefine(addPublisherProfileIssues);
const registrySnapshotPublicationSourceDataSchemaV3Base = z.discriminatedUnion('kind', [
  registryReleasePublishedMutationSchemaV3, registryCardManifestsChangedMutationSchemaV1,
  registryReleaseYankedMutationSchemaV1, registryReleaseRestoredMutationSchemaV1,
  registryPackageWithdrawnMutationSchemaV2, registryPackageRestoredMutationSchemaV3,
  registryPublisherProfileChangedMutationSchemaV2, registrySnapshotRenewalMutationSchemaV1,
]);
export const registrySnapshotPublicationSourceDataSchemaV3 = z.unknown()
  .superRefine((data, context) => addRegistrySnapshotPublicationSourceBudgetIssue({ schemaVersion: 3, data }, context))
  .pipe(registrySnapshotPublicationSourceDataSchemaV3Base);
export const registrySnapshotPublicationSourceEnvelopeSchemaV3 = z.unknown()
  .superRefine(addRegistrySnapshotPublicationSourceBudgetIssue)
  .pipe(createEnvelopeSchema(3, registrySnapshotPublicationSourceDataSchemaV3Base));
export type RegistryReleasePublishedPackageV2 = z.infer<typeof registryReleasePublishedPackageSchemaV2>;
export type RegistryReleasePublishedMutationV3 = z.infer<typeof registryReleasePublishedMutationSchemaV3>;
export type RegistryPackageRestoredMutationV3 = z.infer<typeof registryPackageRestoredMutationSchemaV3>;
export type RegistryPublisherProfileChangedMutationV2 = z.infer<typeof registryPublisherProfileChangedMutationSchemaV2>;
export type RegistrySnapshotPublicationSourceDataV3 = z.infer<typeof registrySnapshotPublicationSourceDataSchemaV3>;
export type RegistrySnapshotPublicationSourceEnvelopeV3 = z.infer<typeof registrySnapshotPublicationSourceEnvelopeSchemaV3>;
export const registrySnapshotPublicationSourceCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistrySnapshotPublicationSourceSchemaVersion,
  dataSchema: registrySnapshotPublicationSourceDataSchemaV3,
  persistedSchema: z.union([registrySnapshotPublicationSourcePersistedSchemaV1, registrySnapshotPublicationSourceEnvelopeSchemaV2Base, registrySnapshotPublicationSourceEnvelopeSchemaV3]),
  migrate: (persisted) => {
    if (persisted.schemaVersion !== 1) return persisted.data;
    const source = persisted.data;
    if (source.kind === 'release_published') return { ...source,
      release: { ...source.release, counts: { ...source.release.counts, openingPresets: 0 } },
      targetPackage: registryAvailablePackageSchemaV2.parse(normalizeRegistryPackageV1(source.targetPackage)),
    };
    if (source.kind === 'package_restored') return { ...source, package: registryAvailablePackageSchemaV2.parse(normalizeRegistryPackageV1(source.package)) };
    return source;
  },
});
export const registrySnapshotPublicationSourceEnvelopeSchemaV2 = registrySnapshotPublicationSourceEnvelopeSchemaV2Base;
export type RegistryReleasePublishedMutationV2 = z.infer<typeof registryReleasePublishedMutationSchemaV2>;
export type RegistryPackageWithdrawnMutationV2 = z.infer<typeof registryPackageWithdrawnMutationSchemaV2>;
export type RegistryPackageRestoredMutationV2 = z.infer<typeof registryPackageRestoredMutationSchemaV2>;
export type RegistrySnapshotPublicationSourceDataV2 = z.infer<typeof registrySnapshotPublicationSourceDataSchemaV2>;
export type RegistrySnapshotPublicationSourceEnvelopeV2 = z.infer<typeof registrySnapshotPublicationSourceEnvelopeSchemaV2>;

export type RegistrySnapshotIndexIdentityV1 = z.infer<
  typeof registrySnapshotIndexIdentitySchemaV1
>;
export type RegistryReleasePublishedPackageV1 = z.infer<
  typeof registryReleasePublishedPackageSchemaV1
>;
export type RegistryReleasePublishedMutationV1 = z.infer<
  typeof registryReleasePublishedMutationSchemaV1
>;
export type RegistryCardManifestsChangedMutationV1 = z.infer<
  typeof registryCardManifestsChangedMutationSchemaV1
>;
export type RegistryReleaseYankedMutationV1 = z.infer<
  typeof registryReleaseYankedMutationSchemaV1
>;
export type RegistryReleaseRestoredMutationV1 = z.infer<
  typeof registryReleaseRestoredMutationSchemaV1
>;
export type RegistryPackageWithdrawnMutationV1 = z.infer<
  typeof registryPackageWithdrawnMutationSchemaV1
>;
export type RegistryPackageRestoredMutationV1 = z.infer<
  typeof registryPackageRestoredMutationSchemaV1
>;
export type RegistryPublisherProfileChangedMutationV1 = z.infer<
  typeof registryPublisherProfileChangedMutationSchemaV1
>;
export type RegistrySnapshotRenewalMutationV1 = z.infer<
  typeof registrySnapshotRenewalMutationSchemaV1
>;
export type RegistrySnapshotPublicationSourceDataV1 = z.infer<
  typeof registrySnapshotPublicationSourceDataSchemaV1
>;
export type RegistrySnapshotPublicationSourceEnvelopeV1 = z.infer<
  typeof registrySnapshotPublicationSourceEnvelopeSchemaV1
>;
export type RegistrySnapshotPublicationSourceReadData = z.infer<
  typeof registrySnapshotPublicationSourceDataSchemaV3
>;
