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
  registrySha256Schema,
} from './snapshot-common';
import {
  registryAvailablePackageReleaseSchemaV1,
  registryAvailablePackageReleaseSchemaV3,
  registryAvailablePackageSchemaV1,
  registryAvailablePackageSchemaV3,
  registryCardManifestSchemaV1,
  migrateRegistryAvailablePackageReleaseV1ToCurrent,
  migrateRegistryAvailablePackageV1ToCurrent,
  registryPackageSchemaV1,
  registryPackageSchemaV3,
  registryWithdrawnPackageSchemaV1,
} from './snapshot-index';

export const RegistrySnapshotPublicationSourceSchemaVersionV1 = 1 as const;
export const RegistrySnapshotPublicationSourceSchemaVersionV2 = 2 as const;
export const RegistrySnapshotPublicationSourceSchemaVersion = 3 as const;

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

export const registryReleasePublishedMutationSchemaV1 = z.object({
  kind: z.literal('release_published'),
  // Foreign Publication identity: Registry validates transport shape without
  // redefining Publication lifecycle or status semantics.
  releasePublicationId: z.uuidv7(),
  plannedReleaseId: z.uuidv7(),
  package: registryReleasePublishedPackageSchemaV1,
  release: registryAvailablePackageReleaseSchemaV1,
}).superRefine((mutation, context) => {
  if (mutation.release.availability !== 'available') {
    context.addIssue({
      code: 'custom',
      path: ['release', 'availability'],
      message: 'A newly published release must be available',
    });
    return;
  }

  const releaseDocument = parseRegistryReleaseLocatorPathnameV1(
    mutation.release.releaseDocument.pathname,
  );
  const artifact = parseRegistryReleaseLocatorPathnameV1(
    mutation.release.artifact.pathname,
  );
  if (
    releaseDocument?.packageRecordId !== mutation.package.packageRecordId
    || artifact?.packageRecordId !== mutation.package.packageRecordId
    || releaseDocument.version !== mutation.release.version
    || artifact.version !== mutation.release.version
  ) {
    context.addIssue({
      code: 'custom',
      path: ['release'],
      message: 'Frozen release locators must match its package record and version',
    });
  }
});

const registryReleasePublisherAuthoritySchemaV2 = z.discriminatedUnion('type', [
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

/**
 * V2 freezes the complete current package target so a release can converge a
 * failed package/profile projection before adding its immutable new version.
 */
export const registryReleasePublishedMutationSchemaV2 = z.object({
  ...registryReleasePublishedMutationSchemaV1.shape,
  targetPackage: registryAvailablePackageSchemaV1,
  publisherAuthority: registryReleasePublisherAuthoritySchemaV2,
}).superRefine((mutation, context) => {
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
    || mutation.package.publisher.publisherId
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
});

export const registryReleasePublishedMutationSchemaV3 = z.object({
  ...registryReleasePublishedMutationSchemaV2.shape,
  release: registryAvailablePackageReleaseSchemaV3,
  targetPackage: registryAvailablePackageSchemaV3,
}).superRefine((mutation, context) => {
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
    || mutation.package.publisher.publisherId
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
});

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
} as const;

const registryReleaseAvailabilityMutationShapeV2 = {
  ...registryReleaseAvailabilityMutationShapeV1,
  availabilityUpdatedAt: z.iso.datetime(),
} as const;

export const registryReleaseYankedMutationSchemaV1 = z.object({
  kind: z.literal('release_yanked'),
  ...registryReleaseAvailabilityMutationShapeV1,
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
});

/** Current release availability writers freeze the complete desired direction. */
export const registryReleaseYankedMutationSchemaV2 = z.object({
  kind: z.literal('release_yanked'),
  ...registryReleaseAvailabilityMutationShapeV2,
}).superRefine((mutation, context) => {
  if (mutation.availabilityRevision % 2 !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['availabilityRevision'],
      message: 'Yanked release revisions must be odd',
    });
  }
});

/** Current release availability writers freeze the exact restored artifact locator. */
export const registryReleaseRestoredMutationSchemaV2 = z.object({
  kind: z.literal('release_restored'),
  ...registryReleaseAvailabilityMutationShapeV2,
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

export const registryPackageWithdrawnMutationSchemaV1 = z.object({
  kind: z.literal('package_withdrawn'),
  packageRecordId: z.uuidv7(),
  packageId: registryPackageIdSchemaV1,
});

export const registryPackageRestoredMutationSchemaV1 = z.object({
  kind: z.literal('package_restored'),
  packageRecordId: z.uuidv7(),
  package: registryAvailablePackageSchemaV1,
}).superRefine((mutation, context) => {
  mutation.package.releases.forEach((release, index) => {
    const document = parseRegistryReleaseLocatorPathnameV1(
      release.releaseDocument.pathname,
    );
    const artifact = 'pathname' in release.artifact
      ? parseRegistryReleaseLocatorPathnameV1(release.artifact.pathname)
      : null;
    if (
      document?.packageRecordId !== mutation.packageRecordId
      || (artifact !== null && artifact.packageRecordId !== mutation.packageRecordId)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['package', 'releases', index],
        message: 'Restored package locators must use its frozen package record',
      });
    }
  });
});

const registryPackageAvailabilityMutationShapeV2 = {
  packageRecordId: z.uuidv7(),
  availabilityRevision: registryAvailabilityRevisionSchemaV1,
  availabilityUpdatedAt: z.iso.datetime(),
} as const;

function addPackageTargetIssues(
  mutation: Readonly<{
    packageRecordId: string;
    package:
      | z.infer<typeof registryPackageSchemaV1>
      | z.infer<typeof registryPackageSchemaV3>;
  }>,
  context: z.RefinementCtx,
): void {
  if (mutation.package.availability !== 'available') return;
  mutation.package.releases.forEach((release, index) => {
    const document = parseRegistryReleaseLocatorPathnameV1(
      release.releaseDocument.pathname,
    );
    const artifact = 'pathname' in release.artifact
      ? parseRegistryReleaseLocatorPathnameV1(release.artifact.pathname)
      : null;
    if (
      document?.packageRecordId !== mutation.packageRecordId
      || (artifact !== null && artifact.packageRecordId !== mutation.packageRecordId)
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
export const registryPackageWithdrawnMutationSchemaV2 = z.object({
  kind: z.literal('package_withdrawn'),
  ...registryPackageAvailabilityMutationShapeV2,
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
export const registryPackageRestoredMutationSchemaV2 = z.object({
  kind: z.literal('package_restored'),
  ...registryPackageAvailabilityMutationShapeV2,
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

export const registryPackageRestoredMutationSchemaV3 = z.object({
  ...registryPackageRestoredMutationSchemaV2.shape,
  package: registryAvailablePackageSchemaV3,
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
    publisher: z.infer<typeof registryPublisherSummarySchemaV1>;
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
}).superRefine(addPublisherProfileIssues);

/** Current writers include monotonic public-profile authority provenance. */
export const registryPublisherProfileChangedMutationSchemaV2 = z.object({
  ...registryPublisherProfileChangedMutationSchemaV1.shape,
  publicProjectionRevision: z.number().int().nonnegative().safe(),
  publicProjectionChangedAt: z.iso.datetime(),
}).superRefine(addPublisherProfileIssues);

export const registrySnapshotRenewalMutationSchemaV1 = z.object({
  kind: z.literal('snapshot_renewal'),
  indexIdentity: registrySnapshotIndexIdentitySchemaV1,
});

export const registrySnapshotPublicationSourceDataSchemaV1 = z.discriminatedUnion(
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

export const registrySnapshotPublicationSourceEnvelopeSchemaV1 = createEnvelopeSchema(
  RegistrySnapshotPublicationSourceSchemaVersionV1,
  registrySnapshotPublicationSourceDataSchemaV1,
);

export const registrySnapshotPublicationSourceDataSchemaV2 = z.discriminatedUnion(
  'kind',
  [
    registryReleasePublishedMutationSchemaV2,
    registryCardManifestsChangedMutationSchemaV1,
    registryReleaseYankedMutationSchemaV2,
    registryReleaseRestoredMutationSchemaV2,
    registryPackageWithdrawnMutationSchemaV2,
    registryPackageRestoredMutationSchemaV2,
    registryPublisherProfileChangedMutationSchemaV2,
    registrySnapshotRenewalMutationSchemaV1,
  ],
);

export const registrySnapshotPublicationSourceEnvelopeSchemaV2 = createEnvelopeSchema(
  RegistrySnapshotPublicationSourceSchemaVersionV2,
  registrySnapshotPublicationSourceDataSchemaV2,
);

export const registrySnapshotPublicationSourceDataSchemaV3 = z.discriminatedUnion(
  'kind',
  [
    registryReleasePublishedMutationSchemaV3,
    registryCardManifestsChangedMutationSchemaV1,
    registryReleaseYankedMutationSchemaV2,
    registryReleaseRestoredMutationSchemaV2,
    registryPackageWithdrawnMutationSchemaV2,
    registryPackageRestoredMutationSchemaV3,
    registryPublisherProfileChangedMutationSchemaV2,
    registrySnapshotRenewalMutationSchemaV1,
  ],
);

export const registrySnapshotPublicationSourceEnvelopeSchemaV3 = createEnvelopeSchema(
  RegistrySnapshotPublicationSourceSchemaVersion,
  registrySnapshotPublicationSourceDataSchemaV3,
);

const legacyRegistryPackageWithdrawnReadSchema = z.object({
  sourceSchemaVersion: z.literal(1),
  ...registryPackageWithdrawnMutationSchemaV1.shape,
  availabilityRevision: z.null(),
  availabilityUpdatedAt: z.null(),
});

const legacyRegistryPackageRestoredReadSchema = z.object({
  sourceSchemaVersion: z.literal(1),
  ...registryPackageRestoredMutationSchemaV1.shape,
  availabilityRevision: z.null(),
  availabilityUpdatedAt: z.null(),
});

const legacyRegistryReleasePublishedReadSchema = z.object({
  sourceSchemaVersion: z.literal(1),
  ...registryReleasePublishedMutationSchemaV1.shape,
});

const legacyRegistryReleaseYankedReadSchema = z.object({
  sourceSchemaVersion: z.literal(1),
  ...registryReleaseYankedMutationSchemaV1.shape,
  availabilityUpdatedAt: z.null(),
});

const legacyRegistryReleaseRestoredReadSchema = z.object({
  sourceSchemaVersion: z.literal(1),
  ...registryReleaseRestoredMutationSchemaV1.shape,
  availabilityUpdatedAt: z.null(),
});

const legacyRegistryPublisherProfileChangedReadSchema = z.object({
  sourceSchemaVersion: z.literal(1),
  ...registryPublisherProfileChangedMutationSchemaV1.shape,
  publicProjectionRevision: z.null(),
  publicProjectionChangedAt: z.null(),
});

export const registrySnapshotPublicationSourceReadDataSchema = z.union([
  registrySnapshotPublicationSourceDataSchemaV3,
  legacyRegistryReleasePublishedReadSchema,
  legacyRegistryReleaseYankedReadSchema,
  legacyRegistryReleaseRestoredReadSchema,
  legacyRegistryPackageWithdrawnReadSchema,
  legacyRegistryPackageRestoredReadSchema,
  legacyRegistryPublisherProfileChangedReadSchema,
]);

const registrySnapshotPublicationSourceReaderCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistrySnapshotPublicationSourceSchemaVersion,
  dataSchema: registrySnapshotPublicationSourceReadDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    registrySnapshotPublicationSourceEnvelopeSchemaV1,
    registrySnapshotPublicationSourceEnvelopeSchemaV2,
    registrySnapshotPublicationSourceEnvelopeSchemaV3,
  ]),
  migrate: (persisted) => registrySnapshotPublicationSourceReadDataSchema.parse((() => {
    if (persisted.schemaVersion === RegistrySnapshotPublicationSourceSchemaVersion) {
      return persisted.data;
    }
    if (
      persisted.schemaVersion === RegistrySnapshotPublicationSourceSchemaVersionV2
      && persisted.data.kind === 'release_published'
    ) {
      return {
        ...persisted.data,
        release: migrateRegistryAvailablePackageReleaseV1ToCurrent(
          persisted.data.release,
        ),
        targetPackage: migrateRegistryAvailablePackageV1ToCurrent(
          persisted.data.targetPackage,
        ),
      };
    }
    if (
      persisted.schemaVersion === RegistrySnapshotPublicationSourceSchemaVersionV2
      && persisted.data.kind === 'package_restored'
    ) {
      return {
        ...persisted.data,
        package: migrateRegistryAvailablePackageV1ToCurrent(
          persisted.data.package,
        ),
      };
    }
    if (persisted.schemaVersion === RegistrySnapshotPublicationSourceSchemaVersionV2) {
      return persisted.data;
    }
    if (persisted.data.kind === 'release_published') {
      return { sourceSchemaVersion: 1 as const, ...persisted.data };
    }
    if (persisted.data.kind === 'package_withdrawn') {
      return {
        sourceSchemaVersion: 1 as const,
        ...persisted.data,
        availabilityRevision: null,
        availabilityUpdatedAt: null,
      };
    }
    if (persisted.data.kind === 'package_restored') {
      return {
        sourceSchemaVersion: 1 as const,
        ...persisted.data,
        availabilityRevision: null,
        availabilityUpdatedAt: null,
      };
    }
    if (
      persisted.data.kind === 'release_yanked'
      || persisted.data.kind === 'release_restored'
    ) {
      return {
        sourceSchemaVersion: 1 as const,
        ...persisted.data,
        availabilityUpdatedAt: null,
      };
    }
    if (persisted.data.kind === 'publisher_profile_changed') {
      return {
        sourceSchemaVersion: 1 as const,
        ...persisted.data,
        publicProjectionRevision: null,
        publicProjectionChangedAt: null,
      };
    }
    return persisted.data;
  })()),
});

const registrySnapshotPublicationSourceWriterCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistrySnapshotPublicationSourceSchemaVersion,
  dataSchema: registrySnapshotPublicationSourceDataSchemaV3,
  persistedSchema: registrySnapshotPublicationSourceEnvelopeSchemaV3,
  migrate: (persisted) => persisted.data,
});

/**
 * Registry publication requests are ordinary persisted Envelopes: same-version
 * additive fields are stripped, while an unknown future version fails closed.
 */
export const registrySnapshotPublicationSourceCodec = Object.freeze({
  ...registrySnapshotPublicationSourceReaderCodec,
  currentSchema: registrySnapshotPublicationSourceWriterCodec.currentSchema,
  encode: registrySnapshotPublicationSourceWriterCodec.encode,
  encodeJson: registrySnapshotPublicationSourceWriterCodec.encodeJson,
});

export type RegistrySnapshotIndexIdentityV1 = z.infer<
  typeof registrySnapshotIndexIdentitySchemaV1
>;
export type RegistryReleasePublishedPackageV1 = z.infer<
  typeof registryReleasePublishedPackageSchemaV1
>;
export type RegistryReleasePublishedMutationV1 = z.infer<
  typeof registryReleasePublishedMutationSchemaV1
>;
export type RegistryReleasePublishedMutationV2 = z.infer<
  typeof registryReleasePublishedMutationSchemaV2
>;
export type RegistryReleasePublishedMutationV3 = z.infer<
  typeof registryReleasePublishedMutationSchemaV3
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
export type RegistryReleaseYankedMutationV2 = z.infer<
  typeof registryReleaseYankedMutationSchemaV2
>;
export type RegistryReleaseRestoredMutationV2 = z.infer<
  typeof registryReleaseRestoredMutationSchemaV2
>;
export type RegistryPackageWithdrawnMutationV1 = z.infer<
  typeof registryPackageWithdrawnMutationSchemaV1
>;
export type RegistryPackageRestoredMutationV1 = z.infer<
  typeof registryPackageRestoredMutationSchemaV1
>;
export type RegistryPackageWithdrawnMutationV2 = z.infer<
  typeof registryPackageWithdrawnMutationSchemaV2
>;
export type RegistryPackageRestoredMutationV2 = z.infer<
  typeof registryPackageRestoredMutationSchemaV2
>;
export type RegistryPackageRestoredMutationV3 = z.infer<
  typeof registryPackageRestoredMutationSchemaV3
>;
export type RegistryPublisherProfileChangedMutationV1 = z.infer<
  typeof registryPublisherProfileChangedMutationSchemaV1
>;
export type RegistryPublisherProfileChangedMutationV2 = z.infer<
  typeof registryPublisherProfileChangedMutationSchemaV2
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
export type RegistrySnapshotPublicationSourceDataV2 = z.infer<
  typeof registrySnapshotPublicationSourceDataSchemaV2
>;
export type RegistrySnapshotPublicationSourceEnvelopeV2 = z.infer<
  typeof registrySnapshotPublicationSourceEnvelopeSchemaV2
>;
export type RegistrySnapshotPublicationSourceDataV3 = z.infer<
  typeof registrySnapshotPublicationSourceDataSchemaV3
>;
export type RegistrySnapshotPublicationSourceEnvelopeV3 = z.infer<
  typeof registrySnapshotPublicationSourceEnvelopeSchemaV3
>;
export type RegistrySnapshotPublicationSourceReadData = z.infer<
  typeof registrySnapshotPublicationSourceReadDataSchema
>;
